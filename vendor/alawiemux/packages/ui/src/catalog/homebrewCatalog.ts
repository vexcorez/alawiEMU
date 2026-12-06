import type { SystemId } from '@alawiemux/types';

export interface HomebrewCartridgeEntry {
  readonly id: string;
  readonly title: string;
  readonly systemId: SystemId;
  readonly systemTag: string;
  readonly fileName: string;
  readonly romUrl: string | null;
  readonly genre: string;
}

export const HOMEBREW_CATALOG: readonly HomebrewCartridgeEntry[] = [
  {
    id: 'n64-3d-cube',
    title: '3D Polygon Cube',
    systemId: 'n64',
    systemTag: 'N64',
    fileName: 'CubeFillTriangle32BPP320X240.n64',
    romUrl:
      'https://cdn.jsdelivr.net/gh/PeterLemon/N64@master/RDP/32BPP/Triangle/Cube/FillTriangle320x240/CubeFillTriangle32BPP320X240.N64',
    genre: '3D Demo',
  },
  {
    id: 'nes-flappybird',
    title: 'Flappy Bird',
    systemId: 'nes',
    systemTag: 'NES',
    fileName: 'flappybird.nes',
    romUrl: 'https://cdn.jsdelivr.net/gh/retrobrews/nes-games@master/flappybird.nes',
    genre: 'Arcade',
  },
  {
    id: 'snes-hilda',
    title: 'Hilda',
    systemId: 'snes',
    systemTag: 'SNES',
    fileName: 'hilda.sfc',
    romUrl: 'https://cdn.jsdelivr.net/gh/retrobrews/snes-games@master/hilda.sfc',
    genre: 'Platformer',
  },
  {
    id: 'gba-anguna',
    title: 'Anguna',
    systemId: 'gba',
    systemTag: 'GBA',
    fileName: 'anguna.gba',
    romUrl: 'https://cdn.jsdelivr.net/gh/retrobrews/gba-games@master/anguna.gba',
    genre: 'Action RPG',
  },
  {
    id: 'gbc-geometrix',
    title: 'Geometrix',
    systemId: 'gbc',
    systemTag: 'GBC',
    fileName: 'geometrix.gbc',
    romUrl: 'https://cdn.jsdelivr.net/gh/retrobrews/gbc-games@master/geometrix.gbc',
    genre: 'Puzzle',
  },
  {
    id: 'md-oldtowers',
    title: 'Old Towers',
    systemId: 'genesis',
    systemTag: 'Genesis',
    fileName: 'oldtowers.bin',
    romUrl: 'https://cdn.jsdelivr.net/gh/retrobrews/md-games@master/oldtowers.bin',
    genre: 'Puzzle Action',
  },
  {
    id: 'sms-3dcity',
    title: '3D City',
    systemId: 'sms',
    systemTag: 'SMS',
    fileName: '3dcity.sms',
    romUrl: 'https://cdn.jsdelivr.net/gh/retrobrews/sms-games@master/3dcity.sms',
    genre: 'Simulation',
  },
  {
    id: 'w4-signal-test',
    title: 'Built-in Demo Cart',
    systemId: 'wasm4',
    systemTag: 'WASM-4',
    fileName: 'alawiemux-signal-test.w4',
    romUrl: null,
    genre: 'Interactive Demo',
  },
];
