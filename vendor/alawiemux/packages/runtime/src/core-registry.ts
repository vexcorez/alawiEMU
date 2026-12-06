import type { ShaderId, SystemId } from '@alawiemux/types';

export type CoreArchiveProvider = 'retroarch-zip' | 'ejs-7z';

export interface LiveLibretroCoreSpec {
  readonly systemId: SystemId;
  readonly coreName: string;
  readonly label: string;
  readonly vendor: string;
  readonly provider: CoreArchiveProvider;
  readonly archiveUrl: string;
  readonly fallbackArchiveUrl?: string;
  readonly supportsSram: boolean;
  readonly essential?: boolean;
  readonly requiresThreads?: boolean;
}

const RETROARCH_ZIP_BASE =
  'https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch';
const EJS_7Z_BASE = 'https://cdn.emulatorjs.org/stable/data/cores';
const EJS_NPM_FALLBACK_BASE = 'https://cdn.jsdelivr.net/npm';

function raSpec(
  systemId: SystemId,
  coreName: string,
  label: string,
  vendor: string,
  supportsSram: boolean,
  essential = false
): LiveLibretroCoreSpec {
  return {
    systemId,
    coreName,
    label,
    vendor,
    provider: 'retroarch-zip',
    archiveUrl: `${RETROARCH_ZIP_BASE}/${coreName}_libretro.zip`,
    supportsSram,
    ...(essential ? { essential: true } : {}),
  };
}

function ejsSpec(
  systemId: SystemId,
  coreName: string,
  label: string,
  vendor: string,
  supportsSram: boolean,
  options?: { readonly essential?: boolean; readonly requiresThreads?: boolean }
): LiveLibretroCoreSpec {
  const suffix = options?.requiresThreads ? '-thread-wasm.data' : '-wasm.data';
  return {
    systemId,
    coreName,
    label,
    vendor,
    provider: 'ejs-7z',
    archiveUrl: `${EJS_7Z_BASE}/${coreName}${suffix}`,
    fallbackArchiveUrl: `${EJS_NPM_FALLBACK_BASE}/@emulatorjs/core-${coreName}@latest/${coreName}${suffix}`,
    supportsSram,
    ...(options?.essential ? { essential: true } : {}),
    ...(options?.requiresThreads ? { requiresThreads: true } : {}),
  };
}

