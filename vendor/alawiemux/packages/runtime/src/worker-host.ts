import { AudioOutputEngine } from '@alawiemux/audio';
import type {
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
import { TypedGuestMemoryBus } from './memory-bus';
import {
  detectTransportMode,
  type WorkerInboundMessage,
  type WorkerOutboundMessage,
} from './worker-protocol';

export interface RuntimeHostCallbacks {
  onTelemetry(telemetry: RuntimeTelemetry): void;
  onFrameSync(frameCount: number): void;
  onError(error: EngineError): void;
}

export interface RuntimeHostInitOptions {
  readonly canvas: HTMLCanvasElement;
  readonly shader: ShaderId;
  readonly sharedInputBuffer: ArrayBufferLike | null;
  readonly maxRewindFrames: number;
  readonly maxFrameSkip: 0 | 1 | 2;
  readonly preferWebGpu: boolean;
  readonly watermark: WatermarkMode;
  readonly deviceMemoryGb: number | null;
}

export class RuntimeWorkerHost {
  readonly memory: TypedGuestMemoryBus;
  readonly audio: AudioOutputEngine;
  private readonly vfs: VirtualFileSystem;
  private readonly callbacks: RuntimeHostCallbacks;
  private worker: Worker | null = null;
  private transportMode: TransportMode = detectTransportMode();
  private rendererBackend: RendererBackend = 'webgl2';
  private activeShader: ShaderId = 'sharp-integer';
  private deviceMemoryGb: number | null = null;
  private sharedRamBuffer: SharedArrayBuffer | null = null;
  private pendingRequests = new Map<number, (value: unknown) => void>();
  private nextRequestId = 1;
  private discs: DiscDescriptor[] = [];
  private activeDiscIndex = 0;

  private lastTelemetry: RuntimeTelemetry = {
    fps: 0,
    frameTimeMs: 0,
    targetHz: 60,
    audioBufferFill: 0.5,
    audioRateAdjust: 1,
    vfsHitRatio: 1,
    vfsCachedBytes: 0,
    vfsCacheCapBytes: 128 * 1024 * 1024,
    vfsPagesRead: 0,
    vfsBackend: 'memory',
    rendererBackend: 'webgl2',
    transportMode: detectTransportMode(),
    activeShader: 'sharp-integer',
    frameCount: 0,
    rewindFramesBuffered: 0,
    sramDirty: false,
    guestRamBytes: 65_536,
    deviceMemoryGb: null,
  };

  constructor(vfs: VirtualFileSystem, callbacks: RuntimeHostCallbacks) {
    this.vfs = vfs;
    this.callbacks = callbacks;
    this.audio = new AudioOutputEngine();

    if (this.transportMode === 'shared-array-buffer' && typeof SharedArrayBuffer !== 'undefined') {
      this.sharedRamBuffer = new SharedArrayBuffer(65_536);
    }

    this.memory = new TypedGuestMemoryBus(
      65_536,
      this.sharedRamBuffer ?? undefined,
      (address, bytes) => {
        this.postWorker({ type: 'write-ram', address, bytes });
      }
    );
  }

  async mount(options: RuntimeHostInitOptions): Promise<{
    readonly rendererBackend: RendererBackend;
    readonly transportMode: TransportMode;
  }> {
    this.activeShader = options.shader;
    this.deviceMemoryGb = options.deviceMemoryGb;

    if (typeof options.canvas.transferControlToOffscreen !== 'function') {
      throw new Error('RENDERER_INIT_FAILED: Browser does not support transferControlToOffscreen');
    }

    const offscreen = options.canvas.transferControlToOffscreen();
    this.worker = new Worker(new URL('./emulation-worker.ts', import.meta.url), {
      type: 'module',
    });

    const readyPromise = new Promise<{
      readonly rendererBackend: RendererBackend;
      readonly transportMode: TransportMode;
    }>((resolve, reject) => {
      if (this.worker === null) {
        reject(new Error('WORKER_FAULT: Worker unavailable'));
        return;
      }

      const handleReady = (event: MessageEvent<WorkerOutboundMessage>) => {
        const msg = event.data;
        if (msg.type === 'ready') {
          this.rendererBackend = msg.rendererBackend;
          this.transportMode = msg.transportMode;
          this.worker?.removeEventListener('message', handleReady);
          resolve({ rendererBackend: msg.rendererBackend, transportMode: msg.transportMode });
        } else if (msg.type === 'error') {
          this.worker?.removeEventListener('message', handleReady);
          reject(new Error(`${msg.code}: ${msg.message}`));
        }
      };

      this.worker.addEventListener('message', handleReady);
      this.worker.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
        this.handleWorkerMessage(event.data);
      };
      this.worker.onerror = (err) => {
        this.callbacks.onError({
          code: 'WORKER_FAULT',
          message: err.message || 'Emulation worker encountered an uncaught exception',
        });
      };
    });

    const initMsg: WorkerInboundMessage = {
      type: 'init',
      canvas: offscreen,
      shader: options.shader,
      sharedInputBuffer:
        this.transportMode === 'shared-array-buffer' ? options.sharedInputBuffer : null,
      sharedRamBuffer: this.sharedRamBuffer,
      maxRewindFrames: options.maxRewindFrames,
      maxFrameSkip: options.maxFrameSkip,
      preferWebGpu: options.preferWebGpu,
      watermark: options.watermark,
    };
    this.worker.postMessage(initMsg, [offscreen]);
    return readyPromise;
  }

  bootCore(
    systemId: SystemId,
    title: string,
    romHeaderSample: Uint8Array,
    initialSram: Uint8Array | null,
    discs: readonly DiscDescriptor[] = []
  ): void {
    this.discs = [...discs];
    this.activeDiscIndex = 0;
    this.postWorker({
      type: 'boot',
      systemId,
      title,
      romHeaderSample,
      initialSram,
    });
  }

  start(): void {
    void this.audio.resume();
    this.postWorker({ type: 'start' });
  }

  pause(): void {
    this.postWorker({ type: 'pause' });
  }

  stepFrame(): void {
    this.postWorker({ type: 'step' });
  }

  rewindStep(): void {
    this.postWorker({ type: 'rewind-step' });
  }

  reset(): void {
    this.postWorker({ type: 'reset' });
  }

  pushInput(mask: number, touchActive: boolean, touchX: number, touchY: number): void {
    if (this.transportMode === 'shared-array-buffer') {
      return;
    }
    this.postWorker({ type: 'set-input', mask, touchActive, touchX, touchY });
  }

  setShader(shader: ShaderId): void {
    this.activeShader = shader;
    this.postWorker({ type: 'set-shader', shader });
  }

  setPerformanceTuning(maxFrameSkip: 0 | 1 | 2, maxRewindFrames: number): void {
    this.postWorker({ type: 'set-perf', maxFrameSkip, maxRewindFrames });
  }

  setFastForwardSpeed(speed: FastForwardSpeed): void {
    this.postWorker({ type: 'set-speed', speed });
  }

  setWatermark(mode: WatermarkMode): void {
    this.postWorker({ type: 'set-watermark', mode });
  }

  resize(width: number, height: number): void {
    this.postWorker({ type: 'resize', width, height });
  }

  swapDisc(discIndex: number): DiscDescriptor | null {
    const next = this.discs[discIndex];
    if (next === undefined) {
      return null;
    }
    this.activeDiscIndex = discIndex;
    return next;
  }

  getDiscs(): { readonly discs: readonly DiscDescriptor[]; readonly activeIndex: number } {
    return { discs: this.discs, activeIndex: this.activeDiscIndex };
  }

  async captureSaveState(): Promise<{ readonly payload: Uint8Array; readonly frameCount: number }> {
    const requestId = this.nextRequestId;
    this.nextRequestId += 1;
    return new Promise((resolve) => {
      this.pendingRequests.set(requestId, (val) => {
        resolve(val as { readonly payload: Uint8Array; readonly frameCount: number });
      });
      this.postWorker({ type: 'request-save-state', requestId });
    });
  }

  loadSaveState(payload: Uint8Array): void {
    const copy = payload.slice();
    this.worker?.postMessage(
      { type: 'load-save-state', payload: copy } satisfies WorkerInboundMessage,
      [copy.buffer]
    );
  }

  async readSram(): Promise<Uint8Array> {
    if (this.worker === null) {
      return new Uint8Array(0);
    }
    const requestId = this.nextRequestId;
    this.nextRequestId += 1;
    return new Promise((resolve) => {
      this.pendingRequests.set(requestId, (val) => {
        resolve(val as Uint8Array);
      });
      this.postWorker({ type: 'request-sram', requestId });
    });
  }

  loadSram(payload: Uint8Array): void {
    const copy = payload.slice();
    this.worker?.postMessage({ type: 'load-sram', payload: copy } satisfies WorkerInboundMessage, [
      copy.buffer,
    ]);
  }

  getTelemetry(): RuntimeTelemetry {
    return this.lastTelemetry;
  }

  async destroy(): Promise<void> {
    if (this.worker !== null) {
      this.postWorker({ type: 'destroy' });
      this.worker.terminate();
      this.worker = null;
    }
    this.pendingRequests.clear();
    await this.audio.destroy();
  }

  private postWorker(msg: WorkerInboundMessage): void {
    this.worker?.postMessage(msg);
  }

  private handleWorkerMessage(msg: WorkerOutboundMessage): void {
    if (msg.type === 'frame-telemetry') {
      if (msg.ramSnapshot !== undefined) {
        this.memory.applySnapshot(msg.ramSnapshot);
      } else {
        this.memory.notifyWatchers();
      }
      if (msg.audioPcm !== undefined) {
        this.audio.pushStereoSamples(msg.audioPcm);
      }

      const vfsStats = this.vfs.getStats();
      const audioStats = this.audio.getTelemetry();
      this.lastTelemetry = {
        fps: msg.fps,
        frameTimeMs: msg.frameTimeMs,
        targetHz: 60,
        audioBufferFill: audioStats.fillRatio,
        audioRateAdjust: audioStats.rateAdjust,
        vfsHitRatio: vfsStats.hitRatio,
        vfsCachedBytes: vfsStats.cachedBytes,
        vfsCacheCapBytes: vfsStats.maxBytes,
        vfsPagesRead: vfsStats.hits + vfsStats.misses,
        vfsBackend: vfsStats.backend,
        rendererBackend: this.rendererBackend,
        transportMode: this.transportMode,
        activeShader: this.activeShader,
        frameCount: msg.frameCount,
        rewindFramesBuffered: msg.rewindFramesBuffered,
        sramDirty: msg.sramDirty,
        guestRamBytes: msg.guestRamBytes,
        deviceMemoryGb: this.deviceMemoryGb,
      };

      this.callbacks.onFrameSync(msg.frameCount);
      this.callbacks.onTelemetry(this.lastTelemetry);
      return;
    }

    if (msg.type === 'save-state-reply') {
      const resolver = this.pendingRequests.get(msg.requestId);
      if (resolver !== undefined) {
        this.pendingRequests.delete(msg.requestId);
        resolver({ payload: msg.payload, frameCount: msg.frameCount });
      }
      return;
    }

    if (msg.type === 'sram-reply') {
      const resolver = this.pendingRequests.get(msg.requestId);
      if (resolver !== undefined) {
        this.pendingRequests.delete(msg.requestId);
        resolver(msg.payload);
      }
      return;
    }

    if (msg.type === 'error') {
      this.callbacks.onError({ code: msg.code, message: msg.message });
    }
  }
}
