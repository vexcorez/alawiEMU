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
import type { CloudRomRecord, RomEntry, SoulLinkEncounter, UserEvaluationSnapshot } from './platformTypes';
import type { SaveSlotRecord } from './emulatorLogic';
import { cleanNoIntroTitle, sanitizeCoverUrl } from './romSanitizer';
import { analyzeSoulLinkViolations, detectPokemonRom } from './pokemonRam';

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

test('sanitizeCoverUrl blocks XSS vectors while permitting safe https and raster data URLs', () => {
  assert.equal(
    sanitizeCoverUrl('https://thumbnails.libretro.com/Nintendo%20-%20Game%20Boy%20Advance/Named_Boxarts/Emerald.png'),
    'https://thumbnails.libretro.com/Nintendo%20-%20Game%20Boy%20Advance/Named_Boxarts/Emerald.png'
  );
  assert.equal(
    sanitizeCoverUrl('data:image/png;base64,iVBORw0KGgo='),
    'data:image/png;base64,iVBORw0KGgo='
  );
  assert.equal(sanitizeCoverUrl('/demo-roms/cover.png'), '/demo-roms/cover.png');
  assert.equal(sanitizeCoverUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeCoverUrl('http://insecure.example.com/box.png'), '');
  assert.equal(sanitizeCoverUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), '');
  assert.equal(sanitizeCoverUrl('//evil.example.com/img.png'), '');
});

test('cleanNoIntroTitle strips region, revision, and GoodTools tags cleanly', () => {
  assert.equal(
    cleanNoIntroTitle('Pokemon - Emerald Version (USA, Europe) (Rev 1) [!].gba'),
    'Pokemon - Emerald Version'
  );
  assert.equal(
    cleanNoIntroTitle('Super_Mario_World_(USA)_(v1.1).sfc'),
    'Super Mario World'
  );
  assert.equal(
    cleanNoIntroTitle('Chrono Trigger (USA) [b1].sfc'),
    'Chrono Trigger'
  );
});

test('detectPokemonRom identifies Gen 1-5 titles and analyzeSoulLinkViolations flags active type overlaps', () => {
  const gen1 = detectPokemonRom('Pokemon Yellow (USA)', 'gb');
  assert.equal(gen1.isPokemon, true);
  assert.equal(gen1.generation, 1);

  const gen3 = detectPokemonRom('Pokemon Emerald Version', 'gba');
  assert.equal(gen3.isPokemon, true);
  assert.equal(gen3.generation, 3);

  const gen5 = detectPokemonRom('Pokemon Black 2', 'nds');
  assert.equal(gen5.isPokemon, true);
  assert.equal(gen5.generation, 5);

  const nonPokemon = detectPokemonRom('Super Metroid', 'snes');
  assert.equal(nonPokemon.isPokemon, false);
  assert.equal(nonPokemon.generation, null);

  const encounters: SoulLinkEncounter[] = [
    {
      id: 'enc-1',
      routeName: 'Route 101',
      hostSpecies: 'Mudkip',
      hostNickname: 'Splash',
      hostPrimaryType: 'Water',
      partnerSpecies: 'Torchic',
      partnerNickname: 'Ember',
      partnerPrimaryType: 'Fire',
      status: 'alive',
      updatedAt: '2026-11-30T00:00:00Z',
    },
    {
      id: 'enc-2',
      routeName: 'Route 102',
      hostSpecies: 'Lotad',
      hostNickname: 'Lily',
      hostPrimaryType: 'Water',
      partnerSpecies: 'Ralts',
      partnerNickname: 'Aura',
      partnerPrimaryType: 'Psychic',
      status: 'alive',
      updatedAt: '2026-11-30T00:01:00Z',
    },
    {
      id: 'enc-3',
      routeName: 'Route 103',
      hostSpecies: 'Vulpix',
      hostNickname: 'Ash',
      hostPrimaryType: 'Fire',
      partnerSpecies: 'Growlithe',
      partnerNickname: 'Blaze',
      partnerPrimaryType: 'Fire',
      status: 'fainted',
      updatedAt: '2026-11-30T00:02:00Z',
    },
  ];

  const report = analyzeSoulLinkViolations(encounters);
  assert.deepEqual(report.duplicateTypes, ['Water']);
  assert.equal(report.activePairsCount, 2);
  assert.equal(report.faintedPairsCount, 1);
});

test('v2 achievement catalog has 55+ achievements and unlocks new social/power-tool badges', () => {
  assert.ok(ACHIEVEMENT_DEFINITIONS.length >= 55);

  const snap: UserEvaluationSnapshot = {
    ...emptySnapshot(),
    soulLinkRunsCount: 1,
    ramScansCount: 1,
    partySessionsCount: 1,
    konamiUnlocked: true,
    demoCartBooted: true,
  };

  const unlocked = new Set(evaluateAchievements(snap, new Set()).map((a) => a.id));
  assert.equal(unlocked.has('soulbound'), true);
  assert.equal(unlocked.has('memory_hacker'), true);
  assert.equal(unlocked.has('couch_legend'), true);
  assert.equal(unlocked.has('secret_konami_protocol'), true);
  assert.equal(unlocked.has('homebrew_pioneer'), true);
});

test('mergeLocalAndCloudRoms normalizes lowercase hashes for canonical rom id lookup', () => {
  const cloud: CloudRomRecord[] = [
    {
      id: '',
      romHash: 'ABCDEF1234567890ABCDEF1234567890',
      title: 'Test Cart',
      filename: 'test.gba',
      systemId: 'gba',
      fileSizeBytes: 1024,
      regionHint: 'USA',
      uploadedAt: '2026-12-01T00:00:00Z',
      deviceLabel: 'Browser',
    },
  ];
  const merged = mergeLocalAndCloudRoms([], cloud);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'rom-abcdef123456');
  assert.equal(merged[0].romHash, 'abcdef1234567890abcdef1234567890');
});

test('stripping undefined entries from profile patches preserves existing user defaults', () => {
  const baseUser = {
    username: 'ali',
    displayName: 'Ali',
    performancePreset: 'balanced' as const,
    preferredShader: 'clean' as const,
  };
  const incomingPatch = {
    username: undefined,
    displayName: 'Ali Updated',
    performancePreset: undefined,
    preferredShader: undefined,
  };
  const cleanPatch = Object.fromEntries(
    Object.entries(incomingPatch).filter(([, value]) => value !== undefined)
  );
  const merged = { ...baseUser, ...cleanPatch };
  assert.equal(merged.username, 'ali');
  assert.equal(merged.displayName, 'Ali Updated');
  assert.equal(merged.performancePreset, 'balanced');
  assert.equal(merged.preferredShader, 'clean');
});


