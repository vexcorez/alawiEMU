import type { InputBitName, SystemId } from '@alawiemux/types';

export type ConsoleControlFamilyId =
  'classic-2btn' | 'snes-handheld' | 'n64' | 'playstation' | 'sega-6btn';

export interface ConsoleButtonDescriptor {
  readonly bit: InputBitName;
  readonly label: string;
  readonly shortLabel: string;
  readonly defaultKey: string;
  readonly defaultGamepadButton: number;
}

export interface ConsoleControlProfile {
  readonly id: ConsoleControlFamilyId;
  readonly title: string;
  readonly subtitle: string;
  readonly showShoulders: boolean;
  readonly showTriggers: boolean;
  readonly faceButtons: readonly InputBitName[];
  readonly buttons: readonly ConsoleButtonDescriptor[];
}

const DPAD_STANDARD: readonly ConsoleButtonDescriptor[] = [
  {
    bit: 'UP',
    label: 'D-Pad Up',
    shortLabel: 'Up',
    defaultKey: 'ArrowUp',
    defaultGamepadButton: 12,
  },
  {
    bit: 'DOWN',
    label: 'D-Pad Down',
    shortLabel: 'Dn',
    defaultKey: 'ArrowDown',
    defaultGamepadButton: 13,
  },
  {
    bit: 'LEFT',
    label: 'D-Pad Left',
    shortLabel: 'Lt',
    defaultKey: 'ArrowLeft',
    defaultGamepadButton: 14,
  },
  {
    bit: 'RIGHT',
    label: 'D-Pad Right',
    shortLabel: 'Rt',
    defaultKey: 'ArrowRight',
    defaultGamepadButton: 15,
  },
];

export const CONSOLE_CONTROL_PROFILES: Readonly<
  Record<ConsoleControlFamilyId, ConsoleControlProfile>
