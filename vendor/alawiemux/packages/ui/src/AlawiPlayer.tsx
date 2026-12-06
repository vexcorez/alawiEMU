import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BootPreloadOverlay } from './components/BootPreloadOverlay';
import { CanvasBrandOverlay } from './components/CanvasBrandOverlay';
import { ConsoleMenuOverlay } from './components/ConsoleMenuOverlay';
import { PlayerBottomBar } from './components/PlayerBottomBar';
import { PlayerIdleScreen } from './components/PlayerIdleScreen';
import { TouchPadOverlay } from './components/TouchPadOverlay';
import { usePlayerCheatStore } from './hooks/usePlayerCheatStore';
import { usePlayerController } from './hooks/usePlayerController';
import { usePlayerInputs } from './hooks/usePlayerInputs';
import type {
  AlawiPlayerProps,
  ConsoleMenuTabId,
  PlayerActionContext,
  PlayerAspectChoice,
} from './types';

function resolveAspectChoice(aspect?: AlawiPlayerProps['initialAspect']): PlayerAspectChoice {
  if (aspect === '4:3' || aspect === 'fill') return aspect;
  return 'native';
}

export function AlawiPlayer({
  rom,
  autoStartDemo,
  performanceMode,
  watermark,
  initialShader,
  initialAspect,
  logoSrc,
  brandName = 'AlawiEMUx',
  bottomBar,
  theme,
  fullViewport = false,
  showBootPreloader,
  previewTouchOverlay = false,
  className = '',
  onEngineReady,
  onCartridgeLoaded,
  onStateChange,
}: AlawiPlayerProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const autoHideTimerRef = useRef<number | null>(null);

  const controller = usePlayerController({
    ...(rom !== undefined ? { rom } : {}),
    ...(autoStartDemo !== undefined ? { autoStartDemo } : {}),
    ...(performanceMode !== undefined ? { performanceMode } : {}),
    ...(watermark !== undefined ? { watermark } : {}),
    ...(initialShader !== undefined ? { initialShader } : {}),
    initialAspect: resolveAspectChoice(initialAspect),
    ...(onEngineReady !== undefined ? { onEngineReady } : {}),
    ...(onCartridgeLoaded !== undefined ? { onCartridgeLoaded } : {}),
    ...(onStateChange !== undefined ? { onStateChange } : {}),
  });

  const [menuOpen, setMenuOpen] = useState(false);
  const [menuTab, setMenuTab] = useState<ConsoleMenuTabId>('saves');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [barVisible, setBarVisible] = useState(true);
  const [dragActive, setDragActive] = useState(false);

  const cheatStore = usePlayerCheatStore(controller.engine, controller.fingerprint?.sha256 ?? null);

  const openMenu = useCallback((tab?: ConsoleMenuTabId) => {
    if (tab !== undefined) setMenuTab(tab);
    setMenuOpen(true);
  }, []);

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  const toggleMenu = useCallback(() => {
    setMenuOpen((prev) => !prev);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = rootRef.current;
    if (el === null) return;
    try {
      if (document.fullscreenElement !== null) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen rejections in restricted embeds.
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const autoHideMs = bottomBar?.autoHideMs ?? 0;

  const pokeBottomBar = useCallback(() => {
    setBarVisible(true);
    if (autoHideTimerRef.current !== null) {
      window.clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
    if (autoHideMs > 0 && controller.engineState === 'running' && !menuOpen) {
      autoHideTimerRef.current = window.setTimeout(() => setBarVisible(false), autoHideMs);
    }
  }, [autoHideMs, controller.engineState, menuOpen]);

  useEffect(() => {
    pokeBottomBar();
    return () => {
      if (autoHideTimerRef.current !== null) window.clearTimeout(autoHideTimerRef.current);
    };
  }, [pokeBottomBar]);

  const inputs = usePlayerInputs(controller.engine, controller.fingerprint?.systemId ?? null, {
    onToggleMenu: toggleMenu,
    onQuickSave: () => void controller.saveSlot(1),
    onQuickLoad: () => controller.loadSlot(1),
    menuOpen,
  });

  const actionContext = useMemo<PlayerActionContext>(
    () => ({
      engine: controller.engine,
      state: controller.engineState,
      fingerprint: controller.fingerprint,
      openMenu,
      closeMenu,
      toggleFullscreen,
    }),
    [
      controller.engine,
      controller.engineState,
      controller.fingerprint,
      openMenu,
      closeMenu,
      toggleFullscreen,
    ]
  );

  const isDualScreen =
    controller.fingerprint?.systemId === 'nds' || controller.fingerprint?.systemId === '3ds';
  const showIdle = controller.fingerprint === null && controller.bootingLabel === null;
  const isLibretroCore = controller.engine.coreMode === 'libretro-wasm';

  const themeVars = useMemo<CSSProperties>(
    () =>
      ({
        '--emu-accent': theme?.accentColor ?? '#34D399',
        '--emu-surface': theme?.surfaceColor ?? 'rgba(18, 24, 22, 0.72)',
        '--emu-radius': theme?.borderRadius ?? '20px',
      }) as CSSProperties,
    [theme?.accentColor, theme?.surfaceColor, theme?.borderRadius]
  );

  const viewportClass =
    controller.aspectMode === 'fill'
      ? 'h-full w-full object-fill'
      : controller.aspectMode === '4:3'
        ? 'aspect-[4/3] max-h-full max-w-full object-contain'
        : isDualScreen && controller.isPortrait
          ? 'h-full w-auto max-w-full object-contain'
          : 'max-h-full max-w-full object-contain';

  const displayFilter =
    controller.brightness === 100 && controller.contrast === 100
      ? undefined
      : `brightness(${controller.brightness}%) contrast(${controller.contrast}%)`;

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files[0];
    if (file !== undefined) {
      void controller.loadRomInput({ kind: 'file', file });
    }
  };

  return (
    <div
      ref={rootRef}
      style={themeVars}
      onPointerMove={pokeBottomBar}
      onPointerDown={pokeBottomBar}
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
      className={`relative flex flex-col overflow-hidden bg-[#090C0B] text-white select-none ${
        fullViewport ? 'h-[100dvh] w-full' : 'h-full w-full min-h-[360px]'
      } ${className}`}
    >
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#050807]"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
      >
        <div
          className={`relative flex h-full w-full justify-center ${
            previewTouchOverlay
              ? 'items-start px-3 pt-12 pb-44'
              : isDualScreen && controller.isPortrait
                ? 'items-center py-2'
                : 'items-center'
          }`}
          style={displayFilter !== undefined ? { filter: displayFilter } : undefined}
        >
          <canvas
            ref={controller.canvasRef}
            width={320}
            height={240}
            className={`${viewportClass} ${isLibretroCore ? 'hidden' : 'block'}`}
            style={{
              imageRendering: controller.activeShader === 'sharp-integer' ? 'pixelated' : 'auto',
            }}
          />

          <div
            ref={controller.libretroHostRef}
            className={`relative h-full w-full items-center justify-center ${
              isLibretroCore ? 'flex' : 'hidden'
            }`}
          />

          <CanvasBrandOverlay
            active={isLibretroCore && controller.fingerprint !== null}
            bootNonce={controller.bootSplashNonce}
            mode={controller.watermarkMode}
            {...(logoSrc !== undefined ? { logoSrc } : {})}
            brandName={brandName}
          />
        </div>

        {showIdle && (
          <PlayerIdleScreen
            bootingLabel={controller.bootingLabel}
            {...(logoSrc !== undefined ? { logoSrc } : {})}
            brandName={brandName}
            onPickRomFile={(file) => void controller.loadRomInput({ kind: 'file', file })}
            onLaunchHomebrew={(entry) => void controller.bootHomebrew(entry)}
            onLaunchDemo={() => void controller.bootDemo()}
          />
        )}

        {controller.bootingLabel !== null && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/75 px-4 text-center backdrop-blur-md">
            <div className="liquid-glass flex items-center gap-3 rounded-full px-5 py-3">
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/20 border-t-[var(--emu-accent,#34D399)]" />
              <div className="text-xs font-medium text-white">{controller.bootingLabel}</div>
            </div>
          </div>
        )}

        {controller.error !== null && (
          <div className="liquid-glass-sheet absolute inset-x-4 top-4 z-30 mx-auto flex max-w-lg items-start justify-between gap-3 rounded-[24px] border-red-400/35 px-4 py-3 text-xs text-red-100">
            <div className="space-y-1">
              <div className="font-semibold text-red-300">{controller.error.message}</div>
              {controller.error.detail !== undefined && (
                <div className="text-red-200/80">{controller.error.detail}</div>
              )}
            </div>
            <button
              type="button"
              onClick={controller.clearError}
              className="liquid-glass-btn shrink-0 rounded-full border border-red-300/30 bg-red-500/20 px-3 py-1 text-[11px] font-medium text-red-100 hover:bg-red-500/30"
            >
              Dismiss
            </button>
          </div>
        )}

        {dragActive && (
          <div className="pointer-events-none absolute inset-4 z-30 flex items-center justify-center rounded-[30px] border-2 border-dashed border-[var(--emu-accent,#34D399)] bg-black/75 text-sm font-medium text-white backdrop-blur-md">
            Drop ROM or Multi-Disc Set
          </div>
        )}

        <AnimatePresence>
          {controller.toast !== null && (
            <motion.div
              key={controller.toast}
              initial={{ opacity: 0, y: -10, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="liquid-glass pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 rounded-full px-4 py-1.5 text-xs font-medium text-white"
            >
              {controller.toast}
            </motion.div>
          )}
        </AnimatePresence>

        <TouchPadOverlay
          visible={
            (controller.isTouchDevice || previewTouchOverlay) &&
            controller.fingerprint !== null &&
            !menuOpen
          }
          editing={controller.editingTouchLayout}
          landscape={!controller.isPortrait && !previewTouchOverlay}
          layout={controller.touchLayout}
          profile={inputs.activeProfile}
          inputState={controller.engine.input}
          onInputMaskChange={(mask) => controller.engine.syncInputMask(mask)}
          onUpdateZone={controller.updateTouchZone}
          onDoneEditing={() => controller.setEditingTouchLayout(false)}
        />

        <ConsoleMenuOverlay
          open={menuOpen}
          activeTab={menuTab}
          controller={controller}
          inputs={inputs}
          cheats={cheatStore.cheats}
          onSelectTab={setMenuTab}
          onClose={closeMenu}
          onAddCheat={cheatStore.addCheat}
          onToggleCheat={cheatStore.toggleCheat}
          onRemoveCheat={cheatStore.removeCheat}
          onImportCht={(text) => {
            const count = cheatStore.importChtText(text);
            controller.notify(count > 0 ? `Imported ${count} cheat codes` : 'No valid codes found');
          }}
        />
      </div>

      <PlayerBottomBar
        {...(bottomBar !== undefined ? { config: bottomBar } : {})}
        visible={barVisible || menuOpen || showIdle}
        compact={theme?.compact ?? false}
        engineState={controller.engineState}
        hasCartridge={controller.fingerprint !== null}
        rewindAllowed={controller.deviceProfile.enableRewind}
        fastForwardSpeed={controller.fastForwardSpeed}
        muted={controller.muted}
        volume={controller.volume}
        activeShader={controller.activeShader}
        aspectMode={controller.aspectMode}
        isFullscreen={isFullscreen}
        menuOpen={menuOpen}
        actionContext={actionContext}
        onTogglePlayPause={controller.togglePlayPause}
        onQuickSave={() => void controller.saveSlot(1)}
        onQuickLoad={() => controller.loadSlot(1)}
        onRewind={() => controller.engine.rewindStep()}
        onCycleFastForward={controller.cycleFastForward}
        onResetGame={() => controller.engine.reset()}
        onPickRomFile={(file) => void controller.loadRomInput({ kind: 'file', file })}
        onToggleMute={controller.toggleMute}
        onVolumeChange={controller.setVolume}
        onSelectShader={controller.selectShader}
        onSelectAspect={controller.setAspectMode}
        onToggleFullscreen={() => void toggleFullscreen()}
        onOpenMenu={openMenu}
      />

      <BootPreloadOverlay
        enabled={showBootPreloader ?? fullViewport}
        coreCache={controller.coreCache}
        {...(logoSrc !== undefined ? { logoSrc } : {})}
        brandName={brandName}
      />
    </div>
  );
}
