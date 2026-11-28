import type {
  AchievementCategory,
  AchievementRarity,
  UserEvaluationSnapshot,
} from './platformTypes.ts';
import type { SystemId } from './systems.ts';

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  rarity: AchievementRarity;
  hidden?: boolean;
  iconKey:
    | 'cartridge'
    | 'trophy'
    | 'save'
    | 'sword'
    | 'clock'
    | 'layers'
    | 'sparkles'
    | 'gamepad'
    | 'cloud'
    | 'compass'
    | 'users'
    | 'heart'
    | 'star'
    | 'moon'
    | 'shield';
  targetValue: number;
  unitLabel: string;
  getValue: (snap: UserEvaluationSnapshot) => number;
}

export interface MilestoneDefinition {
  id: string;
  title: string;
  description: string;
  category: 'playtime' | 'library' | 'completions' | 'anniversary';
  targetValue: number;
  unitLabel: string;
  getValue: (snap: UserEvaluationSnapshot) => number;
}

export const SYSTEM_GENERATION: Record<SystemId, string> = {
  nes: '8-bit Home',
  gb: '8-bit Handheld',
  snes: '16-bit Home',
  md: '16-bit Home',
  gbc: '8-bit Color Handheld',
  psx: '32-bit Home',
  n64: '64-bit Home',
  gba: '32-bit Handheld',
  nds: 'Dual-Screen Handheld',
  psp: 'Portable Disc',
  '3ds': '3D Handheld',
};

