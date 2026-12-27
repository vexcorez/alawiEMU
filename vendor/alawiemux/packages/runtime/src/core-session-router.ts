import type {
  CheatCodeEntry,
  DeviceProfile,
  DiscDescriptor,
  EngineError,
  FastForwardSpeed,
  RendererBackend,
  RuntimeTelemetry,
  ShaderId,
  SystemId,
  TransportMode,
  WatermarkMode,
} from '@alawiemux/types';
import type { VirtualFileSystem } from '@alawiemux/vfs';
import { CorePreloader } from './core-cache';
import { getLiveCoreSpec } from './core-registry';
import { EjsWasmHost } from './ejs-wasm-host';
import { CoreLoadError } from './errors';
import { LibretroWasmHost } from './libretro-wasm-host';
import { RuntimeWorkerHost, type RuntimeHostCallbacks } from './worker-host';

export type ActiveCoreMode = 'demo-worker' | 'libretro-wasm';

type InternalBackend = 'demo-worker' | 'retroarch-zip' | 'ejs-7z';

export type CoreRouterCallbacks = RuntimeHostCallbacks;

export class CoreSessionRouter {
  readonly demoHost: RuntimeWorkerHost;
  readonly libretroHost: LibretroWasmHost;
  readonly ejsHost: EjsWasmHost;
  readonly preloader = new CorePreloader();
  private backend: InternalBackend = 'demo-worker';
  private lastLiveTelemetry: RuntimeTelemetry | null = null;
  private libretroContainer: HTMLElement | null = null;
  private demoCanvas: HTMLCanvasElement | null = null;
  private demoMounted = false;
  private pendingDemoMount: Parameters<RuntimeWorkerHost['mount']>[0] | null = null;
  private activeShader: ShaderId;
  private muted = false;
  private volume = 0.35;
  private deviceMemoryGb: number | null = null;
  private enableRewind = true;
  private maxDpr = 2;

  constructor(vfs: VirtualFileSystem, initialShader: ShaderId, callbacks: CoreRouterCallbacks) {
    this.activeShader = initialShader;
    this.demoHost = new RuntimeWorkerHost(vfs, {
      onTelemetry: (telemetry) => {
        if (this.backend === 'demo-worker') callbacks.onTelemetry(telemetry);
      },
      onFrameSync: callbacks.onFrameSync,
      onError: callbacks.onError,
    });
    this.libretroHost = new LibretroWasmHost(vfs, {
      onTelemetry: (telemetry) => {
        if (this.backend === 'retroarch-zip') {
          this.lastLiveTelemetry = telemetry;
          callbacks.onTelemetry(telemetry);
        }
      },
      onFrameSync: callbacks.onFrameSync,
      onError: callbacks.onError,
    });
    this.ejsHost = new EjsWasmHost(vfs, {
      onTelemetry: (telemetry) => {
        if (this.backend === 'ejs-7z') {
          this.lastLiveTelemetry = telemetry;
          callbacks.onTelemetry(telemetry);
        }
      },
      onFrameSync: callbacks.onFrameSync,
      onError: callbacks.onError,
    });
  }

  get activeMode(): ActiveCoreMode {
    return this.backend === 'demo-worker' ? 'demo-worker' : 'libretro-wasm';
  }

  get memory() {
    return this.demoHost.memory;
  }

  async mount(options: {
    readonly canvas: HTMLCanvasElement;
    readonly libretroContainer: HTMLElement | null;
    readonly sharedInputBuffer: ArrayBufferLike | null;
    readonly profile: DeviceProfile;
    readonly watermark: WatermarkMode;
  }): Promise<{
    readonly rendererBackend: RendererBackend;
    readonly transportMode: TransportMode;
  }> {
    this.demoCanvas = options.canvas;
    this.libretroContainer = options.libretroContainer;
    this.deviceMemoryGb = options.profile.deviceMemoryGb;
    this.enableRewind = options.profile.enableRewind;
    this.maxDpr = options.profile.maxDpr;
    this.pendingDemoMount = {
      canvas: options.canvas,
      shader: this.activeShader,
      sharedInputBuffer: options.sharedInputBuffer,
      maxRewindFrames: options.profile.maxRewindFrames,
      maxFrameSkip: options.profile.maxFrameSkip,
      preferWebGpu: options.profile.preferWebGpu,
      watermark: options.watermark,
      deviceMemoryGb: options.profile.deviceMemoryGb,
    };
    // Lazy-mount demoHost only when a built-in demo cart is actually booted,
    // saving a Web Worker + WebGL2 context on iOS Safari and mobile PWAs.
    return {
      rendererBackend: 'webgl2',
      transportMode:
        typeof SharedArrayBuffer !== 'undefined' ? 'shared-array-buffer' : 'transferable',
    };
  }

