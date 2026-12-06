import { useMemo, useRef, useState } from 'react';
import { Disc3, Monitor, Pause, Play, Settings2, Volume2, VolumeX } from 'lucide-react';
import type { EngineState, FastForwardSpeed, ShaderId } from '@alawiemux/types';
import {
  DEFAULT_BOTTOM_BAR_GROUPS,
  type BottomBarCategoryId,
  type BottomBarConfig,
  type ConsoleMenuTabId,
  type PlayerActionContext,
  type PlayerAspectChoice,
} from '../types';
import { BottomBarPopovers, type OpenPopover } from './BottomBarPopovers';

interface PlayerBottomBarProps {
  readonly config?: BottomBarConfig;
  readonly visible: boolean;
  readonly compact: boolean;
  readonly engineState: EngineState;
  readonly hasCartridge: boolean;
  readonly rewindAllowed: boolean;
  readonly fastForwardSpeed: FastForwardSpeed;
  readonly muted: boolean;
  readonly volume: number;
  readonly activeShader: ShaderId;
  readonly aspectMode: PlayerAspectChoice;
  readonly isFullscreen: boolean;
  readonly menuOpen: boolean;
  readonly actionContext: PlayerActionContext;
  readonly onTogglePlayPause: () => void;
  readonly onQuickSave: () => void;
  readonly onQuickLoad: () => void;
  readonly onRewind: () => void;
  readonly onCycleFastForward: () => void;
  readonly onResetGame: () => void;
  readonly onPickRomFile: (file: File) => void;
  readonly onToggleMute: () => void;
  readonly onVolumeChange: (value: number) => void;
  readonly onSelectShader: (shader: ShaderId) => void;
  readonly onSelectAspect: (aspect: PlayerAspectChoice) => void;
  readonly onToggleFullscreen: () => void;
  readonly onOpenMenu: (tab?: ConsoleMenuTabId) => void;
}