export const ACHIEVEMENT_DEFINITIONS: AchievementDefinition[] = [
  // Platform Achievements
  {
    id: 'welcome_alawiemu',
    title: 'Welcome to alawiEMU',
    description: 'Create your alawiEMU account and wake up your pixel companion.',
    category: 'platform',
    rarity: 'common',
    iconKey: 'sparkles',
    targetValue: 1,
    unitLabel: 'account',
    getValue: () => 1,
  },
  {
    id: 'first_rom_imported',
    title: 'Cartridge Inserted',
    description: 'Import your first legally dumped cartridge backup into your local vault.',
    category: 'platform',
    rarity: 'common',
    iconKey: 'cartridge',
    targetValue: 1,
    unitLabel: 'game',
    getValue: (s) => s.gamesImported,
  },
  {
    id: 'first_controller',
    title: 'Tactile Grip',
    description: 'Connect a USB or Bluetooth controller during a play session.',
    category: 'platform',
    rarity: 'uncommon',
    iconKey: 'gamepad',
    targetValue: 1,
    unitLabel: 'controller',
    getValue: (s) => (s.controllerConnected ? 1 : 0),
  },
  {
    id: 'first_cloud_sync',
    title: 'Cloud Vault Active',
    description: 'Sync your first save slot to the alawiEMU Cloud Save Vault.',
    category: 'platform',
    rarity: 'common',
    iconKey: 'cloud',
    targetValue: 1,
    unitLabel: 'sync',
    getValue: (s) => s.cloudSyncedCount,
  },
  {
    id: 'cross_device_session',
    title: 'Everywhere You Go',
    description: 'Play or sync progress across two or more different devices.',
    category: 'platform',
    rarity: 'rare',
    iconKey: 'cloud',
    targetValue: 2,
    unitLabel: 'devices',
    getValue: (s) => s.distinctDevicesCount,
  },
  {
    id: 'first_collection',
    title: 'Shelf Curator',
    description: 'Create your first custom game collection.',
    category: 'platform',
    rarity: 'common',
    iconKey: 'layers',
    targetValue: 1,
    unitLabel: 'collection',
    getValue: (s) => s.collectionsCount,
  },
  {
    id: 'first_profile_update',
    title: 'Identity Etched',
    description: 'Personalize your public gaming profile bio and favorite consoles.',
    category: 'platform',
    rarity: 'common',
    iconKey: 'star',
    targetValue: 1,
    unitLabel: 'update',
    getValue: (s) => (s.profileUpdated ? 1 : 0),
  },
  {
    id: 'first_friend_followed',
    title: 'Signal Found',
    description: 'Follow your first player in the alawiEMU community.',
    category: 'platform',
    rarity: 'common',
    iconKey: 'users',
    targetValue: 1,
    unitLabel: 'player',
    getValue: (s) => s.followingCount,
  },

  // Gaming Achievements
  {
    id: 'first_game_played',
    title: 'Press Start',
    description: 'Launch and play your first game on alawiEMU.',
    category: 'gaming',
    rarity: 'common',
    iconKey: 'gamepad',
    targetValue: 1,
    unitLabel: 'game',
    getValue: (s) => s.gamesPlayed,
  },
  {
    id: 'first_save_created',
    title: 'Battery Backed',
    description: 'Store your first save state or SRAM file in your vault.',
    category: 'gaming',
    rarity: 'common',
    iconKey: 'save',
    targetValue: 1,
    unitLabel: 'save',
    getValue: (s) => s.savesCreated,
  },
  {
    id: 'first_boss_defeated',
    title: 'Boss Clear',
    description: 'Log your first boss defeat milestone inside any game journal.',
    category: 'gaming',
    rarity: 'uncommon',
    iconKey: 'sword',
    targetValue: 1,
    unitLabel: 'boss',
    getValue: (s) => s.bossesDefeatedCount,
  },
  {
    id: 'first_game_completed',
    title: 'Roll Credits',
    description: 'Mark your first game as Completed in your personal library.',
    category: 'gaming',
    rarity: 'uncommon',
    iconKey: 'trophy',
    targetValue: 1,
    unitLabel: 'clear',
    getValue: (s) => s.gamesCompleted,
  },
  {
    id: 'playtime_10h',
    title: 'Ten-Hour Cartridge',
    description: 'Log 10 total hours of recorded playtime across your library.',
    category: 'gaming',
    rarity: 'rare',
    iconKey: 'clock',
    targetValue: 36000,
    unitLabel: 'seconds',
    getValue: (s) => s.totalPlaySeconds,
  },
  {
    id: 'playtime_50h',
    title: 'Dedicated Archivist',
    description: 'Log 50 total hours of recorded playtime across your consoles.',
    category: 'gaming',
    rarity: 'epic',
    iconKey: 'clock',
    targetValue: 180000,
    unitLabel: 'seconds',
    getValue: (s) => s.totalPlaySeconds,
  },
  {
    id: 'playtime_100h',
    title: 'Century of Play',
    description: 'Reach 100 recorded hours across your retro gaming journey.',
    category: 'gaming',
    rarity: 'legendary',
    iconKey: 'trophy',
    targetValue: 360000,
    unitLabel: 'seconds',
    getValue: (s) => s.totalPlaySeconds,
  },
  {
    id: 'complete_collection',
    title: 'Complete Set',
    description: 'Finish every single game inside one of your custom collections.',
    category: 'gaming',
    rarity: 'epic',
    iconKey: 'layers',
    targetValue: 1,
    unitLabel: 'collection',
    getValue: (s) => s.completedCollectionsCount,
  },
  {
    id: 'multi_console_finisher',
    title: 'Cross-Platform Champion',
    description: 'Complete games across at least 3 different console systems.',
    category: 'gaming',
    rarity: 'rare',
    iconKey: 'trophy',
    targetValue: 3,
    unitLabel: 'systems',
    getValue: (s) => Math.min(s.gamesCompleted, s.distinctSystemsPlayed),
  },
  {
    id: 'return_after_30_days',
    title: 'Old Friend',
    description: 'Return to continue a cartridge after more than 30 days away.',
    category: 'gaming',
    rarity: 'rare',
    iconKey: 'clock',
    targetValue: 1,
    unitLabel: 'return',
    getValue: (s) => (s.returnedAfter30Days ? 1 : 0),
  },

  // Exploration Achievements
  {
    id: 'discover_first_console',
    title: 'First Hardware',
    description: 'Play a game on your first retro hardware core.',
    category: 'exploration',
    rarity: 'common',
    iconKey: 'compass',
    targetValue: 1,
    unitLabel: 'console',
    getValue: (s) => s.distinctSystemsPlayed,
  },
  {
    id: 'five_systems',
    title: 'Hardware Connoisseur',
    description: 'Play games across 5 distinct console systems.',
    category: 'exploration',
    rarity: 'rare',
    iconKey: 'compass',
    targetValue: 5,
    unitLabel: 'systems',
    getValue: (s) => s.distinctSystemsPlayed,
  },
  {
    id: 'ten_games_played',
    title: 'Cartridge Hopper',
    description: 'Launch and play 10 different games in your library.',
    category: 'exploration',
    rarity: 'uncommon',
    iconKey: 'cartridge',
    targetValue: 10,
    unitLabel: 'games',
    getValue: (s) => s.gamesPlayed,
  },
  {
    id: 'multi_generation',
    title: 'Time Traveler',
    description: 'Build a library spanning at least 3 distinct hardware generations.',
    category: 'exploration',
    rarity: 'rare',
    iconKey: 'compass',
    targetValue: 3,
    unitLabel: 'generations',
    getValue: (s) => s.distinctGenerationsImported,
  },
  {
    id: 'collection_25',
    title: 'Pocket Archive',
    description: 'Organize 25 cartridges inside your personal alawiEMU library.',
    category: 'exploration',
    rarity: 'epic',
    iconKey: 'layers',
    targetValue: 25,
    unitLabel: 'games',
    getValue: (s) => s.gamesImported,
  },
  {
    id: 'collection_50',
    title: 'Museum Curator',
    description: 'Build a personal retro library of 50 cartridges.',
    category: 'exploration',
    rarity: 'legendary',
    iconKey: 'layers',
    targetValue: 50,
    unitLabel: 'games',
    getValue: (s) => s.gamesImported,
  },

  // Social Achievements
  {
    id: 'first_follower',
    title: 'Player Two Joined',
    description: 'Gain your first follower in the alawiEMU community.',
    category: 'social',
    rarity: 'uncommon',
    iconKey: 'users',
    targetValue: 1,
    unitLabel: 'follower',
    getValue: (s) => s.followersCount,
  },
  {
    id: 'first_mutual_friend',
    title: 'Link Cable',
    description: 'Connect with a mutual friend (you follow each other).',
    category: 'social',
    rarity: 'rare',
    iconKey: 'users',
    targetValue: 1,
    unitLabel: 'friend',
    getValue: (s) => s.mutualFriendsCount,
  },
  {
    id: 'first_game_shared',
    title: 'Shelf Showcase',
    description: 'Share a game card from your library to your public profile.',
    category: 'social',
    rarity: 'common',
    iconKey: 'star',
    targetValue: 1,
    unitLabel: 'shared game',
    getValue: (s) => s.sharedGamesCount,
  },
  {
    id: 'first_community_interaction',
    title: 'Good Game',
    description: 'Like or comment on a community activity post.',
    category: 'social',
    rarity: 'common',
    iconKey: 'heart',
    targetValue: 1,
    unitLabel: 'reaction',
    getValue: (s) => s.communityInteractionsCount,
  },
  {
    id: 'first_recommendation',
    title: 'Retro Critic',
    description: 'Write a personal review and star rating for a game in your library.',
    category: 'social',
    rarity: 'uncommon',
    iconKey: 'star',
    targetValue: 1,
    unitLabel: 'review',
    getValue: (s) => s.reviewsWrittenCount,
  },
  {
    id: 'followers_10',
    title: 'Arcade Regular',
    description: 'Reach 10 followers on your alawiEMU profile.',
    category: 'social',
    rarity: 'epic',
    iconKey: 'users',
    targetValue: 10,
    unitLabel: 'followers',
    getValue: (s) => s.followersCount,
  },
  {
    id: 'followers_50',
    title: 'Community Legend',
    description: 'Reach 50 followers in the alawiEMU retro community.',
    category: 'social',
    rarity: 'legendary',
    iconKey: 'trophy',
    targetValue: 50,
    unitLabel: 'followers',
    getValue: (s) => s.followersCount,
  },

  // Hidden / Secret Achievements
  {
    id: 'secret_night_owl',
    title: 'Midnight Backlight',
    description: 'Play a retro session between midnight and 5:00 AM local time.',
    category: 'secret',
    rarity: 'secret',
    hidden: true,
    iconKey: 'moon',
    targetValue: 1,
    unitLabel: 'session',
    getValue: (s) => (s.playedLateNight ? 1 : 0),
  },
  {
    id: 'secret_cheat_alchemist',
    title: 'Hex Tinkerer',
    description: 'Validate and activate a custom cheat code in the Console Deck.',
    category: 'secret',
    rarity: 'secret',
    hidden: true,
    iconKey: 'sparkles',
    targetValue: 1,
    unitLabel: 'cheat',
    getValue: (s) => s.cheatsActiveCount,
  },
  {
    id: 'secret_vault_keeper',
    title: 'Paranoid Archivist',
    description: 'Preserve at least 5 automatic save state backups in your history.',
    category: 'secret',
    rarity: 'secret',
    hidden: true,
    iconKey: 'shield',
    targetValue: 5,
    unitLabel: 'backups',
    getValue: (s) => s.saveBackupsCount,
  },
];

