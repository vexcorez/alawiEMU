import { INPUT_BIT, type RuntimeTelemetry, type ShaderId, type SystemId } from '@alawiemux/types';
import type { VirtualFileSystem } from '@alawiemux/vfs';

export interface EjsEmscriptenModule {
  HEAPU8: Uint8Array;
  AL?: {
    currentCtx?: {
      audioCtx?: AudioContext;
      gain?: GainNode;
    };
  };
  FS: {
    mkdir(path: string): void;
    writeFile(path: string, data: Uint8Array | string): void;
    readFile(path: string): Uint8Array;
    unlink(path: string): void;
    stat(path: string): unknown;
    analyzePath(path: string): { readonly exists: boolean };
  };
  callMain(args: string[]): void;
  resumeMainLoop(): void;
  pauseMainLoop(): void;
  abort?: () => void;
  _retro_get_memory_data?: (id: number) => number;
  _retro_get_memory_size?: (id: number) => number;
  cwrap(
    name: string,
    returnType: string | null,
    argTypes: string[]
  ): (...args: unknown[]) => unknown;
}

const HEAVY_REWIND_DISABLED_SYSTEMS = new Set<SystemId>([
  'n64',
  'nds',
  'ps1',
  'psp',
  'saturn',
  '3do',
  'jaguar',
  'amiga',
  'dos',
]);

export function shouldEnableRewindForSystem(enableRewind: boolean, systemId?: SystemId): boolean {
  if (!enableRewind) return false;
  if (systemId !== undefined && HEAVY_REWIND_DISABLED_SYSTEMS.has(systemId)) return false;
  return true;
}

export function getSystemRamFromEmscriptenModule(em: unknown): Uint8Array | null {
  if (em === null || typeof em !== 'object') return null;
  const mod = em as {
    HEAPU8?: Uint8Array;
    _retro_get_memory_data?: (id: number) => number;
    _retro_get_memory_size?: (id: number) => number;
    cwrap?: (name: string, ret: string, args: string[]) => (id: number) => number;
  };
  const heap = mod.HEAPU8;
  if (!(heap instanceof Uint8Array)) return null;
  try {
    const getData =
      typeof mod._retro_get_memory_data === 'function'
        ? mod._retro_get_memory_data
        : typeof mod.cwrap === 'function'
          ? mod.cwrap('retro_get_memory_data', 'number', ['number'])
          : null;
    const getSize =
      typeof mod._retro_get_memory_size === 'function'
        ? mod._retro_get_memory_size
        : typeof mod.cwrap === 'function'
          ? mod.cwrap('retro_get_memory_size', 'number', ['number'])
          : null;
    if (getData === null || getSize === null) return null;
    const ptr = Number(getData(2));
    const size = Number(getSize(2));
    if (!Number.isFinite(ptr) || !Number.isFinite(size) || ptr <= 0 || size <= 0) {
      return null;
    }
    if (ptr + size > heap.byteLength) return null;
    return heap.subarray(ptr, ptr + size);
  } catch {
    return null;
  }
}

export type EjsRuntimeFactory = (config: Record<string, unknown>) => Promise<EjsEmscriptenModule>;

export interface EjsRuntimeWindow extends Window {
  EJS_Runtime?: EjsRuntimeFactory | undefined;
}

export interface EjsCoreFunctions {
  readonly restart: () => void;
  readonly saveStateInfo: () => string;
  readonly loadState: (file: string, slot: number) => number;
  readonly screenshot: () => void;
  readonly simulateInput: (player: number, index: number, value: number) => void;
  readonly toggleMainLoop: (playing: number) => void;
  readonly setVariable: (option: string, value: string) => void;
  readonly setCheat: (index: number, enabled: number, code: string) => void;
  readonly resetCheat: () => void;
  readonly getSaveFilePath: () => string;
  readonly saveSaveFiles: () => void;
  readonly loadSaveFiles: () => void;
  readonly toggleFastForward: (active: number) => void;
  readonly setFastForwardRatio: (ratio: number) => void;
  readonly toggleRewind: (active: number) => void;
  readonly getFrameCount: () => number;
  readonly setKeyboardEnabled: (enabled: number) => void;
}

