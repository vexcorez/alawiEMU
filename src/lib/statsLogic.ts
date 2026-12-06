import type { SaveSlotRecord } from './emulatorLogic';
import type {
  CloudRomRecord,
  GameMetadataRecord,
  GameSessionRecord,
  RomEntry,
  SaveConflictRecord,
  UserAchievementRecord,
  UserMilestoneRecord,
} from './platformTypes';
import { CONSOLE_SYSTEMS, type SystemId } from './systems';

export interface MonthlyPlayPoint {
  monthKey: string; // YYYY-MM
  label: string; // e.g. Nov
  seconds: number;
  hours: number;
}

export interface ConsoleDistributionPoint {
  systemId: SystemId;
  name: string;
  shortName: string;
  seconds: number;
  gamesCount: number;
  percent: number;
}

export interface ActivityCalendarDay {
  dateKey: string; // YYYY-MM-DD
  seconds: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface GamingStatsSummary {
  totalPlaySeconds: number;
  gamesImported: number;
  gamesPlayed: number;
  gamesCompleted: number;
  saveFilesCount: number;
  achievementsUnlocked: number;
  milestonesReached: number;
  averageSessionSeconds: number;
  mostPlayedConsole: ConsoleDistributionPoint | null;
  consoleDistribution: ConsoleDistributionPoint[];
  mostPlayedGames: Array<{
    romHash: string;
    title: string;
    systemId: SystemId;
    playTimeSeconds: number;
    status: string;
  }>;
  monthlyPlaytime: MonthlyPlayPoint[];
  activityCalendar: ActivityCalendarDay[];
  recentSessions: GameSessionRecord[];
}

export interface AnnualRecapData {
  year: number;
  hasRecordedActivity: boolean;
  totalHours: number;
  totalSessions: number;
  mostPlayedGame: { title: string; systemName: string; hours: number } | null;
  mostPlayedConsole: { name: string; hours: number } | null;
  gamesCompleted: number;
  achievementsUnlocked: number;
  mostActiveMonth: { label: string; hours: number } | null;
  topMilestones: string[];
  companionReaction: string;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDurationCompact(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0m';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

export function computeGamingStats(params: {
  games: GameMetadataRecord[];
  sessions: GameSessionRecord[];
  savesCount: number;
  achievements: UserAchievementRecord[];
  milestones: UserMilestoneRecord[];
  now?: Date;
}): GamingStatsSummary {
  const now = params.now ?? new Date();
  const sessionPlayTotal = params.sessions.reduce((sum, s) => sum + Math.max(0, s.durationSeconds), 0);
  const gamePlayTotal = params.games.reduce((sum, g) => sum + Math.max(0, g.playTimeSeconds), 0);
  const totalPlaySeconds = Math.max(sessionPlayTotal, gamePlayTotal);

  const gamesImported = params.games.length;
  const gamesPlayed = params.games.filter((g) => g.playTimeSeconds > 0 || g.status === 'playing' || g.status === 'completed').length;
  const gamesCompleted = params.games.filter((g) => g.status === 'completed').length;

  const averageSessionSeconds =
    params.sessions.length > 0 ? Math.round(sessionPlayTotal / params.sessions.length) : 0;

  // Console distribution
  const consoleMap = new Map<SystemId, { seconds: number; gamesCount: number }>();
  for (const g of params.games) {
    const prev = consoleMap.get(g.systemId) ?? { seconds: 0, gamesCount: 0 };
    consoleMap.set(g.systemId, {
      seconds: prev.seconds + Math.max(0, g.playTimeSeconds),
      gamesCount: prev.gamesCount + 1,
    });
  }
  const totalConsoleWeight = Array.from(consoleMap.values()).reduce(
    (sum, item) => sum + (item.seconds > 0 ? item.seconds : item.gamesCount),
    0
  );

  const consoleDistribution: ConsoleDistributionPoint[] = Array.from(consoleMap.entries())
    .map(([systemId, entry]) => {
      const sys = CONSOLE_SYSTEMS[systemId];
      const weight = entry.seconds > 0 ? entry.seconds : entry.gamesCount;
      return {
        systemId,
        name: sys?.name ?? systemId.toUpperCase(),
        shortName: sys?.shortName ?? systemId.toUpperCase(),
        seconds: entry.seconds,
        gamesCount: entry.gamesCount,
        percent: totalConsoleWeight > 0 ? Math.round((weight / totalConsoleWeight) * 100) : 0,
      };
    })
    .sort((a, b) => b.seconds - a.seconds || b.gamesCount - a.gamesCount);

  const mostPlayedConsole = consoleDistribution[0] ?? null;

  // Most played games
  const mostPlayedGames = [...params.games]
    .sort((a, b) => b.playTimeSeconds - a.playTimeSeconds || Date.parse(b.lastPlayedAt) - Date.parse(a.lastPlayedAt))
    .slice(0, 6)
    .map((g) => ({
      romHash: g.romHash,
      title: g.customTitle || g.title,
      systemId: g.systemId,
      playTimeSeconds: g.playTimeSeconds,
      status: g.status,
    }));

  // Last 6 months playtime from real recorded sessions
  const monthlyMap = new Map<string, number>();
  const monthlyPlaytime: MonthlyPlayPoint[] = [];
  for (let offset = 5; offset >= 0; offset--) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    monthlyMap.set(key, 0);
    monthlyPlaytime.push({
      monthKey: key,
      label: MONTH_NAMES[d.getMonth()],
      seconds: 0,
      hours: 0,
    });
  }
  for (const s of params.sessions) {
    const d = new Date(s.startedAt);
    if (Number.isNaN(d.getTime())) continue;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (monthlyMap.has(key)) {
      monthlyMap.set(key, (monthlyMap.get(key) ?? 0) + Math.max(0, s.durationSeconds));
    }
  }
  for (const point of monthlyPlaytime) {
    const secs = monthlyMap.get(point.monthKey) ?? 0;
    point.seconds = secs;
    point.hours = Number((secs / 3600).toFixed(1));
  }

  // Last 84 days (12 weeks) activity calendar
  const dayTotals = new Map<string, number>();
  for (const s of params.sessions) {
    const d = new Date(s.startedAt);
    if (Number.isNaN(d.getTime())) continue;
    const key = d.toISOString().slice(0, 10);
    dayTotals.set(key, (dayTotals.get(key) ?? 0) + Math.max(0, s.durationSeconds));
  }

  const activityCalendar: ActivityCalendarDay[] = [];
  for (let offset = 83; offset >= 0; offset--) {
    const d = new Date(now);
    d.setDate(now.getDate() - offset);
    const key = d.toISOString().slice(0, 10);
    const secs = dayTotals.get(key) ?? 0;
    const level: 0 | 1 | 2 | 3 | 4 =
      secs === 0 ? 0 : secs < 900 ? 1 : secs < 3600 ? 2 : secs < 7200 ? 3 : 4;
    activityCalendar.push({ dateKey: key, seconds: secs, level });
  }

  const recentSessions = [...params.sessions]
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .slice(0, 8);

  return {
    totalPlaySeconds,
    gamesImported,
    gamesPlayed,
    gamesCompleted,
    saveFilesCount: params.savesCount,
    achievementsUnlocked: params.achievements.length,
    milestonesReached: params.milestones.length,
    averageSessionSeconds,
    mostPlayedConsole,
    consoleDistribution,
    mostPlayedGames,
    monthlyPlaytime,
    activityCalendar,
    recentSessions,
  };
}

export function computeAnnualRecap(params: {
  year: number;
  games: GameMetadataRecord[];
  sessions: GameSessionRecord[];
  achievements: UserAchievementRecord[];
  milestoneTitles: string[];
}): AnnualRecapData {
  const yearSessions = params.sessions.filter((s) => {
    const d = new Date(s.startedAt);
    return !Number.isNaN(d.getTime()) && d.getFullYear() === params.year;
  });

  const yearSeconds = yearSessions.reduce((sum, s) => sum + Math.max(0, s.durationSeconds), 0);
  const yearAchievements = params.achievements.filter((a) => {
    const d = new Date(a.unlockedAt);
    return !Number.isNaN(d.getTime()) && d.getFullYear() === params.year;
  });

  const gamesCompleted = params.games.filter((g) => g.status === 'completed').length;

  const byGame = new Map<string, { title: string; systemId: SystemId; seconds: number }>();
  const byConsole = new Map<SystemId, number>();
  const byMonth = new Map<number, number>();

  for (const s of yearSessions) {
    const prevG = byGame.get(s.romHash) ?? { title: s.romTitle, systemId: s.systemId, seconds: 0 };
    prevG.seconds += Math.max(0, s.durationSeconds);
    byGame.set(s.romHash, prevG);

    byConsole.set(s.systemId, (byConsole.get(s.systemId) ?? 0) + Math.max(0, s.durationSeconds));

    const m = new Date(s.startedAt).getMonth();
    byMonth.set(m, (byMonth.get(m) ?? 0) + Math.max(0, s.durationSeconds));
  }

  const topGameEntry = Array.from(byGame.values()).sort((a, b) => b.seconds - a.seconds)[0] ?? null;
  const topConsoleEntry = Array.from(byConsole.entries()).sort((a, b) => b[1] - a[1])[0] ?? null;
  const topMonthEntry = Array.from(byMonth.entries()).sort((a, b) => b[1] - a[1])[0] ?? null;

  const totalHours = Number((yearSeconds / 3600).toFixed(1));
  const hasRecordedActivity = yearSessions.length > 0 || gamesCompleted > 0 || yearAchievements.length > 0;

  let companionReaction = 'Ready to record your first retro sessions of the year!';
  if (totalHours >= 50) {
    companionReaction = 'What a marathon year! Your handheld barely cooled down!';
  } else if (gamesCompleted >= 3) {
    companionReaction = 'Multiple credits rolled this year. Your trophy shelf looks sharp!';
  } else if (hasRecordedActivity) {
    companionReaction = 'Every cartridge booted adds a new page to your gaming history.';
  }

  return {
    year: params.year,
    hasRecordedActivity,
    totalHours,
    totalSessions: yearSessions.length,
    mostPlayedGame: topGameEntry
      ? {
          title: topGameEntry.title,
          systemName: CONSOLE_SYSTEMS[topGameEntry.systemId]?.name ?? topGameEntry.systemId,
          hours: Number((topGameEntry.seconds / 3600).toFixed(1)),
        }
      : null,
    mostPlayedConsole: topConsoleEntry
      ? {
          name: CONSOLE_SYSTEMS[topConsoleEntry[0]]?.name ?? topConsoleEntry[0],
          hours: Number((topConsoleEntry[1] / 3600).toFixed(1)),
        }
      : null,
    gamesCompleted,
    achievementsUnlocked: yearAchievements.length,
    mostActiveMonth: topMonthEntry
      ? {
          label: MONTH_NAMES[topMonthEntry[0]],
          hours: Number((topMonthEntry[1] / 3600).toFixed(1)),
        }
      : null,
    topMilestones: params.milestoneTitles.slice(0, 4),
    companionReaction,
  };
}

/**
 * Detects genuine cross-device conflicts where local and cloud versions diverge
 * with different checksums and come from different devices (or local has unsynced edits).
 */
export function detectSaveConflicts(
  localSaves: SaveSlotRecord[],
  remoteSaves: SaveSlotRecord[]
): SaveConflictRecord[] {
  const localById = new Map(localSaves.map((s) => [s.id, s]));
  const conflicts: SaveConflictRecord[] = [];

  for (const remote of remoteSaves) {
    const local = localById.get(remote.id);
    if (!local) continue;
    if (local.checksum === remote.checksum) continue;
    const differentDevice = local.deviceLabel !== remote.deviceLabel;
    const localUnsynced = local.syncStatus !== 'synced';
    if (differentDevice || localUnsynced) {
      conflicts.push({
        slotId: remote.id,
        local,
        remote,
      });
    }
  }
  return conflicts;
}

/**
 * Merges local IndexedDB cartridges with private Cloud ROM Vault records,
 * tagging each cartridge as 'synced', 'local', or 'cloud-only'.
 */
export function mergeLocalAndCloudRoms(
  localRoms: RomEntry[],
  cloudRoms: CloudRomRecord[]
): RomEntry[] {
  const cloudByHash = new Map<string, CloudRomRecord>();
  for (const c of cloudRoms) {
    cloudByHash.set(c.romHash.toLowerCase(), c);
  }

  const mergedByHash = new Map<string, RomEntry>();
  for (const local of localRoms) {
    const key = local.romHash.toLowerCase();
    const hasCloud = cloudByHash.has(key);
    mergedByHash.set(key, {
      ...local,
      cloudSyncStatus: hasCloud ? 'synced' : 'local',
    });
  }

  for (const cloud of cloudRoms) {
    const key = cloud.romHash.toLowerCase();
    if (!mergedByHash.has(key)) {
      mergedByHash.set(key, {
        id: cloud.id || `rom-${key.slice(0, 12)}`,
        romHash: key,
        title: cloud.title,
        filename: cloud.filename,
        systemId: cloud.systemId,
        fileSizeBytes: cloud.fileSizeBytes,
        regionHint: cloud.regionHint,
        addedAt: cloud.uploadedAt,
        lastPlayedAt: cloud.uploadedAt,
        playTimeSeconds: 0,
        cloudSyncStatus: 'cloud-only',
      });
    }
  }

  return Array.from(mergedByHash.values()).sort(
    (a, b) => Date.parse(b.lastPlayedAt) - Date.parse(a.lastPlayedAt)
  );
}