> = {
  'classic-2btn': {
    id: 'classic-2btn',
    title: 'Classic 2-Button',
    subtitle: 'NES, Game Boy, Game Boy Color, Master System, Game Gear, PC Engine, WASM-4',
    showShoulders: false,
    showTriggers: false,
    faceButtons: ['B', 'A'],
    buttons: [
      ...DPAD_STANDARD,
      { bit: 'A', label: 'Button A', shortLabel: 'A', defaultKey: 'KeyZ', defaultGamepadButton: 0 },
      { bit: 'B', label: 'Button B', shortLabel: 'B', defaultKey: 'KeyX', defaultGamepadButton: 1 },
      {
        bit: 'START',
        label: 'Start',
        shortLabel: 'Start',
        defaultKey: 'Enter',
        defaultGamepadButton: 9,
      },
      {
        bit: 'SELECT',
        label: 'Select',
        shortLabel: 'Select',
        defaultKey: 'ShiftRight',
        defaultGamepadButton: 8,
      },
    ],
  },
  'snes-handheld': {
    id: 'snes-handheld',
    title: 'SNES / GBA / DS Standard',
    subtitle: 'Super Nintendo, Game Boy Advance, Nintendo DS, WonderSwan, 3DO',
    showShoulders: true,
    showTriggers: false,
    faceButtons: ['B', 'A', 'Y', 'X'],
    buttons: [
      ...DPAD_STANDARD,
      { bit: 'A', label: 'Button A', shortLabel: 'A', defaultKey: 'KeyZ', defaultGamepadButton: 1 },
      { bit: 'B', label: 'Button B', shortLabel: 'B', defaultKey: 'KeyX', defaultGamepadButton: 0 },
      { bit: 'X', label: 'Button X', shortLabel: 'X', defaultKey: 'KeyA', defaultGamepadButton: 3 },
      { bit: 'Y', label: 'Button Y', shortLabel: 'Y', defaultKey: 'KeyS', defaultGamepadButton: 2 },
      {
        bit: 'L',
        label: 'L Shoulder',
        shortLabel: 'L',
        defaultKey: 'KeyQ',
        defaultGamepadButton: 4,
      },
      {
        bit: 'R',
        label: 'R Shoulder',
        shortLabel: 'R',
        defaultKey: 'KeyW',
        defaultGamepadButton: 5,
      },
      {
        bit: 'START',
        label: 'Start',
        shortLabel: 'Start',
        defaultKey: 'Enter',
        defaultGamepadButton: 9,
      },
      {
        bit: 'SELECT',
        label: 'Select',
        shortLabel: 'Select',
        defaultKey: 'ShiftRight',
        defaultGamepadButton: 8,
      },
    ],
  },
  n64: {
    id: 'n64',
    title: 'Nintendo 64',
    subtitle: 'Analog stick via D-Pad, A/B, Z-Trigger, L/R, and C-Buttons',
    showShoulders: true,
    showTriggers: true,
    faceButtons: ['B', 'A', 'Y', 'X'],
    buttons: [
      {
        bit: 'UP',
        label: 'Stick / Pad Up',
        shortLabel: 'Up',
        defaultKey: 'ArrowUp',
        defaultGamepadButton: 12,
      },
      {
        bit: 'DOWN',
        label: 'Stick / Pad Down',
        shortLabel: 'Dn',
        defaultKey: 'ArrowDown',
        defaultGamepadButton: 13,
      },
      {
        bit: 'LEFT',
        label: 'Stick / Pad Left',
        shortLabel: 'Lt',
        defaultKey: 'ArrowLeft',
        defaultGamepadButton: 14,
      },
      {
        bit: 'RIGHT',
        label: 'Stick / Pad Right',
        shortLabel: 'Rt',
        defaultKey: 'ArrowRight',
        defaultGamepadButton: 15,
      },
      { bit: 'A', label: 'A Button', shortLabel: 'A', defaultKey: 'KeyZ', defaultGamepadButton: 0 },
      { bit: 'B', label: 'B Button', shortLabel: 'B', defaultKey: 'KeyX', defaultGamepadButton: 2 },
      {
        bit: 'L',
        label: 'Z Trigger',
        shortLabel: 'Z',
        defaultKey: 'KeyQ',
        defaultGamepadButton: 6,
      },
      {
        bit: 'R',
        label: 'R Shoulder',
        shortLabel: 'R',
        defaultKey: 'KeyW',
        defaultGamepadButton: 5,
      },
      { bit: 'X', label: 'C-Up', shortLabel: 'C-U', defaultKey: 'KeyI', defaultGamepadButton: 3 },
      { bit: 'Y', label: 'C-Left', shortLabel: 'C-L', defaultKey: 'KeyJ', defaultGamepadButton: 1 },
      {
        bit: 'L2',
        label: 'L Shoulder',
        shortLabel: 'L',
        defaultKey: 'KeyE',
        defaultGamepadButton: 4,
      },
      {
        bit: 'R2',
        label: 'C-Right',
        shortLabel: 'C-R',
        defaultKey: 'KeyL',
        defaultGamepadButton: 7,
      },
      {
        bit: 'R3',
        label: 'C-Down',
        shortLabel: 'C-D',
        defaultKey: 'KeyK',
        defaultGamepadButton: 11,
      },
      {
        bit: 'START',
        label: 'Start',
        shortLabel: 'Start',
        defaultKey: 'Enter',
        defaultGamepadButton: 9,
      },
    ],
  },
  playstation: {
    id: 'playstation',
    title: 'PlayStation / PSP',
    subtitle: 'Cross, Circle, Square, Triangle, L1/R1, L2/R2, Start & Select',
    showShoulders: true,
    showTriggers: true,
    faceButtons: ['B', 'A', 'Y', 'X'],
    buttons: [
      ...DPAD_STANDARD,
      {
        bit: 'B',
        label: 'Cross (X)',
        shortLabel: 'Cross',
        defaultKey: 'KeyZ',
        defaultGamepadButton: 0,
      },
      {
        bit: 'A',
        label: 'Circle (O)',
        shortLabel: 'Circle',
        defaultKey: 'KeyX',
        defaultGamepadButton: 1,
      },
      { bit: 'Y', label: 'Square', shortLabel: 'Sq', defaultKey: 'KeyA', defaultGamepadButton: 2 },
      {
        bit: 'X',
        label: 'Triangle',
        shortLabel: 'Tri',
        defaultKey: 'KeyS',
        defaultGamepadButton: 3,
      },
      {
        bit: 'L',
        label: 'L1 Shoulder',
        shortLabel: 'L1',
        defaultKey: 'KeyQ',
        defaultGamepadButton: 4,
      },
      {
        bit: 'R',
        label: 'R1 Shoulder',
        shortLabel: 'R1',
        defaultKey: 'KeyW',
        defaultGamepadButton: 5,
      },
      {
        bit: 'L2',
        label: 'L2 Trigger',
        shortLabel: 'L2',
        defaultKey: 'Digit1',
        defaultGamepadButton: 6,
      },
      {
        bit: 'R2',
        label: 'R2 Trigger',
        shortLabel: 'R2',
        defaultKey: 'Digit2',
        defaultGamepadButton: 7,
      },
      {
        bit: 'START',
        label: 'Start',
        shortLabel: 'Start',
        defaultKey: 'Enter',
        defaultGamepadButton: 9,
      },
      {
        bit: 'SELECT',
        label: 'Select',
        shortLabel: 'Select',
        defaultKey: 'ShiftRight',
        defaultGamepadButton: 8,
      },
    ],
  },
  'sega-6btn': {
    id: 'sega-6btn',
    title: 'Sega 6-Button / Arcade',
    subtitle: 'Genesis / Mega Drive, Sega CD, 32X, Saturn, Arcade Fight Pads',
    showShoulders: true,
    showTriggers: false,
    faceButtons: ['Y', 'B', 'A', 'X'],
    buttons: [
      ...DPAD_STANDARD,
      { bit: 'Y', label: 'Button A', shortLabel: 'A', defaultKey: 'KeyA', defaultGamepadButton: 2 },
      { bit: 'B', label: 'Button B', shortLabel: 'B', defaultKey: 'KeyZ', defaultGamepadButton: 0 },
      { bit: 'A', label: 'Button C', shortLabel: 'C', defaultKey: 'KeyX', defaultGamepadButton: 1 },
      { bit: 'L', label: 'Button X', shortLabel: 'X', defaultKey: 'KeyQ', defaultGamepadButton: 4 },
      { bit: 'X', label: 'Button Y', shortLabel: 'Y', defaultKey: 'KeyS', defaultGamepadButton: 3 },
      { bit: 'R', label: 'Button Z', shortLabel: 'Z', defaultKey: 'KeyW', defaultGamepadButton: 5 },
      {
        bit: 'START',
        label: 'Start',
        shortLabel: 'Start',
        defaultKey: 'Enter',
        defaultGamepadButton: 9,
      },
      {
        bit: 'SELECT',
        label: 'Mode / Coin',
        shortLabel: 'Mode',
        defaultKey: 'ShiftRight',
        defaultGamepadButton: 8,
      },
    ],
  },
};