export const BIT_TO_RETROPAD: ReadonlyArray<readonly [number, number]> = [
  [INPUT_BIT.B, 0],
  [INPUT_BIT.Y, 1],
  [INPUT_BIT.SELECT, 2],
  [INPUT_BIT.START, 3],
  [INPUT_BIT.UP, 4],
  [INPUT_BIT.DOWN, 5],
  [INPUT_BIT.LEFT, 6],
  [INPUT_BIT.RIGHT, 7],
  [INPUT_BIT.A, 8],
  [INPUT_BIT.X, 9],
  [INPUT_BIT.L, 10],
  [INPUT_BIT.R, 11],
  [INPUT_BIT.L2, 12],
  [INPUT_BIT.R2, 13],
  [INPUT_BIT.L3, 14],
  [INPUT_BIT.R3, 15],
];

export const N64_DPAD_TO_STICK: ReadonlyArray<readonly [number, number]> = [
  [INPUT_BIT.RIGHT, 16],
  [INPUT_BIT.LEFT, 17],
  [INPUT_BIT.DOWN, 18],
  [INPUT_BIT.UP, 19],
];

let cachedAudioSampleRate: number | null = null;

export function detectHostAudioSampleRate(): number {
  if (cachedAudioSampleRate !== null) return cachedAudioSampleRate;
  if (typeof window === 'undefined') return 48_000;
  try {
    const AudioCtx =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx !== undefined) {
      const probe = new AudioCtx();
      const rate = probe.sampleRate;
      void probe.close().catch(() => undefined);
      if (Number.isFinite(rate) && rate >= 22_050 && rate <= 96_000) {
        cachedAudioSampleRate = Math.round(rate);
        return cachedAudioSampleRate;
      }
    }
  } catch {
    // Fallback to standard 48kHz if AudioContext is blocked.
  }
  cachedAudioSampleRate = 48_000;
  return cachedAudioSampleRate;
}

export function sanitizeFsName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? name;
  const dotIdx = base.lastIndexOf('.');
  const rawStem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const rawExt = dotIdx > 0 ? base.slice(dotIdx) : '';
  const cleanStem =
    rawStem.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '') ||
    'game';
  const cleanExt = rawExt.replace(/[^a-zA-Z0-9.]/g, '').toLowerCase();
  return `${cleanStem}${cleanExt}`;
}

const VALID_SYSTEM_EXTENSIONS: Readonly<Partial<Record<SystemId, ReadonlySet<string>>>> = {
  nes: new Set(['.nes', '.unf', '.fds']),
  snes: new Set(['.sfc', '.smc', '.fig', '.swc']),
  gba: new Set(['.gba']),
  gb: new Set(['.gb']),
  gbc: new Set(['.gbc']),
  nds: new Set(['.nds', '.dsi']),
  n64: new Set(['.z64', '.n64', '.v64']),
  genesis: new Set(['.md', '.gen', '.smd', '.bin']),
  sms: new Set(['.sms', '.sg']),
  gg: new Set(['.gg']),
  sega32x: new Set(['.32x', '.bin']),
  segacd: new Set(['.cue', '.chd', '.iso', '.bin', '.m3u']),
  ps1: new Set(['.cue', '.chd', '.pbp', '.iso', '.img', '.bin', '.m3u']),
  psp: new Set(['.iso', '.cso', '.pbp']),
  vb: new Set(['.vb', '.vboy']),
  saturn: new Set(['.cue', '.chd', '.iso', '.bin', '.mdf', '.m3u']),
  pce: new Set(['.pce', '.sgx', '.cue', '.chd', '.ccd']),
  ngp: new Set(['.ngp', '.ngc']),
  wswan: new Set(['.ws', '.wsc']),
  lynx: new Set(['.lnx']),
  jaguar: new Set(['.j64', '.jag']),
  a2600: new Set(['.a26', '.bin']),
  a5200: new Set(['.a52', '.bin']),
  a7800: new Set(['.a78', '.bin']),
  '3ds': new Set(['.3ds', '.cci', '.cxi']),
  tic80: new Set(['.tic']),
  wasm4: new Set(['.wasm', '.w4']),
  arcade_mame: new Set(['.zip', '.7z']),
  arcade_cps1: new Set(['.zip', '.7z']),
  arcade_cps2: new Set(['.zip', '.7z']),
  arcade_neogeo: new Set(['.zip', '.7z', '.neo']),
  dos: new Set(['.zip', '.dosz', '.exe', '.com', '.bat']),
  amiga: new Set(['.adf', '.ipf', '.lha', '.hdf', '.zip']),
  msx: new Set(['.mx1', '.mx2', '.rom', '.dsk', '.zip']),
};

