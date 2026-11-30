import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Cpu,
  HardDriveUpload,
  Loader2,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import { DEMO_CARTRIDGES, type DemoCartridgeDefinition } from '../lib/demoRoms';
import { importRomFile, type RomEntry, type RomProgressEvent } from '../lib/localDb';
import {
  DEFAULT_COMPANION_CONFIG,
  type CompanionConfig,
  type CompanionVariantId,
} from '../lib/platformTypes';
import { DinoSprite } from './DinoSprite';
import { TactileButton } from './MotionPrimitives';

const STARTER_COLORWAYS: Array<{
  id: CompanionVariantId;
  label: string;
  swatch: string;
  sub: string;
}> = [
  { id: 'dmg-pea', label: 'DMG Pea-Soup', swatch: '#6B803A', sub: '1989 olive LCD' },
  { id: 'atomic-purple', label: 'Atomic Purple', swatch: '#6D5B8E', sub: 'Translucent shell' },
  { id: 'classic-charcoal', label: 'Classic Charcoal', swatch: '#4A4E57', sub: 'Studio graphite' },
  { id: 'amber-crt', label: 'Amber CRT', swatch: '#C27A22', sub: 'Warm phosphor' },
];

interface OnboardingModalProps {
  open: boolean;
  initialCompanion: CompanionConfig;
  onCompleteRexStep: (rexName: string, variant: CompanionVariantId) => Promise<void>;
  onBootDemoCartridge: (demo: DemoCartridgeDefinition) => Promise<void>;
  onImportedRom: (rom: RomEntry) => Promise<void>;
  onFinish: () => Promise<void>;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  initialCompanion,
  onCompleteRexStep,
  onBootDemoCartridge,
  onImportedRom,
  onFinish,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [rexName, setRexName] = useState(initialCompanion.name || 'Rex');
  const [selectedVariant, setSelectedVariant] = useState<CompanionVariantId>(
    STARTER_COLORWAYS.some((c) => c.id === initialCompanion.variant)
      ? initialCompanion.variant
      : 'dmg-pea'
  );
  const [savingRex, setSavingRex] = useState(false);
  const [bootingDemoId, setBootingDemoId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [importProgress, setImportProgress] = useState<RomProgressEvent | null>(null);
  const [importedEntries, setImportedEntries] = useState<RomEntry[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const previewConfig: CompanionConfig = {
    ...DEFAULT_COMPANION_CONFIG,
    ...initialCompanion,
    name: rexName.trim() || 'Rex',
    variant: selectedVariant,
  };

  const handleSaveRexAndNext = async () => {
    setSavingRex(true);
    setErrorMsg(null);
    try {
      await onCompleteRexStep(rexName.trim() || 'Rex', selectedVariant);
      setStep(2);
    } catch {
      setErrorMsg('Could not save your companion preference right now.');
    } finally {
      setSavingRex(false);
    }
  };

  const handleBootDemo = async (demo: DemoCartridgeDefinition) => {
    setBootingDemoId(demo.id);
    setErrorMsg(null);
    try {
      await onBootDemoCartridge(demo);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not boot demo cartridge.');
    } finally {
      setBootingDemoId(null);
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const entry = await importRomFile(file, (ev) => setImportProgress(ev));
        setImportedEntries((prev) => [entry, ...prev]);
        await onImportedRom(entry);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : `Could not import ${file.name}`);
      }
    }
    setImportProgress(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cartridge Slot Boot Setup"
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-2xl rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] shadow-2xl overflow-hidden my-auto">
        {/* Top Hardware Header */}
        <div className="px-6 py-4 bg-[#141619] text-[#F4F4F5] border-b border-[#24272E] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Cpu className="w-4 h-4 text-[#D4441F] shrink-0" />
            <div className="min-w-0">
              <div className="font-mono text-[11px] uppercase tracking-wider text-neutral-400">
                Cartridge Slot Setup · Step {step} of 3
              </div>
              <h2 className="font-display text-base font-bold truncate">
                {step === 1
                  ? 'Hatch Your Cartridge Archivist'
                  : step === 2
                    ? 'Boot an Instant Homebrew Cartridge'
                    : 'Drop Your Own Cartridge Backups'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onFinish()}
            aria-label="Close setup"
            className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-[#24272E] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Progress Bar */}
        <div className="h-1 bg-neutral-200 dark:bg-[#24272E]">
          <div
            className="h-full bg-[#D4441F] transition-all duration-300"
            style={{ width: `${(step / 3) * 100}%` }}
          />
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          {/* STEP 1: HATCH REX */}
          {step === 1 && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row items-center gap-6 p-5 rounded-xl bg-neutral-50 dark:bg-[#111214] border border-neutral-200 dark:border-[#24272E]">
                <DinoSprite
                  config={previewConfig}
                  mood="welcome"
                  size={104}
                  showBackground
                  className="border border-neutral-300 dark:border-[#2B2F36] shrink-0"
                />
                <div className="space-y-2 text-center sm:text-left">
                  <div className="font-mono text-xs text-[#7C9A7A]">
                    &gt; BOOT SECTOR 0x0100 :: ARCHIVIST ONLINE
                  </div>
                  <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed">
                    Meet your pixel cartridge keeper. He verifies ROM headers, protects your 6-second
                    cloud SRAM saves, and unlocks encrypted Cartridge Archive logs as you play.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="onboarding-rex-name" className="block text-xs font-medium text-neutral-500">
                  Name Your Archivist
                </label>
                <input
                  id="onboarding-rex-name"
                  type="text"
                  maxLength={24}
                  value={rexName}
                  onChange={(e) => setRexName(e.target.value)}
                  placeholder="Rex"
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-sm font-medium focus:border-[#D4441F] focus:outline-none"
                />
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-medium text-neutral-500">Pick Starter Shell Colorway</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {STARTER_COLORWAYS.map((c) => {
                    const active = selectedVariant === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedVariant(c.id)}
                        className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-[#D4441F] bg-[#D4441F]/10'
                            : 'border-neutral-200 dark:border-[#2B2F36] hover:border-neutral-400 dark:hover:border-[#3A404B]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className="w-4 h-4 rounded-sm border border-black/20"
                            style={{ backgroundColor: c.swatch }}
                          />
                          {active && <Check className="w-3.5 h-3.5 text-[#D4441F]" />}
                        </div>
                        <div className="mt-2 text-xs font-semibold">{c.label}</div>
                        <div className="text-[11px] text-neutral-500">{c.sub}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => void onFinish()}
                  className="text-xs text-neutral-500 hover:text-neutral-300 cursor-pointer"
                >
                  Skip for now
                </button>
                <TactileButton
                  type="button"
                  disabled={savingRex}
                  onClick={handleSaveRexAndNext}
                  className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-semibold cursor-pointer"
                >
                  {savingRex ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>Hatch {rexName.trim() || 'Rex'} &amp; Continue</span>
                  <ArrowRight className="w-4 h-4" />
                </TactileButton>
              </div>
            </div>
          )}

          {/* STEP 2: INSTANT PLAYABLE HOMEBREW DEMO CARTRIDGES */}
          {step === 2 && (
            <div className="space-y-5">
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                No ROM files on hand? Boot a bundled open-source public-domain Game Boy homebrew
                cartridge in one click to test the WebAssembly core, CRT shaders, rewind, and live
                battery SRAM cloud sync in under 5 seconds.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {DEMO_CARTRIDGES.map((demo) => {
                  const isBooting = bootingDemoId === demo.id;
                  return (
                    <div
                      key={demo.id}
                      className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-neutral-50 dark:bg-[#111214] p-4 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-mono text-neutral-500">
                          <span style={{ color: demo.accentHex }}>GB · HOMEBREW</span>
                          <span>SHA {demo.romHash.slice(0, 8)}</span>
                        </div>
                        <h3 className="font-display text-base font-bold">{demo.title}</h3>
                        <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                          {demo.subtitle}
                        </p>
                        <div className="text-[11px] font-mono text-neutral-500 pt-1">
                          {demo.controlsHint}
                        </div>
                      </div>
                      <TactileButton
                        type="button"
                        disabled={Boolean(bootingDemoId)}
                        onClick={() => void handleBootDemo(demo)}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {isBooting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current" />
                        )}
                        <span>{isBooting ? 'Mounting Cartridge...' : 'Boot Demo Cartridge'}</span>
                      </TactileButton>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-xs text-neutral-500 hover:text-neutral-300 cursor-pointer"
                >
                  ← Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#D4441F] text-xs font-semibold cursor-pointer"
                >
                  <span>Import My Own ROMs</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: TACTILE DRAG-AND-DROP VAULT IMPORTER */}
          {step === 3 && (
            <div className="space-y-5">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".gb,.gbc,.gba,.nds,.nes,.sfc,.smc,.z64,.n64,.v64,.md,.gen,.bin,.cue,.chd,.iso,.pbp,.cso"
                className="hidden"
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void handleFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                }}
                className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors cursor-pointer ${
                  dragging
                    ? 'border-[#D4441F] bg-[#D4441F]/10'
                    : 'border-neutral-300 dark:border-[#323741] bg-neutral-50 dark:bg-[#111214] hover:border-[#D4441F]'
                }`}
              >
                <HardDriveUpload className="w-8 h-8 text-[#D4441F] mx-auto" />
                <div className="mt-3 font-display text-base font-bold">
                  Drop cartridge files here or click to browse
                </div>
                <p className="mt-1.5 font-mono text-[11px] text-neutral-500">
                  .gb · .gbc · .gba · .nds · .nes · .sfc · .smc · .z64 · .n64 · .md · .bin/.cue · .chd · .iso · .pbp
                </p>
                {importProgress && (
                  <div className="mt-4 max-w-sm mx-auto space-y-1.5">
                    <div className="flex justify-between font-mono text-[11px] text-[#7C9A7A]">
                      <span>{importProgress.stage}</span>
                      <span>{importProgress.percent}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-neutral-200 dark:bg-[#24272E] overflow-hidden">
                      <div
                        className="h-full bg-[#7C9A7A] transition-all"
                        style={{ width: `${importProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {importedEntries.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-mono text-[#7C9A7A]">
                    Verified &amp; Cached ({importedEntries.length})
                  </div>
                  <ul className="space-y-1.5 max-h-36 overflow-y-auto">
                    {importedEntries.map((r) => (
                      <li
                        key={r.id}
                        className="px-3 py-2 rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-200 dark:border-[#24272E] flex items-center justify-between text-xs"
                      >
                        <span className="font-medium truncate">{r.title}</span>
                        <span className="font-mono text-[11px] text-neutral-500 shrink-0 ml-2">
                          {r.systemId.toUpperCase()} · SHA {r.romHash.slice(0, 10)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="text-xs text-neutral-500 hover:text-neutral-300 cursor-pointer"
                >
                  ← Back to Demos
                </button>
                <TactileButton
                  type="button"
                  onClick={() => void onFinish()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-semibold cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Enter My Library</span>
                </TactileButton>
              </div>
            </div>
          )}

          {errorMsg && (
            <p role="alert" className="text-xs font-medium text-red-500">
              {errorMsg}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
