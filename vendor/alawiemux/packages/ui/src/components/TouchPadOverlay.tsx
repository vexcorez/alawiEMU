import { useEffect, useRef } from 'react';
import {
  SharedInputState,
  VirtualPadController,
  type SystemTouchLayout,
  type TouchControlZoneId,
  type TouchZoneGeometry,
} from '@alawiemux/mobile-input';
import { INPUT_BIT, type InputBitName } from '@alawiemux/types';
import type { ConsoleControlProfile } from '../controls/consoleProfiles';

interface TouchPadOverlayProps {
  readonly visible: boolean;
  readonly editing: boolean;
  readonly landscape: boolean;
  readonly layout: SystemTouchLayout;
  readonly profile: ConsoleControlProfile;
  readonly inputState?: SharedInputState;
  readonly onInputMaskChange: (mask: number) => void;
  readonly onUpdateZone: (zoneId: TouchControlZoneId, patch: Partial<TouchZoneGeometry>) => void;
  readonly onDoneEditing: () => void;
}

export function TouchPadOverlay({
  visible,
  editing,
  landscape,
  layout,
  profile,
  inputState,
  onInputMaskChange,
  onUpdateZone,
  onDoneEditing,
}: TouchPadOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<VirtualPadController | null>(null);
  const draggingRef = useRef<{ zone: TouchControlZoneId; rect: DOMRect } | null>(null);
  const onMaskRef = useRef(onInputMaskChange);
  onMaskRef.current = onInputMaskChange;

  useEffect(() => {
    const state = inputState ?? new SharedInputState();
    const controller = new VirtualPadController(state, {
      hapticsEnabled: layout.hapticsEnabled,
      deadzone: layout.deadzone,
      onInputMaskChange: (mask) => onMaskRef.current(mask),
    });
    controllerRef.current = controller;
    return () => {
      controller.releaseAll();
      controllerRef.current = null;
    };
  }, [inputState]);

  useEffect(() => {
    controllerRef.current?.updateConfig(layout.hapticsEnabled, layout.deadzone);
  }, [layout.hapticsEnabled, layout.deadzone]);

  if (!visible) return null;

  const landscapeOpacityScale = landscape && !editing ? 0.8 : 1;

  const beginDrag = (zone: TouchControlZoneId, e: React.PointerEvent) => {
    if (!editing || containerRef.current === null) return;
    e.preventDefault();
    e.stopPropagation();
    draggingRef.current = { zone, rect: containerRef.current.getBoundingClientRect() };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const moveDrag = (e: React.PointerEvent) => {
    const drag = draggingRef.current;
    if (drag === null) return;
    const xPercent = Math.max(
      8,
      Math.min(92, ((e.clientX - drag.rect.left) / drag.rect.width) * 100)
    );
    const yPercent = Math.max(
      10,
      Math.min(86, ((e.clientY - drag.rect.top) / drag.rect.height) * 100)
    );
    onUpdateZone(drag.zone, { xPercent: Math.round(xPercent), yPercent: Math.round(yPercent) });
  };

  const endDrag = () => {
    draggingRef.current = null;
  };

  const bindTouchBit = (bit: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (editing) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      controllerRef.current?.handleButtonPointerDown(e.pointerId, bit);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (editing) return;
      e.preventDefault();
      controllerRef.current?.handleButtonPointerUp(e.pointerId);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      controllerRef.current?.handleButtonPointerUp(e.pointerId);
    },
  });

  const labelFor = (bit: InputBitName, fallback: string) =>
    profile.buttons.find((b) => b.bit === bit)?.shortLabel ?? fallback;

  const zoneStyle = (z: TouchZoneGeometry, override?: { x?: number; y?: number }) => ({
    left: `${override?.x ?? z.xPercent}%`,
    top: `${Math.min(override?.y ?? z.yPercent, 92)}%`,
    opacity: z.opacity * landscapeOpacityScale,
    transform: `translate(-50%, -50%) scale(${z.scale})`,
  });

  const dpad = layout.zones.dpad;
  const abxy = layout.zones['action-ab'];
  const shoulders = layout.zones.shoulders;
  const meta = layout.zones.meta;
  const isTwoButton = profile.faceButtons.length <= 2;

  return (
    <div
      ref={containerRef}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      className={`absolute inset-0 z-10 select-none ${
        editing ? 'pointer-events-auto bg-black/45 backdrop-blur-xs' : 'pointer-events-none'
      }`}
      style={{
        touchAction: 'none',
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
      }}
    >
      {/* Delta-style matte handheld controller deck backdrop in portrait */}
      {!landscape && !editing && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[48%] inset-x-0 bottom-0 bg-gradient-to-b from-transparent via-[#0E1015]/88 to-[#08090B] border-t border-white/[0.06]"
        />
      )}

      {editing && (
        <div className="liquid-glass pointer-events-auto absolute top-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-full px-4 py-2 text-xs text-white">
          <span>Drag controls to reposition</span>
          <button
            type="button"
            onClick={onDoneEditing}
            className="liquid-glass-btn min-h-[32px] rounded-full bg-[var(--emu-accent,#34D399)] px-3.5 text-xs font-semibold text-[#06120D]"
          >
            Done
          </button>
        </div>
      )}

      {profile.showShoulders && (
        <div
          onPointerDown={(e) => beginDrag('shoulders', e)}
          style={zoneStyle(shoulders, landscape ? { x: 50, y: 15 } : undefined)}
          className={`pointer-events-auto absolute flex w-[90%] max-w-[600px] justify-between ${
            editing
              ? 'cursor-move rounded-3xl border border-dashed border-[var(--emu-accent,#34D399)] p-1.5'
              : ''
          }`}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              {...bindTouchBit(INPUT_BIT.L)}
              className="liquid-glass-pad min-h-[42px] min-w-[72px] rounded-full text-xs font-semibold text-white"
            >
              {labelFor('L', 'L')}
            </button>
            {profile.showTriggers && (
              <button
                type="button"
                {...bindTouchBit(INPUT_BIT.L2)}
                className="liquid-glass-pad min-h-[38px] min-w-[54px] rounded-full text-[11px] font-semibold text-white/85"
              >
                {labelFor('L2', 'L2')}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {profile.showTriggers && (
              <button
                type="button"
                {...bindTouchBit(INPUT_BIT.R2)}
                className="liquid-glass-pad min-h-[38px] min-w-[54px] rounded-full text-[11px] font-semibold text-white/85"
              >
                {labelFor('R2', 'R2')}
              </button>
            )}
            <button
              type="button"
              {...bindTouchBit(INPUT_BIT.R)}
              className="liquid-glass-pad min-h-[42px] min-w-[72px] rounded-full text-xs font-semibold text-white"
            >
              {labelFor('R', 'R')}
            </button>
          </div>
        </div>
      )}

      <div
        onPointerDown={(e) => beginDrag('dpad', e)}
        style={zoneStyle(dpad, landscape ? { x: 14, y: 70 } : undefined)}
        className={`pointer-events-auto absolute grid grid-cols-3 gap-1 ${
          editing
            ? 'cursor-move rounded-3xl border border-dashed border-[var(--emu-accent,#34D399)] p-2'
            : ''
        }`}
      >
        <div />
        <button
          type="button"
          aria-label="D-Pad Up"
          {...bindTouchBit(INPUT_BIT.UP)}
          className="liquid-glass-pad flex min-h-[52px] min-w-[52px] items-center justify-center rounded-2xl text-sm font-semibold text-white"
        >
          ▲
        </button>
        <div />
        <button
          type="button"
          aria-label="D-Pad Left"
          {...bindTouchBit(INPUT_BIT.LEFT)}
          className="liquid-glass-pad flex min-h-[52px] min-w-[52px] items-center justify-center rounded-2xl text-sm font-semibold text-white"
        >
          ◀
        </button>
        <div className="min-h-[52px] min-w-[52px] rounded-full bg-white/6" />
        <button
          type="button"
          aria-label="D-Pad Right"
          {...bindTouchBit(INPUT_BIT.RIGHT)}
          className="liquid-glass-pad flex min-h-[52px] min-w-[52px] items-center justify-center rounded-2xl text-sm font-semibold text-white"
        >
          ▶
        </button>
        <div />
        <button
          type="button"
          aria-label="D-Pad Down"
          {...bindTouchBit(INPUT_BIT.DOWN)}
          className="liquid-glass-pad flex min-h-[52px] min-w-[52px] items-center justify-center rounded-2xl text-sm font-semibold text-white"
        >
          ▼
        </button>
        <div />
      </div>

      <div
        onPointerDown={(e) => beginDrag('action-ab', e)}
        style={zoneStyle(abxy, landscape ? { x: 86, y: 70 } : undefined)}
        className={`pointer-events-auto absolute ${
          isTwoButton ? 'flex items-center gap-4' : 'grid grid-cols-3 gap-2'
        } ${
          editing
            ? 'cursor-move rounded-3xl border border-dashed border-[var(--emu-accent,#34D399)] p-2'
            : ''
        }`}
      >
        {isTwoButton ? (
          <>
            <button
              type="button"
              {...bindTouchBit(INPUT_BIT.B)}
              className="liquid-glass-pad mt-5 flex h-16 w-16 items-center justify-center rounded-full text-base font-bold text-white"
            >
              {labelFor('B', 'B')}
            </button>
            <button
              type="button"
              {...bindTouchBit(INPUT_BIT.A)}
              className="liquid-glass-pad -mt-5 flex h-16 w-16 items-center justify-center rounded-full border-[var(--emu-accent,#34D399)]/60 text-base font-bold text-[var(--emu-accent,#34D399)]"
            >
              {labelFor('A', 'A')}
            </button>
          </>
        ) : (
          <>
            <div />
            <button
              type="button"
              {...bindTouchBit(INPUT_BIT.X)}
              className="liquid-glass-pad flex h-14 w-14 items-center justify-center rounded-full text-sm font-semibold text-white"
            >
              {labelFor('X', 'X')}
            </button>
            <div />
            <button
              type="button"
              {...bindTouchBit(INPUT_BIT.Y)}
              className="liquid-glass-pad flex h-14 w-14 items-center justify-center rounded-full text-sm font-semibold text-white"
            >
              {labelFor('Y', 'Y')}
            </button>
            <div />
            <button
              type="button"
              {...bindTouchBit(INPUT_BIT.A)}
              className="liquid-glass-pad flex h-14 w-14 items-center justify-center rounded-full border-[var(--emu-accent,#34D399)]/60 text-sm font-bold text-[var(--emu-accent,#34D399)]"
            >
              {labelFor('A', 'A')}
            </button>
            <div />
            <button
              type="button"
              {...bindTouchBit(INPUT_BIT.B)}
              className="liquid-glass-pad flex h-14 w-14 items-center justify-center rounded-full text-sm font-semibold text-white"
            >
              {labelFor('B', 'B')}
            </button>
            <div />
          </>
        )}
      </div>

      <div
        onPointerDown={(e) => beginDrag('meta', e)}
        style={{
          left: `${meta.xPercent}%`,
          top: `${Math.min(landscape ? 90 : meta.yPercent, 93)}%`,
          opacity: meta.opacity * landscapeOpacityScale,
          transform: `translate(-50%, -50%) scale(${meta.scale})`,
        }}
        className={`pointer-events-auto absolute flex items-center gap-4 ${
          editing
            ? 'cursor-move rounded-full border border-dashed border-[var(--emu-accent,#34D399)] p-1.5'
            : ''
        }`}
      >
        <button
          type="button"
          {...bindTouchBit(INPUT_BIT.SELECT)}
          className="liquid-glass-pad min-h-[38px] min-w-[74px] rounded-full text-[11px] font-semibold tracking-wide text-white/90"
        >
          {labelFor('SELECT', 'Select')}
        </button>
        <button
          type="button"
          {...bindTouchBit(INPUT_BIT.START)}
          className="liquid-glass-pad min-h-[38px] min-w-[74px] rounded-full text-[11px] font-semibold tracking-wide text-white/90"
        >
          {labelFor('START', 'Start')}
        </button>
      </div>
    </div>
  );
}
