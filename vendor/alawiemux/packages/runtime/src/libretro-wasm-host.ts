import type {
  CheatCodeEntry,
  EngineError,
  FastForwardSpeed,
  RuntimeTelemetry,
  ShaderId,
  SystemId,
} from '@alawiemux/types';
import { INPUT_BIT } from '@alawiemux/types';
import type { VirtualFileSystem } from '@alawiemux/vfs';
import { Nostalgist } from 'nostalgist';
import { extractRetroArchZipCore, fetchCachedCoreArchive } from './core-cache';
import { getLiveCoreSpec } from './core-registry';
import { CoreLoadError } from './errors';
import {
  FrameTelemetryLoop,
  applyCanvasShaderStyle,
  buildHostTelemetry,
  createHostCanvas,
  detectHostAudioSampleRate,
  getSystemRamFromEmscriptenModule,
  isRetroArchLoadFailureLog,
  shouldEnableRewindForSystem,
  toUint8Array,
  validateAndPrepareDiscImage,
} from './ejs-runtime-bridge';

export interface LibretroLaunchParams {
  readonly container: HTMLElement;
  readonly systemId: SystemId;
  readonly romFileName: string;
  readonly romPayload: Blob | Uint8Array;
  readonly companionFiles?: ReadonlyArray<{
    readonly fileName: string;
    readonly bytes: Uint8Array;
  }>;
  readonly biosFiles: ReadonlyArray<{ readonly fileName: string; readonly bytes: Uint8Array }>;
  readonly initialSram: Uint8Array | null;
  readonly shader: ShaderId;
  readonly muted: boolean;
  readonly volume: number;
  readonly deviceMemoryGb: number | null;
  readonly enableRewind: boolean;
  readonly maxDpr: number;
}

export interface LibretroHostCallbacks {
  onTelemetry(telemetry: RuntimeTelemetry): void;
  onFrameSync(frameCount: number): void;
  onError(error: EngineError): void;
}

const BIT_TO_RETRO_BUTTON: ReadonlyArray<readonly [number, string]> = [
  [INPUT_BIT.UP, 'up'],
  [INPUT_BIT.DOWN, 'down'],
  [INPUT_BIT.LEFT, 'left'],
  [INPUT_BIT.RIGHT, 'right'],
  [INPUT_BIT.A, 'a'],
  [INPUT_BIT.B, 'b'],
  [INPUT_BIT.X, 'x'],
  [INPUT_BIT.Y, 'y'],
  [INPUT_BIT.L, 'l'],
  [INPUT_BIT.R, 'r'],
  [INPUT_BIT.L2, 'l2'],
  [INPUT_BIT.R2, 'r2'],
  [INPUT_BIT.L3, 'l3'],
  [INPUT_BIT.R3, 'r3'],
  [INPUT_BIT.START, 'start'],
  [INPUT_BIT.SELECT, 'select'],
];

function toBlob(payload: Blob | Uint8Array, mime = 'application/octet-stream'): Blob {
  if (payload instanceof Blob) {
    return payload;
  }
  const copy = new Uint8Array(payload.byteLength);
  copy.set(payload);
  return new Blob([copy], { type: mime });
}

const KEY_INDEX_TO_RETRO_BUTTON: Readonly<Record<number, string>> = {
  0: 'b',
  1: 'y',
  2: 'select',
  3: 'start',
  4: 'up',
  5: 'down',
  6: 'left',
  7: 'right',
  8: 'a',
  9: 'x',
  10: 'l',
  11: 'r',
  12: 'l2',
  13: 'r2',
  14: 'l3',
  15: 'r3',
};

export class LibretroWasmHost {
  private readonly vfs: VirtualFileSystem;
  private readonly callbacks: LibretroHostCallbacks;
  private readonly telemetryLoop = new FrameTelemetryLoop();
  private instance: Nostalgist | null = null;
  private container: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private activeShader: ShaderId = 'sharp-integer';
  private deviceMemoryGb: number | null = null;
  private muted = false;
  private volume = 0.85;
  private fastForward = false;
  private fastForwardSpeed: FastForwardSpeed = 1;
  private running = false;
  private lastInputMask = 0;

  constructor(vfs: VirtualFileSystem, callbacks: LibretroHostCallbacks) {
    this.vfs = vfs;
    this.callbacks = callbacks;
  }

  isActive(): boolean {
    return this.instance !== null;
  }

  getCanvas(): HTMLCanvasElement | null {
    return this.canvas;
  }

