import type {
  CheatCodeEntry,
  EngineError,
  FastForwardSpeed,
  ShaderId,
  SystemId,
} from '@alawiemux/types';
import type { VirtualFileSystem } from '@alawiemux/vfs';
import { extractEjs7zCore, fetchCachedCoreArchive } from './core-cache';
import { getLiveCoreSpec } from './core-registry';
import { CoreLoadError } from './errors';
import {
  BIT_TO_RETROPAD,
  N64_DPAD_TO_STICK,
  FrameTelemetryLoop,
  applyCanvasShaderStyle,
  bindEjsCoreFunctions,
  buildEjsRetroArchCfg,
  buildHostTelemetry,
  captureEjsScreenshot,
  createHostCanvas,
  formatCoreOptionsText,
  getSystemRamFromEmscriptenModule,
  isRetroArchLoadFailureLog,
  loadEjsFactoryScript,
  toUint8Array,
  validateAndPrepareDiscImage,
  writeFileRecursive,
  type EjsCoreFunctions,
  type EjsEmscriptenModule,
} from './ejs-runtime-bridge';
import type { LibretroHostCallbacks, LibretroLaunchParams } from './libretro-wasm-host';

const COMPUTER_KEYBOARD_SYSTEMS = new Set<SystemId>([
  'dos',
  'c64',
  'c128',
  'amiga',
  'msx',
  'zxspectrum',
]);

export class EjsWasmHost {
  private readonly vfs: VirtualFileSystem;
  private readonly callbacks: LibretroHostCallbacks;
  private readonly telemetryLoop = new FrameTelemetryLoop();
  private module: EjsEmscriptenModule | null = null;
  private fn: EjsCoreFunctions | null = null;
  private container: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private activeSystemId: SystemId | null = null;
  private activeShader: ShaderId = 'sharp-integer';
  private deviceMemoryGb: number | null = null;
  private running = false;
  private fastForward = false;
  private muted = false;
  private volume = 0.85;
  private lastInputMask = 0;
  private lastTouchActive = false;
  private lastAnalog = { lx: 0, ly: 0, rx: 0, ry: 0 };
  private keyboardEnabled = false;
  private blobUrls: string[] = [];

  constructor(vfs: VirtualFileSystem, callbacks: LibretroHostCallbacks) {
    this.vfs = vfs;
    this.callbacks = callbacks;
  }

  isActive(): boolean {
    return this.module !== null;
  }

  getCanvas(): HTMLCanvasElement | null {
    return this.canvas;
  }

  getHeapU8(): Uint8Array | null {
    return this.module?.HEAPU8 ?? null;
  }

  getSystemRam(): Uint8Array | null {
    return getSystemRamFromEmscriptenModule(this.module);
  }

  loadSram(bytes: Uint8Array, shouldRestart = true): boolean {
    if (this.fn === null || this.module === null || bytes.byteLength === 0) return false;
    try {
      const savePath = this.fn.getSaveFilePath();
      if (!savePath) return false;
      if (this.module.FS.analyzePath(savePath).exists) {
        this.module.FS.unlink(savePath);
      }
      writeFileRecursive(this.module.FS, savePath, bytes);
      this.fn.loadSaveFiles();
      if (shouldRestart) {
        this.fn.restart();
        this.telemetryLoop.frameCount = 0;
      }
      return true;
    } catch {
      return false;
    }
  }

  simulatePlayer2Input(keyIndex: number, pressed: boolean): void {
    this.simulatePortInput(2, keyIndex, pressed);
  }

  simulatePortInput(port: 1 | 2 | 3 | 4, keyIndex: number, pressed: boolean): void {
    if (this.fn === null) return;
    try {
      this.fn.simulateInput(port - 1, keyIndex, pressed ? 1 : 0);
    } catch {
      // Ignore if core does not accept input on this port
    }
  }

