export { SharedInputState } from './input-bitmask';
export {
  computeDualScreenRects,
  createDefaultTouchLayout,
  loadTouchLayout,
  saveTouchLayout,
} from './layout-profile';
export type {
  DualScreenViewportRect,
  SystemTouchLayout,
  TouchControlZoneId,
  TouchZoneGeometry,
} from './layout-profile';
export { computeMemoryBudget, MobileLifecycleGuard } from './lifecycle-guard';
export type {
  LifecycleFlushReason,
  MobileLifecycleCallbacks,
  MobileMemoryBudget,
} from './lifecycle-guard';
export { VirtualPadController } from './pointer-pad';
export type { VirtualPadOptions } from './pointer-pad';
