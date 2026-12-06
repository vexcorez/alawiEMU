export interface MobileMemoryBudget {
  readonly deviceMemoryGb: number | null;
  readonly maxRewindFrames: number;
  readonly constrained: boolean;
}

export type LifecycleFlushReason = 'pagehide' | 'visibilitychange' | 'freeze';

export interface MobileLifecycleCallbacks {
  onFlushSram(reason: LifecycleFlushReason): void;
  onSuspend?(): void;
  onResume?(): void;
}

export function computeMemoryBudget(): MobileMemoryBudget {
  if (typeof navigator === 'undefined') {
    return { deviceMemoryGb: null, maxRewindFrames: 600, constrained: false };
  }
  const navWithMem = navigator as Navigator & { deviceMemory?: number };
  const gb = typeof navWithMem.deviceMemory === 'number' ? navWithMem.deviceMemory : null;

  if (gb !== null && gb <= 2) {
    return { deviceMemoryGb: gb, maxRewindFrames: 60, constrained: true };
  }
  if (gb !== null && gb <= 4) {
    return { deviceMemoryGb: gb, maxRewindFrames: 180, constrained: true };
  }
  return { deviceMemoryGb: gb, maxRewindFrames: 600, constrained: false };
}

export class MobileLifecycleGuard {
  private readonly callbacks: MobileLifecycleCallbacks;
  private bound = false;

  constructor(callbacks: MobileLifecycleCallbacks) {
    this.callbacks = callbacks;
  }

  attach(): void {
    if (this.bound || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }
    this.bound = true;
    // iOS Safari and Android Chrome PWAs can kill background tabs without firing beforeunload;
    // pagehide + visibilitychange + freeze form the complete flush lifecycle guard.
    window.addEventListener('pagehide', this.handlePageHide, { capture: true });
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    document.addEventListener('freeze', this.handleFreeze);
  }

  detach(): void {
    if (!this.bound || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }
    this.bound = false;
    window.removeEventListener('pagehide', this.handlePageHide, { capture: true });
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    document.removeEventListener('freeze', this.handleFreeze);
  }

  private readonly handlePageHide = (): void => {
    this.callbacks.onFlushSram('pagehide');
    this.callbacks.onSuspend?.();
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      this.callbacks.onFlushSram('visibilitychange');
      this.callbacks.onSuspend?.();
    } else if (document.visibilityState === 'visible') {
      this.callbacks.onResume?.();
    }
  };

  private readonly handleFreeze = (): void => {
    this.callbacks.onFlushSram('freeze');
    this.callbacks.onSuspend?.();
  };
}