  async launch(params: LibretroLaunchParams): Promise<{ readonly coreName: string }> {
    this.destroy();

    const spec = getLiveCoreSpec(params.systemId);
    if (spec === null || spec.provider !== 'ejs-7z') {
      throw new CoreLoadError(
        `System "${params.systemId}" is not configured for extended 7z Wasm runtime.`,
        { code: 'CORE_UNAVAILABLE', systemId: params.systemId }
      );
    }
    if (spec.requiresThreads && typeof SharedArrayBuffer === 'undefined') {
      throw new CoreLoadError(
        `${spec.label} requires cross-origin isolation (COOP/COEP headers) for SharedArrayBuffer WebAssembly threads.`,
        { code: 'CORE_UNAVAILABLE', systemId: params.systemId, coreId: spec.coreName }
      );
    }

    this.container = params.container;
    this.activeSystemId = params.systemId;
    this.activeShader = params.shader;
    this.deviceMemoryGb = params.deviceMemoryGb;
    this.fastForward = false;
    this.muted = params.muted;
    this.volume = params.volume;
    this.lastInputMask = 0;
    this.telemetryLoop.reset();

    const canvas = createHostCanvas(params.container);
    this.canvas = canvas;

    try {
      const archiveBytes = await fetchCachedCoreArchive(spec);
      const extracted = await extractEjs7zCore(archiveBytes);
      const createRuntime = await loadEjsFactoryScript(extracted.jsBytes, spec.coreName);

      const wasmUrl = URL.createObjectURL(
        new Blob([extracted.wasmBytes as BlobPart], { type: 'application/wasm' })
      );
      this.blobUrls.push(wasmUrl);

      let threadUrl = '';
      if (extracted.threadWorkerBytes !== undefined) {
        threadUrl = URL.createObjectURL(
          new Blob([extracted.threadWorkerBytes as BlobPart], { type: 'application/javascript' })
        );
        this.blobUrls.push(threadUrl);
      }

      const romBytes = await toUint8Array(params.romPayload);
      const prepared = validateAndPrepareDiscImage(
        params.romFileName,
        romBytes,
        params.systemId,
        params.companionFiles ?? []
      );
      const coreOptions = formatCoreOptionsText(
        extracted.coreJson ?? null,
        params.systemId,
        params.biosFiles.length > 0
      );
      let runtimeModule: EjsEmscriptenModule | null = null;
      let loadFailedReason: string | null = null;
      const pendingCoreSettingPaths: string[] = [];
      const bootLogs: string[] = [];
      const checkLogForFailure = (text: unknown) => {
        const msg = String(text ?? '').trim();
        if (!msg) return;
        if (bootLogs.length >= 30) bootLogs.shift();
        bootLogs.push(msg);
        if (loadFailedReason === null && isRetroArchLoadFailureLog(msg)) {
          loadFailedReason = msg;
        }
      };

      const mod = await createRuntime({
        noInitialRun: true,
        arguments: [],
        preRun: [],
        postRun: [],
        canvas,
        parent: params.container,
        callbacks: {
          setupCoreSettingFile: (filePath: string) => {
            if (runtimeModule !== null) {
              writeFileRecursive(runtimeModule.FS, filePath, coreOptions.text);
            } else {
              pendingCoreSettingPaths.push(filePath);
            }
          },
        },
        print: checkLogForFailure,
        printErr: checkLogForFailure,
        locateFile: (fileName: string) => {
          if (fileName.endsWith('.wasm')) return wasmUrl;
          if (fileName.endsWith('.worker.js') && threadUrl.length > 0) return threadUrl;
          return fileName;
        },
        getSavExt: () => '.srm',
      });

      runtimeModule = mod;
      this.module = mod;
      // Compiled WASM & worker blobs are no longer needed once Emscripten initializes
      URL.revokeObjectURL(wasmUrl);
      if (threadUrl) URL.revokeObjectURL(threadUrl);
      this.blobUrls = this.blobUrls.filter((u) => u !== wasmUrl && u !== threadUrl);

      const fn = bindEjsCoreFunctions(mod);
      this.fn = fn;

      for (const settingPath of pendingCoreSettingPaths) {
        writeFileRecursive(mod.FS, settingPath, coreOptions.text);
      }

      const isMobileTouch =
        typeof navigator !== 'undefined' &&
        navigator.maxTouchPoints > 0 &&
        typeof window !== 'undefined' &&
        window.innerWidth < 1024;
      const allowRewind =
        params.enableRewind &&
        !isMobileTouch &&
        !(params.deviceMemoryGb !== null && params.deviceMemoryGb <= 4);
      const retroCfg = buildEjsRetroArchCfg(params.muted, allowRewind, params.systemId);
      writeFileRecursive(mod.FS, '/home/web_user/.config/retroarch/retroarch.cfg', retroCfg);
      writeFileRecursive(mod.FS, '/home/web_user/retroarch/userdata/retroarch.cfg', retroCfg);
      writeFileRecursive(mod.FS, '/retroarch.cfg', retroCfg);

      if (coreOptions.file && coreOptions.text.length > 0) {
        writeFileRecursive(
          mod.FS,
          `/home/web_user/retroarch/userdata/config/${coreOptions.file}`,
          coreOptions.text
        );
      }
      if (coreOptions.text.length > 0) {
        writeFileRecursive(
          mod.FS,
          '/home/web_user/retroarch/userdata/retroarch-core-options.cfg',
          coreOptions.text
        );
      }

      writeFileRecursive(mod.FS, '/roms/.keep', new Uint8Array(0));
      writeFileRecursive(mod.FS, '/system/.keep', new Uint8Array(0));
      writeFileRecursive(mod.FS, '/home/web_user/retroarch/system/.keep', new Uint8Array(0));
      writeFileRecursive(mod.FS, '/data/saves/.keep', new Uint8Array(0));

      for (const bios of params.biosFiles) {
        writeFileRecursive(mod.FS, `/${bios.fileName}`, bios.bytes);
        writeFileRecursive(mod.FS, `/system/${bios.fileName}`, bios.bytes);
        writeFileRecursive(mod.FS, `/home/web_user/retroarch/system/${bios.fileName}`, bios.bytes);
      }

      for (const entry of prepared.files) {
        writeFileRecursive(mod.FS, entry.path, entry.data);
      }

      mod.callMain([prepared.entryPath]);
      if (loadFailedReason !== null) {
        if (bootLogs.length > 0) {
          console.warn('[alawiEMU EjsWasmHost]', bootLogs.join('\n'));
        }
        throw new CoreLoadError(
          `The ${spec.label} core could not open "${params.romFileName}" (${loadFailedReason}). Verify the ROM matches this console system or use a valid disc/cartridge image.`,
          { code: 'WORKER_FAULT', systemId: params.systemId, coreId: spec.coreName }
        );
      }

      const isComputer = COMPUTER_KEYBOARD_SYSTEMS.has(params.systemId);
      this.keyboardEnabled = isComputer;
      fn.setKeyboardEnabled(isComputer ? 1 : 0);

      if (params.initialSram !== null && params.initialSram.byteLength > 0) {
        const savePath = fn.getSaveFilePath();
        if (savePath) {
          writeFileRecursive(mod.FS, savePath, params.initialSram);
          fn.loadSaveFiles();
        }
      }

      mod.resumeMainLoop();
      this.running = true;
      this.applyAudioGain(params.muted ? 0 : params.volume);
      applyCanvasShaderStyle(this.canvas, this.activeShader);
      this.startTelemetryLoop();
      return { coreName: spec.coreName };
    } catch (err) {
      this.destroy();
      const message = err instanceof Error ? err.message : String(err);
      throw new CoreLoadError(`Failed to launch ${spec.label}: ${message}`, {
        code: err instanceof CoreLoadError ? err.code : 'WORKER_FAULT',
        systemId: params.systemId,
        coreId: spec.coreName,
      });
    }
  }

