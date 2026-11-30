import type { PerformancePreset, SaveSlotRecord, ShaderMode } from './emulatorLogic.ts';
import type { SystemId } from './systems.ts';

export type ProfileVisibility = 'public' | 'followers' | 'private';
export type CompletionStatus = 'playing' | 'completed' | 'backlog' | 'paused';
export type AspectRatioMode = 'native' | '4:3' | '16:9' | 'stretch';

export type AchievementCategory = 'gaming' | 'platform' | 'exploration' | 'social' | 'secret';
export type AchievementRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'secret';

export type CompanionMood =
  | 'welcome'
  | 'idle'
  | 'sleeping'
  | 'excited'
  | 'celebrating'
  | 'encouraging'
  | 'playing'
  | 'sweating';

export type CompanionHatId =
  | 'none'
  | 'retro-cap'
  | 'crown'
  | 'visor'
  | 'headphones'
  | 'cartridge-charm'
  | 'star-antenna'
  | 'explorer-scarf';

export type CompanionHeldItemId =
  | 'handheld'
  | 'link-cable'
  | 'golden-cart'
  | 'pokeball-charm'
  | 'hex-wand'
  | 'coffee-mug';

export type CompanionVariantId =
  | 'sage'
  | 'ember'
  | 'midnight'
  | 'golden'
  | 'dmg-pea'
  | 'atomic-purple'
  | 'classic-charcoal'
  | 'amber-crt';

export type CompanionBackgroundId = 'bench' | 'crt-den' | 'starfield' | 'shelf' | 'arcade';
export type CompanionPoseId = 'smile' | 'gamer' | 'victory' | 'cozy' | 'starry';

export interface CompanionConfig {
  enabled: boolean;
  minimized: boolean;
  name?: string;
  hat: CompanionHatId;
  heldItem?: CompanionHeldItemId;
  variant: CompanionVariantId;
  background: CompanionBackgroundId;
  pose: CompanionPoseId;
}

export interface PrivacySettings {
  profileVisibility: ProfileVisibility;
  showActivity: boolean;
  showCurrentlyPlaying: boolean;
  showStats: boolean;
}

export interface CurrentlyPlayingStatus {
  romHash: string;
  title: string;
  systemId: SystemId;
  startedAt: string;
}

export interface PlatformUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  bio: string;
  favoriteConsoles: SystemId[];
  favoriteGames: string[];
  currentlyPlaying: CurrentlyPlayingStatus | null;
  privacy: PrivacySettings;
  companion: CompanionConfig;
  onboardingCompleted?: boolean;
  soulLinkWins?: number;
  soulLinkLosses?: number;
  performancePreset: PerformancePreset;
  preferredShader: ShaderMode;
  createdAt: string;
  lastActiveAt: string;
  devices: string[];
}

export interface PublicProfileSummary {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  favoriteConsoles: SystemId[];
  favoriteGames: string[];
  currentlyPlaying: CurrentlyPlayingStatus | null;
  companion: CompanionConfig;
  profileVisibility: ProfileVisibility;
  showStats: boolean;
  createdAt: string;
  followersCount: number;
  followingCount: number;
  isFollowing: boolean;
  soulLinkWins?: number;
  soulLinkLosses?: number;
  stats: {
    totalPlaySeconds: number;
    gamesImported: number;
    gamesCompleted: number;
    achievementsUnlocked: number;
    milestonesReached: number;
  } | null;
  recentAchievements: UserAchievementRecord[];
  milestones: UserMilestoneRecord[];
  sharedGames: GameMetadataRecord[];
}

export interface GameMetadataRecord {
  romHash: string;
  systemId: SystemId;
  title: string;
  customTitle?: string;
  customArtworkUrl?: string;
  status: CompletionStatus;
  favorite: boolean;
  rating: number | null; // 1-5
  review: string;
  notes: string;
  sharedPublicly: boolean;
  playTimeSeconds: number;
  lastPlayedAt: string;
  addedAt: string;
  updatedAt?: string;
  aspectRatio?: AspectRatioMode;
  shaderOverride?: ShaderMode;
  bossesDefeated?: number;
}

export interface CloudRomRecord {
  id: string;
  romHash: string;
  title: string;
  customTitle?: string;
  coverUrl?: string;
  metadata?: Partial<GameMetadataRecord>;
  filename: string;
  systemId: SystemId;
  fileSizeBytes: number;
  regionHint: string;
  uploadedAt: string;
  updatedAt?: string;
  deviceLabel: string;
}

export type RomCloudStatus = 'synced' | 'local' | 'cloud-only';

export interface RomEntry {
  id: string;
  romHash: string;
  title: string;
  filename: string;
  systemId: SystemId;
  fileSizeBytes: number;
  regionHint: string;
  addedAt: string;
  lastPlayedAt: string;
  playTimeSeconds: number;
  cloudSyncStatus?: RomCloudStatus;
  isDemoCartridge?: boolean;
}