export function resolveConsoleControlProfile(
  systemId: SystemId | null | undefined
): ConsoleControlProfile {
  if (!systemId) return CONSOLE_CONTROL_PROFILES['snes-handheld'];
  switch (systemId) {
    case 'nes':
    case 'gb':
    case 'gbc':
    case 'sms':
    case 'gg':
    case 'pce':
    case 'ngp':
    case 'a2600':
    case 'a5200':
    case 'a7800':
    case 'lynx':
    case 'coleco':
    case 'gw':
    case 'pokemini':
    case 'wasm4':
      return CONSOLE_CONTROL_PROFILES['classic-2btn'];
    case 'n64':
      return CONSOLE_CONTROL_PROFILES.n64;
    case 'ps1':
    case 'psp':
      return CONSOLE_CONTROL_PROFILES.playstation;
    case 'genesis':
    case 'segacd':
    case 'sega32x':
    case 'saturn':
    case 'arcade_cps1':
    case 'arcade_cps2':
    case 'arcade_neogeo':
    case 'arcade_mame':
      return CONSOLE_CONTROL_PROFILES['sega-6btn'];
    default:
      return CONSOLE_CONTROL_PROFILES['snes-handheld'];
  }
}

export function formatGamepadButtonName(index: number): string {
  const names: Record<number, string> = {
    0: 'South (A/Cross)',
    1: 'East (B/Circle)',
    2: 'West (X/Square)',
    3: 'North (Y/Tri)',
    4: 'LB / L1',
    5: 'RB / R1',
    6: 'LT / L2',
    7: 'RT / R2',
    8: 'Back / Select',
    9: 'Start / Menu',
    10: 'L3',
    11: 'R3',
    12: 'D-Up',
    13: 'D-Down',
    14: 'D-Left',
    15: 'D-Right',
  };
  return names[index] ?? `Btn ${index}`;
}