  start(): void {
    if (this.fn === null || this.running) return;
    this.fn.toggleMainLoop(1);
    this.running = true;
    this.startTelemetryLoop();
  }

  pause(): void {
    if (this.fn === null || !this.running) return;
    this.fn.toggleMainLoop(0);
    this.running = false;
    this.telemetryLoop.stop();
  }

  stepFrame(): void {
    if (this.fn === null) return;
    const fn = this.fn;
    fn.toggleMainLoop(1);
    this.running = false;
    this.telemetryLoop.stop();
    window.setTimeout(() => {
      if (this.fn === fn && !this.running) {
        fn.toggleMainLoop(0);
        this.telemetryLoop.frameCount += 1;
        this.emitTelemetrySnapshot();
      }
    }, 18);
  }

  setKeyboardPassthrough(enabled: boolean): void {
    this.keyboardEnabled = enabled;
    this.fn?.setKeyboardEnabled(enabled ? 1 : 0);
  }

  isKeyboardPassthroughEnabled(): boolean {
    return this.keyboardEnabled;
  }

  setAnalogAxes(lx: number, ly: number, rx: number, ry: number): void {
    if (this.fn === null) return;
    const toInt16 = (v: number) => Math.max(-0x7fff, Math.min(0x7fff, Math.round(v * 0x7fff)));
    const qlx = Math.round(lx * 100) / 100;
    const qly = Math.round(ly * 100) / 100;
    const qrx = Math.round(rx * 100) / 100;
    const qry = Math.round(ry * 100) / 100;
    if (
      qlx === this.lastAnalog.lx &&
      qly === this.lastAnalog.ly &&
      qrx === this.lastAnalog.rx &&
      qry === this.lastAnalog.ry
    ) {
      return;
    }
    this.lastAnalog = { lx: qlx, ly: qly, rx: qrx, ry: qry };
    // RetroPad / EmulatorJS analog indices: 16=+LX, 17=-LX, 18=+LY, 19=-LY, 20=+RX, 21=-RX, 22=+RY, 23=-RY
    this.fn.simulateInput(0, 16, qlx > 0 ? toInt16(qlx) : 0);
    this.fn.simulateInput(0, 17, qlx < 0 ? toInt16(-qlx) : 0);
    this.fn.simulateInput(0, 18, qly > 0 ? toInt16(qly) : 0);
    this.fn.simulateInput(0, 19, qly < 0 ? toInt16(-qly) : 0);
    this.fn.simulateInput(0, 20, qrx > 0 ? toInt16(qrx) : 0);
    this.fn.simulateInput(0, 21, qrx < 0 ? toInt16(-qrx) : 0);
    this.fn.simulateInput(0, 22, qry > 0 ? toInt16(qry) : 0);
    this.fn.simulateInput(0, 23, qry < 0 ? toInt16(-qry) : 0);
  }

