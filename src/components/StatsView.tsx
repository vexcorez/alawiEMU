import React, { useMemo, useState } from 'react';
import { Calendar, Download, Sparkles, Trophy } from 'lucide-react';
import { ACHIEVEMENT_DEFINITIONS, MILESTONE_DEFINITIONS } from '../lib/achievementsCatalog';
import type {
  CompanionConfig,
  GameMetadataRecord,
  GameSessionRecord,
  UserAchievementRecord,
  UserMilestoneRecord,
} from '../lib/platformTypes';
import {
  computeAnnualRecap,
  computeGamingStats,
  formatDurationCompact,
} from '../lib/statsLogic';
import { CONSOLE_SYSTEMS } from '../lib/systems';
import { DinoSprite } from './DinoSprite';
import { RevealBlock, TactileButton } from './MotionPrimitives';

interface StatsViewProps {
  username: string;
  displayName: string;
  companion: CompanionConfig;
  games: GameMetadataRecord[];
  sessions: GameSessionRecord[];
  savesCount: number;
  achievements: UserAchievementRecord[];
  milestones: UserMilestoneRecord[];
  isSignedIn: boolean;
  onNavigate: (path: string) => void;
}

export const StatsView: React.FC<StatsViewProps> = ({
  username,
  displayName,
  companion,
  games,
  sessions,
  savesCount,
  achievements,
  milestones,
  isSignedIn,
  onNavigate,
}) => {
  const currentYear = new Date().getFullYear();
  const [exportedNote, setExportedNote] = useState<string | null>(null);

  const stats = useMemo(
    () =>
      computeGamingStats({
        games,
        sessions,
        savesCount,
        achievements,
        milestones,
      }),
    [games, sessions, savesCount, achievements, milestones]
  );

  const reachedMilestoneTitles = useMemo(
    () =>
      milestones
        .map((m) => MILESTONE_DEFINITIONS.find((d) => d.id === m.milestoneId)?.title)
        .filter((t): t is string => Boolean(t)),
    [milestones]
  );

  const recap = useMemo(
    () =>
      computeAnnualRecap({
        year: currentYear,
        games,
        sessions,
        achievements,
        milestoneTitles: reachedMilestoneTitles,
      }),
    [currentYear, games, sessions, achievements, reachedMilestoneTitles]
  );

  const maxMonthlyHours = Math.max(
    1,
    ...stats.monthlyPlaytime.map((m) => m.hours)
  );

  const achievementPct = Math.round(
    (achievements.length / Math.max(1, ACHIEVEMENT_DEFINITIONS.length)) * 100
  );

  const handleExportRecapCard = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Matte charcoal industrial handheld card
    ctx.fillStyle = '#111214';
    ctx.fillRect(0, 0, 960, 540);
    ctx.strokeStyle = '#2B2F36';
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, 912, 492);

    ctx.fillStyle = '#D4441F';
    ctx.fillRect(24, 24, 912, 10);

    ctx.fillStyle = '#9CA3AF';
    ctx.font = '600 18px monospace';
    ctx.fillText(`alawiEMU · ${recap.year} GAMING RECAP`, 56, 82);

    ctx.fillStyle = '#F4F4F5';
    ctx.font = '700 40px sans-serif';
    ctx.fillText(`${displayName} (@${username})`, 56, 136);

    ctx.fillStyle = '#7C9A7A';
    ctx.font = '400 20px sans-serif';
    ctx.fillText(`"${recap.companionReaction}"`, 56, 178);

    const blocks = [
      { label: 'TOTAL PLAYTIME', value: `${recap.totalHours} hrs` },
      { label: 'GAMES COMPLETED', value: String(recap.gamesCompleted) },
      { label: 'ACHIEVEMENTS', value: String(recap.achievementsUnlocked) },
      { label: 'TOP CONSOLE', value: recap.mostPlayedConsole?.name || 'None yet' },
      { label: 'MOST PLAYED GAME', value: recap.mostPlayedGame?.title || 'None yet' },
      { label: 'MOST ACTIVE MONTH', value: recap.mostActiveMonth?.label || 'None yet' },
    ];

    blocks.forEach((b, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = 56 + col * 290;
      const y = 230 + row * 120;

      ctx.fillStyle = '#191B1F';
      ctx.fillRect(x, y, 268, 96);
      ctx.strokeStyle = '#2B2F36';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, 268, 96);

      ctx.fillStyle = '#9CA3AF';
      ctx.font = '500 13px monospace';
      ctx.fillText(b.label, x + 18, y + 32);

      ctx.fillStyle = '#F4F4F5';
      ctx.font = '700 24px monospace';
      ctx.fillText(b.value.slice(0, 18), x + 18, y + 70);
    });

    ctx.fillStyle = '#6B7280';
    ctx.font = '500 14px monospace';
    ctx.fillText('alawiEMU — Your games. Your progress. Your people. Everywhere.', 56, 492);

    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `alawiemu-recap-${recap.year}-${username || 'player'}.png`;
    a.click();
    setExportedNote('Recap card exported as PNG.');
    window.setTimeout(() => setExportedNote(null), 3000);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-10">
      <RevealBlock className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-neutral-200 dark:border-[#24272E]">
        <div>
          <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
            Personal Gaming History · Recorded Telemetry Only
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">
            Gaming Statistics &amp; Recap
          </h1>
          <p className="mt-1.5 text-sm text-neutral-600 dark:text-neutral-400">
            Every metric below is calculated strictly from your recorded play sessions, library metadata, and saves.
          </p>
        </div>

        {!isSignedIn && (
          <button
            type="button"
            onClick={() => onNavigate('/signup')}
            className="px-4 py-2.5 min-h-[42px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer"
          >
            Create Account to Track Stats
          </button>
        )}
      </RevealBlock>

      {/* Primary KPI Strip */}
      <section aria-label="Core gaming statistics">
        <dl className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {[
            { label: 'Total Playtime', value: formatDurationCompact(stats.totalPlaySeconds) },
            { label: 'Games Imported', value: String(stats.gamesImported) },
            { label: 'Games Played', value: String(stats.gamesPlayed) },
            { label: 'Completed', value: String(stats.gamesCompleted) },
            { label: 'Save Files', value: String(stats.saveFilesCount) },
            { label: 'Avg Session', value: formatDurationCompact(stats.averageSessionSeconds) },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-4"
            >
              <dt className="text-xs text-neutral-500 dark:text-neutral-400">{item.label}</dt>
              <dd className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Monthly Playtime Chart + Console Distribution */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold">Monthly Playtime</h2>
              <p className="text-xs text-neutral-500">Recorded hours over the last 6 months</p>
            </div>
            <span className="font-mono text-xs text-neutral-500 tabular-nums">
              {sessions.length} session{sessions.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="h-48 flex items-end justify-between gap-3 pt-4">
            {stats.monthlyPlaytime.map((point) => {
              const barPct = point.hours > 0 ? Math.max(8, Math.round((point.hours / maxMonthlyHours) * 100)) : 3;
              return (
                <div key={point.monthKey} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                  <span className="font-mono text-[11px] text-neutral-500 tabular-nums">
                    {point.hours > 0 ? `${point.hours}h` : '0'}
                  </span>
                  <div className="w-full max-w-[44px] h-32 rounded-md bg-neutral-100 dark:bg-[#111214] border border-neutral-200 dark:border-[#24272E] flex items-end overflow-hidden">
                    <div
                      className={`w-full transition-all duration-300 ${
                        point.hours > 0 ? 'bg-[#D4441F]' : 'bg-neutral-300 dark:bg-[#24272E]'
                      }`}
                      style={{ height: `${barPct}%` }}
                    />
                  </div>
                  <span className="font-mono text-xs text-neutral-500">{point.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold">Console Distribution</h2>
              <p className="text-xs text-neutral-500">
                Top system: {stats.mostPlayedConsole?.name ?? 'None recorded yet'}
              </p>
            </div>
          </div>

          {stats.consoleDistribution.length === 0 ? (
            <p className="text-sm text-neutral-500 py-8">
              Import and launch a game to build your hardware distribution breakdown.
            </p>
          ) : (
            <div className="space-y-3.5">
              {stats.consoleDistribution.slice(0, 6).map((c) => (
                <div key={c.systemId} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">{c.name}</span>
                    <span className="font-mono text-neutral-500 tabular-nums">
                      {formatDurationCompact(c.seconds)} · {c.gamesCount} game{c.gamesCount === 1 ? '' : 's'} ({c.percent}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-sm bg-neutral-100 dark:bg-[#111214] overflow-hidden">
                    <div
                      className="h-full bg-[#7C9A7A]"
                      style={{ width: `${Math.max(4, c.percent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Most Played Games + 12-Week Activity Calendar */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold">Most Played Games</h2>
            <span className="font-mono text-xs text-neutral-500">Top Ranking</span>
          </div>

          {stats.mostPlayedGames.length === 0 ? (
            <p className="text-sm text-neutral-500 py-4">
              No games played yet. Launch a title from your library to record playtime.
            </p>
          ) : (
            <ol className="divide-y divide-neutral-200 dark:divide-[#24272E]">
              {stats.mostPlayedGames.map((g, idx) => (
                <li key={g.romHash} className="py-3 flex items-center justify-between gap-4 text-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono text-xs text-neutral-500 w-5 tabular-nums">
                      0{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="font-medium truncate">{g.title}</div>
                      <div className="text-xs font-mono text-neutral-500">
                        {CONSOLE_SYSTEMS[g.systemId]?.shortName} · {g.status}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums shrink-0">
                    {formatDurationCompact(g.playTimeSeconds)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="lg:col-span-6 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52]" />
              <h2 className="font-display text-lg font-bold">12-Week Activity Grid</h2>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-mono text-neutral-500">
              <span>Less</span>
              {[0, 1, 2, 3, 4].map((lvl) => (
                <span
                  key={lvl}
                  className={`w-2.5 h-2.5 rounded-[2px] ${
                    lvl === 0
                      ? 'bg-neutral-200 dark:bg-[#141619]'
                      : lvl === 1
                      ? 'bg-[#7C9A7A]/40'
                      : lvl === 2
                      ? 'bg-[#7C9A7A]'
                      : lvl === 3
                      ? 'bg-[#D4441F]/70'
                      : 'bg-[#D4441F]'
                  }`}
                />
              ))}
              <span>More</span>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-1.5">
            {stats.activityCalendar.map((day) => (
              <div
                key={day.dateKey}
                title={`${day.dateKey}: ${formatDurationCompact(day.seconds)}`}
                className={`aspect-square rounded-[3px] border border-neutral-300/40 dark:border-[#24272E] ${
                  day.level === 0
                    ? 'bg-neutral-100 dark:bg-[#111214]'
                    : day.level === 1
                    ? 'bg-[#7C9A7A]/40'
                    : day.level === 2
                    ? 'bg-[#7C9A7A]'
                    : day.level === 3
                    ? 'bg-[#D4441F]/75'
                    : 'bg-[#D4441F]'
                }`}
              />
            ))}
          </div>

          <div className="pt-3 border-t border-neutral-200 dark:border-[#24272E] flex items-center justify-between text-xs text-neutral-500">
            <span className="inline-flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-[#7C9A7A]" />
              Achievement Progress: {achievementPct}%
            </span>
            <button
              type="button"
              onClick={() => onNavigate('/achievements')}
              className="text-[#D4441F] dark:text-[#FF7A52] hover:underline font-medium cursor-pointer"
            >
              Inspect Trophy Room
            </button>
          </div>
        </div>
      </section>

      {/* Annual Gaming Recap */}
      <section
        aria-label="Annual Gaming Recap"
        className="rounded-xl border border-neutral-300 dark:border-[#2B2F36] bg-[#141619] text-[#F4F4F5] p-6 sm:p-8"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-8 space-y-5">
            <div className="flex items-center gap-2 text-xs font-mono text-[#FF7A52]">
              <Sparkles className="w-4 h-4" />
              <span>alawiEMU {recap.year} Year in Play</span>
            </div>

            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              {recap.hasRecordedActivity
                ? `${displayName}'s ${recap.year} Retro Recap`
                : `Your ${recap.year} Recap Awaits`}
            </h2>

            <p className="text-sm text-neutral-300 max-w-2xl leading-relaxed">
              &ldquo;{recap.companionReaction}&rdquo;
            </p>

            {recap.hasRecordedActivity ? (
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2">
                <div className="p-3.5 rounded-lg bg-[#191B1F] border border-[#2B2F36]">
                  <dt className="text-[11px] font-mono text-neutral-400">Hours Played</dt>
                  <dd className="mt-1 font-mono text-xl font-bold tabular-nums">{recap.totalHours}h</dd>
                </div>
                <div className="p-3.5 rounded-lg bg-[#191B1F] border border-[#2B2F36]">
                  <dt className="text-[11px] font-mono text-neutral-400">Top Console</dt>
                  <dd className="mt-1 font-mono text-sm font-bold truncate">
                    {recap.mostPlayedConsole?.name || '—'}
                  </dd>
                </div>
                <div className="p-3.5 rounded-lg bg-[#191B1F] border border-[#2B2F36]">
                  <dt className="text-[11px] font-mono text-neutral-400">Completed</dt>
                  <dd className="mt-1 font-mono text-xl font-bold tabular-nums">{recap.gamesCompleted}</dd>
                </div>
                <div className="p-3.5 rounded-lg bg-[#191B1F] border border-[#2B2F36]">
                  <dt className="text-[11px] font-mono text-neutral-400">Achievements</dt>
                  <dd className="mt-1 font-mono text-xl font-bold tabular-nums">
                    {recap.achievementsUnlocked}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-xs font-mono text-neutral-400">
                No sessions recorded for {recap.year} yet. Play any game in your library and your personal recap will populate automatically—zero fabricated stats.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <TactileButton
                type="button"
                onClick={handleExportRecapCard}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Export Recap Card (PNG)</span>
              </TactileButton>
              {exportedNote && (
                <span role="status" className="text-xs font-mono text-emerald-400">
                  {exportedNote}
                </span>
              )}
            </div>
          </div>

          <div className="lg:col-span-4 flex flex-col items-center justify-center gap-3">
            <div className="p-4 rounded-xl border border-[#2B2F36] bg-[#191B1F]">
              <DinoSprite
                config={companion}
                mood={recap.hasRecordedActivity ? 'celebrating' : 'encouraging'}
                size={150}
                showBackground
              />
            </div>
            <span className="text-xs font-mono text-neutral-400">@{username || 'player'}</span>
          </div>
        </div>
      </section>
    </div>
  );
};
