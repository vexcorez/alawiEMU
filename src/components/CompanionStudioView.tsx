import React, { useEffect, useState } from 'react';
import { BookOpen, Check, Eye, EyeOff, Lock, Save, Sparkles, Terminal, Unlock } from 'lucide-react';
import {
  COMPANION_BACKGROUNDS,
  COMPANION_HATS,
  COMPANION_HELD_ITEMS,
  COMPANION_POSES,
  COMPANION_VARIANTS,
  REX_LORE_ENTRIES,
  getCompanionDialogue,
  isCosmeticUnlocked,
} from '../lib/companionCatalog';
import type {
  CompanionConfig,
  CompanionMood,
  UserAchievementRecord,
} from '../lib/platformTypes';
import { sanitizePlainText } from '../lib/romSanitizer';
import { DinoSprite } from './DinoSprite';
import { RevealBlock } from './MotionPrimitives';

interface CompanionStudioViewProps {
  config: CompanionConfig;
  unlockedAchievements: UserAchievementRecord[];
  onUpdateConfig: (patch: Partial<CompanionConfig>) => void;
  onNavigate: (path: string) => void;
}

const PREVIEW_MOODS: Array<{ id: CompanionMood; label: string }> = [
  { id: 'welcome', label: 'Welcome' },
  { id: 'idle', label: 'Idle' },
  { id: 'playing', label: 'Playing' },
  { id: 'excited', label: 'Excited' },
  { id: 'celebrating', label: 'Celebrating' },
  { id: 'sweating', label: 'Sweating' },
  { id: 'sleeping', label: 'Sleeping' },
];