  syncTouchInput(active: boolean, normX: number, normY: number): void {
    const canvas = this.canvas;
    if (!canvas) return;
    if (!active && !this.lastTouchActive) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = rect.left + Math.max(0, Math.min(1, normX)) * rect.width;
    const clientY = rect.top + Math.max(0, Math.min(1, normY)) * rect.height;
    const eventType = !active
      ? 'mouseup'
      : this.lastTouchActive
        ? 'mousemove'
        : 'mousedown';
    try {
      canvas.dispatchEvent(
        new MouseEvent(eventType, {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          button: 0,
          buttons: active ? 1 : 0,
        })
      );
    } catch {
      // Ignore synthetic event rejection
    }
    this.lastTouchActive = active;
  }

  resize(width: number, height: number): void {
    if (!this.canvas || width <= 0 || height <= 0) return;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    if (this.canvas.style.maxWidth !== '100%') {
      this.canvas.style.maxWidth = '100%';
      this.canvas.style.maxHeight = '100%';
    }
  }

  reset(): void {
    if (this.fn === null) return;
    this.fn.restart();
    this.telemetryLoop.frameCount = 0;
  }

  rewindStep(): void {
    if (this.fn === null) return;
    this.fn.toggleRewind(1);
    window.setTimeout(() => {
      this.fn?.toggleRewind(0);
    }, 140);
  }

  setFastForward(enabled: boolean): void {
    this.setFastForwardSpeed(enabled ? 3 : 1);
  }

  setFastForwardSpeed(speed: FastForwardSpeed): void {
    const enabled = speed > 1;
    this.fastForward = enabled;
    if (this.fn !== null) {
      this.fn.setFastForwardRatio(speed);
      this.fn.toggleFastForward(enabled ? 1 : 0);
    }
  }

  syncInputMask(mask: number): void {
    if (this.fn === null) return;
    const diff = mask ^ this.lastInputMask;
    if (diff === 0) return;

    for (const [bit, retroId] of BIT_TO_RETROPAD) {
      if ((diff & bit) !== 0) {
        this.fn.simulateInput(0, retroId, (mask & bit) !== 0 ? 1 : 0);
      }
    }

    if (this.activeSystemId === 'n64') {
      for (const [bit, stickAxisId] of N64_DPAD_TO_STICK) {
        if ((diff & bit) !== 0) {
          this.fn.simulateInput(0, stickAxisId, (mask & bit) !== 0 ? 0x7fff : 0);
        }
      }
    }

    this.lastInputMask = mask;
  }