export interface UserCollection {
  id: string;
  name: string;
  description: string;
  isPublic: boolean;
  romHashes: string[];
  createdAt: string;
}

export interface GameSessionRecord {
  id: string;
  romHash: string;
  romTitle: string;
  systemId: SystemId;
  durationSeconds: number;
  deviceLabel: string;
  startedAt: string;
  endedAt: string;
}

export interface UserAchievementRecord {
  achievementId: string;
  unlockedAt: string;
}

export interface UserMilestoneRecord {
  milestoneId: string;
  reachedAt: string;
}

export type ActivityType =
  | 'started_playing'
  | 'completed_game'
  | 'achievement_unlocked'
  | 'milestone_reached'
  | 'imported_game'
  | 'shared_game'
  | 'updated_profile'
  | 'checkpoint'
  | 'cheat_code'
  | 'soul_link_recap';

export interface ActivityComment {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  body: string;
  createdAt: string;
}

export interface SocialActivityItem {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  companion: CompanionConfig;
  activityType: ActivityType;
  title: string;
  subtitle: string;
  romHash?: string;
  systemId?: SystemId;
  metadata?: Record<string, string | number | boolean>;
  payload?: Record<string, unknown>;
  visibility: ProfileVisibility;
  likes: string[];
  comments: ActivityComment[];
  createdAt: string;
  source?: 'cloud' | 'local';
}

export interface PartyRoomRecord {
  id: string;
  code: string;
  hostId: string;
  hostUsername: string;
  title: string;
  gameHash?: string | null;
  gameTitle?: string | null;
  systemId?: SystemId | null;
  allowCrowdModifiers: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SoulLinkEncounter {
  id: string;
  routeName: string;
  hostSpecies: string;
  hostNickname: string;
  hostPrimaryType: string;
  partnerSpecies: string;
  partnerNickname: string;
  partnerPrimaryType: string;
  status: 'alive' | 'boxed' | 'fainted';
  updatedAt: string;
}

export interface SoulLinkSession {
  roomCode: string;
  hostId: string;
  partnerId?: string | null;
  romTitle: string;
  encounters: SoulLinkEncounter[];
  status: 'active' | 'completed' | 'failed';
  updatedAt: string;
}

export interface CommunityCheatCode {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  romHash: string;
  systemId: SystemId;
  name: string;
  codeFormat: string;
  codeValue: string;
  notes?: string;
  createdAt: string;
}

export interface SaveSlotBackupRecord {
  id: string;
  slotId: string;
  romHash: string;
  romTitle: string;
  systemId: SystemId;
  slotNumber: number;
  slotLabel: string;
  saveType: 'sram' | 'state' | 'autosave';
  payloadBase64: string;
  byteSize: number;
  checksum: string;
  deviceLabel: string;
  backedUpAt: string;
}

export interface SaveConflictRecord {
  slotId: string;
  local: SaveSlotRecord;
  remote: SaveSlotRecord;
}

export interface UserEvaluationSnapshot {
  totalPlaySeconds: number;
  gamesImported: number;
  gamesPlayed: number;
  gamesCompleted: number;
  distinctSystemsPlayed: number;
  distinctGenerationsImported: number;
  savesCreated: number;
  saveBackupsCount: number;
  cloudSyncedCount: number;
  distinctDevicesCount: number;
  collectionsCount: number;
  completedCollectionsCount: number;
  cheatsActiveCount: number;
  controllerConnected: boolean;
  profileUpdated: boolean;
  bossesDefeatedCount: number;
  returnedAfter30Days: boolean;
  playedLateNight: boolean;
  followersCount: number;
  followingCount: number;
  mutualFriendsCount: number;
  sharedGamesCount: number;
  reviewsWrittenCount: number;
  communityInteractionsCount: number;
  accountAgeDays: number;
  // v2 expanded achievement metrics
  soulLinkRunsCount?: number;
  ramScansCount?: number;
  partySessionsCount?: number;
  konamiUnlocked?: boolean;
  demoCartBooted?: boolean;
  checkpointsSharedCount?: number;
  communityCheatsSharedCount?: number;
  customCoversCount?: number;
  shelfModeUsed?: boolean;
  playerCardExported?: boolean;
  rexCustomizedCount?: number;
}

export const DEFAULT_COMPANION_CONFIG: CompanionConfig = {
  enabled: true,
  minimized: true,
  name: 'Rex',
  hat: 'none',
  heldItem: 'handheld',
  variant: 'sage',
  background: 'bench',
  pose: 'smile',
};

export const DEFAULT_PRIVACY_SETTINGS: PrivacySettings = {
  profileVisibility: 'public',
  showActivity: true,
  showCurrentlyPlaying: true,
  showStats: true,
};
