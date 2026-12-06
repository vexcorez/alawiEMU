import { useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Cpu, FolderOpen, Gamepad2, KeyRound, Monitor, RotateCcw, Save, X } from 'lucide-react';
import type { CheatCodeEntry } from '@alawiemux/types';
import type { PlayerController } from '../hooks/usePlayerController';
import type { usePlayerInputs } from '../hooks/usePlayerInputs';
import type { ConsoleMenuTabId } from '../types';
import { CheatsMenuTab } from './menu/CheatsMenuTab';
import { ControlsMenuTab } from './menu/ControlsMenuTab';
import { FirmwareMenuTab } from './menu/FirmwareMenuTab';
import { SavesMenuTab } from './menu/SavesMenuTab';
import { VisualsMenuTab } from './menu/VisualsMenuTab';

type PlayerInputsApi = ReturnType<typeof usePlayerInputs>;

interface ConsoleMenuOverlayProps {
  readonly open: boolean;
  readonly activeTab: ConsoleMenuTabId;
  readonly controller: PlayerController;
  readonly inputs: PlayerInputsApi;
  readonly cheats: readonly CheatCodeEntry[];
  readonly onSelectTab: (tab: ConsoleMenuTabId) => void;
  readonly onClose: () => void;
  readonly onAddCheat: (description: string, code: string) => void;
  readonly onToggleCheat: (id: string) => void;
  readonly onRemoveCheat: (id: string) => void;
  readonly onImportCht: (text: string) => void;
}

const TABS: readonly {
  readonly id: ConsoleMenuTabId;
  readonly label: string;
  readonly icon: typeof Save;
}[] = [
  { id: 'saves', label: 'Saves', icon: Save },
  { id: 'visuals', label: 'Display', icon: Monitor },
  { id: 'controls', label: 'Controls', icon: Gamepad2 },
  { id: 'cheats', label: 'Cheats', icon: KeyRound },
  { id: 'firmware', label: 'System', icon: Cpu },
];