const CANONICAL_DEFAULT_EXT: Readonly<Partial<Record<SystemId, string>>> = {
  nes: '.nes',
  snes: '.sfc',
  gba: '.gba',
  gb: '.gb',
  gbc: '.gbc',
  nds: '.nds',
  n64: '.z64',
  genesis: '.md',
  sms: '.sms',
  gg: '.gg',
  sega32x: '.32x',
  segacd: '.iso',
  ps1: '.iso',
  psp: '.iso',
  vb: '.vb',
  saturn: '.cue',
  pce: '.pce',
  ngp: '.ngp',
  wswan: '.ws',
  lynx: '.lnx',
  jaguar: '.j64',
  a2600: '.a26',
  a5200: '.a52',
  a7800: '.a78',
  '3ds': '.3ds',
  tic80: '.tic',
  wasm4: '.wasm',
  arcade_mame: '.zip',
  arcade_cps1: '.zip',
  arcade_cps2: '.zip',
  arcade_neogeo: '.zip',
};

export function ensureCanonicalRomExtension(fileName: string, systemId: SystemId): string {
  const safe = sanitizeFsName(fileName);
  const dotIdx = safe.lastIndexOf('.');
  const stem = dotIdx > 0 ? safe.slice(0, dotIdx) : safe;
  const ext = dotIdx > 0 ? safe.slice(dotIdx).toLowerCase() : '';
  const allowed = VALID_SYSTEM_EXTENSIONS[systemId];
  const fallbackExt = CANONICAL_DEFAULT_EXT[systemId] ?? (ext || '.rom');
  if (systemId === 'n64') {
    return `${stem}.z64`;
  }
  if (allowed !== undefined) {
    return allowed.has(ext) ? `${stem}${ext}` : `${stem}${fallbackExt}`;
  }
  return ext.length > 0 ? `${stem}${ext}` : `${stem}${fallbackExt}`;
}

export function isRetroArchLoadFailureLog(msg: string): boolean {
  return /failed to load content|content failed|failed to open|no content, starting dummy core|starting dummy core|failed to load game|could not read content file|failed to extract content|failed to open libretro core|error loading rom|invalid rom|unsupported rom/i.test(
    msg
  );
}

function rewriteDiscSheetReferences(
  rawText: string,
  fileNameMap: ReadonlyMap<string, string>,
  isCue: boolean
): string {
  if (isCue) {
    return rawText.replace(/(FILE\s+)"([^"]+)"/gi, (full, prefix: string, refPath: string) => {
      const refBase = (refPath.split(/[/\\]/).pop() ?? refPath).toLowerCase();
      const mapped = fileNameMap.get(refPath.toLowerCase()) ?? fileNameMap.get(refBase);
      return mapped !== undefined ? `${prefix}"${mapped}"` : full;
    });
  }
  return rawText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return line;
      const base = (trimmed.split(/[/\\]/).pop() ?? trimmed).toLowerCase();
      return fileNameMap.get(trimmed.toLowerCase()) ?? fileNameMap.get(base) ?? line;
    })
    .join('\n');
}

