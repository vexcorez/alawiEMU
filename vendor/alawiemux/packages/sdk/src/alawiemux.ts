import { MobileLifecycleGuard, SharedInputState } from '@alawiemux/mobile-input';
import {
  type ActiveCoreMode,
  CoreLoadError,
  type CorePreloader,
  CoreSessionRouter,
  createBuiltInDemoCartridge,
  DeviceProfiler,
  getLiveCoreSpec,
} from '@alawiemux/runtime';
import type {
  CartridgeFingerprint,
  CheatCodeEntry,
  DeviceProfile,
  DiscDescriptor,
  EmuEventMap,
  EmuEventName,
  EmuPlugin,
  EngineError,
  EngineState,
  FastForwardSpeed,
  GuestMemoryBus,
  PerformanceMode,
  PluginLogEntry,
  RuntimeTelemetry,
  SaveStateSlot,
  ShaderId,
  SystemId,
  WatermarkMode,
} from '@alawiemux/types';
import { sha256BytesHex, VirtualFileSystem } from '@alawiemux/vfs';
import {
  type CartridgeLoadInput,
  CartridgeMountError,
  mountAndVerifyCartridge,
} from './cartridge-loader';
import { TypedEventEmitter } from './event-emitter';
import { PluginManager } from './plugin-manager';
import { findSystemSpec } from './system-catalog';

export type { ActiveCoreMode } from '@alawiemux/runtime';
export type { CartridgeLoadInput } from './cartridge-loader';

export interface AlawiEMUxOptions {
  readonly initialShader?: ShaderId;
  readonly maxVfsCacheBytes?: number;
  readonly performanceMode?: PerformanceMode;
  readonly watermark?: WatermarkMode;
}

async function blobToDataUrl(blob: Blob): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(blob);
  });
}

export class AlawiEMUx {
  readonly vfs: VirtualFileSystem;
  readonly input: SharedInputState;
  private readonly profiler: DeviceProfiler;
  private readonly router: CoreSessionRouter;
  private readonly emitter = new TypedEventEmitter();
  private readonly pluginManager: PluginManager;
  private readonly lifecycleGuard: MobileLifecycleGuard;
  private readonly saveSlots = new Map<number, SaveStateSlot>();
  private watermarkMode: WatermarkMode;
  private state: EngineState = 'empty';
  private fingerprint: CartridgeFingerprint | null = null;
  private mountedCanvas: HTMLCanvasElement | null = null;
  private inputOverride: number | null = null;
  private lastSramPollFrame = 0;

  constructor(options: AlawiEMUxOptions = {}) {
    this.profiler = new DeviceProfiler(options.performanceMode ?? 'auto');
    const profile = this.profiler.getProfile();
    this.watermarkMode = options.watermark ?? 'boot-only';
    const initialShader = options.initialShader ?? profile.defaultShader;
    this.vfs = new VirtualFileSystem({
      maxCacheBytes: options.maxVfsCacheBytes ?? profile.vfsCacheCapBytes,
    });
    this.input = new SharedInputState();

    this.router = new CoreSessionRouter(this.vfs, initialShader, {
      onTelemetry: (telemetry) => this.emitter.emit('telemetry', telemetry),
      onFrameSync: (frameCount) => {
        this.pluginManager.notifyBeforeFrame(frameCount);
        const mask = this.inputOverride ?? this.input.getMask();
        const filtered = this.pluginManager.filterInputPoll(mask, frameCount);
        if (filtered !== mask) this.syncInputMask(filtered);
        this.pluginManager.notifyAfterFrame(frameCount);

        if (this.router.activeMode === 'demo-worker' && frameCount - this.lastSramPollFrame >= 60) {
          this.lastSramPollFrame = frameCount;
          if (this.router.getTelemetry().sramDirty) {
            void this.flushSram('periodic-sync');
          }
        }
      },
      onError: (err) => this.emitError(err),
    });

    this.pluginManager = new PluginManager({
      memory: this.router.memory,
      getFingerprint: () => this.fingerprint,
      getTelemetry: () => this.router.getTelemetry(),
      getInputMask: () => this.input.getMask(),
      setInputOverride: (mask) => {
        this.inputOverride = mask;
        if (mask !== null) this.syncInputMask(mask);
      },
      onLog: (entry) => this.emitter.emit('pluginLog', entry),
    });

    this.lifecycleGuard = new MobileLifecycleGuard({
      onFlushSram: (reason) => void this.flushSram(reason),
      onSuspend: () => {
        if (this.state === 'running') this.pause();
      },
    });
  }

