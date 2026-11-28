import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACHIEVEMENT_DEFINITIONS,
  evaluateAchievements,
  evaluateMilestones,
  getAchievementProgress,
} from './achievementsCatalog';
import {
  COMPANION_HATS,
  COMPANION_VARIANTS,
  isCosmeticUnlocked,
} from './companionCatalog';
import {
  computeAnnualRecap,
  computeGamingStats,
  detectSaveConflicts,
  formatDurationCompact,
  mergeLocalAndCloudRoms,
} from './statsLogic';
import type { CloudRomRecord, RomEntry, UserEvaluationSnapshot } from './platformTypes';
import type { SaveSlotRecord } from './emulatorLogic';

function emptySnapshot(): UserEvaluationSnapshot {
  return {
    totalPlaySeconds: 0,
    gamesImported: 0,
    gamesPlayed: 0,
    gamesCompleted: 0,
    distinctSystemsPlayed: 0,
    distinctGenerationsImported: 0,
    savesCreated: 0,
    saveBackupsCount: 0,
    cloudSyncedCount: 0,
    distinctDevicesCount: 1,
    collectionsCount: 0,
    completedCollectionsCount: 0,
    cheatsActiveCount: 0,
    controllerConnected: false,
    profileUpdated: false,
    bossesDefeatedCount: 0,
    returnedAfter30Days: false,
    playedLateNight: false,
    followersCount: 0,
    followingCount: 0,
    mutualFriendsCount: 0,
    sharedGamesCount: 0,
    reviewsWrittenCount: 0,
    communityInteractionsCount: 0,
    accountAgeDays: 0,
  };
}

test('evaluateAchievements unlocks expected achievements and avoids duplicates', () => {
  const snap = emptySnapshot();
  snap.gamesImported = 1;
  snap.gamesPlayed = 1;
  snap.distinctSystemsPlayed = 1;
  snap.savesCreated = 1;
  snap.playedLateNight = true;

  const firstRun = evaluateAchievements(snap, new Set());
  const ids = new Set(firstRun.map((a) => a.id));

  assert.equal(ids.has('welcome_alawiemu'), true);
  assert.equal(ids.has('first_rom_imported'), true);
  assert.equal(ids.has('first_game_played'), true);
  assert.equal(ids.has('first_save_created'), true);
  assert.equal(ids.has('secret_night_owl'), true);
  assert.equal(ids.has('playtime_100h'), false);

  // Re-evaluating with already unlocked IDs returns zero duplicates
  const secondRun = evaluateAchievements(snap, ids);
  assert.equal(secondRun.length, 0);
});

test('evaluateMilestones tracks continuous playtime and completion thresholds', () => {
  const snap = emptySnapshot();
  snap.totalPlaySeconds = 36500; // > 10 hours
  snap.gamesCompleted = 1;

  const reached = evaluateMilestones(snap, new Set());
  const ids = new Set(reached.map((m) => m.id));

  assert.equal(ids.has('play_1h'), true);
  assert.equal(ids.has('play_10h'), true);
  assert.equal(ids.has('play_25h'), false);
  assert.equal(ids.has('complete_1'), true);
});

test('companion cosmetics unlock strictly from achieved milestones', () => {
  const starterUnlocked = new Set<string>(['welcome_alawiemu']);
  const crown = COMPANION_HATS.find((h) => h.id === 'crown')!;
  const bare = COMPANION_HATS.find((h) => h.id === 'none')!;
  const ember = COMPANION_VARIANTS.find((v) => v.id === 'ember')!;

  assert.equal(isCosmeticUnlocked(bare, starterUnlocked), true);
  assert.equal(isCosmeticUnlocked(crown, starterUnlocked), false);
  assert.equal(isCosmeticUnlocked(ember, starterUnlocked), false);

  const progressed = new Set<string>([
    'welcome_alawiemu',
    'first_rom_imported',
    'first_game_completed',
  ]);
  assert.equal(isCosmeticUnlocked(crown, progressed), true);
  assert.equal(isCosmeticUnlocked(ember, progressed), true);
});

