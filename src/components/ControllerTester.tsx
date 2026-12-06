import React, { useEffect, useState } from 'react';
import { Gamepad2, Keyboard } from 'lucide-react';

interface ControllerTesterProps {
  compact?: boolean;
}

interface PadSnapshot {
  name: string;
  axes: [number, number];
  pressedButtons: number[];
}

const RETRO_KEYS: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'ArrowUp', label: 'UP' },
  { code: 'ArrowDown', label: 'DN' },
  { code: 'ArrowLeft', label: 'LF' },
  { code: 'ArrowRight', label: 'RT' },
  { code: 'KeyZ', label: 'B' },
  { code: 'KeyX', label: 'A' },
  { code: 'KeyA', label: 'Y' },
  { code: 'KeyS', label: 'X' },
  { code: 'KeyQ', label: 'L' },
  { code: 'KeyE', label: 'R' },
  { code: 'Enter', label: 'START' },
  { code: 'ShiftRight', label: 'SEL' },
];

export const ControllerTester: React.FC<ControllerTesterProps> = ({ compact = false }) => {
  const [pad, setPad] = useState<PadSnapshot | null>(null);
  const [activeKeys, setActiveKeys] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (RETRO_KEYS.some((k) => k.code === e.code)) {
        setActiveKeys((prev) => {
          if (prev.has(e.code)) return prev;
          const next = new Set(prev);
          next.add(e.code);
          return next;
        });
      }
    };
    const onUp = (e: KeyboardEvent) => {
      setActiveKeys((prev) => {
        if (!prev.has(e.code)) return prev;
        const next = new Set(prev);
        next.delete(e.code);
        return next;
      });
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);

    let rafId = 0;
    const poll = () => {
      const pads =
        typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
      const active = pads.find((g): g is Gamepad => Boolean(g && g.connected));
      if (active) {
        const pressed: number[] = [];
        for (let i = 0; i < Math.min(active.buttons.length, 16); i += 1) {
          if (active.buttons[i]?.pressed) pressed.push(i);
        }
        setPad({
          name: active.id.slice(0, 44),
          axes: [
            Number((active.axes[0] ?? 0).toFixed(2)),
            Number((active.axes[1] ?? 0).toFixed(2)),
          ],
          pressedButtons: pressed,
        });
      } else {
        setPad(null);
      }
      rafId = window.requestAnimationFrame(poll);
    };
    rafId = window.requestAnimationFrame(poll);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#F4F4F5] dark:text-[#F4F4F5] text-neutral-800">
          <Gamepad2 className="w-3.5 h-3.5 text-[#22C55E]" />
          <span className="text-neutral-900 dark:text-[#F4F4F5]">
            {pad ? pad.name : 'No USB/Bluetooth Gamepad Detected'}
          </span>
        </span>
        {pad && (
          <span className="text-[10px] tabular-nums text-neutral-500">
            Stick: {pad.axes[0]}, {pad.axes[1]}
          </span>
        )}
      </div>

      {pad && (
        <div className="flex flex-wrap items-center gap-1">
          {Array.from({ length: 16 }, (_, idx) => {
            const on = pad.pressedButtons.includes(idx);
            return (
              <span
                key={idx}
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums border ${
                  on
                    ? 'bg-[#22C55E] text-[#08090B] border-[#22C55E]'
                    : 'bg-neutral-100 dark:bg-[#101217] text-neutral-500 border-neutral-200 dark:border-white/10'
                }`}
              >
                B{idx}
              </span>
            );
          })}
        </div>
      )}

      {!compact && (
        <div className="pt-1 space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500">
            <Keyboard className="w-3.5 h-3.5" />
            <span>Keyboard Bindings Test (press any game key)</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {RETRO_KEYS.map((k) => {
              const on = activeKeys.has(k.code);
              return (
                <span
                  key={k.code}
                  className={`px-2 py-1 rounded text-[10px] font-semibold border transition-colors ${
                    on
                      ? 'bg-[#F97316] text-[#08090B] border-[#F97316]'
                      : 'bg-neutral-100 dark:bg-[#101217] text-neutral-500 border-neutral-200 dark:border-white/10'
                  }`}
                >
                  {k.label}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
