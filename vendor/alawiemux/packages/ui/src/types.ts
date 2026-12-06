import type { ReactNode } from 'react';
import type { AlawiEMUx, CartridgeLoadInput } from '@alawiemux/sdk';
import type {
  AspectMode,
  CartridgeFingerprint,
  EngineState,
  FastForwardSpeed,
  PerformanceMode,
  ShaderId,
  WatermarkMode,
} from '@alawiemux/types';

export type BottomBarCategoryId = 'play-pause' | 'game' | 'display' | 'audio' | 'settings';

export type BottomBarButtonId =
  | 'play-pause'
  | 'save-state'
  | 'load-state'
  | 'rewind'
  | 'fast-forward'
  | 'volume'
  | 'shaders'
  | 'fullscreen'
  | 'menu';

export const DEFAULT_BOTTOM_BAR_GROUPS: readonly BottomBarCategoryId[] = [
  'play-pause',
  'game',
  'display',
  'audio',
  'settings',
];

export const DEFAULT_BOTTOM_BAR_BUTTONS: readonly BottomBarButtonId[] = [
  'play-pause',
  'save-state',
  'load-state',
  'rewind',
  'fast-forward',
  'volume',
  'shaders',
  'fullscreen',
  'menu',
];

export type ConsoleMenuTabId = 'saves' | 'visuals' | 'controls' | 'cheats' | 'firmware';

export interface PlayerActionContext {
  readonly engine: AlawiEMUx;
  readonly state: EngineState;
  readonly fingerprint: CartridgeFingerprint | null;
  readonly openMenu: (tab?: ConsoleMenuTabId) => void;
  readonly closeMenu: () => void;
  readonly toggleFullscreen: () => Promise<void>;
}

export interface CustomBarAction {
  readonly id: string;
  readonly label: string;
  readonly title?: string;
  readonly icon?: ReactNode;
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly onClick: (ctx: PlayerActionContext) => void | Promise<void>;
}

export interface BottomBarConfig {
  readonly enabled?: boolean;
  readonly autoHideMs?: number;
  readonly groups?: readonly BottomBarCategoryId[];
  readonly buttons?: readonly BottomBarButtonId[];
  readonly customButtons?: readonly CustomBarAction[];
}

export interface PlayerThemeConfig {
  readonly accentColor?: string;
  readonly surfaceColor?: string;
  readonly borderRadius?: string;
  readonly compact?: boolean;
  readonly mode?: 'dark' | 'light';
}

export interface AlawiPlayerProps {
  readonly rom?: CartridgeLoadInput;
  readonly autoStartDemo?: boolean;
  readonly performanceMode?: PerformanceMode;
  readonly watermark?: WatermarkMode;
  readonly initialShader?: ShaderId;
  readonly initialAspect?: AspectMode;
  readonly logoSrc?: string;
  readonly brandName?: string;
  readonly bottomBar?: BottomBarConfig;
  readonly theme?: PlayerThemeConfig;
  readonly fullViewport?: boolean;
  readonly showBootPreloader?: boolean;
  readonly previewTouchOverlay?: boolean;
  readonly className?: string;
  readonly onEngineReady?: (engine: AlawiEMUx) => void;
  readonly onCartridgeLoaded?: (fingerprint: CartridgeFingerprint) => void;
  readonly onStateChange?: (state: EngineState) => void;
}

export type MountAlawiPlayerOptions = AlawiPlayerProps;

export interface AlawiPlayerHandle {
  update: (nextOptions: Partial<MountAlawiPlayerOptions>) => void;
  destroy: () => void;
  getEngine: () => AlawiEMUx | null;
}

export type PlayerAspectChoice = 'native' | '4:3' | 'fill';
export type PlayerSpeedOption = FastForwardSpeed;
