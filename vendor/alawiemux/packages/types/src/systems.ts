export type SystemId =
  | 'nes'
  | 'snes'
  | 'gb'
  | 'gbc'
  | 'gba'
  | 'vb'
  | 'n64'
  | 'nds'
  | '3ds'
  | 'pokemini'
  | 'gw'
  | 'sms'
  | 'genesis'
  | 'gg'
  | 'segacd'
  | 'sega32x'
  | 'saturn'
  | 'dreamcast'
  | 'ps1'
  | 'psp'
  | 'pce'
  | 'pcfx'
  | 'ngp'
  | 'wswan'
  | 'a2600'
  | 'a5200'
  | 'a7800'
  | 'lynx'
  | 'jaguar'
  | '3do'
  | 'coleco'
  | 'arcade_cps1'
  | 'arcade_cps2'
  | 'arcade_neogeo'
  | 'arcade_mame'
  | 'dos'
  | 'c64'
  | 'c128'
  | 'amiga'
  | 'msx'
  | 'zxspectrum'
  | 'scummvm'
  | 'tic80'
  | 'wasm4';

export type ControllerProfile =
  | 'dpad-2btn'
  | 'dpad-4btn'
  | 'dpad-6btn'
  | 'dual-shoulder'
  | 'analog-dual'
  | 'dual-screen-touch'
  | 'arcade-6btn'
  | 'keyboard-mouse';

export interface MagicByteRule {
  readonly offset: number;
  readonly hex: string;
  readonly description: string;
}

export interface BiosRequirement {
  readonly filename: string;
  readonly sha256: string;
  readonly required: boolean;
  readonly region: string;
}

export interface CoreManifestEntry {
  readonly id: SystemId;
  readonly name: string;
  readonly vendor: string;
  readonly releaseYear: number;
  readonly coreId: string;
  readonly coreUrl: string;
  readonly coreSha256: string;
  readonly extensions: readonly string[];
  readonly magicBytes: readonly MagicByteRule[];
  readonly bios: readonly BiosRequirement[];
  readonly controllerProfile: ControllerProfile;
  readonly dualScreen: boolean;
  readonly requiresThreads: boolean;
  readonly nativeResolution: readonly [number, number];
}

export interface CoreManifest {
  readonly schemaVersion: number;
  readonly updatedAt: string;
  readonly systems: readonly CoreManifestEntry[];
}

export interface CartridgeFingerprint {
  readonly sha256: string;
  readonly systemId: SystemId;
  readonly internalTitle: string;
  readonly region: string;
  readonly fileSize: number;
  readonly fileName: string;
  readonly matchedRule: string;
}