export function normalizeN64RomEndianness(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength < 4) return bytes;
  const b0 = bytes[0];
  const b1 = bytes[1];
  const b2 = bytes[2];
  const b3 = bytes[3];

  // Already big-endian .z64 (80 37 12 40)
  if (b0 === 0x80 && b1 === 0x37 && b2 === 0x12 && b3 === 0x40) {
    return bytes;
  }

  const out = new Uint8Array(bytes.byteLength);
  // Byte-swapped .v64 (37 80 40 12) -> swap adjacent pairs
  if (b0 === 0x37 && b1 === 0x80 && b2 === 0x40 && b3 === 0x12) {
    const limit = bytes.byteLength - (bytes.byteLength % 2);
    for (let i = 0; i < limit; i += 2) {
      out[i] = bytes[i + 1]!;
      out[i + 1] = bytes[i]!;
    }
    if (limit < bytes.byteLength) out[limit] = bytes[limit]!;
    return out;
  }

  // Little-endian .n64 (40 12 37 80) -> reverse 32-bit words
  if (b0 === 0x40 && b1 === 0x12 && b2 === 0x37 && b3 === 0x80) {
    const limit = bytes.byteLength - (bytes.byteLength % 4);
    for (let i = 0; i < limit; i += 4) {
      out[i] = bytes[i + 3]!;
      out[i + 1] = bytes[i + 2]!;
      out[i + 2] = bytes[i + 1]!;
      out[i + 3] = bytes[i]!;
    }
    for (let i = limit; i < bytes.byteLength; i += 1) {
      out[i] = bytes[i]!;
    }
    return out;
  }

  return bytes;
}

export function validateAndPrepareDiscImage(
  rawFileName: string,
  romBytes: Uint8Array,
  systemId: SystemId,
  companionFiles: ReadonlyArray<{ readonly fileName: string; readonly bytes: Uint8Array }> = []
): {
  readonly entryPath: string;
  readonly files: ReadonlyArray<{ readonly path: string; readonly data: Uint8Array | string }>;
} {
  const sanitizedPrimary = sanitizeFsName(rawFileName);
  const rawLower = sanitizedPrimary.toLowerCase();
  const isSheetWithCompanions =
    companionFiles.length > 0 && (rawLower.endsWith('.cue') || rawLower.endsWith('.m3u'));
  let safeName = isSheetWithCompanions
    ? sanitizedPrimary
    : ensureCanonicalRomExtension(sanitizedPrimary, systemId);
  let normalizedBytes = romBytes;
  if (systemId === 'n64') {
    normalizedBytes = normalizeN64RomEndianness(romBytes);
    const stem = safeName.replace(/\.[^.]+$/, '');
    safeName = `${stem}.z64`;
  }
  const lower = safeName.toLowerCase();

  // Multi-file optical archive (e.g. .cue/.m3u + companion .bin tracks from ZIP)
  if (companionFiles.length > 0) {
    const companionMap = new Map<string, string>();
    const preparedCompanions = companionFiles.map((comp) => {
      const sanitizedComp = sanitizeFsName(comp.fileName);
      const baseName = (comp.fileName.split(/[/\\]/).pop() ?? comp.fileName).toLowerCase();
      companionMap.set(comp.fileName.toLowerCase(), sanitizedComp);
      companionMap.set(baseName, sanitizedComp);
      return {
        path: `/roms/${sanitizedComp}`,
        data: comp.bytes,
      };
    });

    let primaryData: Uint8Array | string = normalizedBytes;
    if ((lower.endsWith('.cue') || lower.endsWith('.m3u')) && normalizedBytes.byteLength < 512_000) {
      const sheetText = new TextDecoder('utf-8').decode(normalizedBytes);
      primaryData = rewriteDiscSheetReferences(sheetText, companionMap, lower.endsWith('.cue'));
    }

    const files: Array<{ readonly path: string; readonly data: Uint8Array | string }> = [
      { path: `/roms/${safeName}`, data: primaryData },
      ...preparedCompanions,
    ];
    return { entryPath: `/roms/${safeName}`, files };
  }

  // Reject a standalone .cue sheet that has no companion .bin track
  if (lower.endsWith('.cue') && normalizedBytes.byteLength < 65_536) {
    const cueText = new TextDecoder('utf-8').decode(normalizedBytes);
    const refMatch = cueText.match(/FILE\s+"([^"]+)"/i);
    const missingTrack = refMatch?.[1] ?? 'the companion .bin track';
    throw new Error(
      `This .cue sheet references "${missingTrack}". Load the .bin, .img, .iso, .chd, .pbp, or a .zip containing both the .cue and .bin tracks.`
    );
  }

  const isRaw2352 =
    normalizedBytes.byteLength >= 16 &&
    normalizedBytes[0] === 0x00 &&
    normalizedBytes[1] === 0xff &&
    normalizedBytes[10] === 0xff &&
    normalizedBytes[11] === 0x00;
  const isBinOrImg = lower.endsWith('.bin') || lower.endsWith('.img');
  const needsSyntheticCue =
    isBinOrImg &&
    ((systemId === 'ps1' && isRaw2352) || systemId === 'saturn' || systemId === 'pcfx');

  if (needsSyntheticCue) {
    const sectorModeByte = isRaw2352 ? normalizedBytes[15] : 1;
    const trackMode = isRaw2352
      ? sectorModeByte === 2 || systemId === 'ps1'
        ? 'MODE2/2352'
        : 'MODE1/2352'
      : 'MODE1/2048';
    const cueName = `${safeName.replace(/\.[^.]+$/, '')}.cue`;
    const cueSheet = `FILE "${safeName}" BINARY\n  TRACK 01 ${trackMode}\n    INDEX 01 00:00:00\n`;
    return {
      entryPath: `/roms/${cueName}`,
      files: [
        { path: `/roms/${safeName}`, data: normalizedBytes },
        { path: `/roms/${cueName}`, data: cueSheet },
      ],
    };
  }

  return {
    entryPath: `/roms/${safeName}`,
    files: [{ path: `/roms/${safeName}`, data: normalizedBytes }],
  };
}

