import { useState } from 'react';
import { motion } from 'motion/react';
import { Gamepad2, Keyboard, RotateCcw, Smartphone } from 'lucide-react';
import type { SystemTouchLayout } from '@alawiemux/mobile-input';
import type { InputBitName } from '@alawiemux/types';
import {
  CONSOLE_CONTROL_PROFILES,
  formatGamepadButtonName,
  type ConsoleControlFamilyId,
  type ConsoleControlProfile,
} from '../../controls/consoleProfiles';
import type { CaptureTarget, StoredProfileBindings } from '../../hooks/usePlayerInputs';

interface ControlsMenuTabProps {
  readonly activeFamily: ConsoleControlFamilyId;
  readonly selectedFamily: ConsoleControlFamilyId;
  readonly editedProfile: ConsoleControlProfile;
  readonly editedBindings: StoredProfileBindings;
  readonly captureTarget: CaptureTarget | null;
  readonly gamepadConnected: string | null;
  readonly isTouchDevice: boolean;
  readonly touchLayout: SystemTouchLayout;
  readonly onSelectFamily: (family: ConsoleControlFamilyId) => void;
  readonly onStartCapture: (target: CaptureTarget | null) => void;
  readonly onResetFamilyBindings: (family: ConsoleControlFamilyId) => void;
  readonly onStartTouchEdit: () => void;
  readonly onTouchOpacityChange: (opacity: number) => void;
  readonly onTouchScaleChange: (scale: number) => void;
  readonly onTouchHapticsChange: (enabled: boolean) => void;
  readonly onResetTouchLayout: () => void;
}

const FAMILY_ORDER: readonly {
  readonly id: ConsoleControlFamilyId;
  readonly shortTitle: string;
}[] = [
  { id: 'classic-2btn', shortTitle: 'NES / GB' },
  { id: 'snes-handheld', shortTitle: 'SNES / GBA / DS' },
  { id: 'n64', shortTitle: 'N64' },
  { id: 'playstation', shortTitle: 'PlayStation' },
  { id: 'sega-6btn', shortTitle: 'Sega 6-Btn' },
];

function formatKeyCode(code: string | undefined): string {
  if (!code) return 'Unbound';
  return code
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace(/^Arrow/, '')
    .replace(/^ShiftRight$/, 'R-Shift')
    .replace(/^ShiftLeft$/, 'L-Shift');
}