export const CompanionStudioView: React.FC<CompanionStudioViewProps> = ({
  config,
  unlockedAchievements,
  onUpdateConfig,
  onNavigate,
}) => {
  const [previewMood, setPreviewMood] = useState<CompanionMood>('welcome');
  const [nameDraft, setNameDraft] = useState(config.name || 'Rex');
  const [nameSaved, setNameSaved] = useState(false);
  const unlockedSet = new Set(unlockedAchievements.map((a) => a.achievementId));

  useEffect(() => {
    setNameDraft(config.name || 'Rex');
  }, [config.name]);

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizePlainText(nameDraft, 24) || 'Rex';
    onUpdateConfig({ name: clean });
    setNameDraft(clean);
    setNameSaved(true);
    window.setTimeout(() => setNameSaved(false), 1800);
  };

  const totalCosmetics =
    COMPANION_HATS.length +
    COMPANION_HELD_ITEMS.length +
    COMPANION_VARIANTS.length +
    COMPANION_BACKGROUNDS.length +
    COMPANION_POSES.length;
  const unlockedCosmetics =
    COMPANION_HATS.filter((x) => isCosmeticUnlocked(x, unlockedSet)).length +
    COMPANION_HELD_ITEMS.filter((x) => isCosmeticUnlocked(x, unlockedSet)).length +
    COMPANION_VARIANTS.filter((x) => isCosmeticUnlocked(x, unlockedSet)).length +
    COMPANION_BACKGROUNDS.filter((x) => isCosmeticUnlocked(x, unlockedSet)).length +
    COMPANION_POSES.filter((x) => isCosmeticUnlocked(x, unlockedSet)).length;

  const unlockedLoreCount = REX_LORE_ENTRIES.filter(
    (entry) =>
      unlockedSet.size >= entry.requiredUnlockedCount &&
      (!entry.requiredAchievementId || unlockedSet.has(entry.requiredAchievementId))
  ).length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-10">
      <RevealBlock className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-neutral-200 dark:border-[#24272E]">
        <div>
          <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
            Companion Evolution · 4-Slot Pixel Wardrobe
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">
            {config.name || 'Rex'} &mdash; Companion Studio
          </h1>
          <p className="mt-1.5 text-sm text-neutral-600 dark:text-neutral-400">
            <span className="font-mono tabular-nums">
              {unlockedCosmetics}/{totalCosmetics}
            </span>{' '}
            cosmetics &middot;{' '}
            <span className="font-mono tabular-nums">
              {unlockedLoreCount}/{REX_LORE_ENTRIES.length}
            </span>{' '}
            archive logs decrypted through your milestones.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onUpdateConfig({ enabled: !config.enabled, minimized: false })}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] hover:border-[#D4441F] text-xs font-medium cursor-pointer"
          >
            {config.enabled ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            <span>{config.enabled ? 'Hide Corner Companion' : 'Show Corner Companion'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/achievements')}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[42px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>View Achievements</span>
          </button>
        </div>
      </RevealBlock>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left 5 Cols: Live Pixel Stage & Name Tag */}
        <section className="lg:col-span-5 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-5 lg:sticky lg:top-20">
          <div className="flex items-center justify-between text-xs font-mono text-neutral-500">
            <span>Live Pixel Stage</span>
            <span>24×24 Crisp Sprite</span>
          </div>

          <div className="flex items-center justify-center p-4 rounded-xl bg-[#111214] border border-[#24272E]">
            <DinoSprite config={config} mood={previewMood} size={200} showBackground />
          </div>

          <p className="text-sm text-neutral-600 dark:text-neutral-300 text-center leading-relaxed">
            &ldquo;{getCompanionDialogue(previewMood)}&rdquo;
          </p>

          <form onSubmit={handleSaveName} className="pt-4 border-t border-neutral-200 dark:border-[#24272E] space-y-2">
            <label htmlFor="rex-name-input" className="text-xs font-medium text-neutral-500 block">
              Archivist Callsign
            </label>
            <div className="flex items-center gap-2">
              <input
                id="rex-name-input"
                type="text"
                maxLength={24}
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                placeholder="Rex"
                className="flex-1 px-3 py-2 min-h-[38px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-xs font-mono"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer"
              >
                {nameSaved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                <span>{nameSaved ? 'Saved' : 'Rename'}</span>
              </button>
            </div>
          </form>

          <div className="pt-4 border-t border-neutral-200 dark:border-[#24272E] space-y-2">
            <div className="text-xs font-medium text-neutral-500">Preview Mood Animation</div>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
              {PREVIEW_MOODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPreviewMood(m.id)}
                  className={`py-2 px-2 min-h-[36px] rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    previewMood === m.id
                      ? 'bg-[#D4441F] text-white'
                      : 'bg-neutral-100 dark:bg-[#111214] text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Right 7 Cols: 4-Slot Cosmetics + Lore Archive */}
        <section className="lg:col-span-7 space-y-8">
          {/* Slot 1: Hats & Accessories */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Slot 1 · Hats &amp; Headgear</h2>
              <span className="text-xs font-mono text-neutral-500">
                {COMPANION_HATS.filter((x) => isCosmeticUnlocked(x, unlockedSet)).length}/{COMPANION_HATS.length}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {COMPANION_HATS.map((hat) => {
                const unlocked = isCosmeticUnlocked(hat, unlockedSet);
                const equipped = config.hat === hat.id;
                return (
                  <button
                    key={hat.id}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => onUpdateConfig({ hat: hat.id })}
                    className={`p-3.5 rounded-xl border text-left transition-colors flex items-start justify-between gap-3 ${
                      equipped
                        ? 'border-[#D4441F] bg-[#D4441F]/10 cursor-pointer'
                        : unlocked
                        ? 'border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] hover:border-neutral-400 dark:hover:border-[#3E4450] cursor-pointer'
                        : 'border-neutral-200/70 dark:border-[#24272E] bg-neutral-100/60 dark:bg-[#141619] opacity-70 cursor-not-allowed'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="text-sm font-semibold">{hat.name}</div>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400">
                        {unlocked ? hat.description : hat.unlockRequirementLabel}
                      </p>
                    </div>
                    <div className="shrink-0 mt-0.5">
                      {equipped ? (
                        <Check className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52]" />
                      ) : !unlocked ? (
                        <Lock className="w-4 h-4 text-neutral-500" />
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Slot 2: Held Items */}
          <div className="space-y-3 pt-6 border-t border-neutral-200 dark:border-[#24272E]">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Slot 2 · Held Gear &amp; Relics</h2>
              <span className="text-xs font-mono text-neutral-500">
                {COMPANION_HELD_ITEMS.filter((x) => isCosmeticUnlocked(x, unlockedSet)).length}/
                {COMPANION_HELD_ITEMS.length}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {COMPANION_HELD_ITEMS.map((item) => {
                const unlocked = isCosmeticUnlocked(item, unlockedSet);
                const equipped = (config.heldItem || 'handheld') === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => onUpdateConfig({ heldItem: item.id })}
                    className={`p-3.5 rounded-xl border text-left transition-colors flex items-start justify-between gap-3 ${
                      equipped
                        ? 'border-[#D4441F] bg-[#D4441F]/10 cursor-pointer'
                        : unlocked
                        ? 'border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] hover:border-neutral-400 dark:hover:border-[#3E4450] cursor-pointer'
                        : 'border-neutral-200/70 dark:border-[#24272E] bg-neutral-100/60 dark:bg-[#141619] opacity-70 cursor-not-allowed'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="text-sm font-semibold">{item.name}</div>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400">
                        {unlocked ? item.description : item.unlockRequirementLabel}
                      </p>
                    </div>
                    <div className="shrink-0 mt-0.5">
                      {equipped ? (
                        <Check className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52]" />
                      ) : !unlocked ? (
                        <Lock className="w-4 h-4 text-neutral-500" />
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Slot 3: Palettes */}
          <div className="space-y-3 pt-6 border-t border-neutral-200 dark:border-[#24272E]">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Slot 3 · Shell &amp; Scale Palettes</h2>
              <span className="text-xs font-mono text-neutral-500">
                {COMPANION_VARIANTS.filter((x) => isCosmeticUnlocked(x, unlockedSet)).length}/
                {COMPANION_VARIANTS.length}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {COMPANION_VARIANTS.map((variant) => {
                const unlocked = isCosmeticUnlocked(variant, unlockedSet);
                const equipped = config.variant === variant.id;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => onUpdateConfig({ variant: variant.id })}
                    className={`p-3.5 rounded-xl border text-left transition-colors flex items-start justify-between gap-3 ${
                      equipped
                        ? 'border-[#D4441F] bg-[#D4441F]/10 cursor-pointer'
                        : unlocked
                        ? 'border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] hover:border-neutral-400 dark:hover:border-[#3E4450] cursor-pointer'
                        : 'border-neutral-200/70 dark:border-[#24272E] bg-neutral-100/60 dark:bg-[#141619] opacity-70 cursor-not-allowed'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="text-sm font-semibold">{variant.name}</div>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400">
                        {unlocked ? variant.description : variant.unlockRequirementLabel}
                      </p>
                    </div>
                    {equipped ? (
                      <Check className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52] shrink-0" />
                    ) : !unlocked ? (
                      <Lock className="w-4 h-4 text-neutral-500 shrink-0" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Slot 4: Poses & Pixel Backdrops */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-6 border-t border-neutral-200 dark:border-[#24272E]">
            <div className="space-y-3">
              <h2 className="font-display text-lg font-bold">Idle Pose</h2>
              <div className="space-y-2">
                {COMPANION_POSES.map((pose) => {
                  const unlocked = isCosmeticUnlocked(pose, unlockedSet);
                  const equipped = config.pose === pose.id;
                  return (
                    <button
                      key={pose.id}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => onUpdateConfig({ pose: pose.id })}
                      className={`w-full p-3 rounded-lg border text-left flex items-center justify-between gap-2 ${
                        equipped
                          ? 'border-[#D4441F] bg-[#D4441F]/10 cursor-pointer'
                          : unlocked
                          ? 'border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] cursor-pointer'
                          : 'border-neutral-200/70 dark:border-[#24272E] opacity-65 cursor-not-allowed'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold">{pose.name}</div>
                        <div className="text-[11px] text-neutral-500">
                          {unlocked ? pose.description : pose.unlockRequirementLabel}
                        </div>
                      </div>
                      {equipped ? (
                        <Check className="w-3.5 h-3.5 text-[#D4441F] shrink-0" />
                      ) : !unlocked ? (
                        <Lock className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="font-display text-lg font-bold">Slot 4 · Pixel Backdrop</h2>
              <div className="space-y-2">
                {COMPANION_BACKGROUNDS.map((bg) => {
                  const unlocked = isCosmeticUnlocked(bg, unlockedSet);
                  const equipped = config.background === bg.id;
                  return (
                    <button
                      key={bg.id}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => onUpdateConfig({ background: bg.id })}
                      className={`w-full p-3 rounded-lg border text-left flex items-center justify-between gap-2 ${
                        equipped
                          ? 'border-[#D4441F] bg-[#D4441F]/10 cursor-pointer'
                          : unlocked
                          ? 'border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] cursor-pointer'
                          : 'border-neutral-200/70 dark:border-[#24272E] opacity-65 cursor-not-allowed'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold">{bg.name}</div>
                        <div className="text-[11px] text-neutral-500">
                          {unlocked ? bg.description : bg.unlockRequirementLabel}
                        </div>
                      </div>
                      {equipped ? (
                        <Check className="w-3.5 h-3.5 text-[#D4441F] shrink-0" />
                      ) : !unlocked ? (
                        <Lock className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Encrypted Lore Archive: The Cartridge Archive */}
          <div className="pt-6 border-t border-neutral-200 dark:border-[#24272E] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#7C9A7A]" />
                <h2 className="font-display text-lg font-bold">The Cartridge Archive · Lore Logs</h2>
              </div>
              <span className="text-xs font-mono text-neutral-500">
                {unlockedLoreCount}/{REX_LORE_ENTRIES.length} Decrypted
              </span>
            </div>

            <div className="space-y-3">
              {REX_LORE_ENTRIES.map((entry) => {
                const decrypted =
                  unlockedSet.size >= entry.requiredUnlockedCount &&
                  (!entry.requiredAchievementId || unlockedSet.has(entry.requiredAchievementId));
                return (
                  <article
                    key={entry.id}
                    className={`rounded-xl border p-4 space-y-2 ${
                      decrypted
                        ? 'border-[#7C9A7A]/40 bg-[#111214] text-[#F4F4F5]'
                        : 'border-neutral-200 dark:border-[#24272E] bg-neutral-100/70 dark:bg-[#141619] text-neutral-500'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span className="inline-flex items-center gap-1.5 text-[#7C9A7A]">
                        <Terminal className="w-3.5 h-3.5" />
                        {entry.codeName}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {decrypted ? (
                          <>
                            <Unlock className="w-3 h-3 text-[#7C9A7A]" />
                            <span className="text-[#7C9A7A]">DECRYPTED</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-3 h-3" />
                            <span>ENCRYPTED</span>
                          </>
                        )}
                      </span>
                    </div>

                    {decrypted ? (
                      <>
                        <h3 className="font-display text-sm font-bold text-white">{entry.title}</h3>
                        <p className="text-xs text-neutral-300 leading-relaxed">
                          {entry.decryptedBody}
                        </p>
                        <div className="pt-1 text-[11px] font-mono text-[#FF7A52]/90 border-t border-white/10">
                          {entry.secretHint}
                        </div>
                      </>
                    ) : (
                      <p className="text-xs font-mono tracking-wider opacity-75">
                        {entry.encryptedPreview}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

