import { INPUT_BIT } from '@alawiemux/types';
import type { SharedInputState } from './input-bitmask';
import { computeDualScreenRects } from './layout-profile';

const DPAD_BITS = INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT;

export interface VirtualPadOptions {
  readonly hapticsEnabled: boolean;
  readonly deadzone: number;
  readonly onInputMaskChange?: (mask: number) => void;
}

export class VirtualPadController {
  private readonly state: SharedInputState;
  private hapticsEnabled: boolean;
  private deadzone: number;
  private readonly onInputMaskChange: ((mask: number) => void) | undefined;
  private readonly activeButtonPointers = new Map<number, number>();
  private dpadPointerId: number | null = null;
  private analogPointerId: number | null = null;
  private touchScreenPointerId: number | null = null;

  constructor(state: SharedInputState, options: VirtualPadOptions) {
    this.state = state;
    this.hapticsEnabled = options.hapticsEnabled;
    this.deadzone = options.deadzone;
    this.onInputMaskChange = options.onInputMaskChange;
  }

  updateConfig(hapticsEnabled: boolean, deadzone: number): void {
    this.hapticsEnabled = hapticsEnabled;
    this.deadzone = deadzone;
  }

  handleButtonPointerDown(pointerId: number, bit: number): void {
    this.activeButtonPointers.set(pointerId, bit);
    const mask = this.state.pressBit(bit);
    this.triggerHaptic(10);
    this.onInputMaskChange?.(mask);
  }

  handleButtonPointerUp(pointerId: number): void {
    const bit = this.activeButtonPointers.get(pointerId);
    if (bit === undefined) {
      return;
    }
    this.activeButtonPointers.delete(pointerId);
    let stillHeld = false;
    for (const heldBit of this.activeButtonPointers.values()) {
      if (heldBit === bit) {
        stillHeld = true;
        break;
      }
    }
    if (!stillHeld) {
      const mask = this.state.releaseBit(bit);
      this.onInputMaskChange?.(mask);
    }
  }

  handleDpadPointer(
    type: 'down' | 'move' | 'up',
    pointerId: number,
    clientX: number,
    clientY: number,
    rect: DOMRect
  ): void {
    if (type === 'up') {
      if (this.dpadPointerId === pointerId) {
        this.dpadPointerId = null;
        const nextMask = this.state.getMask() & ~DPAD_BITS;
        this.state.setMask(nextMask);
        this.onInputMaskChange?.(nextMask);
      }
      return;
    }

    if (type === 'down') {
      this.dpadPointerId = pointerId;
      this.triggerHaptic(8);
    }
    if (this.dpadPointerId !== pointerId) {
      return;
    }

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = (clientX - cx) / Math.max(1, rect.width / 2);
    const dy = (clientY - cy) / Math.max(1, rect.height / 2);

    let dirBits = 0;
    if (Math.hypot(dx, dy) >= 0.22) {
      if (dy < -0.3) dirBits |= INPUT_BIT.UP;
      if (dy > 0.3) dirBits |= INPUT_BIT.DOWN;
      if (dx < -0.3) dirBits |= INPUT_BIT.LEFT;
      if (dx > 0.3) dirBits |= INPUT_BIT.RIGHT;
    }

    const baseMask = this.state.getMask() & ~DPAD_BITS;
    const nextMask = baseMask | dirBits;
    if (nextMask !== this.state.getMask()) {
      this.state.setMask(nextMask);
      this.onInputMaskChange?.(nextMask);
    }
  }

  handleAnalogPointer(
    type: 'down' | 'move' | 'up',
    pointerId: number,
    clientX: number,
    clientY: number,
    rect: DOMRect
  ): { readonly x: number; readonly y: number } {
    if (type === 'up') {
      if (this.analogPointerId === pointerId) {
        this.analogPointerId = null;
        this.state.setAnalog(0, 0, this.deadzone);
      }
      return { x: 0, y: 0 };
    }

    if (type === 'down') {
      this.analogPointerId = pointerId;
    }
    if (this.analogPointerId !== pointerId) {
      return this.state.getAnalog();
    }

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radius = Math.max(1, Math.min(rect.width, rect.height) / 2);
    const rawX = Math.max(-1, Math.min(1, (clientX - cx) / radius));
    const rawY = Math.max(-1, Math.min(1, (clientY - cy) / radius));
    this.state.setAnalog(rawX, rawY, this.deadzone);
    return this.state.getAnalog();
  }

  handleDualScreenTouch(
    type: 'down' | 'move' | 'up',
    pointerId: number,
    clientX: number,
    clientY: number,
    viewportRect: DOMRect
  ): boolean {
    if (type === 'up') {
      if (this.touchScreenPointerId === pointerId) {
        this.touchScreenPointerId = null;
        this.state.setTouch(false, 0, 0);
      }
      return false;
    }

    const localX = clientX - viewportRect.left;
    const localY = clientY - viewportRect.top;
    const layout = computeDualScreenRects(viewportRect.width, viewportRect.height);
    const b = layout.bottomScreen;

    const insideBottom =
      localX >= b.x && localX <= b.x + b.w && localY >= b.y && localY <= b.y + b.h;
    if (!insideBottom && type === 'down') {
      return false;
    }

    if (type === 'down') {
      this.touchScreenPointerId = pointerId;
    }
    if (this.touchScreenPointerId !== pointerId) {
      return false;
    }

    const normX = Math.max(0, Math.min(1, (localX - b.x) / Math.max(1, b.w)));
    const normY = Math.max(0, Math.min(1, (localY - b.y) / Math.max(1, b.h)));
    this.state.setTouch(true, normX, normY);
    return true;
  }

  releaseAll(): void {
    this.activeButtonPointers.clear();
    this.dpadPointerId = null;
    this.analogPointerId = null;
    this.touchScreenPointerId = null;
    this.state.clear();
    this.onInputMaskChange?.(0);
  }

  private triggerHaptic(durationMs: number): void {
    if (!this.hapticsEnabled || typeof navigator === 'undefined') {
      return;
    }
    if (typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(durationMs);
      } catch {
        // iOS Safari omits navigator.vibrate; silently skip.
      }
    }
  }
}
