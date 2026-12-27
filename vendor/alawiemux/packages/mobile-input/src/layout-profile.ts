import type { SystemId } from '@alawiemux/types';

export type TouchControlZoneId = 'dpad' | 'analog' | 'action-ab' | 'shoulders' | 'meta';

export interface TouchZoneGeometry {
  readonly id: TouchControlZoneId;
  readonly label: string;
  readonly xPercent: number;
  readonly yPercent: number;
  readonly scale: number;
  readonly opacity: number;
}

export interface SystemTouchLayout {
  readonly systemId: SystemId;
  readonly hapticsEnabled: boolean;
  readonly deadzone: number;
  readonly zones: Readonly<Record<TouchControlZoneId, TouchZoneGeometry>>;
}

export interface DualScreenViewportRect {
  readonly orientation: 'portrait' | 'landscape';
  readonly topScreen: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
  readonly bottomScreen: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
}

const STORAGE_PREFIX = 'alawiemux.touch-layout.v2:';

export function createDefaultTouchLayout(systemId: SystemId): SystemTouchLayout {
  return {
    systemId,
    hapticsEnabled: true,
    deadzone: 0.14,
    zones: {
      dpad: { id: 'dpad', label: 'D-Pad', xPercent: 22, yPercent: 72, scale: 1.05, opacity: 0.9 },
      analog: {
        id: 'analog',
        label: 'Analog Stick',
        xPercent: 22,
        yPercent: 56,
        scale: 0.9,
        opacity: 0.8,
      },
      'action-ab': {
        id: 'action-ab',
        label: 'A / B / X / Y',
        xPercent: 78,
        yPercent: 72,
        scale: 1.05,
        opacity: 0.9,
      },
      shoulders: {
        id: 'shoulders',
        label: 'L / R',
        xPercent: 50,
        yPercent: 53,
        scale: 1,
        opacity: 0.85,
      },
      meta: {
        id: 'meta',
        label: 'Select / Start',
        xPercent: 50,
        yPercent: 90,
        scale: 0.95,
        opacity: 0.85,
      },
    },
  };
}

export function loadTouchLayout(systemId: SystemId): SystemTouchLayout {
  if (typeof localStorage === 'undefined') {
    return createDefaultTouchLayout(systemId);
  }
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${systemId}`);
    if (raw === null) {
      return createDefaultTouchLayout(systemId);
    }
    const parsed = JSON.parse(raw) as Partial<SystemTouchLayout>;
    const defaults = createDefaultTouchLayout(systemId);
    return {
      systemId,
      hapticsEnabled:
        typeof parsed.hapticsEnabled === 'boolean'
          ? parsed.hapticsEnabled
          : defaults.hapticsEnabled,
      deadzone:
        typeof parsed.deadzone === 'number'
          ? Math.max(0.05, Math.min(0.45, parsed.deadzone))
          : defaults.deadzone,
      zones: parsed.zones ? { ...defaults.zones, ...parsed.zones } : defaults.zones,
    };
  } catch {
    return createDefaultTouchLayout(systemId);
  }
}

export function saveTouchLayout(layout: SystemTouchLayout): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${layout.systemId}`, JSON.stringify(layout));
  } catch {
    // Ignore storage quota errors in restricted WebViews.
  }
}

export function computeDualScreenRects(
  containerWidth: number,
  containerHeight: number
): DualScreenViewportRect {
  const isPortrait = containerHeight >= containerWidth;
  if (isPortrait) {
    const halfH = Math.floor(containerHeight / 2);
    return {
      orientation: 'portrait',
      topScreen: { x: 0, y: 0, w: containerWidth, h: halfH },
      bottomScreen: { x: 0, y: halfH, w: containerWidth, h: containerHeight - halfH },
    };
  }
  const topW = Math.floor(containerWidth * 0.58);
  const bottomW = containerWidth - topW;
  return {
    orientation: 'landscape',
    topScreen: { x: 0, y: 0, w: topW, h: containerHeight },
    bottomScreen: { x: topW, y: 0, w: bottomW, h: containerHeight },
  };
}