  applyDeviceProfile(profile: DeviceProfile): void {
    this.deviceMemoryGb = profile.deviceMemoryGb;
    this.enableRewind = profile.enableRewind;
    this.maxDpr = profile.maxDpr;
    this.demoHost.setPerformanceTuning(profile.maxFrameSkip, profile.maxRewindFrames);
  }

  setWatermark(mode: WatermarkMode): void {
    this.demoHost.setWatermark(mode);
  }

  setLibretroContainer(container: HTMLElement | null): void {
    this.libretroContainer = container;
  }

  bootDemoCore(
    systemId: SystemId,
    title: string,
    headerSample: Uint8Array,
    savedSram: Uint8Array | null,
    discs: readonly DiscDescriptor[]
  ): void {
    this.libretroHost.destroy();
    this.ejsHost.destroy();
    this.backend = 'demo-worker';
    if (!this.demoMounted && this.pendingDemoMount !== null) {
      this.demoMounted = true;
      const mountOpts = this.pendingDemoMount;
      void this.demoHost.mount(mountOpts).then(() => {
        if (this.backend === 'demo-worker') {
          this.demoHost.bootCore(systemId, title, headerSample, savedSram, discs);
        }
      });
      return;
    }
    this.demoHost.bootCore(systemId, title, headerSample, savedSram, discs);
  }

  async bootLibretroCore(params: {
    readonly systemId: SystemId;
    readonly romFileName: string;
    readonly romPayload: Blob | Uint8Array;
    readonly companionFiles?: ReadonlyArray<{
      readonly fileName: string;
      readonly bytes: Uint8Array;
    }>;
    readonly biosFiles: ReadonlyArray<{ readonly fileName: string; readonly bytes: Uint8Array }>;
    readonly savedSram: Uint8Array | null;
  }): Promise<{ readonly coreName: string }> {
    this.demoHost.pause();
    this.libretroHost.destroy();
    this.ejsHost.destroy();

    const spec = getLiveCoreSpec(params.systemId);
    if (spec === null) {
      throw new CoreLoadError(`No WebAssembly core registered for ${params.systemId}`, {
        code: 'CORE_UNAVAILABLE',
        systemId: params.systemId,
      });
    }
    if (this.libretroContainer === null) {
      throw new CoreLoadError('Libretro display container is not mounted.', {
        code: 'WORKER_FAULT',
        systemId: params.systemId,
        coreId: spec.coreName,
      });
    }

    const launchArgs = {
      container: this.libretroContainer,
      systemId: params.systemId,
      romFileName: params.romFileName,
      romPayload: params.romPayload,
      ...(params.companionFiles !== undefined ? { companionFiles: params.companionFiles } : {}),
      biosFiles: params.biosFiles,
      initialSram: params.savedSram,
      shader: this.activeShader,
      muted: this.muted,
      volume: this.volume,
      deviceMemoryGb: this.deviceMemoryGb,
      enableRewind: this.enableRewind,
      maxDpr: this.maxDpr,
    };

    if (spec.provider === 'ejs-7z') {
      this.backend = 'ejs-7z';
      const launchedCore = await this.ejsHost.launch(launchArgs);
      void this.preloader.inspectCache();
      return launchedCore;
    }

    this.backend = 'retroarch-zip';
    const launchedCore = await this.libretroHost.launch(launchArgs);
    void this.preloader.inspectCache();
    return launchedCore;
  }

