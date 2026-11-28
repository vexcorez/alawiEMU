export type SystemId =
  | 'gba'
  | 'nds'
  | 'psp'
  | '3ds'
  | 'snes'
  | 'nes'
  | 'n64'
  | 'psx'
  | 'gb'
  | 'gbc'
  | 'md';

export type PerformanceTier = 'ultra-light' | 'balanced' | 'demanding' | 'advisory';

export interface ConsoleSystem {
  id: SystemId;
  shortName: string;
  name: string;
  extensions: string[];
  ejsCore: string | null;
  aspectRatio: string;
  nativeWidth: number;
  nativeHeight: number;
  performanceTier: PerformanceTier;
  lowEndNote: string;
  targetFps: number;
  dualScreen?: boolean;
  defaultCheatFormat: CheatFormat;
}

export type CheatFormat =
  | 'action-replay'
  | 'gameshark'
  | 'cwcheat'
  | 'game-genie';

export const CONSOLE_SYSTEMS: Record<SystemId, ConsoleSystem> = {
  gba: {
    id: 'gba',
    shortName: 'GBA',
    name: 'Game Boy Advance',
    extensions: ['.gba'],
    ejsCore: 'gba',
    aspectRatio: '3 / 2',
    nativeWidth: 240,
    nativeHeight: 160,
    performanceTier: 'ultra-light',
    lowEndNote: 'mGBA WebAssembly core. Full 60fps with minimal battery drain on budget phones.',
    targetFps: 60,
    defaultCheatFormat: 'gameshark',
  },
  nds: {
    id: 'nds',
    shortName: 'DS',
    name: 'Nintendo DS',
    extensions: ['.nds'],
    ejsCore: 'nds',
    aspectRatio: '4 / 6',
    nativeWidth: 256,
    nativeHeight: 384,
    performanceTier: 'balanced',
    lowEndNote: 'Dual-screen layout with touch bottom display. Auto-frameskip keeps low-end devices cool.',
    targetFps: 60,
    dualScreen: true,
    defaultCheatFormat: 'action-replay',
  },
  psp: {
    id: 'psp',
    shortName: 'PSP',
    name: 'PlayStation Portable',
    extensions: ['.iso', '.cso', '.pbp'],
    ejsCore: 'psp',
    aspectRatio: '16 / 9',
    nativeWidth: 480,
    nativeHeight: 272,
    performanceTier: 'demanding',
    lowEndNote: 'PPSSPP WASM core with 1x native render scaling & frameskip preset for older hardware.',
    targetFps: 60,
    defaultCheatFormat: 'cwcheat',
  },
  '3ds': {
    id: '3ds',
    shortName: '3DS',
    name: 'Nintendo 3DS',
    extensions: ['.3ds', '.cia', '.cci'],
    ejsCore: null,
    aspectRatio: '5 / 6',
    nativeWidth: 400,
    nativeHeight: 480,
    performanceTier: 'advisory',
    lowEndNote: 'Header inspection, save vault & cheat sync ready. Full 3DS JIT exceeds low-end web memory budgets.',
    targetFps: 60,
    dualScreen: true,
    defaultCheatFormat: 'action-replay',
  },
  snes: {
    id: 'snes',
    shortName: 'SNES',
    name: 'Super Nintendo',
    extensions: ['.sfc', '.smc'],
    ejsCore: 'snes',
    aspectRatio: '4 / 3',
    nativeWidth: 256,
    nativeHeight: 224,
    performanceTier: 'ultra-light',
    lowEndNote: 'Snes9x WASM core. Locked 60fps with rewind buffer enabled even on entry-level laptops.',
    targetFps: 60,
    defaultCheatFormat: 'game-genie',
  },
  nes: {
    id: 'nes',
    shortName: 'NES',
    name: 'Nintendo Entertainment System',
    extensions: ['.nes'],
    ejsCore: 'nes',
    aspectRatio: '4 / 3',
    nativeWidth: 256,
    nativeHeight: 240,
    performanceTier: 'ultra-light',
    lowEndNote: 'FCEUmm WASM core. Sub-2ms frame time and tiny 16KB save states.',
    targetFps: 60,
    defaultCheatFormat: 'game-genie',
  },
  n64: {
    id: 'n64',
    shortName: 'N64',
    name: 'Nintendo 64',
    extensions: ['.n64', '.z64', '.v64'],
    ejsCore: 'n64',
    aspectRatio: '4 / 3',
    nativeWidth: 320,
    nativeHeight: 240,
    performanceTier: 'balanced',
    lowEndNote: 'Mupen64Plus WASM core. Uses 1x native framebuffer on Low-End preset to avoid GPU stalls.',
    targetFps: 60,
    defaultCheatFormat: 'gameshark',
  },
  psx: {
    id: 'psx',
    shortName: 'PS1',
    name: 'PlayStation',
    extensions: ['.bin', '.cue', '.chd', '.img'],
    ejsCore: 'psx',
    aspectRatio: '4 / 3',
    nativeWidth: 320,
    nativeHeight: 240,
    performanceTier: 'balanced',
    lowEndNote: 'PCSX ReARMed WASM core. Fast software rasterizer option for integrated graphics.',
    targetFps: 60,
    defaultCheatFormat: 'gameshark',
  },
  gb: {
    id: 'gb',
    shortName: 'GB',
    name: 'Game Boy',
    extensions: ['.gb'],
    ejsCore: 'gb',
    aspectRatio: '10 / 9',
    nativeWidth: 160,
    nativeHeight: 144,
    performanceTier: 'ultra-light',
    lowEndNote: 'Gambatte core. Minimal CPU footprint with authentic LCD dot-matrix shader.',
    targetFps: 60,
    defaultCheatFormat: 'game-genie',
  },
  gbc: {
    id: 'gbc',
    shortName: 'GBC',
    name: 'Game Boy Color',
    extensions: ['.gbc'],
    ejsCore: 'gbc',
    aspectRatio: '10 / 9',
    nativeWidth: 160,
    nativeHeight: 144,
    performanceTier: 'ultra-light',
    lowEndNote: 'Gambatte core. Instant boot and sub-second cloud save uploads.',
    targetFps: 60,
    defaultCheatFormat: 'game-genie',
  },
  md: {
    id: 'md',
    shortName: 'Genesis',
    name: 'Sega Genesis / Mega Drive',
    extensions: ['.md', '.gen', '.smd'],
    ejsCore: 'segaMD',
    aspectRatio: '4 / 3',
    nativeWidth: 320,
    nativeHeight: 224,
    performanceTier: 'ultra-light',
    lowEndNote: 'Genesis Plus GX core. Accurate FM audio and smooth 60fps on mobile Safari and Android.',
    targetFps: 60,
    defaultCheatFormat: 'game-genie',
  },
};

export const SYSTEM_LIST: ConsoleSystem[] = Object.values(CONSOLE_SYSTEMS);

export const ACCEPTED_ROM_EXTENSIONS = SYSTEM_LIST.flatMap((s) => s.extensions).concat(['.zip']);
