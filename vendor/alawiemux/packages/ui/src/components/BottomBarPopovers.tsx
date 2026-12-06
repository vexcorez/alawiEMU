import { AnimatePresence, motion } from 'motion/react';
import {
  Disc3,
  FastForward,
  FolderOpen,
  Maximize2,
  Minimize2,
  RotateCcw,
  Save,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { FastForwardSpeed, ShaderId } from '@alawiemux/types';
import type { ConsoleMenuTabId, PlayerAspectChoice } from '../types';

export type OpenPopover = 'game' | 'display' | 'audio' | null;

interface BottomBarPopoversProps {
  readonly popover: OpenPopover;
  readonly hasCartridge: boolean;
  readonly rewindAllowed: boolean;
  readonly fastForwardSpeed: FastForwardSpeed;
  readonly muted: boolean;
  readonly volume: number;
  readonly activeShader: ShaderId;
  readonly aspectMode: PlayerAspectChoice;
  readonly isFullscreen: boolean;
  readonly onClose: () => void;
  readonly onQuickSave: () => void;
  readonly onQuickLoad: () => void;
  readonly onRewind: () => void;
  readonly onCycleFastForward: () => void;
  readonly onResetGame: () => void;
  readonly onOpenRomPicker: () => void;
  readonly onToggleMute: () => void;
  readonly onVolumeChange: (value: number) => void;
  readonly onSelectShader: (shader: ShaderId) => void;
  readonly onSelectAspect: (aspect: PlayerAspectChoice) => void;
  readonly onToggleFullscreen: () => void;
  readonly onOpenMenu: (tab?: ConsoleMenuTabId) => void;
}

const SPRING_POPOVER = { type: 'spring', stiffness: 420, damping: 30 } as const;

export function BottomBarPopovers({
  popover,
  hasCartridge,
  rewindAllowed,
  fastForwardSpeed,
  muted,
  volume,
  activeShader,
  aspectMode,
  isFullscreen,
  onClose,
  onQuickSave,
  onQuickLoad,
  onRewind,
  onCycleFastForward,
  onResetGame,
  onOpenRomPicker,
  onToggleMute,
  onVolumeChange,
  onSelectShader,
  onSelectAspect,
  onToggleFullscreen,
  onOpenMenu,
}: BottomBarPopoversProps) {
  return (
    <AnimatePresence>
      {popover === 'game' && (
        <motion.div
          key="popover-game"
          initial={{ opacity: 0, y: 12, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.95 }}
          transition={SPRING_POPOVER}
          className="liquid-glass-sheet pointer-events-auto mb-2.5 w-full max-w-sm rounded-[26px] p-2.5"
        >
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={!hasCartridge}
              onClick={() => {
                onQuickSave();
                onClose();
              }}
              className="liquid-glass-btn flex min-h-[44px] items-center gap-2.5 rounded-2xl bg-white/6 px-3.5 text-left text-xs font-medium text-white hover:bg-white/14 disabled:opacity-35"
            >
              <Save className="h-4 w-4 text-[var(--emu-accent,#34D399)]" strokeWidth={1.75} />
              <span>Quick Save</span>
            </button>

            <button
              type="button"
              disabled={!hasCartridge}
              onClick={() => {
                onQuickLoad();
                onClose();
              }}
              className="liquid-glass-btn flex min-h-[44px] items-center gap-2.5 rounded-2xl bg-white/6 px-3.5 text-left text-xs font-medium text-white hover:bg-white/14 disabled:opacity-35"
            >
              <Upload className="h-4 w-4 text-[var(--emu-accent,#34D399)]" strokeWidth={1.75} />
              <span>Quick Load</span>
            </button>

            <button
              type="button"
              disabled={!hasCartridge}
              onClick={onCycleFastForward}
              aria-label={`Speed ${fastForwardSpeed}x`}
              className="liquid-glass-btn flex min-h-[44px] items-center justify-between rounded-2xl bg-white/6 px-3.5 text-xs font-medium text-white hover:bg-white/14 disabled:opacity-35"
            >
              <span className="flex items-center gap-2">
                <FastForward
                  className="h-4 w-4 text-[var(--emu-accent,#34D399)]"
                  strokeWidth={1.75}
                />
                <span>Speed</span>
              </span>
              <span className="font-mono text-[11px] text-white/75 tabular-nums">
                {fastForwardSpeed}x
              </span>
            </button>

            <button
              type="button"
              disabled={!hasCartridge || !rewindAllowed}
              onClick={onRewind}
              className="liquid-glass-btn flex min-h-[44px] items-center gap-2.5 rounded-2xl bg-white/6 px-3.5 text-left text-xs font-medium text-white hover:bg-white/14 disabled:opacity-35"
            >
              <RotateCcw className="h-4 w-4 text-white/80" strokeWidth={1.75} />
              <span>Rewind</span>
            </button>

            <button
              type="button"
              onClick={onOpenRomPicker}
              className="liquid-glass-btn flex min-h-[44px] items-center gap-2.5 rounded-2xl bg-white/6 px-3.5 text-left text-xs font-medium text-white hover:bg-white/14"
            >
              <FolderOpen className="h-4 w-4 text-white/80" strokeWidth={1.75} />
              <span>Open ROM</span>
            </button>

            <button
              type="button"
              disabled={!hasCartridge}
              onClick={() => {
                onResetGame();
                onClose();
              }}
              className="liquid-glass-btn flex min-h-[44px] items-center gap-2.5 rounded-2xl bg-white/6 px-3.5 text-left text-xs font-medium text-white hover:bg-white/14 disabled:opacity-35"
            >
              <Disc3 className="h-4 w-4 text-white/80" strokeWidth={1.75} />
              <span>Restart</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenMenu('saves');
            }}
            className="liquid-glass-btn mt-1.5 flex min-h-[40px] w-full items-center justify-center rounded-2xl bg-white/8 text-xs font-medium text-white/90 hover:bg-white/15"
          >
            Manage Save Slots &amp; .sav Files
          </button>
        </motion.div>
      )}

      {popover === 'display' && (
        <motion.div
          key="popover-display"
          initial={{ opacity: 0, y: 12, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.95 }}
          transition={SPRING_POPOVER}
          className="liquid-glass-sheet pointer-events-auto mb-2.5 w-full max-w-xs space-y-2.5 rounded-[26px] p-3"
        >
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ['sharp-integer', 'Crisp'],
                ['crt-aperture', 'CRT'],
                ['lcd-grid', 'LCD'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onSelectShader(id)}
                className={`liquid-glass-btn min-h-[40px] rounded-2xl text-xs font-medium ${
                  activeShader === id
                    ? 'bg-[var(--emu-accent,#34D399)] text-[#07110D]'
                    : 'bg-white/6 text-white/85 hover:bg-white/14'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ['native', 'Original'],
                ['4:3', '4:3'],
                ['fill', 'Fill'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onSelectAspect(id)}
                className={`liquid-glass-btn min-h-[38px] rounded-2xl text-xs font-medium ${
                  aspectMode === id
                    ? 'bg-white/20 text-white'
                    : 'bg-white/6 text-white/75 hover:bg-white/12'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              onToggleFullscreen();
              onClose();
            }}
            className="liquid-glass-btn flex min-h-[42px] w-full items-center justify-center gap-2 rounded-2xl bg-white/8 text-xs font-medium text-white hover:bg-white/15"
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <Maximize2 className="h-4 w-4" strokeWidth={1.75} />
            )}
            <span>{isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}</span>
          </button>
        </motion.div>
      )}

      {popover === 'audio' && (
        <motion.div
          key="popover-audio"
          initial={{ opacity: 0, y: 12, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.95 }}
          transition={SPRING_POPOVER}
          className="liquid-glass-sheet pointer-events-auto mb-2.5 flex w-full max-w-xs items-center gap-3 rounded-full px-4 py-2.5"
        >
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="liquid-glass-btn flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/18 shrink-0"
          >
            {muted || volume === 0 ? (
              <VolumeX className="h-4 w-4 text-white/60" strokeWidth={1.75} />
            ) : (
              <Volume2 className="h-4 w-4 text-[var(--emu-accent,#34D399)]" strokeWidth={1.75} />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={muted ? 0 : Math.round(volume * 100)}
            onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
            aria-label="Volume"
            className="h-1.5 flex-1 cursor-pointer accent-[var(--emu-accent,#34D399)]"
          />
          <span className="w-9 text-right font-mono text-xs text-white/75 tabular-nums">
            {muted ? '0%' : `${Math.round(volume * 100)}%`}
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