test('computeGamingStats and computeAnnualRecap derive exclusively from recorded activity', () => {
  const emptyStats = computeGamingStats({
    games: [],
    sessions: [],
    savesCount: 0,
    achievements: [],
    milestones: [],
  });
  assert.equal(emptyStats.totalPlaySeconds, 0);
  assert.equal(emptyStats.mostPlayedConsole, null);

  const emptyRecap = computeAnnualRecap({
    year: 2026,
    games: [],
    sessions: [],
    achievements: [],
    milestoneTitles: [],
  });
  assert.equal(emptyRecap.hasRecordedActivity, false);

  const stats = computeGamingStats({
    games: [
      {
        romHash: 'abc1234567890000',
        systemId: 'gba',
        title: 'Emerald Quest',
        status: 'completed',
        favorite: true,
        rating: 5,
        review: 'Timeless handheld RPG.',
        notes: '',
        sharedPublicly: true,
        playTimeSeconds: 7200,
        lastPlayedAt: '2026-11-20T12:00:00Z',
        addedAt: '2026-11-01T12:00:00Z',
      },
    ],
    sessions: [
      {
        id: 'sess-1',
        romHash: 'abc1234567890000',
        romTitle: 'Emerald Quest',
        systemId: 'gba',
        durationSeconds: 7200,
        deviceLabel: 'macOS Desktop',
        startedAt: '2026-11-20T10:00:00Z',
        endedAt: '2026-11-20T12:00:00Z',
      },
    ],
    savesCount: 2,
    achievements: [{ achievementId: 'first_game_completed', unlockedAt: '2026-11-20T12:00:00Z' }],
    milestones: [{ milestoneId: 'complete_1', reachedAt: '2026-11-20T12:00:00Z' }],
    now: new Date('2026-11-28T12:00:00Z'),
  });

  assert.equal(stats.totalPlaySeconds, 7200);
  assert.equal(stats.gamesCompleted, 1);
  assert.equal(stats.mostPlayedConsole?.systemId, 'gba');
  assert.equal(formatDurationCompact(7200), '2h');

  const recap = computeAnnualRecap({
    year: 2026,
    games: [
      {
        romHash: 'abc1234567890000',
        systemId: 'gba',
        title: 'Emerald Quest',
        status: 'completed',
        favorite: true,
        rating: 5,
        review: '',
        notes: '',
        sharedPublicly: false,
        playTimeSeconds: 7200,
        lastPlayedAt: '2026-11-20T12:00:00Z',
        addedAt: '2026-11-01T12:00:00Z',
      },
    ],
    sessions: [
      {
        id: 'sess-1',
        romHash: 'abc1234567890000',
        romTitle: 'Emerald Quest',
        systemId: 'gba',
        durationSeconds: 7200,
        deviceLabel: 'macOS Desktop',
        startedAt: '2026-11-20T10:00:00Z',
        endedAt: '2026-11-20T12:00:00Z',
      },
    ],
    achievements: [{ achievementId: 'first_game_completed', unlockedAt: '2026-11-20T12:00:00Z' }],
    milestoneTitles: ['First Completed Game'],
  });

  assert.equal(recap.hasRecordedActivity, true);
  assert.equal(recap.totalHours, 2);
  assert.equal(recap.mostPlayedGame?.title, 'Emerald Quest');
  assert.equal(recap.mostActiveMonth?.label, 'Nov');
});

test('detectSaveConflicts catches cross-device checksum divergence without silent overwrite', () => {
  const base: SaveSlotRecord = {
    id: 'rom1:sram:1',
    romHash: 'abcdef1234567890',
    romTitle: 'Star Voyage',
    systemId: 'nds',
    slotNumber: 1,
    saveType: 'sram',
    payloadBase64: 'AAAA',
    byteSize: 4096,
    checksum: '1111aaaa',
    deviceLabel: 'iPhone PWA',
    updatedAt: '2026-11-27T10:00:00Z',
    syncStatus: 'local',
  };
  const remote: SaveSlotRecord = {
    ...base,
    checksum: '2222bbbb',
    deviceLabel: 'macOS Desktop',
    updatedAt: '2026-11-27T12:00:00Z',
    syncStatus: 'synced',
  };

  const conflicts = detectSaveConflicts([base], [remote]);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].slotId, 'rom1:sram:1');

  const identical = detectSaveConflicts([base], [{ ...remote, checksum: base.checksum }]);
  assert.equal(identical.length, 0);

  const progress = getAchievementProgress(
    ACHIEVEMENT_DEFINITIONS.find((a) => a.id === 'collection_25')!,
    { ...emptySnapshot(), gamesImported: 10 }
  );
  assert.equal(progress.percent, 40);
});

test('mergeLocalAndCloudRoms deduplicates by hash and tags synced, local, and cloud-only cartridges', () => {
  const local: RomEntry[] = [
    {
      id: 'rom-aaaa1111bbbb',
      romHash: 'AAAA1111BBBB2222CCCC3333DDDD4444',
      title: 'Emerald Quest',
      filename: 'emerald.gba',
      systemId: 'gba',
      fileSizeBytes: 16777216,
      regionHint: 'USA',
      addedAt: '2026-11-20T10:00:00Z',
      lastPlayedAt: '2026-11-28T10:00:00Z',
      playTimeSeconds: 1200,
    },
    {
      id: 'rom-999988887777',
      romHash: '99998888777766665555444433332222',
      title: 'Local Homebrew',
      filename: 'homebrew.nes',
      systemId: 'nes',
      fileSizeBytes: 65536,
      regionHint: 'Region Free',
      addedAt: '2026-11-25T10:00:00Z',
      lastPlayedAt: '2026-11-25T10:00:00Z',
      playTimeSeconds: 60,
    },
  ];

  const cloud: CloudRomRecord[] = [
    {
      id: 'rom-aaaa1111bbbb',
      romHash: 'aaaa1111bbbb2222cccc3333dddd4444',
      title: 'Emerald Quest',
      filename: 'emerald.gba',
      systemId: 'gba',
      fileSizeBytes: 16777216,
      regionHint: 'USA',
      uploadedAt: '2026-11-21T10:00:00Z',
      deviceLabel: 'macOS Desktop',
    },
    {
      id: 'rom-ffff0000eeee',
      romHash: 'ffff0000eeee1111dddd2222cccc3333',
      title: 'Chrono DS',
      filename: 'chrono.nds',
      systemId: 'nds',
      fileSizeBytes: 33554432,
      regionHint: 'USA',
      uploadedAt: '2026-11-27T10:00:00Z',
      deviceLabel: 'iPhone PWA',
    },
  ];

  const merged = mergeLocalAndCloudRoms(local, cloud);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].title, 'Emerald Quest');
  assert.equal(merged[0].cloudSyncStatus, 'synced');
  assert.equal(merged[1].title, 'Chrono DS');
  assert.equal(merged[1].cloudSyncStatus, 'cloud-only');
  assert.equal(merged[2].title, 'Local Homebrew');
  assert.equal(merged[2].cloudSyncStatus, 'local');
});