  getHeapU8(): Uint8Array | null {
    if (this.instance === null) return null;
    try {
      const em = this.instance.getEmscripten() as { HEAPU8?: Uint8Array } | undefined;
      return em?.HEAPU8 ?? null;
    } catch {
      return null;
    }
  }

  getSystemRam(): Uint8Array | null {
    if (this.instance === null) return null;
    try {
      return getSystemRamFromEmscriptenModule(this.instance.getEmscripten());
    } catch {
      return null;
    }
  }

  simulatePlayer2Input(keyIndex: number, pressed: boolean): void {
    this.simulatePortInput(2, keyIndex, pressed);
  }

  simulatePortInput(port: 1 | 2 | 3 | 4, keyIndex: number, pressed: boolean): void {
    if (this.instance === null) return;
    const retroName = KEY_INDEX_TO_RETRO_BUTTON[keyIndex];
    if (!retroName) return;
    try {
      if (pressed) {
        this.instance.pressDown({ button: retroName, player: port });
      } else {
        this.instance.pressUp({ button: retroName, player: port });
      }
    } catch {
      // Ignore if core does not accept input on this port
    }
  }

  async launch(params: LibretroLaunchParams): Promise<{ readonly coreName: string }> {
    this.destroy();

    const coreSpec = getLiveCoreSpec(params.systemId);
    if (coreSpec === null || coreSpec.provider !== 'retroarch-zip') {
      throw new CoreLoadError(`No RetroArch ZIP core registered for system "${params.systemId}"`, {
        code: 'CORE_UNAVAILABLE',
        systemId: params.systemId,
      });
    }

    this.container = params.container;
    this.activeShader = params.shader;
    this.deviceMemoryGb = params.deviceMemoryGb;
    this.muted = params.muted;
    this.volume = params.volume;
    this.fastForward = false;
    this.fastForwardSpeed = 1;
    this.lastInputMask = 0;
    this.telemetryLoop.reset();

    const canvas = createHostCanvas(params.container);
    this.canvas = canvas;

    const romBytes = await toUint8Array(params.romPayload);
    const prepared = validateAndPrepareDiscImage(
      params.romFileName,
      romBytes,
      params.systemId,
      params.companionFiles ?? []
    );

    const archiveBytes = await fetchCachedCoreArchive(coreSpec);
    const extracted = await extractRetroArchZipCore(archiveBytes);
    const biosInputs = params.biosFiles.map((entry) => ({
      fileName: entry.fileName,
      fileContent: toBlob(entry.bytes),
    }));
    const romInputs = prepared.files.map((entry) => ({
      fileName: entry.path.split('/').pop() || 'game.rom',
      fileContent:
        typeof entry.data === 'string'
          ? new Blob([entry.data], { type: 'text/plain' })
          : toBlob(entry.data),
    }));

    let loadFailedReason: string | null = null;
    const bootLogs: string[] = [];
    const checkLog = (text: unknown) => {
      const msg = String(text ?? '').trim();
      if (!msg) return;
      if (bootLogs.length >= 30) bootLogs.shift();
      bootLogs.push(msg);
      if (loadFailedReason === null && isRetroArchLoadFailureLog(msg)) {
        loadFailedReason = msg;
      }
    };

    const launchOptions: Parameters<typeof Nostalgist.launch>[0] = {
      element: canvas,
      core: {
        name: coreSpec.coreName,
        js: toBlob(extracted.jsBytes, 'application/javascript'),
        wasm: toBlob(extracted.wasmBytes, 'application/wasm'),
      },
      rom: romInputs,
      size: 'auto',
      style: {
        position: 'static',
        width: '100%',
        height: '100%',
        display: 'block',
        backgroundColor: '#0A0D0C',
      },
      onLog: checkLog,
      emscriptenModule: {
        print: checkLog,
        printErr: checkLog,
      } as NonNullable<Parameters<typeof Nostalgist.launch>[0]['emscriptenModule']>,
      retroarchConfig: {
        video_smooth: false,
        video_font_enable: false,
        video_shader_enable: false,
        menu_enable_widgets: false,
        menu_show_load_core: false,
        menu_show_load_content: false,
        menu_show_online_updater: false,
        rgui_show_start_screen: false,
        menu_show_start_screen: false,
        load_dummy_on_core_shutdown: false,
        pause_nonactive: false,
        input_menu_toggle: 'nul',
        input_menu_toggle_btn: 'nul',
        input_menu_toggle_gamepad_combo: 0,
        input_enable_hotkey: 'nul',
        input_exit_emulator: 'nul',
        notification_show_autoconfig: false,
        notification_show_config_override_load: false,
        notification_show_remap_load: false,
        notification_show_cheats_applied: false,
        notification_show_when_menu_is_alive: false,
        config_save_on_exit: false,
        quit_on_close_content: true,
        savestate_thumbnail_enable: false,
        rewind_enable:
          shouldEnableRewindForSystem(params.enableRewind, params.systemId) &&
          !(
            typeof navigator !== 'undefined' &&
            navigator.maxTouchPoints > 0 &&
            typeof window !== 'undefined' &&
            window.innerWidth < 1024
          ),
        rewind_granularity: 12,
        fastforward_ratio: 3,
        audio_mute_enable: params.muted,
        audio_out_rate: detectHostAudioSampleRate(),
        audio_latency: 128,
        audio_sync: true,
        audio_rate_control: true,
        audio_rate_control_delta: 0.008,
        audio_max_timing_skew: 0.08,
        audio_resampler: 'cc',
        audio_resampler_quality: 1,
        input_player1_up: 'up',
        input_player1_down: 'down',
        input_player1_left: 'left',
        input_player1_right: 'right',
        input_player1_a: 'z',
        input_player1_b: 'x',
        input_player1_x: 'a',
        input_player1_y: 's',
        input_player1_l: 'q',
        input_player1_r: 'w',
        input_player1_start: 'enter',
        input_player1_select: 'rshift',
      } as NonNullable<Parameters<typeof Nostalgist.launch>[0]['retroarchConfig']>,
      ...(biosInputs.length > 0 ? { bios: biosInputs } : {}),
      ...(params.initialSram !== null && params.initialSram.byteLength > 0
        ? { sram: toBlob(params.initialSram) }
        : {}),
    };

    try {
      this.instance = await Nostalgist.launch(launchOptions);
      if (loadFailedReason !== null) {
        if (bootLogs.length > 0) {
          console.warn('[alawiEMU LibretroWasmHost]', bootLogs.join('\n'));
        }
        throw new Error(loadFailedReason);
      }
      this.running = true;
      this.applyAudioGain(params.muted ? 0 : params.volume);
      applyCanvasShaderStyle(this.canvas, this.activeShader);
      this.startTelemetryLoop();
      return { coreName: coreSpec.coreName };
    } catch (err) {
      this.destroy();
      const message = err instanceof Error ? err.message : String(err);
      throw new CoreLoadError(
        `Failed to start Libretro Wasm core (${coreSpec.coreName}): ${message}`,
        { code: 'WORKER_FAULT', systemId: params.systemId, coreId: coreSpec.coreName }
      );
    }
  }

