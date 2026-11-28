import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Cloud,
  Compass,
  Gamepad2,
  Heart,
  Layers,
  Lock,
  Moon,
  Save,
  Shield,
  Sparkles,
  Star,
  Sword,
  Trophy,
  Users,
} from 'lucide-react';
import {
  ACHIEVEMENT_DEFINITIONS,
  getAchievementProgress,
  MILESTONE_DEFINITIONS,
  type AchievementDefinition,
} from '../lib/achievementsCatalog';
import type {
  AchievementCategory,
  AchievementRarity,
  UserAchievementRecord,
  UserEvaluationSnapshot,
  UserMilestoneRecord,
} from '../lib/platformTypes';
import { RevealBlock } from './MotionPrimitives';

interface AchievementsViewProps {
  unlocked: UserAchievementRecord[];
  milestones: UserMilestoneRecord[];
  snapshot: UserEvaluationSnapshot;
  isSignedIn: boolean;
  onNavigate: (path: string) => void;
}

const RARITY_STYLES: Record<AchievementRarity, { text: string; border: string; label: string }> = {
  common: { text: 'text-neutral-500 dark:text-neutral-400', border: 'border-neutral-200 dark:border-[#2B2F36]', label: 'Common' },
  uncommon: { text: 'text-[#6A8A68] dark:text-[#7C9A7A]', border: 'border-[#7C9A7A]/40', label: 'Uncommon' },
  rare: { text: 'text-sky-600 dark:text-sky-400', border: 'border-sky-500/40', label: 'Rare' },
  epic: { text: 'text-amber-600 dark:text-amber-400', border: 'border-amber-500/40', label: 'Epic' },
  legendary: { text: 'text-[#D4441F] dark:text-[#FF7A52]', border: 'border-[#D4441F]/60', label: 'Legendary' },
  secret: { text: 'text-violet-600 dark:text-violet-400', border: 'border-violet-500/40', label: 'Secret' },
};

function renderIcon(key: AchievementDefinition['iconKey']) {
  const cls = 'w-4 h-4';
  switch (key) {
    case 'trophy':
      return <Trophy className={cls} />;
    case 'save':
      return <Save className={cls} />;
    case 'sword':
      return <Sword className={cls} />;
    case 'clock':
      return <Clock className={cls} />;
    case 'layers':
      return <Layers className={cls} />;
    case 'gamepad':
      return <Gamepad2 className={cls} />;
    case 'cloud':
      return <Cloud className={cls} />;
    case 'compass':
      return <Compass className={cls} />;
    case 'users':
      return <Users className={cls} />;
    case 'heart':
      return <Heart className={cls} />;
    case 'star':
      return <Star className={cls} />;
    case 'moon':
      return <Moon className={cls} />;
    case 'shield':
      return <Shield className={cls} />;
    case 'sparkles':
    case 'cartridge':
    default:
      return <Sparkles className={cls} />;
  }
}