export async function toUint8Array(payload: Blob | Uint8Array): Promise<Uint8Array> {
  if (payload instanceof Uint8Array) return payload;
  return new Uint8Array(await payload.arrayBuffer());
}

export function writeFileRecursive(
  fs: EjsEmscriptenModule['FS'],
  fullPath: string,
  data: Uint8Array | string
): void {
  const parts = fullPath.split('/');
  let current = '';
  for (let i = 0; i < parts.length - 1; i += 1) {
    const seg = parts[i];
    if (!seg) continue;
    current += `/${seg}`;
    if (!fs.analyzePath(current).exists) {
      fs.mkdir(current);
    }
  }
  fs.writeFile(fullPath, data);
}

const ejsFactoryCache = new Map<string, EjsRuntimeFactory>();

export async function loadEjsFactoryScript(
  jsBytes: Uint8Array,
  cacheKey?: string
): Promise<EjsRuntimeFactory> {
  if (cacheKey !== undefined) {
    const cached = ejsFactoryCache.get(cacheKey);
    if (cached !== undefined) return cached;
  }

  // Evaluate in an isolated function scope so Emscripten's top-level
  // `var EJS_Runtime = ...` never creates a non-configurable Window property
  // and never collides when switching between PS1, NDS, N64, and Saturn cores.
  const source = new TextDecoder('utf-8').decode(jsBytes);
  try {
    const runner = new Function(
      `${source}\n;return typeof EJS_Runtime === "function" ? EJS_Runtime : (typeof globalThis !== "undefined" ? globalThis.EJS_Runtime : undefined);`
    ) as () => EjsRuntimeFactory | undefined;
    const factory = runner();
    if (typeof factory === 'function') {
      if (cacheKey !== undefined) ejsFactoryCache.set(cacheKey, factory);
      return factory;
    }
  } catch {
    // Fall back to script element if CSP blocks dynamic Function evaluation.
  }

  return new Promise<EjsRuntimeFactory>((resolve, reject) => {
    const win = window as unknown as EjsRuntimeWindow;
    try {
      win.EJS_Runtime = undefined;
    } catch {
      // Ignore if non-writable.
    }
    const copy = new Uint8Array(jsBytes.byteLength);
    copy.set(jsBytes);
    const url = URL.createObjectURL(new Blob([copy], { type: 'application/javascript' }));
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => {
      URL.revokeObjectURL(url);
      script.remove();
      const factory = win.EJS_Runtime;
      if (typeof factory === 'function') {
        if (cacheKey !== undefined) ejsFactoryCache.set(cacheKey, factory);
        resolve(factory);
      } else {
        reject(new Error('Emscripten core script did not expose EJS_Runtime.'));
      }
    };
    script.onerror = () => {
      URL.revokeObjectURL(url);
      script.remove();
      reject(new Error('Failed to evaluate Emscripten core script.'));
    };
    document.body.appendChild(script);
  });
}