  start(): void {
    if (this.instance === null || this.running) return;
    this.instance.resume();
    this.running = true;
    this.startTelemetryLoop();
  }

  pause(): void {
    if (this.instance === null || !this.running) return;
    this.instance.pause();
    this.running = false;
    this.telemetryLoop.stop();
  }

  stepFrame(): void {
    if (this.instance === null) return;
    this.instance.sendCommand('FRAMEADVANCE');
    this.running = false;
    this.telemetryLoop.stop();
    this.telemetryLoop.frameCount += 1;
    this.emitTelemetrySnapshot();
  }

  rewindStep(): void {
    if (this.instance === null) return;
    this.instance.sendCommand('REWIND');
  }

  setFastForward(enabled: boolean): void {
    this.setFastForwardSpeed(enabled ? 3 : 1);
  }

  setFastForwardSpeed(speed: FastForwardSpeed): void {
    const enabled = speed > 1;
    const prevEnabled = this.fastForward;
    this.fastForwardSpeed = speed;
    this.fastForward = enabled;
    if (this.instance !== null && prevEnabled !== enabled) {
      this.instance.sendCommand('FAST_FORWARD');
    }
  }

  toggleDiscTray(): void {
    this.instance?.sendCommand('DISK_EJECT_TOGGLE');
  }

  nextDisc(): void {
    this.instance?.sendCommand('DISK_NEXT');
  }

  prevDisc(): void {
    this.instance?.sendCommand('DISK_PREV');
  }

  reset(): void {
    if (this.instance === null) return;
    this.instance.restart();
    this.telemetryLoop.frameCount = 0;
  }

  syncInputMask(mask: number): void {
    if (this.instance === null) return;
    const diff = mask ^ this.lastInputMask;
    if (diff === 0) return;

    for (const [bit, retroName] of BIT_TO_RETRO_BUTTON) {
      if ((diff & bit) !== 0) {
        if ((mask & bit) !== 0) {
          this.instance.pressDown(retroName);
        } else {
          this.instance.pressUp(retroName);
        }
      }
    }
    this.lastInputMask = mask;
  }