export const AchievementsView: React.FC<AchievementsViewProps> = ({
  unlocked,
  milestones,
  snapshot,
  isSignedIn,
  onNavigate,
}) => {
  const [sectionTab, setSectionTab] = useState<'achievements' | 'milestones'>('achievements');
  const [categoryFilter, setCategoryFilter] = useState<'all' | AchievementCategory>('all');
  const [rarityFilter, setRarityFilter] = useState<'all' | AchievementRarity>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unlocked' | 'locked'>('all');

  const unlockedMap = useMemo(
    () => new Map(unlocked.map((u) => [u.achievementId, u.unlockedAt])),
    [unlocked]
  );
  const milestoneMap = useMemo(
    () => new Map(milestones.map((m) => [m.milestoneId, m.reachedAt])),
    [milestones]
  );

  const totalCount = ACHIEVEMENT_DEFINITIONS.length;
  const unlockedCount = unlockedMap.size;
  const completionPct = totalCount > 0 ? Math.round((unlockedCount / totalCount) * 100) : 0;

  const recentUnlocks = useMemo(() => {
    return [...unlocked]
      .sort((a, b) => Date.parse(b.unlockedAt) - Date.parse(a.unlockedAt))
      .slice(0, 4)
      .map((rec) => ({
        rec,
        def: ACHIEVEMENT_DEFINITIONS.find((d) => d.id === rec.achievementId),
      }))
      .filter((x): x is { rec: UserAchievementRecord; def: AchievementDefinition } => Boolean(x.def));
  }, [unlocked]);

  const filteredAchievements = useMemo(() => {
    return ACHIEVEMENT_DEFINITIONS.filter((def) => {
      const isUnlocked = unlockedMap.has(def.id);
      if (categoryFilter !== 'all' && def.category !== categoryFilter) return false;
      if (rarityFilter !== 'all' && def.rarity !== rarityFilter) return false;
      if (statusFilter === 'unlocked' && !isUnlocked) return false;
      if (statusFilter === 'locked' && isUnlocked) return false;
      return true;
    }).sort((a, b) => {
      const aU = unlockedMap.has(a.id) ? 1 : 0;
      const bU = unlockedMap.has(b.id) ? 1 : 0;
      return bU - aU;
    });
  }, [categoryFilter, rarityFilter, statusFilter, unlockedMap]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-8">
      {/* Header & Summary */}
      <RevealBlock className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-neutral-200 dark:border-[#24272E]">
        <div className="space-y-2">
          <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
            Progression · Achievements &amp; Personal Milestones
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight">
            Achievements &amp; Milestones
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-2xl">
            Every achievement unlocks persistently on your alawiEMU account and earns new pixel cosmetics for your dinosaur companion.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div
            role="tablist"
            aria-label="Progression view"
            className="inline-flex rounded-lg p-1 bg-neutral-200/70 dark:bg-[#191B1F] border border-neutral-300 dark:border-[#2B2F36]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={sectionTab === 'achievements'}
              onClick={() => setSectionTab('achievements')}
              className={`px-3.5 py-2 min-h-[38px] rounded-md text-xs font-medium cursor-pointer ${
                sectionTab === 'achievements'
                  ? 'bg-[#D4441F] text-white'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-white'
              }`}
            >
              Achievements ({unlockedCount}/{totalCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sectionTab === 'milestones'}
              onClick={() => setSectionTab('milestones')}
              className={`px-3.5 py-2 min-h-[38px] rounded-md text-xs font-medium cursor-pointer ${
                sectionTab === 'milestones'
                  ? 'bg-[#D4441F] text-white'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-white'
              }`}
            >
              Milestones ({milestoneMap.size}/{MILESTONE_DEFINITIONS.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('/companion')}
            className="px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] hover:border-[#D4441F] text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            Companion Studio
          </button>
        </div>
      </RevealBlock>

      {!isSignedIn && (
        <div className="rounded-xl border border-neutral-300 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            Create an alawiEMU account to start tracking persistent achievements, personal milestones, and companion unlocks.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/signup')}
            className="px-4 py-2.5 min-h-[42px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Create Account
          </button>
        </div>
      )}

      {/* Overall Completion Bar + Recent Unlocks */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 flex flex-col justify-between gap-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <div className="text-xs text-neutral-500">Overall Completion</div>
              <div className="mt-1 font-mono text-3xl font-bold tabular-nums">{completionPct}%</div>
            </div>
            <div className="text-right font-mono text-xs text-neutral-500 tabular-nums">
              {unlockedCount} of {totalCount} unlocked
            </div>
          </div>

          <div className="h-2.5 rounded-sm bg-neutral-200 dark:bg-[#111214] overflow-hidden border border-neutral-300/60 dark:border-[#24272E]">
            <div
              className="h-full bg-[#D4441F] transition-all duration-300"
              style={{ width: `${completionPct}%` }}
            />
          </div>

          <dl className="grid grid-cols-3 gap-4 pt-3 border-t border-neutral-200 dark:border-[#24272E] text-xs">
            <div>
              <dt className="text-neutral-500">Milestones</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                {milestoneMap.size}/{MILESTONE_DEFINITIONS.length}
              </dd>
            </div>
            <div>
              <dt className="text-neutral-500">Rare+</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                {
                  ACHIEVEMENT_DEFINITIONS.filter(
                    (d) =>
                      unlockedMap.has(d.id) &&
                      (d.rarity === 'rare' || d.rarity === 'epic' || d.rarity === 'legendary' || d.rarity === 'secret')
                  ).length
                }
              </dd>
            </div>
            <div>
              <dt className="text-neutral-500">Secrets Found</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                {
                  ACHIEVEMENT_DEFINITIONS.filter((d) => d.hidden && unlockedMap.has(d.id)).length
                }
                /{ACHIEVEMENT_DEFINITIONS.filter((d) => d.hidden).length}
              </dd>
            </div>
          </dl>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold">Recent Unlocks</h2>
            <span className="text-xs font-mono text-neutral-500">Latest Activity</span>
          </div>

          {recentUnlocks.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400 py-4">
              No achievements unlocked yet. Sign in, import your first cartridge, or start a play session to earn your first badge.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {recentUnlocks.map(({ rec, def }) => (
                <div
                  key={def.id}
                  className="p-3 rounded-lg border border-neutral-200 dark:border-[#24272E] bg-neutral-50 dark:bg-[#141619] flex items-start gap-3"
                >
                  <div className="w-8 h-8 rounded-md bg-[#D4441F]/15 text-[#D4441F] dark:text-[#FF7A52] flex items-center justify-center shrink-0">
                    {renderIcon(def.iconKey)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{def.title}</div>
                    <div className="mt-0.5 text-[11px] font-mono text-neutral-500">
                      {RARITY_STYLES[def.rarity].label} · {new Date(rec.unlockedAt).toLocaleDateString()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {sectionTab === 'achievements' ? (
        <section className="space-y-6">
          {/* Filters */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  { id: 'all', label: 'All Categories' },
                  { id: 'gaming', label: 'Gaming' },
                  { id: 'platform', label: 'Platform' },
                  { id: 'exploration', label: 'Exploration' },
                  { id: 'social', label: 'Social' },
                  { id: 'secret', label: 'Secret' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategoryFilter(c.id)}
                  className={`px-3 py-1.5 min-h-[38px] rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    categoryFilter === c.id
                      ? 'bg-[#D4441F] text-white'
                      : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200/70 dark:hover:bg-[#191B1F]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Filter by rarity"
                value={rarityFilter}
                onChange={(e) => setRarityFilter(e.target.value as 'all' | AchievementRarity)}
                className="px-3 py-1.5 min-h-[38px] rounded-lg bg-white dark:bg-[#191B1F] border border-neutral-300 dark:border-[#2B2F36] text-xs"
              >
                <option value="all">All Rarities</option>
                <option value="common">Common</option>
                <option value="uncommon">Uncommon</option>
                <option value="rare">Rare</option>
                <option value="epic">Epic</option>
                <option value="legendary">Legendary</option>
                <option value="secret">Secret</option>
              </select>

              <select
                aria-label="Filter by unlock state"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'unlocked' | 'locked')}
                className="px-3 py-1.5 min-h-[38px] rounded-lg bg-white dark:bg-[#191B1F] border border-neutral-300 dark:border-[#2B2F36] text-xs"
              >
                <option value="all">All States</option>
                <option value="unlocked">Unlocked</option>
                <option value="locked">Locked</option>
              </select>
            </div>
          </div>

          {/* Achievement Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredAchievements.map((def) => {
              const unlockedAt = unlockedMap.get(def.id);
              const isUnlocked = Boolean(unlockedAt);
              const isHiddenMasked = Boolean(def.hidden && !isUnlocked);
              const rarityStyle = RARITY_STYLES[def.rarity];
              const progress = getAchievementProgress(def, snapshot);

              return (
                <article
                  key={def.id}
                  className={`rounded-xl border p-5 flex items-start gap-4 transition-colors ${
                    isUnlocked
                      ? `bg-white dark:bg-[#191B1F] ${rarityStyle.border}`
                      : 'bg-neutral-100/70 dark:bg-[#141619] border-neutral-200 dark:border-[#24272E]'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
                      isUnlocked
                        ? 'bg-[#D4441F]/15 border-[#D4441F]/50 text-[#D4441F] dark:text-[#FF7A52]'
                        : 'bg-neutral-200/70 dark:bg-[#1C1E24] border-neutral-300 dark:border-[#2B2F36] text-neutral-500'
                    }`}
                  >
                    {isHiddenMasked ? <Lock className="w-4 h-4" /> : renderIcon(def.iconKey)}
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-bold">
                          {isHiddenMasked ? 'Hidden Achievement' : def.title}
                        </h3>
                        <div className="mt-0.5 text-xs font-mono flex flex-wrap items-center gap-1.5">
                          <span className={rarityStyle.text}>{rarityStyle.label}</span>
                          <span className="text-neutral-500" aria-hidden="true">·</span>
                          <span className="capitalize text-neutral-500">{def.category}</span>
                        </div>
                      </div>

                      {isUnlocked ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-1" />
                      ) : (
                        <span className="font-mono text-xs text-neutral-500 tabular-nums shrink-0">
                          {progress.percent}%
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                      {isHiddenMasked
                        ? 'Discover this secret achievement naturally through gameplay and exploration.'
                        : def.description}
                    </p>

                    {isUnlocked ? (
                      <div className="text-[11px] font-mono text-neutral-500">
                        Unlocked {new Date(unlockedAt!).toLocaleDateString()}
                      </div>
                    ) : !isHiddenMasked && def.targetValue > 1 ? (
                      <div className="space-y-1 pt-1">
                        <div className="h-1.5 rounded-sm bg-neutral-200 dark:bg-[#111214] overflow-hidden">
                          <div
                            className="h-full bg-[#7C9A7A]"
                            style={{ width: `${progress.percent}%` }}
                          />
                        </div>
                        <div className="text-[11px] font-mono text-neutral-500 tabular-nums">
                          {def.unitLabel === 'seconds'
                            ? `${Math.floor(progress.current / 3600)}h / ${Math.floor(progress.target / 3600)}h`
                            : `${progress.current} / ${progress.target} ${def.unitLabel}`}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : (
        /* Milestones Chronological Timeline */
        <section aria-label="Personal gaming journey milestones" className="space-y-4">
          <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] divide-y divide-neutral-200 dark:divide-[#24272E]">
            {MILESTONE_DEFINITIONS.map((m) => {
              const reachedAt = milestoneMap.get(m.id);
              const reached = Boolean(reachedAt);
              const current = Math.min(m.targetValue, m.getValue(snapshot));
              const pct = Math.round((current / m.targetValue) * 100);
              return (
                <div key={m.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 font-mono text-xs font-bold ${
                        reached
                          ? 'border-[#D4441F] bg-[#D4441F]/15 text-[#D4441F] dark:text-[#FF7A52]'
                          : 'border-neutral-300 dark:border-[#2B2F36] bg-neutral-100 dark:bg-[#141619] text-neutral-500'
                      }`}
                    >
                      {reached ? <CheckCircle2 className="w-4 h-4" /> : m.unitLabel.slice(0, 3)}
                    </div>
                    <div>
                      <h3 className="font-display text-base font-bold">{m.title}</h3>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5">
                        {m.description}
                      </p>
                    </div>
                  </div>

                  <div className="sm:text-right shrink-0 space-y-1 min-w-[140px]">
                    {reached ? (
                      <div className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                        Reached {new Date(reachedAt!).toLocaleDateString()}
                      </div>
                    ) : (
                      <>
                        <div className="text-xs font-mono text-neutral-500 tabular-nums">
                          {pct}% toward {m.unitLabel}
                        </div>
                        <div className="h-1.5 rounded-sm bg-neutral-200 dark:bg-[#111214] overflow-hidden">
                          <div className="h-full bg-[#7C9A7A]" style={{ width: `${pct}%` }} />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