export function ConsoleMenuOverlay({
  open,
  activeTab,
  controller,
  inputs,
  cheats,
  onSelectTab,
  onClose,
  onAddCheat,
  onToggleCheat,
  onRemoveCheat,
  onImportCht,
}: ConsoleMenuOverlayProps) {
  const romInputRef = useRef<HTMLInputElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const hasCartridge = controller.fingerprint !== null;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = sheetRef.current;
    if (el === null) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--gx', `${((e.clientX - rect.left) / Math.max(1, rect.width)) * 100}%`);
    el.style.setProperty('--gy', `${((e.clientY - rect.top) / Math.max(1, rect.height)) * 100}%`);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Console Settings"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="absolute inset-0 z-30 flex items-end justify-center bg-black/60 p-2 backdrop-blur-md sm:items-center sm:p-5"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={sheetRef}
            onPointerMove={handlePointerMove}
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            className="liquid-glass-sheet flex max-h-[88%] w-full max-w-2xl flex-col overflow-hidden rounded-[30px] text-white"
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold tracking-tight text-white">
                  {controller.fingerprint?.internalTitle ?? 'Console Settings'}
                </h2>
                {controller.fingerprint !== null && (
                  <div className="mt-0.5 truncate text-xs text-[#98AAA3]">
                    {controller.fingerprint.systemId.toUpperCase()}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => romInputRef.current?.click()}
                  className="liquid-glass-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/14 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/16"
                >
                  <FolderOpen
                    className="h-3.5 w-3.5 text-[var(--emu-accent,#34D399)]"
                    strokeWidth={1.75}
                  />
                  <span className="hidden sm:inline">Load ROM</span>
                </button>

                {hasCartridge && (
                  <button
                    type="button"
                    onClick={() => {
                      controller.engine.reset();
                      onClose();
                    }}
                    aria-label="Reset Game"
                    title="Reset Game"
                    className="liquid-glass-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/14 bg-white/8 px-3 text-xs font-medium text-white/85 hover:bg-white/16"
                  >
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span className="hidden sm:inline">Reset</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Settings"
                  className="liquid-glass-btn inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/14 bg-white/8 text-white/80 hover:bg-white/16 hover:text-white"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>

                <input
                  ref={romInputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file !== undefined) {
                      void controller.loadRomInput({ kind: 'file', file });
                      onClose();
                    }
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            <div className="border-b border-white/10 px-4 py-2.5">
              <div className="flex items-center gap-1 overflow-x-auto rounded-full border border-white/10 bg-black/25 p-1">
                {TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onSelectTab(tab.id)}
                      className={`relative inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active ? 'text-[#06120D] font-semibold' : 'text-white/75 hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="console-menu-tab-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-full bg-[var(--emu-accent,#34D399)] shadow-[0_4px_14px_-2px_rgba(52,211,153,0.45)]"
                        />
                      )}
                      <Icon className="relative z-10 h-3.5 w-3.5" strokeWidth={1.75} />
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {activeTab === 'saves' && (
                <SavesMenuTab
                  hasCartridge={hasCartridge}
                  saveSlots={controller.saveSlots}
                  onSaveSlot={(slot) => void controller.saveSlot(slot)}
                  onLoadSlot={(slot) => {
                    controller.loadSlot(slot);
                    onClose();
                  }}
                  onExportSram={() => void controller.exportBatterySave()}
                  onImportSram={(file) => void controller.importBatterySave(file)}
                />
              )}

              {activeTab === 'visuals' && (
                <VisualsMenuTab
                  activeShader={controller.activeShader}
                  aspectMode={controller.aspectMode}
                  brightness={controller.brightness}
                  contrast={controller.contrast}
                  performanceMode={controller.performanceMode}
                  deviceProfile={controller.deviceProfile}
                  watermarkMode={controller.watermarkMode}
                  onSelectShader={controller.selectShader}
                  onSelectAspect={controller.setAspectMode}
                  onBrightnessChange={controller.setBrightness}
                  onContrastChange={controller.setContrast}
                  onPerformanceModeChange={controller.setPerformanceMode}
                  onWatermarkChange={controller.setWatermarkMode}
                />
              )}

              {activeTab === 'controls' && (
                <ControlsMenuTab
                  activeFamily={inputs.activeProfile.id}
                  selectedFamily={inputs.selectedFamily}
                  editedProfile={inputs.editedProfile}
                  editedBindings={inputs.editedBindings}
                  captureTarget={inputs.captureTarget}
                  gamepadConnected={inputs.gamepadConnected}
                  isTouchDevice={controller.isTouchDevice}
                  touchLayout={controller.touchLayout}
                  onSelectFamily={inputs.setSelectedFamily}
                  onStartCapture={inputs.setCaptureTarget}
                  onResetFamilyBindings={inputs.resetFamilyBindings}
                  onStartTouchEdit={() => {
                    controller.setEditingTouchLayout(true);
                    onClose();
                  }}
                  onTouchOpacityChange={controller.setTouchGlobalOpacity}
                  onTouchScaleChange={controller.setTouchGlobalScale}
                  onTouchHapticsChange={controller.setTouchHaptics}
                  onResetTouchLayout={controller.resetTouchLayout}
                />
              )}

              {activeTab === 'cheats' && (
                <CheatsMenuTab
                  cheats={cheats}
                  onAddCheat={onAddCheat}
                  onToggleCheat={onToggleCheat}
                  onRemoveCheat={onRemoveCheat}
                  onImportCht={onImportCht}
                />
              )}

              {activeTab === 'firmware' && (
                <FirmwareMenuTab
                  mountedBios={controller.mountedBios}
                  coreCache={controller.coreCache}
                  onUploadBios={(file) => void controller.uploadBiosFile(file)}
                  onPreloadEssential={() => void controller.preloadEssentialCores()}
                  onPreloadAll={() => void controller.preloadAllCores()}
                  onClearCache={() => void controller.clearCoreCache()}
                />
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