export function buildEjsRetroArchCfg(
  muted: boolean,
  enableRewind = true,
  systemId?: SystemId
): string {
  const outRate = detectHostAudioSampleRate();
  const effectiveRewind = shouldEnableRewindForSystem(enableRewind, systemId);
  const lines = [
    'autosave_interval = 60',
    'screenshot_directory = "/"',
    'block_sram_overwrite = false',
    'video_gpu_screenshot = false',
    'video_font_enable = false',
    'menu_driver = "rgui"',
    'menu_enable_widgets = false',
    'menu_show_load_core = false',
    'menu_show_load_content = false',
    'menu_show_online_updater = false',
    'rgui_show_start_screen = false',
    'menu_show_start_screen = false',
    'load_dummy_on_core_shutdown = false',
    'pause_nonactive = false',
    'input_menu_toggle = "nul"',
    'input_menu_toggle_btn = "nul"',
    'input_menu_toggle_gamepad_combo = "0"',
    'input_enable_hotkey = "nul"',
    'input_exit_emulator = "nul"',
    'input_desktop_menu_toggle = "nul"',
    'input_pause_toggle = "nul"',
    'input_reset = "nul"',
    'input_save_state = "nul"',
    'input_load_state = "nul"',
    'input_toggle_fast_forward = "nul"',
    'input_hold_fast_forward = "nul"',
    'input_rewind = "nul"',
    'input_screenshot = "nul"',
    'input_audio_mute = "nul"',
    'stdin_cmd_enable = false',
    'notification_show_autoconfig = false',
    'notification_show_config_override_load = false',
    'notification_show_remap_load = false',
    'notification_show_cheats_applied = false',
    'notification_show_when_menu_is_alive = false',
    'config_save_on_exit = false',
    'quit_on_close_content = true',
    'core_options_path = "/home/web_user/retroarch/userdata/retroarch-core-options.cfg"',
    `audio_out_rate = ${outRate}`,
    'audio_latency = 128',
    'audio_sync = true',
    'audio_rate_control = true',
    'audio_rate_control_delta = 0.008',
    'audio_max_timing_skew = 0.08',
    'audio_resampler = "cc"',
    'audio_resampler_quality = 1',
    'video_top_portrait_viewport = true',
    'video_vsync = true',
    'video_smooth = false',
    'fastforward_ratio = 3.0',
    'slowmotion_ratio = 3.0',
    `rewind_enable = ${effectiveRewind ? 'true' : 'false'}`,
    'rewind_granularity = 12',
    'system_directory = "/system"',
    'savefile_directory = "/data/saves"',
  ];
  if (muted) lines.push('audio_mute_enable = true');
  return `${lines.join('\n')}\n`;
}

export function formatCoreOptionsText(
  coreJson: Record<string, unknown> | null,
  systemId?: SystemId,
  hasCustomBios = false
): { readonly file: string | null; readonly text: string } {
  const coreOpts = coreJson?.['options'] as
    { readonly file?: string; readonly settings?: Record<string, string> } | undefined;
  const merged: Record<string, string> = { ...(coreOpts?.settings ?? {}) };

  if (systemId === 'ps1') {
    merged['pcsx_rearmed_bios'] ??= 'auto';
    merged['pcsx_rearmed_drc'] ??= 'disabled';
    merged['pcsx_rearmed_spu_interpolation'] ??= 'gaussian';
    merged['pcsx_rearmed_frameskip_type'] ??= 'auto_threshold';
    merged['pcsx_rearmed_frameskip_threshold'] ??= '33';
    merged['pcsx_rearmed_pad1type'] ??= 'standard';
  } else if (systemId === 'nds') {
    merged['desmume_cpu_mode'] ??= 'interpreter';
    merged['desmume_num_cores'] ??= '1';
    merged['desmume_internal_resolution'] ??= '256x192';
    merged['desmume_frameskip'] ??= '1';
    merged['desmume_pointer_type'] ??= 'touch';
    merged['desmume_screens_layout'] ??= 'top/bottom';
    merged['desmume_use_external_bios'] = hasCustomBios ? 'enabled' : 'disabled';
  } else if (systemId === 'n64') {
    merged['mupen64plus-cpucore'] ??= 'cached_interpreter';
    merged['mupen64plus-rdp-plugin'] ??= 'gliden64';
    merged['mupen64plus-rsp-plugin'] ??= 'hle';
    merged['mupen64plus-43screensize'] ??= '640x480';
    merged['mupen64plus-BilinearMode'] ??= 'standard';
    merged['mupen64plus-EnableLODEmulation'] ??= 'True';
    merged['mupen64plus-pak1'] ??= 'memory';
  }

  const entries = Object.entries(merged);
  const fallbackFile =
    systemId === 'ps1'
      ? 'PCSX-ReARMed/PCSX-ReARMed.opt'
      : systemId === 'nds'
        ? 'DeSmuME/DeSmuME.opt'
        : systemId === 'n64'
          ? 'Mupen64Plus-Next/Mupen64Plus-Next.opt'
          : null;

  if (entries.length === 0) {
    return { file: coreOpts?.file ?? fallbackFile, text: '' };
  }
  const text = `${entries.map(([k, v]) => `${k} = "${v}"`).join('\n')}\n`;
  return { file: coreOpts?.file ?? fallbackFile, text };
}