  applyCheats(cheats: readonly CheatCodeEntry[]): boolean {
    if (this.fn === null) return false;
    try {
      this.fn.resetCheat();
      cheats.forEach((cheat, idx) => {
        const cleanCode = cheat.code.trim();
        if (cleanCode.length > 0) {
          this.fn?.setCheat(idx, cheat.enabled ? 1 : 0, cleanCode);
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  async captureSaveState(): Promise<{ readonly payload: Uint8Array; readonly frameCount: number }> {
    if (this.fn === null || this.module === null) {
      return { payload: new Uint8Array(0), frameCount: this.telemetryLoop.frameCount };
    }
    const parts = this.fn.saveStateInfo().split('|');
    if (parts[2] !== '1') {
      throw new Error(parts[0] || 'Core does not support save states.');
    }
    const size = Number.parseInt(parts[0] ?? '0', 10);
    const start = Number.parseInt(parts[1] ?? '0', 10);
    const slice = this.module.HEAPU8.subarray(start, start + size);
    return { payload: new Uint8Array(slice), frameCount: this.telemetryLoop.frameCount };
  }

  async loadSaveState(payload: Uint8Array): Promise<void> {
    if (this.fn === null || this.module === null || payload.byteLength === 0) return;
    if (this.module.FS.analyzePath('/game.state').exists) {
      this.module.FS.unlink('/game.state');
    }
    this.module.FS.writeFile('/game.state', payload);
    this.fn.loadState('game.state', 0);
  }

  async readSram(): Promise<Uint8Array> {
    if (this.fn === null || this.module === null) return new Uint8Array(0);
    try {
      this.fn.saveSaveFiles();
      const savePath = this.fn.getSaveFilePath();
      if (!savePath || !this.module.FS.analyzePath(savePath).exists) {
        return new Uint8Array(0);
      }
      return new Uint8Array(this.module.FS.readFile(savePath));
    } catch {
      return new Uint8Array(0);
    }
  }

  async captureScreenshot(): Promise<Blob | null> {
    if (this.module === null || this.fn === null) return null;
    return captureEjsScreenshot(this.module, this.fn, this.canvas);
  }

  setShader(shader: ShaderId): void {
    this.activeShader = shader;
    applyCanvasShaderStyle(this.canvas, this.activeShader);
    this.emitTelemetrySnapshot();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyAudioGain(muted ? 0 : this.volume);
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.applyAudioGain(this.muted ? 0 : this.volume);
  }

  private applyAudioGain(gainValue: number): void {
    const alCtx = this.module?.AL?.currentCtx;
    if (alCtx === undefined) return;
    if (alCtx.gain !== undefined && alCtx.audioCtx?.state !== 'closed') {
      try {
        alCtx.gain.gain.value = Math.max(0, Math.min(1, gainValue));
      } catch (err) {
        console.warn('Unable to update OpenAL audio gain:', err);
      }
    }
    if (gainValue > 0 && alCtx.audioCtx?.state === 'suspended') {
      void alCtx.audioCtx.resume().catch(() => undefined);
    }
  }

  destroy(): void {
    this.telemetryLoop.stop();
    this.running = false;
    this.fastForward = false;
    this.lastInputMask = 0;
    if (this.fn !== null) {
      try {
        this.fn.toggleMainLoop(0);
      } catch (err) {
        console.warn('EJS toggleMainLoop teardown error:', err);
      }
      this.fn = null;
    }
    if (this.module !== null) {
      try {
        this.module.pauseMainLoop();
      } catch (err) {
        console.warn('EJS pauseMainLoop teardown error:', err);
      }
      const audioCtx = this.module.AL?.currentCtx?.audioCtx;
      if (audioCtx !== undefined && audioCtx.state !== 'closed') {
        void audioCtx.close().catch(() => undefined);
      }
      this.module = null;
    }
    for (const url of this.blobUrls) URL.revokeObjectURL(url);
    this.blobUrls = [];
    this.container?.replaceChildren();
    this.canvas = null;
    this.activeSystemId = null;
  }

  private startTelemetryLoop(): void {
    this.telemetryLoop.start(
      () => this.running && this.module !== null,
      () => this.emitTelemetrySnapshot()
    );
  }

  private emitTelemetrySnapshot(): void {
    let reportedFrames = this.telemetryLoop.frameCount;
    if (this.fn !== null) {
      const coreFrames = this.fn.getFrameCount();
      if (Number.isFinite(coreFrames) && coreFrames > 0) reportedFrames = coreFrames;
    }
    const telemetry = buildHostTelemetry({
      vfs: this.vfs,
      fps: this.telemetryLoop.currentFps,
      frameTimeMs: this.telemetryLoop.smoothedFrameMs,
      fastForward: this.fastForward,
      activeShader: this.activeShader,
      frameCount: reportedFrames,
      guestRamBytes: 8 * 1024 * 1024,
      deviceMemoryGb: this.deviceMemoryGb,
      transportMode:
        typeof SharedArrayBuffer !== 'undefined' ? 'shared-array-buffer' : 'transferable',
    });
    this.callbacks.onFrameSync(reportedFrames);
    this.callbacks.onTelemetry(telemetry);
  }
}

export type { EngineError };
