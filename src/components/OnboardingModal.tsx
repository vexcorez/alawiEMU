import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  FolderOpen,
  HardDriveUpload,
  Loader2,
  Play,
  Save,
  Settings,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { DEMO_CARTRIDGES, type DemoCartridgeDefinition } from '../lib/demoRoms';
import { importRomFile, type RomEntry, type RomProgressEvent } from '../lib/localDb';
import {
  DEFAULT_COMPANION_CONFIG,
  type CompanionConfig,
  type CompanionVariantId,
} from '../lib/platformTypes';
import { ACCEPTED_ROM_EXTENSIONS } from '../lib/systems';
import { DinoSprite } from './DinoSprite';
import { TactileButton } from './MotionPrimitives';

const STARTER_COLORWAYS: Array<{
  id: CompanionVariantId;
  label: string;
  swatch: string;
  sub: string;
}> = [
  { id: 'dmg-pea', label: 'Classic Olive', swatch: '#6B803A', sub: 'Retro handheld' },
  { id: 'atomic-purple', label: 'Atomic Purple', swatch: '#6D5B8E', sub: 'Clear purple' },
  { id: 'classic-charcoal', label: 'Charcoal', swatch: '#4A4E57', sub: 'Dark matte' },
  { id: 'amber-crt', label: 'Warm Amber', swatch: '#C27A22', sub: 'Retro glow' },
];