  get memory(): GuestMemoryBus {
    return this.router.memory;
  }
  get preloader(): CorePreloader {
    return this.router.preloader;
  }
  get currentState(): EngineState {
    return this.state;
  }
  get currentFingerprint(): CartridgeFingerprint | null {
    return this.fingerprint;
  }
  get coreMode(): ActiveCoreMode {
    return this.router.activeMode;
  }
  on<K extends EmuEventName>(event: K, listener: (payload: EmuEventMap[K]) => void): () => void {
    return this.emitter.on(event, listener);
  }

  async mount(
    canvas: HTMLCanvasElement,
    libretroContainer?: HTMLElement | null
  ): Promise<{ readonly rendererBackend: string; readonly transportMode: string }> {
    if (libretroContainer !== undefined) {
      this.router.setLibretroContainer(libretroContainer);
    }
    if (this.mountedCanvas === canvas) {
      const t = this.router.getTelemetry();
      return { rendererBackend: t.rendererBackend, transportMode: t.transportMode };
    }

    this.mountedCanvas = canvas;
    await this.vfs.initialize();
    this.lifecycleGuard.attach();

    const profile = this.profiler.getProfile();
    return this.router.mount({
      canvas,
      libretroContainer: libretroContainer ?? null,
      sharedInputBuffer: this.input.shared ? this.input.buffer : null,
      profile,
      watermark: this.watermarkMode,
    });
  }

  async loadDemoCartridge(): Promise<CartridgeFingerprint> {
    this.setState('loading');
    try {
      const mounted = await mountAndVerifyCartridge(this.vfs, {
        kind: 'bytes',
        bytes: createBuiltInDemoCartridge(),
        fileName: 'alawiemux-signal-test.w4',
      });
      this.fingerprint = mounted.fingerprint;
      this.lastSramPollFrame = 0;

      this.router.bootDemoCore(
        mounted.fingerprint.systemId,
        mounted.fingerprint.internalTitle,
        mounted.headerSample,
        mounted.savedSram,
        [
          {
            index: 0,
            label: 'Disc 1',
            fileName: mounted.fingerprint.fileName,
            byteLength: mounted.fingerprint.fileSize,
          },
        ]
      );
      await this.pluginManager.notifyCoreBoot(mounted.fingerprint);
      this.emitter.emit('cartridgeLoaded', mounted.fingerprint);
      this.start();
      return mounted.fingerprint;
    } catch (err) {
      this.handleMountException(err);
      throw err;
    }
  }

  async loadCartridge(
    input: CartridgeLoadInput,
    options?: {
      readonly initialSram?: Uint8Array | null;
      readonly systemIdOverride?: SystemId;
      readonly fallbackSystemId?: SystemId;
    }
  ): Promise<CartridgeFingerprint> {
    this.setState('loading');
    try {
      const mounted = await mountAndVerifyCartridge(this.vfs, input, options?.fallbackSystemId);
      const effectiveSystemId = options?.systemIdOverride ?? mounted.fingerprint.systemId;
      const effectiveFingerprint: CartridgeFingerprint =
        effectiveSystemId === mounted.fingerprint.systemId
          ? mounted.fingerprint
          : { ...mounted.fingerprint, systemId: effectiveSystemId };
      const coreSpec = getLiveCoreSpec(effectiveSystemId);
      const sysSpec = findSystemSpec(effectiveSystemId);

      if (coreSpec === null) {
        const sysName = sysSpec?.name ?? effectiveSystemId.toUpperCase();
        const requiredCore = sysSpec?.coreId ?? effectiveSystemId;
        throw new CartridgeMountError({
          code: 'CORE_UNAVAILABLE',
          message: `No WebAssembly core is bundled yet for ${sysName} (${requiredCore}).`,
          detail:
            'Plug-and-play Wasm cores include N64, PS1, NDS, GBA, SNES, NES, GB/GBC, Sega Genesis/SMS/GG/CD/32X/Saturn, Atari 2600/5200/7800/Lynx/Jaguar, PC Engine, PC-FX, Neo Geo Pocket, WonderSwan, 3DO, ColecoVision, Arcade, C64/C128, Amiga, MSX, ZX Spectrum, TIC-80, and WASM-4.',
        });
      }
      if (mounted.romPayload === null) {
        throw new CartridgeMountError({
          code: 'CORRUPT_HEADER',
          message: 'ROM byte payload could not be staged for WebAssembly core execution.',
        });
      }

      this.fingerprint = effectiveFingerprint;
      this.lastSramPollFrame = 0;

      try {
        await this.router.bootLibretroCore({
          systemId: effectiveSystemId,
          romFileName: mounted.romFileName,
          romPayload: mounted.romPayload,
          companionFiles: mounted.companionFiles,
          biosFiles: this.vfs.getMountedBiosFiles(),
          savedSram: options?.initialSram ?? mounted.savedSram,
        });
      } finally {
        // Release full ROM buffer from VFS immediately after core copies it into WASM MEMFS
        this.vfs.unmount(`/rom/${mounted.romFileName}`);
        this.vfs.clearCache();
      }

      await this.pluginManager.notifyCoreBoot(effectiveFingerprint);
      this.emitter.emit('cartridgeLoaded', effectiveFingerprint);
      this.setState('running');
      return effectiveFingerprint;
    } catch (err) {
      this.handleMountException(err);
      throw err;
    }
  }