export function ControlsMenuTab({
  activeFamily,
  selectedFamily,
  editedProfile,
  editedBindings,
  captureTarget,
  gamepadConnected,
  isTouchDevice,
  touchLayout,
  onSelectFamily,
  onStartCapture,
  onResetFamilyBindings,
  onStartTouchEdit,
  onTouchOpacityChange,
  onTouchScaleChange,
  onTouchHapticsChange,
  onResetTouchLayout,
}: ControlsMenuTabProps) {
  const [deviceTab, setDeviceTab] = useState<'keyboard' | 'gamepad'>('keyboard');
  const opacityPct = Math.round(touchLayout.zones.dpad.opacity * 100);
  const scalePct = Math.round(touchLayout.zones.dpad.scale * 100);

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Controls</h3>
            <p className="text-xs text-[#98AAA3]">Per-system keyboard and gamepad bindings.</p>
          </div>
          <button
            type="button"
            onClick={() => onResetFamilyBindings(selectedFamily)}
            className="liquid-glass-btn inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-white/14 bg-white/8 px-3 text-xs text-white/85 hover:bg-white/15"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Reset Standard</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {FAMILY_ORDER.map((item) => {
            const selected = selectedFamily === item.id;
            const isCurrentCart = activeFamily === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onStartCapture(null);
                  onSelectFamily(item.id);
                }}
                className={`liquid-glass-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  selected
                    ? 'bg-[var(--emu-accent,#34D399)] font-semibold text-[#06120D]'
                    : 'border border-white/10 bg-white/[0.05] text-white/80 hover:bg-white/12'
                }`}
              >
                <span>{item.shortTitle}</span>
                {isCurrentCart && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      selected ? 'bg-[#06120D]' : 'bg-[var(--emu-accent,#34D399)]'
                    }`}
                    title="Active console profile"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="rounded-[22px] border border-white/10 bg-white/[0.04] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">
                {CONSOLE_CONTROL_PROFILES[selectedFamily].title}
              </div>
              <div className="text-[11px] text-[#98AAA3]">{editedProfile.subtitle}</div>
            </div>

            <div className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-black/30 p-1">
              {(['keyboard', 'gamepad'] as const).map((mode) => {
                const active = deviceTab === mode;
                const Icon = mode === 'keyboard' ? Keyboard : Gamepad2;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      onStartCapture(null);
                      setDeviceTab(mode);
                    }}
                    className="relative inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-xs font-medium text-white"
                  >
                    {active && (
                      <motion.span
                        layoutId="controls-device-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-full bg-white/18 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5" strokeWidth={1.75} />
                    <span className="relative z-10 capitalize">{mode}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {deviceTab === 'gamepad' && (
            <div className="mb-3 rounded-2xl border border-white/10 bg-black/25 px-3 py-2 text-[11px] text-[#98AAA3]">
              {gamepadConnected !== null
                ? `Connected controller: ${gamepadConnected}. Tap any button below then press a controller button to remap.`
                : 'Connect any USB or Bluetooth controller (Xbox, DualSense, Switch Pro). Press Start+Select or L3+R3 to open settings.'}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {editedProfile.buttons.map((btn) => {
              const listening =
                captureTarget !== null &&
                captureTarget.device === deviceTab &&
                captureTarget.bit === btn.bit;
              const currentValue =
                deviceTab === 'keyboard'
                  ? formatKeyCode(editedBindings.keys[btn.bit])
                  : formatGamepadButtonName(
                      editedBindings.gamepad[btn.bit] ?? btn.defaultGamepadButton
                    );

              const handleClick = () => {
                if (listening) {
                  onStartCapture(null);
                } else {
                  onStartCapture({ device: deviceTab, bit: btn.bit as InputBitName });
                }
              };

              return (
                <button
                  key={btn.bit}
                  type="button"
                  onClick={handleClick}
                  className={`liquid-glass-btn flex min-h-[42px] items-center justify-between rounded-2xl border px-3 text-xs ${
                    listening
                      ? 'border-[var(--emu-accent,#34D399)] bg-[var(--emu-accent,#34D399)]/15 text-white'
                      : 'border-white/10 bg-white/[0.04] text-white/85 hover:border-white/22 hover:bg-white/[0.09]'
                  }`}
                >
                  <span className="font-medium">{btn.label}</span>
                  <kbd className="rounded-full bg-black/35 px-2.5 py-1 font-mono text-[11px] font-medium text-white">
                    {listening
                      ? deviceTab === 'keyboard'
                        ? 'Press key...'
                        : 'Press button...'
                      : currentValue}
                  </kbd>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {isTouchDevice ? (
        <div className="space-y-3 rounded-[22px] border border-white/10 bg-white/[0.04] p-4">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[var(--emu-accent,#34D399)]" strokeWidth={1.75} />
            <div>
              <h3 className="text-sm font-semibold text-white">Touch Controls</h3>
              <p className="text-xs text-[#98AAA3]">
                Detected touch hardware. Customize button opacity, scale, haptics, and positions.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 rounded-2xl border border-white/10 bg-black/25 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-white">Opacity</span>
                <span className="font-mono text-[#98AAA3] tabular-nums">{opacityPct}%</span>
              </div>
              <input
                type="range"
                min={25}
                max={100}
                value={opacityPct}
                onChange={(e) => onTouchOpacityChange(Number(e.target.value) / 100)}
                className="w-full cursor-pointer accent-[var(--emu-accent,#34D399)]"
              />
            </label>

            <label className="space-y-1.5 rounded-2xl border border-white/10 bg-black/25 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-white">Button Size</span>
                <span className="font-mono text-[#98AAA3] tabular-nums">{scalePct}%</span>
              </div>
              <input
                type="range"
                min={75}
                max={135}
                value={scalePct}
                onChange={(e) => onTouchScaleChange(Number(e.target.value) / 100)}
                className="w-full cursor-pointer accent-[var(--emu-accent,#34D399)]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onStartTouchEdit}
              className="liquid-glass-btn min-h-[38px] rounded-full bg-[var(--emu-accent,#34D399)] px-4 text-xs font-semibold text-[#06120D]"
            >
              Drag &amp; Reposition Buttons
            </button>

            <button
              type="button"
              onClick={() => onTouchHapticsChange(!touchLayout.hapticsEnabled)}
              className={`liquid-glass-btn min-h-[38px] rounded-full border px-3.5 text-xs font-medium ${
                touchLayout.hapticsEnabled
                  ? 'border-[var(--emu-accent,#34D399)]/60 bg-[var(--emu-accent,#34D399)]/15 text-white'
                  : 'border-white/12 bg-white/6 text-white/70'
              }`}
            >
              Vibration: {touchLayout.hapticsEnabled ? 'On' : 'Off'}
            </button>

            <button
              type="button"
              onClick={onResetTouchLayout}
              className="liquid-glass-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/12 bg-white/6 px-3.5 text-xs text-white/80 hover:bg-white/12"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Reset Layout</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2.5 rounded-[20px] border border-white/10 bg-white/[0.03] px-4 py-3 text-xs text-[#98AAA3]">
          <Smartphone className="h-4 w-4 shrink-0 text-white/55" strokeWidth={1.75} />
          <span>On-screen touch controls activate automatically on phones and tablets.</span>
        </div>
      )}
    </div>
  );
}