  start(): void {
    if (this.backend === 'retroarch-zip') this.libretroHost.start();
    else if (this.backend === 'ejs-7z') this.ejsHost.start();
    else this.demoHost.start();
  }

  pause(): void {
    if (this.backend === 'retroarch-zip') this.libretroHost.pause();
    else if (this.backend === 'ejs-7z') this.ejsHost.pause();
    else this.demoHost.pause();
  }

  stepFrame(): void {
    if (this.backend === 'retroarch-zip') this.libretroHost.stepFrame();
    else if (this.backend === 'ejs-7z') this.ejsHost.stepFrame();
    else this.demoHost.stepFrame();
  }

  rewindStep(): void {
    if (this.backend === 'retroarch-zip') this.libretroHost.rewindStep();
    else if (this.backend === 'ejs-7z') this.ejsHost.rewindStep();
    else this.demoHost.rewindStep();
  }

  setFastForward(enabled: boolean): void {
    this.setFastForwardSpeed(enabled ? 3 : 1);
  }

  setFastForwardSpeed(speed: FastForwardSpeed): void {
    if (this.backend === 'retroarch-zip') this.libretroHost.setFastForwardSpeed(speed);
    else if (this.backend === 'ejs-7z') this.ejsHost.setFastForwardSpeed(speed);
    else this.demoHost.setFastForwardSpeed(speed);
  }

  reset(resumeIfDemoRunning: boolean): void {
    if (this.backend === 'retroarch-zip') {
      this.libretroHost.reset();
    } else if (this.backend === 'ejs-7z') {
      this.ejsHost.reset();
    } else {
      this.demoHost.reset();
      if (resumeIfDemoRunning) this.demoHost.start();
    }
  }

  pushInput(mask: number, touchActive: boolean, touchX: number, touchY: number): void {
    if (this.backend === 'retroarch-zip') {
      this.libretroHost.syncInputMask(mask);
    } else if (this.backend === 'ejs-7z') {
      this.ejsHost.syncInputMask(mask);
      this.ejsHost.syncTouchInput(touchActive, touchX, touchY);
    } else {
      this.demoHost.pushInput(mask, touchActive, touchX, touchY);
    }
  }

  setAnalogAxes(lx: number, ly: number, rx: number, ry: number): void {
    if (this.backend === 'ejs-7z') {
      this.ejsHost.setAnalogAxes(lx, ly, rx, ry);
    }
  }

  setKeyboardPassthrough(enabled: boolean): void {
    if (this.backend === 'ejs-7z') {
      this.ejsHost.setKeyboardPassthrough(enabled);
    }
  }

  toggleDiscTray(): void {
    if (this.backend === 'retroarch-zip') this.libretroHost.toggleDiscTray();
  }

  nextDisc(): void {
    if (this.backend === 'retroarch-zip') this.libretroHost.nextDisc();
  }

  prevDisc(): void {
    if (this.backend === 'retroarch-zip') this.libretroHost.prevDisc();
  }

  applyCheats(cheats: readonly CheatCodeEntry[]): boolean {
    if (this.backend === 'retroarch-zip') return this.libretroHost.applyCheats(cheats);
    if (this.backend === 'ejs-7z') return this.ejsHost.applyCheats(cheats);
    return false;
  }

  async captureSaveState(): Promise<{ readonly payload: Uint8Array; readonly frameCount: number }> {
    if (this.backend === 'retroarch-zip') return this.libretroHost.captureSaveState();
    if (this.backend === 'ejs-7z') return this.ejsHost.captureSaveState();
    return this.demoHost.captureSaveState();
  }

  loadSaveState(payload: Uint8Array): void {
    if (this.backend === 'retroarch-zip') void this.libretroHost.loadSaveState(payload);
    else if (this.backend === 'ejs-7z') void this.ejsHost.loadSaveState(payload);
    else this.demoHost.loadSaveState(payload);
  }