  start(): void {
    if (this.fingerprint === null) return;
    this.router.start();
    this.setState('running');
  }

  pause(): void {
    if (this.state !== 'running') return;
    this.router.pause();
    this.setState('paused');
  }

  stepFrame(): void {
    if (this.fingerprint === null) return;
    this.router.stepFrame();
    this.setState('paused');
  }

  rewindStep(): void {
    if (this.fingerprint === null) return;
    this.router.rewindStep();
  }

  reset(): void {
    if (this.fingerprint === null) return;
    this.router.reset(this.state === 'running');
  }

  syncInputMask(mask: number): void {
    this.input.setMask(mask);
    const touch = this.input.getTouch();
    this.router.pushInput(mask, touch.active, touch.normX, touch.normY);
  }

  syncTouchInput(active: boolean, normX: number, normY: number): void {
    this.input.setTouch(active, normX, normY);
    this.router.pushInput(this.input.getMask(), active, normX, normY);
  }

  setAnalogAxes(lx: number, ly: number, rx: number, ry: number): void {
    this.router.setAnalogAxes(lx, ly, rx, ry);
  }

  setKeyboardPassthrough(enabled: boolean): void {
    this.router.setKeyboardPassthrough(enabled);
  }

  toggleDiscTray(): void {
    this.router.toggleDiscTray();
  }

  nextDisc(): void {
    this.router.nextDisc();
  }

  prevDisc(): void {
    this.router.prevDisc();
  }

  async saveState(slot: number, label?: string): Promise<SaveStateSlot> {
    if (this.fingerprint === null) {
      throw new Error('INVALID_STATE: Cannot save state without an active cartridge');
    }
    const [{ payload, frameCount }, shotBlob] = await Promise.all([
      this.router.captureSaveState(),
      this.router.captureScreenshot().catch(() => null),
    ]);
    const thumbnailDataUrl = shotBlob !== null ? await blobToDataUrl(shotBlob) : undefined;
    const record: SaveStateSlot = {
      slot,
      cartridgeSha256: this.fingerprint.sha256,
      systemId: this.fingerprint.systemId,
      createdAt: new Date().toISOString(),
      byteLength: payload.byteLength,
      frameCount,
      label: label ?? `Slot ${slot}`,
      payload,
      ...(thumbnailDataUrl !== undefined ? { thumbnailDataUrl } : {}),
    };
    this.saveSlots.set(slot, record);
    this.emitter.emit('saveStateWritten', record);
    return record;
  }

  loadState(slot: number): boolean {
    const record = this.saveSlots.get(slot);
    if (record === undefined) return false;
    this.router.loadSaveState(record.payload);
    return true;
  }

  async loadStateBytes(payload: Uint8Array): Promise<void> {
    await this.router.loadSaveStateAsync(payload);
  }

  listSaveSlots(): readonly SaveStateSlot[] {
    return Array.from(this.saveSlots.values()).sort((a, b) => a.slot - b.slot);
  }

  async exportSram(): Promise<Uint8Array> {
    return this.router.readSram();
  }

  async importSram(bytes: Uint8Array): Promise<boolean> {
    const injectedLive = this.router.loadSram(bytes);
    if (this.fingerprint !== null) {
      await this.vfs.writeSram(this.fingerprint.sha256, bytes);
      await this.pluginManager.notifySramChanged(bytes, sha256BytesHex(bytes));
    }
    return injectedLive;
  }

  getActiveCanvas(): HTMLCanvasElement | null {
    return this.router.getActiveCanvas();
  }