export const MILESTONE_DEFINITIONS: MilestoneDefinition[] = [
  {
    id: 'play_1h',
    title: 'First Hour of Play',
    description: 'Logged 1 full hour of gameplay on alawiEMU.',
    category: 'playtime',
    targetValue: 3600,
    unitLabel: '1h',
    getValue: (s) => s.totalPlaySeconds,
  },
  {
    id: 'play_10h',
    title: '10 Hours Played',
    description: 'Reached 10 cumulative hours across your retro catalog.',
    category: 'playtime',
    targetValue: 36000,
    unitLabel: '10h',
    getValue: (s) => s.totalPlaySeconds,
  },
  {
    id: 'play_25h',
    title: '25 Hours Played',
    description: 'Crossed 25 hours of recorded gaming sessions.',
    category: 'playtime',
    targetValue: 90000,
    unitLabel: '25h',
    getValue: (s) => s.totalPlaySeconds,
  },
  {
    id: 'play_50h',
    title: '50 Hours Played',
    description: 'Half a hundred hours dedicated to classic worlds.',
    category: 'playtime',
    targetValue: 180000,
    unitLabel: '50h',
    getValue: (s) => s.totalPlaySeconds,
  },
  {
    id: 'play_100h',
    title: '100 Hours Played',
    description: 'A triple-digit milestone in personal retro history.',
    category: 'playtime',
    targetValue: 360000,
    unitLabel: '100h',
    getValue: (s) => s.totalPlaySeconds,
  },
  {
    id: 'import_10',
    title: '10th Imported Game',
    description: 'Built a starting shelf of 10 cached cartridges.',
    category: 'library',
    targetValue: 10,
    unitLabel: '10 games',
    getValue: (s) => s.gamesImported,
  },
  {
    id: 'import_25',
    title: '25th Imported Game',
    description: 'Expanded your local archive to 25 cartridges.',
    category: 'library',
    targetValue: 25,
    unitLabel: '25 games',
    getValue: (s) => s.gamesImported,
  },
  {
    id: 'import_50',
    title: '50th Imported Game',
    description: 'Assembled an extraordinary 50-cartridge collection.',
    category: 'library',
    targetValue: 50,
    unitLabel: '50 games',
    getValue: (s) => s.gamesImported,
  },
  {
    id: 'complete_1',
    title: 'First Completed Game',
    description: 'Reached the credits on your very first title.',
    category: 'completions',
    targetValue: 1,
    unitLabel: '1 clear',
    getValue: (s) => s.gamesCompleted,
  },
  {
    id: 'complete_5',
    title: '5th Completed Game',
    description: 'Finished 5 classic games from start to credits.',
    category: 'completions',
    targetValue: 5,
    unitLabel: '5 clears',
    getValue: (s) => s.gamesCompleted,
  },
  {
    id: 'complete_10',
    title: '10th Completed Game',
    description: 'Completed 10 games across your retro library.',
    category: 'completions',
    targetValue: 10,
    unitLabel: '10 clears',
    getValue: (s) => s.gamesCompleted,
  },
  {
    id: 'first_year',
    title: 'First Year on alawiEMU',
    description: 'Celebrated 365 days as a member of alawiEMU.',
    category: 'anniversary',
    targetValue: 365,
    unitLabel: '365 days',
    getValue: (s) => s.accountAgeDays,
  },
];