const TOUR_STOPS = [
  {
    id: 'library',
    title: 'My Library',
    Icon: FolderOpen,
    summary: 'Your shelf of games.',
    detail:
      'Add game files, pick between Shelf or List view, add your own cover photos and notes, or delete games anytime.',
  },
  {
    id: 'saves',
    title: 'Save Vault',
    Icon: Save,
    summary: 'Every save stays safe in your cloud.',
    detail:
      'Both in-game saves and instant Save States sync to your account so you can continue on your phone or computer.',
  },
  {
    id: 'party',
    title: 'Party Room & Soul Link',
    Icon: Users,
    summary: 'Play together with friends.',
    detail:
      'Share a room code so friends can watch your screen, plug into Player 2, or track a live Pokemon Soul Link run.',
  },
  {
    id: 'rex',
    title: 'Rex & Trophies',
    Icon: Trophy,
    summary: 'Unlock hats and styles as you play.',
    detail:
      'Playing games and trying features unlocks trophies and new looks for your dino buddy.',
  },
  {
    id: 'settings',
    title: 'Settings & Privacy',
    Icon: Settings,
    summary: 'Speed controls & your data.',
    detail:
      'Switch speed modes for your device, test your controller, export your data, or request full deletion anytime.',
  },
] as const;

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
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [activeTourId, setActiveTourId] = useState<string>('library');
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

  const activeStop = TOUR_STOPS.find((t) => t.id === activeTourId) ?? TOUR_STOPS[0];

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
      setErrorMsg(err instanceof Error ? err.message : 'Could not boot starter game.');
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
        setErrorMsg(err instanceof Error ? err.message : `Could not add ${file.name}`);
      }
    }
    setImportProgress(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to alawiEMU"
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-2xl rounded-xl border border-white/10 bg-[#14161C] text-[#F4F4F5] shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-4 bg-[#101114] border-b border-white/10 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-neutral-400">
              Getting Started · Step {step} of 4
            </div>
            <h2 className="font-display text-base font-bold truncate">
              {step === 1
                ? 'Meet Your Dino Companion'
                : step === 2
                  ? 'Quick Tour Around alawiEMU'
                  : step === 3
                    ? 'Try a Free Starter Game'
                    : 'Add Your Own Games'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void onFinish()}
            aria-label="Close guide"
            className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-[#24272E] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="h-1 bg-[#24272E]">
          <div
            className="h-full bg-[#F97316] transition-all duration-300"
            style={{ width: `${(step / 4) * 100}%` }}
          />
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          {/* STEP 1: MEET REX */}
          {step === 1 && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row items-center gap-6 p-5 rounded-xl bg-[#101217] border border-white/10">
                <DinoSprite
                  config={previewConfig}
                  mood="welcome"
                  size={96}
                  showBackground
                  className="border border-white/10 shrink-0"
                />
                <div className="space-y-1.5 text-center sm:text-left">
                  <div className="text-xs font-semibold text-[#22C55E]">Early Beta Ready</div>
                  <p className="text-sm text-neutral-300 leading-relaxed">
                    {rexName.trim() || 'Rex'} watches your saves and unlocks hats and colors as you play. Give them a name and pick a starter color.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="onboarding-rex-name" className="block text-xs font-medium text-neutral-400">
                  Companion Name
                </label>
                <input
                  id="onboarding-rex-name"
                  type="text"
                  maxLength={24}
                  value={rexName}
                  onChange={(e) => setRexName(e.target.value)}
                  placeholder="Rex"
                  className="w-full px-3.5 py-2.5 min-h-[42px] rounded-lg bg-[#101217] border border-white/10 text-sm text-white focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {STARTER_COLORWAYS.map((c) => {
                  const active = selectedVariant === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedVariant(c.id)}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        active ? 'border-[#F97316] bg-[#F97316]/10' : 'border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="w-4 h-4 rounded-sm" style={{ backgroundColor: c.swatch }} />
                        {active && <Check className="w-3.5 h-3.5 text-[#F97316]" />}
                      </div>
                      <div className="mt-2 text-xs font-semibold">{c.label}</div>
                      <div className="text-[11px] text-neutral-400">{c.sub}</div>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => void onFinish()}
                  className="text-xs text-neutral-400 hover:text-white cursor-pointer"
                >
                  Skip tour
                </button>
                <TactileButton
                  type="button"
                  disabled={savingRex}
                  onClick={handleSaveRexAndNext}
                  className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-sm font-semibold cursor-pointer"
                >
                  {savingRex ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>Save &amp; Take Tour</span>
                  <ArrowRight className="w-4 h-4" />
                </TactileButton>
              </div>
            </div>
          )}

          {/* STEP 2: GUIDED WEBSITE TOUR */}
          {step === 2 && (
            <div className="space-y-5">
              <p className="text-sm text-neutral-300">
                Click any section below to see where everything lives on the website:
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                {TOUR_STOPS.map((stop) => {
                  const Icon = stop.Icon;
                  const active = stop.id === activeStop.id;
                  return (
                    <button
                      key={stop.id}
                      type="button"
                      onClick={() => setActiveTourId(stop.id)}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex flex-col gap-1.5 ${
                        active
                          ? 'border-[#F97316] bg-[#F97316]/12 text-white'
                          : 'border-white/10 bg-[#101217] text-neutral-400 hover:text-white'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${active ? 'text-[#F97316]' : 'text-neutral-400'}`} />
                      <span className="text-xs font-bold leading-snug">{stop.title}</span>
                    </button>
                  );
                })}
              </div>

              <div className="p-5 rounded-xl bg-[#101217] border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-lg font-bold text-white">{activeStop.title}</h3>
                  <span className="text-xs font-semibold text-[#22C55E]">{activeStop.summary}</span>
                </div>
                <p className="text-sm text-neutral-300 leading-relaxed">{activeStop.detail}</p>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-xs text-neutral-400 hover:text-white cursor-pointer"
                >
                  Back
                </button>
                <TactileButton
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-sm font-semibold cursor-pointer"
                >
                  <span>Next: Starter Games</span>
                  <ArrowRight className="w-4 h-4" />
                </TactileButton>
              </div>
            </div>
          )}

          {/* STEP 3: FREE STARTER DEMO GAMES */}
          {step === 3 && (
            <div className="space-y-5">
              <p className="text-sm text-neutral-300">
                No game files on hand? Try a free open-source starter game right now, or jump ahead to add your own.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {DEMO_CARTRIDGES.map((demo) => {
                  const isBooting = bootingDemoId === demo.id;
                  return (
                    <div
                      key={demo.id}
                      className="rounded-xl border border-white/10 bg-[#101217] p-4 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-semibold" style={{ color: demo.accentHex }}>
                          GAME BOY · FREE STARTER
                        </span>
                        <h3 className="font-display text-base font-bold text-white">{demo.title}</h3>
                        <p className="text-xs text-neutral-400 leading-relaxed">{demo.subtitle}</p>
                      </div>
                      <TactileButton
                        type="button"
                        disabled={Boolean(bootingDemoId)}
                        onClick={() => void handleBootDemo(demo)}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[40px] rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#08090B] text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        {isBooting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current" />
                        )}
                        <span>{isBooting ? 'Starting...' : 'Play Demo'}</span>
                      </TactileButton>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="text-xs text-neutral-400 hover:text-white cursor-pointer"
                >
                  Back to Tour
                </button>
                <button
                  type="button"
                  onClick={() => setStep(4)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-bold cursor-pointer"
                >
                  <span>Next: Add My Games</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: ADD YOUR OWN GAMES */}
          {step === 4 && (
            <div className="space-y-5">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPTED_ROM_EXTENSIONS.join(',')}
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
                    ? 'border-[#F97316] bg-[#F97316]/10'
                    : 'border-[#323741] bg-[#101217] hover:border-[#F97316]'
                }`}
              >
                <HardDriveUpload className="w-8 h-8 text-[#F97316] mx-auto" />
                <div className="mt-3 font-display text-base font-bold text-white">
                  Drop game files here or click to pick files
                </div>
                <p className="mt-1.5 text-xs text-neutral-400">
                  Works with 42 consoles across Nintendo, Sega, PlayStation, Atari, Arcade, and more.
                </p>
                {importProgress && (
                  <div className="mt-4 max-w-sm mx-auto space-y-1.5">
                    <div className="flex justify-between text-[11px] text-[#22C55E]">
                      <span>{importProgress.stage}</span>
                      <span>{importProgress.percent}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#24272E] overflow-hidden">
                      <div
                        className="h-full bg-[#22C55E] transition-all"
                        style={{ width: `${importProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {importedEntries.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs text-[#22C55E]">Added ({importedEntries.length})</div>
                  <ul className="space-y-1.5 max-h-32 overflow-y-auto">
                    {importedEntries.map((r) => (
                      <li
                        key={r.id}
                        className="px-3 py-2 rounded-lg bg-[#101217] border border-white/10 flex items-center justify-between text-xs"
                      >
                        <span className="font-medium truncate">{r.title}</span>
                        <span className="text-[11px] text-neutral-400 shrink-0 ml-2 uppercase">
                          {r.systemId}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="text-xs text-neutral-400 hover:text-white cursor-pointer"
                >
                  Back
                </button>
                <TactileButton
                  type="button"
                  onClick={() => void onFinish()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-sm font-semibold cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Open My Library</span>
                </TactileButton>
              </div>
            </div>
          )}

          {errorMsg && (
            <p role="alert" className="text-xs font-medium text-red-400">
              {errorMsg}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