  getGuestHeap(): Uint8Array | null {
    return this.router.getGuestHeap();
  }

  getSystemRam(): Uint8Array | null {
    return this.router.getSystemRam();
  }

  sendPlayer2Input(keyIndex: number, pressed: boolean): void {
    this.router.sendPlayer2Input(keyIndex, pressed);
  }

  sendPortInput(port: 1 | 2 | 3 | 4, keyIndex: number, pressed: boolean): void {
    this.router.sendPortInput(port, keyIndex, pressed);
  }

  setResolutionScale(scale: 1 | 2): void {
    this.router.setResolutionScale(scale);
  }

  async flushSram(reason = 'manual'): Promise<string | null> {
    if (this.fingerprint === null) return null;
    const sram = await this.router.readSram();
    if (sram.byteLength === 0) return null;
    await this.vfs.writeSram(this.fingerprint.sha256, sram);
    const sha256 = sha256BytesHex(sram);
    await this.pluginManager.notifySramChanged(sram, sha256);
    this.emitter.emit('sramFlushed', { sha256, byteLength: sram.byteLength, reason });
    return sha256;
  }

  mountBios(filename: string, bytes: Uint8Array, expectedSha256?: string) {
    return this.vfs.mountBios(filename, bytes, expectedSha256);
  }
  swapDisc(discIndex: number): DiscDescriptor | null {
    return this.router.demoHost.swapDisc(discIndex);
  }
  getDiscs(): { readonly discs: readonly DiscDescriptor[]; readonly activeIndex: number } {
    return this.router.demoHost.getDiscs();
  }
  setShader(shader: ShaderId): void {
    this.router.setShader(shader);
    this.emitter.emit('shaderChanged', { shader });
  }
  setMuted(muted: boolean): void {
    this.router.setMuted(muted);
  }
  setVolume(volume: number): void {
    this.router.setVolume(volume);
  }
  setFastForward(enabled: boolean): void {
    this.router.setFastForward(enabled);
  }
  setFastForwardSpeed(speed: FastForwardSpeed): void {
    this.router.setFastForwardSpeed(speed);
  }
  getDeviceProfile(): DeviceProfile {
    return this.profiler.getProfile();
  }
  setPerformanceMode(mode: PerformanceMode): DeviceProfile {
    const next = this.profiler.setMode(mode);
    this.router.applyDeviceProfile(next);
    return next;
  }
  setWatermarkMode(mode: WatermarkMode): void {
    this.watermarkMode = mode;
    this.router.setWatermark(mode);
  }
  applyCheats(cheats: readonly CheatCodeEntry[]): boolean {
    return this.router.applyCheats(cheats);
  }
  async captureScreenshot(): Promise<Blob | null> {
    return this.router.captureScreenshot();
  }
  resizeViewport(width: number, height: number): void {
    this.router.resize(width, height);
  }
  async usePlugin(plugin: EmuPlugin): Promise<void> {
    await this.pluginManager.register(plugin);
  }
  async removePlugin(pluginId: string): Promise<void> {
    await this.pluginManager.unregister(pluginId);
  }
  listPlugins(): readonly EmuPlugin[] {
    return this.pluginManager.listPlugins();
  }
  getPluginLogs(): readonly PluginLogEntry[] {
    return this.pluginManager.getLogs();
  }
  getTelemetry(): RuntimeTelemetry {
    return this.router.getTelemetry();
  }
  clearError(): void {
    if (this.state === 'error') this.setState(this.fingerprint !== null ? 'paused' : 'empty');
  }

  async destroy(): Promise<void> {
    this.lifecycleGuard.detach();
    await this.pluginManager.destroyAll();
    await this.router.destroy();
    this.emitter.clear();
    this.mountedCanvas = null;
    this.fingerprint = null;
    this.setState('empty');
  }

  private handleMountException(err: unknown): void {
    if (err instanceof CartridgeMountError) {
      this.emitError(err.engineError);
      return;
    }
    if (err instanceof CoreLoadError) {
      this.emitError({ code: err.code, message: err.message });
      return;
    }
    this.emitError({
      code: 'WORKER_FAULT',
      message: err instanceof Error ? err.message : String(err),
    });
  }

  private setState(next: EngineState): void {
    if (this.state === next) return;
    const previous = this.state;
    this.state = next;
    this.emitter.emit('stateChange', { state: next, previous });
  }

  private emitError(error: EngineError): void {
    this.setState('error');
    this.emitter.emit('error', error);
  }
}