export function PlayerBottomBar({
  config,
  visible,
  compact,
  engineState,
  hasCartridge,
  rewindAllowed,
  fastForwardSpeed,
  muted,
  volume,
  activeShader,
  aspectMode,
  isFullscreen,
  menuOpen,
  actionContext,
  onTogglePlayPause,
  onQuickSave,
  onQuickLoad,
  onRewind,
  onCycleFastForward,
  onResetGame,
  onPickRomFile,
  onToggleMute,
  onVolumeChange,
  onSelectShader,
  onSelectAspect,
  onToggleFullscreen,
  onOpenMenu,
}: PlayerBottomBarProps) {
  const [popover, setPopover] = useState<OpenPopover>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const romInputRef = useRef<HTMLInputElement | null>(null);

  const groups = useMemo<readonly BottomBarCategoryId[]>(() => {
    if (config?.groups !== undefined) return config.groups;
    if (config?.buttons !== undefined) {
      const derived = new Set<BottomBarCategoryId>();
      for (const b of config.buttons) {
        if (b === 'play-pause') derived.add('play-pause');
        if (b === 'save-state' || b === 'load-state' || b === 'rewind' || b === 'fast-forward') {
          derived.add('game');
        }
        if (b === 'shaders' || b === 'fullscreen') derived.add('display');
        if (b === 'volume') derived.add('audio');
        if (b === 'menu') derived.add('settings');
      }
      return Array.from(derived);
    }
    return DEFAULT_BOTTOM_BAR_GROUPS;
  }, [config?.groups, config?.buttons]);

  if (config?.enabled === false) return null;

  const customButtons = config?.customButtons ?? [];
  const isRunning = engineState === 'running';

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = dockRef.current;
    if (el === null) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--gx', `${((e.clientX - rect.left) / Math.max(1, rect.width)) * 100}%`);
    el.style.setProperty('--gy', `${((e.clientY - rect.top) / Math.max(1, rect.height)) * 100}%`);
  };

  const togglePopover = (next: OpenPopover) => {
    setPopover((cur) => (cur === next ? null : next));
  };

  const pillBtn = compact
    ? 'liquid-glass-btn relative inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium text-white/85 hover:bg-white/12 hover:text-white disabled:opacity-35 whitespace-nowrap shrink-0'
    : 'liquid-glass-btn relative inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full px-3.5 text-xs font-medium text-white/85 hover:bg-white/12 hover:text-white disabled:opacity-35 whitespace-nowrap shrink-0';

  const activePill = 'bg-white/18 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]';

  return (
    <div
      data-alawiemux-bottom-bar="true"
      className={`relative z-20 flex w-full shrink-0 flex-col items-center border-t border-white/10 bg-[#080C0B]/95 px-3 pt-2 backdrop-blur-xl transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
      style={{ paddingBottom: 'max(0.65rem, env(safe-area-inset-bottom))' }}
    >
      <input
        ref={romInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file !== undefined) {
            onPickRomFile(file);
            setPopover(null);
          }
          e.target.value = '';
        }}
      />

      <div className="pointer-events-none absolute inset-x-3 bottom-full z-30 flex justify-center pb-1">
        <BottomBarPopovers
          popover={popover}
          hasCartridge={hasCartridge}
          rewindAllowed={rewindAllowed}
          fastForwardSpeed={fastForwardSpeed}
          muted={muted}
          volume={volume}
          activeShader={activeShader}
          aspectMode={aspectMode}
          isFullscreen={isFullscreen}
          onClose={() => setPopover(null)}
          onQuickSave={onQuickSave}
          onQuickLoad={onQuickLoad}
          onRewind={onRewind}
          onCycleFastForward={onCycleFastForward}
          onResetGame={onResetGame}
          onOpenRomPicker={() => romInputRef.current?.click()}
          onToggleMute={onToggleMute}
          onVolumeChange={onVolumeChange}
          onSelectShader={onSelectShader}
          onSelectAspect={onSelectAspect}
          onToggleFullscreen={onToggleFullscreen}
          onOpenMenu={onOpenMenu}
        />
      </div>

      <div
        ref={dockRef}
        onPointerMove={handlePointerMove}
        className="liquid-glass flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1.5"
      >
        {groups.map((group) => {
          if (group === 'play-pause') {
            return (
              <button
                key={group}
                type="button"
                disabled={!hasCartridge}
                onClick={onTogglePlayPause}
                aria-label={isRunning ? 'Pause' : 'Play'}
                className={`${pillBtn} ${
                  isRunning
                    ? 'bg-[var(--emu-accent,#34D399)] text-[#06120D] hover:bg-[var(--emu-accent,#34D399)] hover:text-[#06120D]'
                    : 'bg-white/10 text-white'
                }`}
              >
                {isRunning ? (
                  <Pause className="h-4 w-4" strokeWidth={2} />
                ) : (
                  <Play className="h-4 w-4" strokeWidth={2} />
                )}
                {!compact && (
                  <span className="hidden sm:inline">{isRunning ? 'Pause' : 'Play'}</span>
                )}
              </button>
            );
          }
          if (group === 'game') {
            return (
              <button
                key={group}
                type="button"
                aria-expanded={popover === 'game'}
                onClick={() => togglePopover('game')}
                className={`${pillBtn} ${popover === 'game' ? activePill : ''}`}
              >
                <Disc3 className="h-4 w-4" strokeWidth={1.75} />
                <span>Game</span>
              </button>
            );
          }
          if (group === 'display') {
            return (
              <button
                key={group}
                type="button"
                aria-expanded={popover === 'display'}
                onClick={() => togglePopover('display')}
                className={`${pillBtn} ${popover === 'display' ? activePill : ''}`}
              >
                <Monitor className="h-4 w-4" strokeWidth={1.75} />
                <span>Display</span>
              </button>
            );
          }
          if (group === 'audio') {
            return (
              <button
                key={group}
                type="button"
                aria-expanded={popover === 'audio'}
                onClick={() => togglePopover('audio')}
                className={`${pillBtn} ${popover === 'audio' ? activePill : ''}`}
              >
                {muted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" strokeWidth={1.75} />
                ) : (
                  <Volume2 className="h-4 w-4" strokeWidth={1.75} />
                )}
                {!compact && <span className="hidden sm:inline">Audio</span>}
              </button>
            );
          }
          return (
            <button
              key={group}
              type="button"
              onClick={() => {
                setPopover(null);
                onOpenMenu();
              }}
              aria-label="Settings"
              className={`${pillBtn} ${menuOpen ? activePill : ''}`}
            >
              <Settings2 className="h-4 w-4" strokeWidth={1.75} />
              <span>Settings</span>
            </button>
          );
        })}

        {customButtons.length > 0 && (
          <div className="ml-0.5 flex items-center gap-1 border-l border-white/14 pl-1.5">
            {customButtons.map((action) => (
              <button
                key={action.id}
                type="button"
                disabled={action.disabled}
                title={action.title ?? action.label}
                onClick={() => {
                  setPopover(null);
                  void action.onClick(actionContext);
                }}
                className={`${pillBtn} ${action.active ? activePill : ''}`}
              >
                {action.icon}
                <span>{action.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