export function evaluateAchievements(
  snapshot: UserEvaluationSnapshot,
  alreadyUnlockedIds: Set<string>
): AchievementDefinition[] {
  const newlyUnlocked: AchievementDefinition[] = [];
  for (const def of ACHIEVEMENT_DEFINITIONS) {
    if (alreadyUnlockedIds.has(def.id)) continue;
    if (def.getValue(snapshot) >= def.targetValue) {
      newlyUnlocked.push(def);
    }
  }
  return newlyUnlocked;
}

export function evaluateMilestones(
  snapshot: UserEvaluationSnapshot,
  alreadyReachedIds: Set<string>
): MilestoneDefinition[] {
  const newlyReached: MilestoneDefinition[] = [];
  for (const def of MILESTONE_DEFINITIONS) {
    if (alreadyReachedIds.has(def.id)) continue;
    if (def.getValue(snapshot) >= def.targetValue) {
      newlyReached.push(def);
    }
  }
  return newlyReached;
}

export function getAchievementProgress(
  def: AchievementDefinition,
  snapshot: UserEvaluationSnapshot
): { current: number; target: number; percent: number } {
  const current = Math.max(0, Math.min(def.targetValue, def.getValue(snapshot)));
  const percent = def.targetValue > 0 ? Math.round((current / def.targetValue) * 100) : 100;
  return { current, target: def.targetValue, percent };
}