  async loadSaveStateAsync(payload: Uint8Array): Promise<void> {
    if (this.backend === 'retroarch-zip') await this.libretroHost.loadSaveState(payload);
    else if (this.backend === 'ejs-7z') await this.ejsHost.loadSaveState(payload);
    else this.demoHost.loadSaveState(payload);
  }

  async readSram(): Promise<Uint8Array> {
    if (this.backend === 'retroarch-zip') return this.libretroHost.readSram();
    if (this.backend === 'ejs-7z') return this.ejsHost.readSram();
    return this.demoHost.readSram();
  }

  loadSram(bytes: Uint8Array): boolean {
    if (this.backend === 'ejs-7z') return this.ejsHost.loadSram(bytes, true);
    if (this.backend === 'demo-worker') {
      this.demoHost.loadSram(bytes);
      return true;
    }
    return false;
  }

  getActiveCanvas(): HTMLCanvasElement | null {
    if (this.backend === 'retroarch-zip') return this.libretroHost.getCanvas();
    if (this.backend === 'ejs-7z') return this.ejsHost.getCanvas();
    return this.demoCanvas;
  }

  getGuestHeap(): Uint8Array | null {
    if (this.backend === 'retroarch-zip') return this.libretroHost.getHeapU8();
    if (this.backend === 'ejs-7z') return this.ejsHost.getHeapU8();
    return null;
  }

  getSystemRam(): Uint8Array | null {
    if (this.backend === 'retroarch-zip') return this.libretroHost.getSystemRam();
    if (this.backend === 'ejs-7z') return this.ejsHost.getSystemRam();
    return null;
  }

  sendPlayer2Input(keyIndex: number, pressed: boolean): void {
    this.sendPortInput(2, keyIndex, pressed);
  }

  sendPortInput(port: 1 | 2 | 3 | 4, keyIndex: number, pressed: boolean): void {
    if (this.backend === 'retroarch-zip') this.libretroHost.simulatePortInput(port, keyIndex, pressed);
    else if (this.backend === 'ejs-7z') this.ejsHost.simulatePortInput(port, keyIndex, pressed);
  }

  setResolutionScale(scale: 1 | 2): void {
    const canvas = this.getActiveCanvas();
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const targetW = Math.round(rect.width * scale);
      const targetH = Math.round(rect.height * scale);
      this.resize(targetW, targetH);
    }
  }

  async captureScreenshot(): Promise<Blob | null> {
    if (this.backend === 'retroarch-zip') return this.libretroHost.captureScreenshot();
    if (this.backend === 'ejs-7z') return this.ejsHost.captureScreenshot();
    if (this.demoCanvas === null) return null;
    return new Promise<Blob | null>((resolve) => {
      this.demoCanvas?.toBlob((blob) => resolve(blob), 'image/png');
    });
  }

  setShader(shader: ShaderId): void {
    this.activeShader = shader;
    this.demoHost.setShader(shader);
    this.libretroHost.setShader(shader);
    this.ejsHost.setShader(shader);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.demoHost.audio.setMuted(muted);
    this.libretroHost.setMuted(muted);
    this.ejsHost.setMuted(muted);
  }

  setVolume(volume: number): void {
    this.volume = volume;
    this.demoHost.audio.setVolume(volume);
    this.libretroHost.setVolume(volume);
    this.ejsHost.setVolume(volume);
  }

  resize(width: number, height: number): void {
    this.demoHost.resize(width, height);
    this.libretroHost.resize(width, height);
    this.ejsHost.resize(width, height);
  }

  getTelemetry(): RuntimeTelemetry {
    if (this.backend !== 'demo-worker' && this.lastLiveTelemetry !== null) {
      return this.lastLiveTelemetry;
    }
    return this.demoHost.getTelemetry();
  }

  async destroy(): Promise<void> {
    this.preloader.cancel();
    this.libretroHost.destroy();
    this.ejsHost.destroy();
    if (this.demoMounted) {
      await this.demoHost.destroy();
      this.demoMounted = false;
    }
    this.pendingDemoMount = null;
    this.libretroContainer = null;
    this.demoCanvas = null;
  }
}

export type { EngineError };