  applyCheats(cheats: readonly CheatCodeEntry[]): boolean {
    if (this.instance === null) return false;
    try {
      const inputs = cheats
        .filter((c) => c.code.trim().length > 0)
        .map((c) => ({
          code: c.code.trim(),
          description: c.description,
          enabled: c.enabled,
        }));
      return this.instance.setCheats(inputs);
    } catch {
      return false;
    }
  }

  async captureSaveState(): Promise<{ readonly payload: Uint8Array; readonly frameCount: number }> {
    if (this.instance === null) {
      return { payload: new Uint8Array(0), frameCount: this.telemetryLoop.frameCount };
    }
    const { state } = await this.instance.saveState();
    const bytes = new Uint8Array(await state.arrayBuffer());
    return { payload: bytes, frameCount: this.telemetryLoop.frameCount };
  }

  async loadSaveState(payload: Uint8Array): Promise<void> {
    if (this.instance === null || payload.byteLength === 0) return;
    await this.instance.loadState(toBlob(payload));
  }

  async readSram(): Promise<Uint8Array> {
    if (this.instance === null) {
      return new Uint8Array(0);
    }
    try {
      const blob = await this.instance.saveSRAM();
      return new Uint8Array(await blob.arrayBuffer());
    } catch {
      return new Uint8Array(0);
    }
  }

  async captureScreenshot(): Promise<Blob | null> {
    if (this.instance !== null) {
      try {
        return await this.instance.screenshot();
      } catch {
        // Fallback to direct canvas export.
      }
    }
    if (this.canvas === null) return null;
    return new Promise<Blob | null>((resolve) => {
      this.canvas?.toBlob((blob) => resolve(blob), 'image/png');
    });
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    if (this.instance !== null) {
      this.instance.sendCommand('MUTE');
    }
    this.applyAudioGain(muted ? 0 : this.volume);
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.applyAudioGain(this.muted ? 0 : this.volume);
  }

  private applyAudioGain(gainValue: number): void {
    if (this.instance === null) return;
    try {
      const em = this.instance.getEmscripten() as {
        AL?: { currentCtx?: { audioCtx?: AudioContext; gain?: GainNode } };
      } | undefined;
      const alCtx = em?.AL?.currentCtx;
      if (alCtx?.gain && alCtx.audioCtx?.state !== 'closed') {
        alCtx.gain.gain.value = Math.max(0, Math.min(1, gainValue));
      }
      if (gainValue > 0 && alCtx?.audioCtx?.state === 'suspended') {
        void alCtx.audioCtx.resume().catch(() => undefined);
      }
    } catch {
      // Ignore if core does not expose OpenAL gain node
    }
  }

  setShader(shader: ShaderId): void {
    this.activeShader = shader;
    applyCanvasShaderStyle(this.canvas, this.activeShader);
    this.emitTelemetrySnapshot();
  }

  resize(width: number, height: number): void {
    if (this.instance !== null && width > 0 && height > 0) {
      this.instance.resize({ width, height });
    }
  }

  destroy(): void {
    this.telemetryLoop.stop();
    this.running = false;
    this.fastForward = false;
    this.lastInputMask = 0;
    if (this.instance !== null) {
      try {
        this.instance.exit({ removeCanvas: true });
      } catch (err) {
        console.warn('Libretro teardown error:', err);
      }
      this.instance = null;
    }
    if (this.container !== null) {
      this.container.replaceChildren();
    }
    this.canvas = null;
  }

  private startTelemetryLoop(): void {
    this.telemetryLoop.start(
      () => this.running && this.instance !== null,
      () => this.emitTelemetrySnapshot()
    );
  }

  private emitTelemetrySnapshot(): void {
    const telemetry = buildHostTelemetry({
      vfs: this.vfs,
      fps: this.telemetryLoop.currentFps,
      frameTimeMs: this.telemetryLoop.smoothedFrameMs,
      fastForward: this.fastForward,
      activeShader: this.activeShader,
      frameCount: this.telemetryLoop.frameCount,
      guestRamBytes: 65_536,
      deviceMemoryGb: this.deviceMemoryGb,
      transportMode: 'transferable',
    });
    this.callbacks.onFrameSync(this.telemetryLoop.frameCount);
    this.callbacks.onTelemetry(telemetry);
  }
}