function safeCwrap<T extends (...args: never[]) => unknown>(
  mod: EjsEmscriptenModule,
  name: string,
  returnType: string | null,
  argTypes: string[],
  fallback: T
): T {
  try {
    const wrapped = mod.cwrap(name, returnType, argTypes);
    return ((...args: Parameters<T>) => {
      try {
        return wrapped(...args);
      } catch {
        return fallback(...args);
      }
    }) as T;
  } catch {
    return fallback;
  }
}

export function bindEjsCoreFunctions(mod: EjsEmscriptenModule): EjsCoreFunctions {
  return {
    restart: safeCwrap(mod, 'system_restart', '', [], () => undefined),
    saveStateInfo: safeCwrap(mod, 'save_state_info', 'string', [], () => '0|0|0'),
    loadState: safeCwrap(mod, 'load_state', 'number', ['string', 'number'], () => 0),
    screenshot: safeCwrap(mod, 'cmd_take_screenshot', '', [], () => undefined),
    simulateInput: safeCwrap(
      mod,
      'simulate_input',
      null,
      ['number', 'number', 'number'],
      () => undefined
    ),
    toggleMainLoop: safeCwrap(mod, 'toggleMainLoop', null, ['number'], () => undefined),
    setVariable: safeCwrap(mod, 'ejs_set_variable', null, ['string', 'string'], () => undefined),
    setCheat: safeCwrap(mod, 'set_cheat', null, ['number', 'number', 'string'], () => undefined),
    resetCheat: safeCwrap(mod, 'reset_cheat', null, [], () => undefined),
    getSaveFilePath: safeCwrap(mod, 'save_file_path', 'string', [], () => ''),
    saveSaveFiles: safeCwrap(mod, 'cmd_savefiles', '', [], () => undefined),
    loadSaveFiles: safeCwrap(mod, 'refresh_save_files', null, [], () => undefined),
    toggleFastForward: safeCwrap(mod, 'toggle_fastforward', null, ['number'], () => undefined),
    setFastForwardRatio: safeCwrap(mod, 'set_ff_ratio', null, ['number'], () => undefined),
    toggleRewind: safeCwrap(mod, 'toggle_rewind', null, ['number'], () => undefined),
    getFrameCount: safeCwrap(mod, 'get_current_frame_count', 'number', [], () => 0),
    setKeyboardEnabled: safeCwrap(
      mod,
      'ejs_set_keyboard_enabled',
      null,
      ['number'],
      () => undefined
    ),
  };
}