const LIVE_LIBRETRO_CORES: Readonly<Partial<Record<SystemId, LiveLibretroCoreSpec>>> = {
  nes: raSpec('nes', 'fceumm', 'NES / Famicom (FCEUmm)', 'Nintendo', true, true),
  snes: raSpec('snes', 'snes9x', 'SNES / Super Famicom (Snes9x)', 'Nintendo', true, true),
  n64: ejsSpec('n64', 'mupen64plus_next', 'Nintendo 64 (Mupen64Plus-Next)', 'Nintendo', true, {
    essential: true,
  }),
  gb: raSpec('gb', 'gambatte', 'Game Boy (Gambatte)', 'Nintendo', true, true),
  gbc: raSpec('gbc', 'gambatte', 'Game Boy Color (Gambatte)', 'Nintendo', true, true),
  gba: raSpec('gba', 'mgba', 'Game Boy Advance (mGBA)', 'Nintendo', true, true),
  nds: ejsSpec('nds', 'desmume', 'Nintendo DS (DeSmuME)', 'Nintendo', true, { essential: true }),
  vb: raSpec('vb', 'mednafen_vb', 'Virtual Boy (Beetle VB)', 'Nintendo', true),
  gw: raSpec('gw', 'gw', 'Game & Watch (GW)', 'Nintendo', false),
  ps1: ejsSpec('ps1', 'pcsx_rearmed', 'PlayStation 1 (PCSX ReARMed)', 'Sony', true, {
    essential: true,
  }),
  psp: ejsSpec('psp', 'ppsspp', 'PlayStation Portable (PPSSPP)', 'Sony', true, {
    requiresThreads: true,
  }),
  sms: raSpec('sms', 'genesis_plus_gx', 'Master System (Genesis Plus GX)', 'Sega', true, true),
  genesis: raSpec(
    'genesis',
    'genesis_plus_gx',
    'Sega Genesis / Mega Drive (Genesis Plus GX)',
    'Sega',
    true,
    true
  ),
  gg: raSpec('gg', 'genesis_plus_gx', 'Game Gear (Genesis Plus GX)', 'Sega', true),
  segacd: raSpec('segacd', 'genesis_plus_gx', 'Sega CD (Genesis Plus GX)', 'Sega', true),
  sega32x: raSpec('sega32x', 'picodrive', 'Sega 32X (PicoDrive)', 'Sega', true),
  saturn: ejsSpec('saturn', 'yabause', 'Sega Saturn (Yabause)', 'Sega', true),
  pce: raSpec('pce', 'mednafen_pce_fast', 'PC Engine / TG-16 (Beetle PCE Fast)', 'NEC', true),
  pcfx: ejsSpec('pcfx', 'mednafen_pcfx', 'NEC PC-FX (Beetle PC-FX)', 'NEC', true),
  ngp: raSpec('ngp', 'mednafen_ngp', 'Neo Geo Pocket (Beetle NeoPop)', 'SNK', true),
  wswan: raSpec('wswan', 'mednafen_wswan', 'WonderSwan / Color (Beetle Cygne)', 'Bandai', true),
  a2600: ejsSpec('a2600', 'stella2014', 'Atari 2600 (Stella 2014)', 'Atari', false),
  a5200: ejsSpec('a5200', 'a5200', 'Atari 5200 (Atari800)', 'Atari', false),
  a7800: ejsSpec('a7800', 'prosystem', 'Atari 7800 (ProSystem)', 'Atari', false),
  lynx: raSpec('lynx', 'handy', 'Atari Lynx (Handy)', 'Atari', false),
  jaguar: ejsSpec('jaguar', 'virtualjaguar', 'Atari Jaguar (Virtual Jaguar)', 'Atari', true),
  '3do': raSpec('3do', 'opera', '3DO Interactive (Opera)', '3DO', true),
  coleco: raSpec('coleco', 'gearcoleco', 'ColecoVision (Gearcoleco)', 'Coleco', false),
  arcade_cps1: raSpec('arcade_cps1', 'fbalpha2012_cps1', 'Capcom CPS1 (FB Alpha)', 'Arcade', false),
  arcade_cps2: raSpec('arcade_cps2', 'fbalpha2012_cps2', 'Capcom CPS2 (FB Alpha)', 'Arcade', false),
  arcade_neogeo: raSpec(
    'arcade_neogeo',
    'fbalpha2012_neogeo',
    'Neo Geo MVS/AES (FB Alpha)',
    'Arcade',
    true
  ),
  arcade_mame: raSpec('arcade_mame', 'mame2003_plus', 'Arcade MAME 2003-Plus', 'Arcade', false),
  dos: ejsSpec('dos', 'dosbox_pure', 'MS-DOS (DOSBox Pure)', 'Computers', true, {
    requiresThreads: true,
  }),
  c64: raSpec('c64', 'vice_x64', 'Commodore 64 (VICE x64)', 'Computers', false),
  c128: raSpec('c128', 'vice_x128', 'Commodore 128 (VICE x128)', 'Computers', false),
  amiga: ejsSpec('amiga', 'puae', 'Commodore Amiga (PUAE)', 'Computers', true),
  msx: raSpec('msx', 'bluemsx', 'MSX / MSX2 (blueMSX)', 'Computers', true),
  zxspectrum: ejsSpec('zxspectrum', 'fuse', 'ZX Spectrum (Fuse)', 'Computers', false),
  tic80: raSpec('tic80', 'tic80', 'TIC-80 Fantasy Computer', 'Fantasy', false),
  wasm4: raSpec('wasm4', 'wasm4', 'WASM-4 Fantasy Console', 'Fantasy', false),
};

export const EXTRACT_7Z_WORKER_URL =
  'https://cdn.emulatorjs.org/stable/data/compression/extract7z.js';

export function getLiveCoreSpec(systemId: SystemId): LiveLibretroCoreSpec | null {
  return LIVE_LIBRETRO_CORES[systemId] ?? null;
}

export function listLiveSupportedSystems(): readonly LiveLibretroCoreSpec[] {
  return Object.values(LIVE_LIBRETRO_CORES).filter(
    (entry): entry is LiveLibretroCoreSpec => entry !== undefined
  );
}

export function listUniqueCoreArchives(): readonly LiveLibretroCoreSpec[] {
  const indexByKey = new Map<string, number>();
  const unique: LiveLibretroCoreSpec[] = [];
  for (const spec of listLiveSupportedSystems()) {
    const key = `${spec.provider}:${spec.coreName}`;
    const existingIdx = indexByKey.get(key);
    if (existingIdx === undefined) {
      indexByKey.set(key, unique.length);
      unique.push(spec);
    } else if (spec.essential && !unique[existingIdx]?.essential) {
      unique[existingIdx] = spec;
    }
  }
  return unique;
}

export function resolveRetroArchShader(shader: ShaderId): string {
  if (shader === 'crt-aperture') {
    return 'crt/crt-easymode';
  }
  if (shader === 'lcd-grid') {
    return 'handheld/lcd-grid-v2';
  }
  return '';
}