export async function captureEjsScreenshot(
  mod: EjsEmscriptenModule,
  fn: EjsCoreFunctions,
  canvas: HTMLCanvasElement | null
): Promise<Blob | null> {
  try {
    if (mod.FS.analyzePath('/screenshot.png').exists) {
      mod.FS.unlink('/screenshot.png');
    }
    fn.screenshot();
    for (let attempt = 0; attempt < 20; attempt += 1) {
      if (mod.FS.analyzePath('/screenshot.png').exists) {
        const raw = mod.FS.readFile('/screenshot.png');
        const copy = new Uint8Array(raw.byteLength);
        copy.set(raw);
        return new Blob([copy], { type: 'image/png' });
      }
      await new Promise((resolve) => window.setTimeout(resolve, 40));
    }
  } catch {
    // Fall back to direct canvas capture when Emscripten screenshot export fails.
  }
  if (canvas === null) return null;
  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export function applyCanvasShaderStyle(canvas: HTMLCanvasElement | null, shader: ShaderId): void {
  if (canvas === null) return;
  if (shader === 'crt-aperture') {
    canvas.style.imageRendering = 'auto';
    canvas.style.filter = 'contrast(1.08) saturate(1.12)';
  } else if (shader === 'lcd-grid') {
    canvas.style.imageRendering = 'pixelated';
    canvas.style.filter = 'contrast(1.04) brightness(0.98)';
  } else {
    canvas.style.imageRendering = 'pixelated';
    canvas.style.filter = 'none';
  }
}

export function createHostCanvas(container: HTMLElement): HTMLCanvasElement {
  container.replaceChildren();
  const canvas = document.createElement('canvas');
  canvas.dataset['testid'] = 'libretro-canvas';
  canvas.width = 640;
  canvas.height = 480;
  canvas.className = 'block h-full w-full';
  canvas.style.imageRendering = 'pixelated';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);
  return canvas;
}

export class FrameTelemetryLoop {
  private rafId: number | null = null;
  private lastRafTime = 0;
  private fpsWindowStart = 0;
  private fpsWindowFrames = 0;
  currentFps = 0;
  smoothedFrameMs = 0;
  frameCount = 0;

  reset(): void {
    this.stop();
    this.lastRafTime = 0;
    this.fpsWindowStart = 0;
    this.fpsWindowFrames = 0;
    this.currentFps = 0;
    this.smoothedFrameMs = 0;
    this.frameCount = 0;
  }

  start(isRunning: () => boolean, onEmit: () => void): void {
    this.stop();
    this.lastRafTime = performance.now();
    this.fpsWindowStart = this.lastRafTime;
    this.fpsWindowFrames = 0;

    const tick = (now: number) => {
      if (!isRunning()) return;
      const delta = Math.max(0.1, now - this.lastRafTime);
      this.lastRafTime = now;
      this.smoothedFrameMs =
        this.smoothedFrameMs === 0 ? delta : this.smoothedFrameMs * 0.85 + delta * 0.15;
      this.frameCount += 1;
      this.fpsWindowFrames += 1;

      const elapsed = now - this.fpsWindowStart;
      if (elapsed >= 250) {
        this.currentFps = (this.fpsWindowFrames * 1000) / elapsed;
        this.fpsWindowStart = now;
        this.fpsWindowFrames = 0;
      }
      if (this.frameCount % 15 === 0) {
        onEmit();
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}

export function buildHostTelemetry(params: {
  readonly vfs: VirtualFileSystem;
  readonly fps: number;
  readonly frameTimeMs: number;
  readonly fastForward: boolean;
  readonly activeShader: ShaderId;
  readonly frameCount: number;
  readonly guestRamBytes: number;
  readonly deviceMemoryGb: number | null;
  readonly transportMode: 'shared-array-buffer' | 'transferable';
}): RuntimeTelemetry {
  const vfsStats = params.vfs.getStats();
  return {
    fps: params.fps,
    frameTimeMs: params.frameTimeMs,
    targetHz: params.fastForward ? 180 : 60,
    audioBufferFill: 0.5,
    audioRateAdjust: 1,
    vfsHitRatio: vfsStats.hitRatio,
    vfsCachedBytes: vfsStats.cachedBytes,
    vfsCacheCapBytes: vfsStats.maxBytes,
    vfsPagesRead: vfsStats.hits + vfsStats.misses,
    vfsBackend: vfsStats.backend,
    rendererBackend: 'webgl2',
    transportMode: params.transportMode,
    activeShader: params.activeShader,
    frameCount: params.frameCount,
    rewindFramesBuffered: 0,
    sramDirty: false,
    guestRamBytes: params.guestRamBytes,
    deviceMemoryGb: params.deviceMemoryGb,
  };
}
