import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ACHIEVEMENT_DEFINITIONS,
  evaluateAchievements,
  evaluateMilestones,
  MILESTONE_DEFINITIONS,
  SYSTEM_GENERATION,
} from '../lib/achievementsCatalog.ts';
import type { PerformancePreset, SaveSlotRecord, ShaderMode } from '../lib/emulatorLogic.ts';
import {
  DEFAULT_COMPANION_CONFIG,
  DEFAULT_PRIVACY_SETTINGS,
  type ActivityComment,
  type ActivityType,
  type CloudRomRecord,
  type CompanionConfig,
  type CurrentlyPlayingStatus,
  type GameMetadataRecord,
  type GameSessionRecord,
  type PlatformUser,
  type PrivacySettings,
  type PublicProfileSummary,
  type SaveSlotBackupRecord,
  type SocialActivityItem,
  type UserAchievementRecord,
  type UserCollection,
  type UserEvaluationSnapshot,
  type UserMilestoneRecord,
} from '../lib/platformTypes.ts';
import { CONSOLE_SYSTEMS, type SystemId } from '../lib/systems.ts';

interface StoredAccount {
  id: string;
  email: string;
  username: string;
  displayName: string;
  passwordSalt: string;
  passwordHash: string;
  bio: string;
  favoriteConsoles: SystemId[];
  favoriteGames: string[];
  currentlyPlaying: CurrentlyPlayingStatus | null;
  privacy: PrivacySettings;
  companion: CompanionConfig;
  performancePreset: PerformancePreset;
  preferredShader: ShaderMode;
  createdAt: string;
  lastActiveAt: string;
  devices: string[];
  profileUpdated: boolean;
  controllerConnected: boolean;
  playedLateNight: boolean;
  returnedAfter30Days: boolean;
  communityInteractionsCount: number;
  cheatsActiveCount: number;
}

interface StoredActivity {
  id: string;
  userId: string;
  activityType: ActivityType;
  title: string;
  subtitle: string;
  systemId?: SystemId;
  metadata?: Record<string, string | number | boolean>;
  visibility: 'public' | 'followers' | 'private';
  likes: string[];
  comments: ActivityComment[];
  createdAt: string;
}

interface PlatformDatabase {
  accounts: Record<string, StoredAccount>;
  gamesByUser: Record<string, Record<string, GameMetadataRecord>>;
  cloudRomsByUser: Record<string, Record<string, CloudRomRecord>>;
  collectionsByUser: Record<string, UserCollection[]>;
  sessionsByUser: Record<string, GameSessionRecord[]>;
  achievementsByUser: Record<string, UserAchievementRecord[]>;
  milestonesByUser: Record<string, UserMilestoneRecord[]>;
  savesByUser: Record<string, Record<string, SaveSlotRecord>>;
  saveBackupsByUser: Record<string, SaveSlotBackupRecord[]>;
  follows: Array<{ followerId: string; followingId: string; createdAt: string }>;
  activities: StoredActivity[];
}

const STORAGE_DIR = process.env.VERCEL ? path.resolve('/tmp', 'alawiemu-data') : process.cwd();
const STORE_PATH = path.resolve(STORAGE_DIR, '.alawiemu-store.json');

function resolveTokenSecret(): string {
  if (process.env.ALAWIEMU_SESSION_SECRET && process.env.ALAWIEMU_SESSION_SECRET.length >= 16) {
    return process.env.ALAWIEMU_SESSION_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    console.warn(
      '[alawiEMU] ALAWIEMU_SESSION_SECRET is not set; deriving fallback session key from deployment environment.'
    );
  }
  const seed =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VERCEL_PROJECT_ID ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_GIT_REPO_ID ||
    process.env.VERCEL_URL ||
    '';
  if (seed.length >= 6) {
    return crypto.createHash('sha256').update(`alawiemu-session-v1:${seed}`).digest('hex');
  }
  if (process.env.VERCEL) {
    return crypto.createHash('sha256').update('alawiemu-vercel-default-session-v1').digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

const TOKEN_SECRET = resolveTokenSecret();

const VALID_SYSTEM_IDS = new Set<string>(Object.keys(CONSOLE_SYSTEMS));

function emptyDb(): PlatformDatabase {
  return {
    accounts: {},
    gamesByUser: {},
    cloudRomsByUser: {},
    collectionsByUser: {},
    sessionsByUser: {},
    achievementsByUser: {},
    milestonesByUser: {},
    savesByUser: {},
    saveBackupsByUser: {},
    follows: [],
    activities: [],
  };
}

let db: PlatformDatabase = loadDb();

function loadDb(): PlatformDatabase {
  try {
    if (!fs.existsSync(STORE_PATH)) return emptyDb();
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PlatformDatabase>;
    return {
      accounts: parsed.accounts ?? {},
      gamesByUser: parsed.gamesByUser ?? {},
      cloudRomsByUser: parsed.cloudRomsByUser ?? {},
      collectionsByUser: parsed.collectionsByUser ?? {},
      sessionsByUser: parsed.sessionsByUser ?? {},
      achievementsByUser: parsed.achievementsByUser ?? {},
      milestonesByUser: parsed.milestonesByUser ?? {},
      savesByUser: parsed.savesByUser ?? {},
      saveBackupsByUser: parsed.saveBackupsByUser ?? {},
      follows: parsed.follows ?? [],
      activities: parsed.activities ?? [],
    };
  } catch {
    return emptyDb();
  }
}

function persistDb(): void {
  try {
    fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
    const tmpPath = `${STORE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // Keep serving from memory if filesystem is ephemeral/read-only
  }
}

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function issueSessionToken(userId: string): string {
  const acc = db.accounts[userId];
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      email: acc?.email ?? '',
      username: acc?.username ?? '',
      displayName: acc?.displayName ?? 'Player',
      iat: Date.now(),
      exp: Date.now() + 1000 * 60 * 60 * 24 * 14, // 14 days
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      email?: string;
      username?: string;
      displayName?: string;
      exp?: number;
    };
    if (!parsed.sub || !parsed.exp || Date.now() > parsed.exp) return null;

    // Re-hydrate account shell on stateless serverless cold starts using cryptographically verified token claims
    if (!db.accounts[parsed.sub]) {
      if (!process.env.VERCEL || !parsed.email) return null;
      const now = new Date().toISOString();
      const randomPass = hashPassword(crypto.randomBytes(24).toString('hex'));
      db.accounts[parsed.sub] = {
        id: parsed.sub,
        email: parsed.email.toLowerCase(),
        username: sanitizeUsername(parsed.username || '') || makeUniqueUsername(parsed.displayName || 'player'),
        displayName: (parsed.displayName || 'Player').slice(0, 60),
        passwordSalt: randomPass.salt,
        passwordHash: randomPass.hash,
        bio: '',
        favoriteConsoles: [],
        favoriteGames: [],
        currentlyPlaying: null,
        privacy: { ...DEFAULT_PRIVACY_SETTINGS },
        companion: { ...DEFAULT_COMPANION_CONFIG },
        performancePreset: 'balanced',
        preferredShader: 'clean',
        createdAt: now,
        lastActiveAt: now,
        devices: ['Web Browser'],
        profileUpdated: false,
        controllerConnected: false,
        playedLateNight: false,
        returnedAfter30Days: false,
        communityInteractionsCount: 0,
        cheatsActiveCount: 0,
      };
      db.gamesByUser[parsed.sub] = db.gamesByUser[parsed.sub] ?? {};
      db.cloudRomsByUser[parsed.sub] = db.cloudRomsByUser[parsed.sub] ?? {};
      db.collectionsByUser[parsed.sub] = db.collectionsByUser[parsed.sub] ?? [];
      db.sessionsByUser[parsed.sub] = db.sessionsByUser[parsed.sub] ?? [];
      db.achievementsByUser[parsed.sub] = db.achievementsByUser[parsed.sub] ?? [
        { achievementId: 'welcome_alawiemu', unlockedAt: now },
      ];
      db.milestonesByUser[parsed.sub] = db.milestonesByUser[parsed.sub] ?? [];
      db.savesByUser[parsed.sub] = db.savesByUser[parsed.sub] ?? {};
      db.saveBackupsByUser[parsed.sub] = db.saveBackupsByUser[parsed.sub] ?? [];
      persistDb();
    }
    return parsed.sub;
  } catch {
    return null;
  }
}

export function toPlatformUser(acc: StoredAccount): PlatformUser {
  return {
    id: acc.id,
    email: acc.email,
    username: acc.username,
    displayName: acc.displayName,
    bio: acc.bio,
    favoriteConsoles: acc.favoriteConsoles,
    favoriteGames: acc.favoriteGames,
    currentlyPlaying: acc.currentlyPlaying,
    privacy: acc.privacy,
    companion: acc.companion,
    performancePreset: acc.performancePreset,
    preferredShader: acc.preferredShader,
    createdAt: acc.createdAt,
    lastActiveAt: acc.lastActiveAt,
    devices: acc.devices,
  };
}

export function sanitizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 24);
}

function makeUniqueUsername(baseRaw: string): string {
  const base = sanitizeUsername(baseRaw) || 'player';
  const padded = base.length >= 3 ? base : `${base}001`;
  const existing = new Set(Object.values(db.accounts).map((a) => a.username.toLowerCase()));
  if (!existing.has(padded)) return padded;
  for (let i = 2; i < 9999; i++) {
    const candidate = `${padded.slice(0, 19)}${i}`;
    if (!existing.has(candidate)) return candidate;
  }
  return `player_${crypto.randomBytes(3).toString('hex')}`;
}

export function createAccount(params: {
  id?: string;
  email: string;
  password: string;
  displayName: string;
  username?: string;
  deviceLabel?: string;
}): { user?: PlatformUser; token?: string; newlyUnlocked?: string[]; error?: string } {
  const email = params.email.trim().toLowerCase();
  const displayName = params.displayName.trim().slice(0, 60);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Enter a valid email address.' };
  }
  if (displayName.length < 2) {
    return { error: 'Display name must be at least 2 characters.' };
  }
  if (params.password.length < 8) {
    return { error: 'Password must be at least 8 characters long.' };
  }

  const emailTaken = Object.values(db.accounts).some((a) => a.email.toLowerCase() === email);
  if (emailTaken) {
    return { error: 'An alawiEMU account with this email already exists. Try signing in instead.' };
  }

  let username: string;
  if (params.username && params.username.trim()) {
    const clean = sanitizeUsername(params.username);
    if (clean.length < 3 || clean.length > 24) {
      return { error: 'Username must be 3–24 letters, numbers, underscores, or hyphens.' };
    }
    const usernameTaken = Object.values(db.accounts).some((a) => a.username.toLowerCase() === clean);
    if (usernameTaken) {
      return { error: 'That username is already taken. Choose another handle.' };
    }
    username = clean;
  } else {
    username = makeUniqueUsername(displayName || email.split('@')[0]);
  }

  const { salt, hash } = hashPassword(params.password);
  const now = new Date().toISOString();
  const id = params.id && /^[a-zA-Z0-9_-]{4,80}$/.test(params.id) ? params.id : `usr_${crypto.randomUUID()}`;
  const deviceLabel = (params.deviceLabel || 'Web Browser').slice(0, 60);

  const account: StoredAccount = {
    id,
    email,
    username,
    displayName,
    passwordSalt: salt,
    passwordHash: hash,
    bio: '',
    favoriteConsoles: [],
    favoriteGames: [],
    currentlyPlaying: null,
    privacy: { ...DEFAULT_PRIVACY_SETTINGS },
    companion: { ...DEFAULT_COMPANION_CONFIG },
    performancePreset: 'balanced',
    preferredShader: 'clean',
    createdAt: now,
    lastActiveAt: now,
    devices: [deviceLabel],
    profileUpdated: false,
    controllerConnected: false,
    playedLateNight: false,
    returnedAfter30Days: false,
    communityInteractionsCount: 0,
    cheatsActiveCount: 0,
  };

  db.accounts[id] = account;
  db.gamesByUser[id] = {};
  db.cloudRomsByUser[id] = {};
  db.collectionsByUser[id] = [];
  db.sessionsByUser[id] = [];
  db.achievementsByUser[id] = [{ achievementId: 'welcome_alawiemu', unlockedAt: now }];
  db.milestonesByUser[id] = [];
  db.savesByUser[id] = {};
  db.saveBackupsByUser[id] = [];

  persistDb();
  return {
    user: toPlatformUser(account),
    token: issueSessionToken(id),
    newlyUnlocked: ['welcome_alawiemu'],
  };
}

export function authenticateAccount(params: {
  identifier: string; // email or username
  password: string;
  deviceLabel?: string;
}): { user?: PlatformUser; token?: string; error?: string } {
  const idKey = params.identifier.trim().toLowerCase();
  const account = Object.values(db.accounts).find(
    (a) => a.email.toLowerCase() === idKey || a.username.toLowerCase() === idKey
  );
  if (!account || !verifyPassword(params.password, account.passwordSalt, account.passwordHash)) {
    return { error: 'Invalid email, username, or password.' };
  }

  const now = new Date().toISOString();
  const lastActiveMs = Date.parse(account.lastActiveAt) || Date.now();
  if (Date.now() - lastActiveMs > 1000 * 60 * 60 * 24 * 30) {
    account.returnedAfter30Days = true;
  }
  account.lastActiveAt = now;
  const dev = (params.deviceLabel || '').trim().slice(0, 60);
  if (dev && !account.devices.includes(dev)) {
    account.devices.push(dev);
  }
  persistDb();

  return {
    user: toPlatformUser(account),
    token: issueSessionToken(account.id),
  };
}

export function upsertExternalAccount(params: {
  externalId: string;
  email: string;
  displayName?: string;
  username?: string;
  deviceLabel?: string;
}): { user: PlatformUser; token: string } {
  const existing =
    db.accounts[params.externalId] ||
    Object.values(db.accounts).find((a) => a.email.toLowerCase() === params.email.toLowerCase());
  const now = new Date().toISOString();

  if (existing) {
    if (params.displayName && params.displayName.trim().length >= 2) {
      existing.displayName = params.displayName.trim().slice(0, 60);
    }
    if (params.username) {
      const clean = sanitizeUsername(params.username);
      if (clean.length >= 3) existing.username = clean;
    }
    existing.lastActiveAt = now;
    const dev = (params.deviceLabel || '').trim().slice(0, 60);
    if (dev && !existing.devices.includes(dev)) existing.devices.push(dev);
    persistDb();
    return { user: toPlatformUser(existing), token: issueSessionToken(existing.id) };
  }

  const displayName = (params.displayName || params.email.split('@')[0] || 'Player').slice(0, 60);
  const requestedUsername = params.username ? sanitizeUsername(params.username) : '';
  const username =
    requestedUsername.length >= 3 &&
    !Object.values(db.accounts).some((a) => a.username.toLowerCase() === requestedUsername)
      ? requestedUsername
      : makeUniqueUsername(requestedUsername || displayName);
  const randomPass = hashPassword(crypto.randomBytes(24).toString('hex'));

  const account: StoredAccount = {
    id: params.externalId,
    email: params.email.toLowerCase(),
    username,
    displayName,
    passwordSalt: randomPass.salt,
    passwordHash: randomPass.hash,
    bio: '',
    favoriteConsoles: [],
    favoriteGames: [],
    currentlyPlaying: null,
    privacy: { ...DEFAULT_PRIVACY_SETTINGS },
    companion: { ...DEFAULT_COMPANION_CONFIG },
    performancePreset: 'balanced',
    preferredShader: 'clean',
    createdAt: now,
    lastActiveAt: now,
    devices: [(params.deviceLabel || 'Web Browser').slice(0, 60)],
    profileUpdated: false,
    controllerConnected: false,
    playedLateNight: false,
    returnedAfter30Days: false,
    communityInteractionsCount: 0,
    cheatsActiveCount: 0,
  };

  db.accounts[account.id] = account;
  db.gamesByUser[account.id] = {};
  db.cloudRomsByUser[account.id] = {};
  db.collectionsByUser[account.id] = [];
  db.sessionsByUser[account.id] = [];
  db.achievementsByUser[account.id] = [{ achievementId: 'welcome_alawiemu', unlockedAt: now }];
  db.milestonesByUser[account.id] = [];
  db.savesByUser[account.id] = {};
  db.saveBackupsByUser[account.id] = [];
  persistDb();

  return { user: toPlatformUser(account), token: issueSessionToken(account.id) };
}

export function getAccountById(userId: string): PlatformUser | null {
  const acc = db.accounts[userId];
  return acc ? toPlatformUser(acc) : null;
}

function buildEvaluationSnapshot(userId: string): UserEvaluationSnapshot {
  const acc = db.accounts[userId];
  const games = Object.values(db.gamesByUser[userId] ?? {});
  const sessions = db.sessionsByUser[userId] ?? [];
  const collections = db.collectionsByUser[userId] ?? [];
  const saves = Object.values(db.savesByUser[userId] ?? {});
  const backups = db.saveBackupsByUser[userId] ?? [];

  const sessionTotal = sessions.reduce((s, x) => s + x.durationSeconds, 0);
  const gameTotal = games.reduce((s, x) => s + x.playTimeSeconds, 0);
  const totalPlaySeconds = Math.max(sessionTotal, gameTotal);

  const distinctSystemsPlayed = new Set(
    games.filter((g) => g.playTimeSeconds > 0 || g.status === 'playing' || g.status === 'completed').map((g) => g.systemId)
  ).size;
  const distinctGenerationsImported = new Set(
    games.map((g) => SYSTEM_GENERATION[g.systemId] || g.systemId)
  ).size;

  const followersSet = new Set(db.follows.filter((f) => f.followingId === userId).map((f) => f.followerId));
  const followingSet = new Set(db.follows.filter((f) => f.followerId === userId).map((f) => f.followingId));
  let mutualFriendsCount = 0;
  for (const fid of followingSet) {
    if (followersSet.has(fid)) mutualFriendsCount++;
  }

  const completedCollectionsCount = collections.filter((col) => {
    if (col.romHashes.length === 0) return false;
    return col.romHashes.every((h) => db.gamesByUser[userId]?.[h]?.status === 'completed');
  }).length;

  const bossesDefeatedCount = games.reduce((sum, g) => sum + (g.bossesDefeated ?? 0), 0);
  const ageDays = acc
    ? Math.floor((Date.now() - (Date.parse(acc.createdAt) || Date.now())) / (1000 * 60 * 60 * 24))
    : 0;

  return {
    totalPlaySeconds,
    gamesImported: games.length,
    gamesPlayed: games.filter((g) => g.playTimeSeconds > 0 || g.status === 'playing' || g.status === 'completed').length,
    gamesCompleted: games.filter((g) => g.status === 'completed').length,
    distinctSystemsPlayed,
    distinctGenerationsImported,
    savesCreated: saves.length,
    saveBackupsCount: backups.length,
    cloudSyncedCount: saves.filter((s) => s.syncStatus === 'synced').length,
    distinctDevicesCount: acc?.devices.length ?? 1,
    collectionsCount: collections.length,
    completedCollectionsCount,
    cheatsActiveCount: acc?.cheatsActiveCount ?? 0,
    controllerConnected: Boolean(acc?.controllerConnected),
    profileUpdated: Boolean(acc?.profileUpdated),
    bossesDefeatedCount,
    returnedAfter30Days: Boolean(acc?.returnedAfter30Days),
    playedLateNight: Boolean(acc?.playedLateNight),
    followersCount: followersSet.size,
    followingCount: followingSet.size,
    mutualFriendsCount,
    sharedGamesCount: games.filter((g) => g.sharedPublicly).length,
    reviewsWrittenCount: games.filter((g) => g.review.trim().length > 0 && g.rating !== null).length,
    communityInteractionsCount: acc?.communityInteractionsCount ?? 0,
    accountAgeDays: Math.max(0, ageDays),
  };
}

function recordActivityInternal(params: {
  userId: string;
  activityType: ActivityType;
  title: string;
  subtitle: string;
  systemId?: SystemId;
  metadata?: Record<string, string | number | boolean>;
}): void {
  const acc = db.accounts[params.userId];
  if (!acc || !acc.privacy.showActivity) return;
  const item: StoredActivity = {
    id: `act_${crypto.randomUUID()}`,
    userId: params.userId,
    activityType: params.activityType,
    title: params.title.slice(0, 180),
    subtitle: params.subtitle.slice(0, 280),
    systemId: params.systemId,
    metadata: params.metadata,
    visibility: acc.privacy.profileVisibility,
    likes: [],
    comments: [],
    createdAt: new Date().toISOString(),
  };
  db.activities.unshift(item);
  if (db.activities.length > 500) {
    db.activities = db.activities.slice(0, 500);
  }
}

export function evaluateAndPersistProgress(userId: string): {
  newlyUnlockedAchievements: UserAchievementRecord[];
  newlyReachedMilestones: UserMilestoneRecord[];
  snapshot: UserEvaluationSnapshot;
} {
  const snap = buildEvaluationSnapshot(userId);
  const existingAch = db.achievementsByUser[userId] ?? [];
  const existingMil = db.milestonesByUser[userId] ?? [];

  const unlockedSet = new Set(existingAch.map((a) => a.achievementId));
  const reachedSet = new Set(existingMil.map((m) => m.milestoneId));

  const newAchs = evaluateAchievements(snap, unlockedSet);
  const newMils = evaluateMilestones(snap, reachedSet);

  const now = new Date().toISOString();
  const newlyUnlockedAchievements: UserAchievementRecord[] = [];
  const newlyReachedMilestones: UserMilestoneRecord[] = [];

  for (const def of newAchs) {
    const rec: UserAchievementRecord = { achievementId: def.id, unlockedAt: now };
    existingAch.push(rec);
    newlyUnlockedAchievements.push(rec);
    if (def.rarity === 'rare' || def.rarity === 'epic' || def.rarity === 'legendary' || def.rarity === 'secret') {
      recordActivityInternal({
        userId,
        activityType: 'achievement_unlocked',
        title: `Unlocked "${def.title}"`,
        subtitle: def.description,
        metadata: { rarity: def.rarity, achievementId: def.id },
      });
    }
  }

  for (const def of newMils) {
    const rec: UserMilestoneRecord = { milestoneId: def.id, reachedAt: now };
    existingMil.push(rec);
    newlyReachedMilestones.push(rec);
    recordActivityInternal({
      userId,
      activityType: 'milestone_reached',
      title: `Reached milestone: ${def.title}`,
      subtitle: def.description,
      metadata: { milestoneId: def.id },
    });
  }

  db.achievementsByUser[userId] = existingAch;
  db.milestonesByUser[userId] = existingMil;

  if (newlyUnlockedAchievements.length > 0 || newlyReachedMilestones.length > 0) {
    persistDb();
  }

  return { newlyUnlockedAchievements, newlyReachedMilestones, snapshot: snap };
}

export function getUserWorkspaceState(userId: string) {
  const user = getAccountById(userId);
  if (!user) return null;
  const evalResult = evaluateAndPersistProgress(userId);
  return {
    user,
    games: Object.values(db.gamesByUser[userId] ?? {}),
    cloudRoms: Object.values(db.cloudRomsByUser[userId] ?? {}).sort(
      (a, b) => Date.parse(b.uploadedAt) - Date.parse(a.uploadedAt)
    ),
    collections: db.collectionsByUser[userId] ?? [],
    sessions: db.sessionsByUser[userId] ?? [],
    achievements: db.achievementsByUser[userId] ?? [],
    milestones: db.milestonesByUser[userId] ?? [],
    saves: Object.values(db.savesByUser[userId] ?? {}),
    saveBackups: db.saveBackupsByUser[userId] ?? [],
    snapshot: evalResult.snapshot,
    newlyUnlockedAchievements: evalResult.newlyUnlockedAchievements,
    newlyReachedMilestones: evalResult.newlyReachedMilestones,
  };
}

export function upsertCloudRomRecord(
  userId: string,
  input: {
    romHash: string;
    title: string;
    filename: string;
    systemId: SystemId;
    fileSizeBytes: number;
    regionHint: string;
    deviceLabel: string;
  }
): { cloudRom?: CloudRomRecord; error?: string } {
  const acc = db.accounts[userId];
  if (!acc) return { error: 'Account not found.' };
  if (!VALID_SYSTEM_IDS.has(input.systemId)) return { error: 'Unsupported console system.' };
  if (!/^[a-fA-F0-9]{16,128}$/.test(input.romHash)) return { error: 'Invalid ROM fingerprint.' };

  const normalizedHash = input.romHash.toLowerCase();
  const userCloudRoms = db.cloudRomsByUser[userId] ?? (db.cloudRomsByUser[userId] = {});
  const now = new Date().toISOString();

  const record: CloudRomRecord = {
    id: `rom-${normalizedHash.slice(0, 12)}`,
    romHash: normalizedHash,
    title: (input.title || 'Untitled Cartridge').trim().slice(0, 160),
    filename: (input.filename || `${normalizedHash.slice(0, 12)}.bin`).trim().slice(0, 200),
    systemId: input.systemId,
    fileSizeBytes: Math.max(1, Math.floor(input.fileSizeBytes)),
    regionHint: (input.regionHint || 'Region Free').trim().slice(0, 40),
    uploadedAt: now,
    deviceLabel: (input.deviceLabel || 'Web Browser').trim().slice(0, 60),
  };

  userCloudRoms[normalizedHash] = record;
  persistDb();
  return { cloudRom: record };
}

export function getCloudRomRecord(userId: string, romHash: string): CloudRomRecord | null {
  if (!/^[a-fA-F0-9]{16,128}$/.test(romHash)) return null;
  return db.cloudRomsByUser[userId]?.[romHash.toLowerCase()] ?? null;
}

export function deleteCloudRomRecord(userId: string, romHash: string): boolean {
  if (!/^[a-fA-F0-9]{16,128}$/.test(romHash)) return false;
  const key = romHash.toLowerCase();
  let removed = false;
  if (db.cloudRomsByUser[userId]?.[key]) {
    delete db.cloudRomsByUser[userId][key];
    removed = true;
  }
  if (db.gamesByUser[userId]?.[key]) {
    delete db.gamesByUser[userId][key];
    removed = true;
  }
  const cols = db.collectionsByUser[userId];
  if (cols) {
    for (const c of cols) {
      if (c.romHashes.includes(key)) {
        c.romHashes = c.romHashes.filter((h) => h !== key);
        removed = true;
      }
    }
  }
  if (removed) persistDb();
  return removed;
}

export function deleteGameSavesByRom(userId: string, romHash: string): void {
  const key = romHash.toLowerCase();
  const userSaves = db.savesByUser[userId];
  if (userSaves) {
    for (const slotId of Object.keys(userSaves)) {
      if (userSaves[slotId]?.romHash.toLowerCase() === key) {
        delete userSaves[slotId];
      }
    }
  }
  if (db.saveBackupsByUser[userId]) {
    db.saveBackupsByUser[userId] = db.saveBackupsByUser[userId].filter(
      (b) => b.romHash.toLowerCase() !== key
    );
  }
  persistDb();
}

export function deleteUserAccountData(userId: string): void {
  delete db.accounts[userId];
  delete db.gamesByUser[userId];
  delete db.cloudRomsByUser[userId];
  delete db.collectionsByUser[userId];
  delete db.sessionsByUser[userId];
  delete db.achievementsByUser[userId];
  delete db.milestonesByUser[userId];
  delete db.savesByUser[userId];
  delete db.saveBackupsByUser[userId];
  db.follows = db.follows.filter((f) => f.followerId !== userId && f.followingId !== userId);
  db.activities = db.activities
    .filter((a) => a.userId !== userId)
    .map((a) => ({
      ...a,
      likes: a.likes.filter((id) => id !== userId),
      comments: a.comments.filter((c) => c.userId !== userId),
    }));
  persistDb();
}

export function updateProfile(
  userId: string,
  patch: Partial<{
    displayName: string;
    username: string;
    bio: string;
    favoriteConsoles: SystemId[];
    favoriteGames: string[];
    privacy: Partial<PrivacySettings>;
    companion: Partial<CompanionConfig>;
    performancePreset: PerformancePreset;
    preferredShader: ShaderMode;
    controllerConnected: boolean;
    cheatsActiveCount: number;
  }>
): { user?: PlatformUser; newlyUnlocked?: UserAchievementRecord[]; error?: string } {
  const acc = db.accounts[userId];
  if (!acc) return { error: 'Account not found.' };

  if (typeof patch.displayName === 'string') {
    const clean = patch.displayName.trim().slice(0, 60);
    if (clean.length < 2) return { error: 'Display name must be at least 2 characters.' };
    acc.displayName = clean;
  }

  if (typeof patch.username === 'string' && patch.username.trim() !== acc.username) {
    const clean = sanitizeUsername(patch.username);
    if (clean.length < 3 || clean.length > 24) {
      return { error: 'Username must be 3–24 letters, numbers, or underscores.' };
    }
    const taken = Object.values(db.accounts).some(
      (a) => a.id !== userId && a.username.toLowerCase() === clean
    );
    if (taken) return { error: 'That username is already taken.' };
    acc.username = clean;
  }

  if (typeof patch.bio === 'string') {
    acc.bio = patch.bio.trim().slice(0, 280);
    acc.profileUpdated = true;
  }

  if (Array.isArray(patch.favoriteConsoles)) {
    acc.favoriteConsoles = patch.favoriteConsoles
      .filter((c): c is SystemId => typeof c === 'string' && VALID_SYSTEM_IDS.has(c))
      .slice(0, 5);
    acc.profileUpdated = true;
  }

  if (Array.isArray(patch.favoriteGames)) {
    acc.favoriteGames = patch.favoriteGames
      .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
      .map((g) => g.trim().slice(0, 120))
      .slice(0, 6);
    acc.profileUpdated = true;
  }

  if (patch.privacy) {
    const vis = patch.privacy.profileVisibility;
    acc.privacy = {
      profileVisibility:
        vis === 'public' || vis === 'followers' || vis === 'private'
          ? vis
          : acc.privacy.profileVisibility,
      showActivity:
        typeof patch.privacy.showActivity === 'boolean'
          ? patch.privacy.showActivity
          : acc.privacy.showActivity,
      showCurrentlyPlaying:
        typeof patch.privacy.showCurrentlyPlaying === 'boolean'
          ? patch.privacy.showCurrentlyPlaying
          : acc.privacy.showCurrentlyPlaying,
      showStats:
        typeof patch.privacy.showStats === 'boolean' ? patch.privacy.showStats : acc.privacy.showStats,
    };
    if (!acc.privacy.showCurrentlyPlaying) {
      acc.currentlyPlaying = null;
    }
  }

  if (patch.companion) {
    acc.companion = {
      ...acc.companion,
      enabled:
        typeof patch.companion.enabled === 'boolean'
          ? patch.companion.enabled
          : acc.companion.enabled,
      minimized:
        typeof patch.companion.minimized === 'boolean'
          ? patch.companion.minimized
          : acc.companion.minimized,
      hat: patch.companion.hat ?? acc.companion.hat,
      variant: patch.companion.variant ?? acc.companion.variant,
      background: patch.companion.background ?? acc.companion.background,
      pose: patch.companion.pose ?? acc.companion.pose,
    };
  }

  if (patch.performancePreset === 'low-end' || patch.performancePreset === 'balanced' || patch.performancePreset === 'crisp') {
    acc.performancePreset = patch.performancePreset;
  }
  if (patch.preferredShader === 'clean' || patch.preferredShader === 'lcd' || patch.preferredShader === 'crt') {
    acc.preferredShader = patch.preferredShader;
  }
  if (patch.controllerConnected === true) {
    acc.controllerConnected = true;
  }
  if (typeof patch.cheatsActiveCount === 'number' && patch.cheatsActiveCount >= 0) {
    acc.cheatsActiveCount = Math.max(acc.cheatsActiveCount, Math.floor(patch.cheatsActiveCount));
  }

  acc.lastActiveAt = new Date().toISOString();
  persistDb();
  const evalRes = evaluateAndPersistProgress(userId);
  return { user: toPlatformUser(acc), newlyUnlocked: evalRes.newlyUnlockedAchievements };
}

export function upsertGameMetadata(
  userId: string,
  input: Partial<GameMetadataRecord> & { romHash: string; systemId: SystemId; title: string }
): { game?: GameMetadataRecord; newlyUnlocked?: UserAchievementRecord[]; error?: string } {
  const acc = db.accounts[userId];
  if (!acc) return { error: 'Account not found.' };
  if (!VALID_SYSTEM_IDS.has(input.systemId)) return { error: 'Unsupported console system.' };
  if (!/^[a-fA-F0-9_-]{8,128}$/.test(input.romHash)) return { error: 'Invalid ROM hash.' };

  if (input.customArtworkUrl) {
    const validArt =
      /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(input.customArtworkUrl) &&
      input.customArtworkUrl.length <= 550000;
    if (!validArt) {
      return { error: 'Custom artwork must be a valid PNG, JPEG, or WebP image under 400KB.' };
    }
  }

  const userGames = db.gamesByUser[userId] ?? (db.gamesByUser[userId] = {});
  const prev = userGames[input.romHash];
  const now = new Date().toISOString();

  const status =
    input.status === 'playing' ||
    input.status === 'completed' ||
    input.status === 'backlog' ||
    input.status === 'paused'
      ? input.status
      : prev?.status ?? 'backlog';

  const rating =
    input.rating === null
      ? null
      : typeof input.rating === 'number' && input.rating >= 1 && input.rating <= 5
      ? Math.round(input.rating)
      : prev?.rating ?? null;

  const next: GameMetadataRecord = {
    romHash: input.romHash,
    systemId: input.systemId,
    title: (input.title || prev?.title || 'Untitled Game').trim().slice(0, 160),
    customTitle:
      typeof input.customTitle === 'string'
        ? input.customTitle.trim().slice(0, 160) || undefined
        : prev?.customTitle,
    customArtworkUrl:
      input.customArtworkUrl !== undefined ? input.customArtworkUrl || undefined : prev?.customArtworkUrl,
    status,
    favorite: typeof input.favorite === 'boolean' ? input.favorite : prev?.favorite ?? false,
    rating,
    review: typeof input.review === 'string' ? input.review.trim().slice(0, 1000) : prev?.review ?? '',
    notes: typeof input.notes === 'string' ? input.notes.trim().slice(0, 2000) : prev?.notes ?? '',
    sharedPublicly:
      typeof input.sharedPublicly === 'boolean' ? input.sharedPublicly : prev?.sharedPublicly ?? false,
    playTimeSeconds:
      typeof input.playTimeSeconds === 'number' && input.playTimeSeconds >= 0
        ? Math.max(prev?.playTimeSeconds ?? 0, Math.floor(input.playTimeSeconds))
        : prev?.playTimeSeconds ?? 0,
    lastPlayedAt: input.lastPlayedAt || prev?.lastPlayedAt || now,
    addedAt: prev?.addedAt || now,
    aspectRatio: input.aspectRatio ?? prev?.aspectRatio,
    shaderOverride: input.shaderOverride ?? prev?.shaderOverride,
    bossesDefeated:
      typeof input.bossesDefeated === 'number' && input.bossesDefeated >= 0
        ? Math.min(999, Math.floor(input.bossesDefeated))
        : prev?.bossesDefeated ?? 0,
  };

  userGames[input.romHash] = next;

  const displayTitle = next.customTitle || next.title;
  if (prev?.status !== 'completed' && next.status === 'completed') {
    recordActivityInternal({
      userId,
      activityType: 'completed_game',
      title: `Completed ${displayTitle}`,
      subtitle: next.rating
        ? `Rated ${next.rating}/5 on ${CONSOLE_SYSTEMS[next.systemId].shortName}.`
        : `Rolled credits on ${CONSOLE_SYSTEMS[next.systemId].name}.`,
      systemId: next.systemId,
      metadata: { rating: next.rating ?? 0 },
    });
  } else if ((!prev || !prev.sharedPublicly) && next.sharedPublicly) {
    recordActivityInternal({
      userId,
      activityType: 'shared_game',
      title: `Shared ${displayTitle}`,
      subtitle: next.review || `Recommended on ${CONSOLE_SYSTEMS[next.systemId].name}.`,
      systemId: next.systemId,
      metadata: { rating: next.rating ?? 0, romHash: next.romHash },
    });
  }

  persistDb();
  const evalRes = evaluateAndPersistProgress(userId);
  return { game: next, newlyUnlocked: evalRes.newlyUnlockedAchievements };
}

export function recordGameSession(
  userId: string,
  params: {
    romHash: string;
    romTitle: string;
    systemId: SystemId;
    durationSeconds: number;
    deviceLabel: string;
    localHour?: number;
    isStart?: boolean;
    isEnd?: boolean;
  }
): { newlyUnlocked: UserAchievementRecord[]; user: PlatformUser | null } {
  const acc = db.accounts[userId];
  if (!acc || !VALID_SYSTEM_IDS.has(params.systemId)) {
    return { newlyUnlocked: [], user: null };
  }

  const now = new Date().toISOString();
  const safeDuration = Math.max(0, Math.min(14400, Math.floor(params.durationSeconds || 0)));

  if (typeof params.localHour === 'number' && params.localHour >= 0 && params.localHour < 5) {
    acc.playedLateNight = true;
  }

  const dev = (params.deviceLabel || 'Web Browser').slice(0, 60);
  if (!acc.devices.includes(dev)) acc.devices.push(dev);

  const userGames = db.gamesByUser[userId] ?? (db.gamesByUser[userId] = {});
  const existingGame = userGames[params.romHash];
  if (existingGame) {
    const prevPlayedMs = Date.parse(existingGame.lastPlayedAt) || Date.now();
    if (Date.now() - prevPlayedMs > 1000 * 60 * 60 * 24 * 30) {
      acc.returnedAfter30Days = true;
    }
    existingGame.playTimeSeconds += safeDuration;
    existingGame.lastPlayedAt = now;
    if (existingGame.status === 'backlog') {
      existingGame.status = 'playing';
    }
  } else {
    userGames[params.romHash] = {
      romHash: params.romHash,
      systemId: params.systemId,
      title: params.romTitle.slice(0, 160),
      status: 'playing',
      favorite: false,
      rating: null,
      review: '',
      notes: '',
      sharedPublicly: false,
      playTimeSeconds: safeDuration,
      lastPlayedAt: now,
      addedAt: now,
    };
  }

  if (params.isStart && acc.privacy.showCurrentlyPlaying) {
    acc.currentlyPlaying = {
      romHash: params.romHash,
      title: (existingGame?.customTitle || params.romTitle).slice(0, 160),
      systemId: params.systemId,
      startedAt: now,
    };
  }

  if (params.isEnd) {
    acc.currentlyPlaying = null;
  }

  if (safeDuration >= 10) {
    const sessions = db.sessionsByUser[userId] ?? (db.sessionsByUser[userId] = []);
    sessions.unshift({
      id: `sess_${crypto.randomUUID()}`,
      romHash: params.romHash,
      romTitle: (existingGame?.customTitle || params.romTitle).slice(0, 160),
      systemId: params.systemId,
      durationSeconds: safeDuration,
      deviceLabel: dev,
      startedAt: new Date(Date.now() - safeDuration * 1000).toISOString(),
      endedAt: now,
    });
    if (sessions.length > 500) sessions.length = 500;
  }

  acc.lastActiveAt = now;
  persistDb();
  const evalRes = evaluateAndPersistProgress(userId);
  return { newlyUnlocked: evalRes.newlyUnlockedAchievements, user: toPlatformUser(acc) };
}

export function manageCollection(
  userId: string,
  action:
    | { type: 'create'; name: string; description?: string; isPublic?: boolean }
    | { type: 'toggleGame'; collectionId: string; romHash: string }
    | { type: 'delete'; collectionId: string }
): { collections: UserCollection[]; newlyUnlocked: UserAchievementRecord[]; error?: string } {
  const list = db.collectionsByUser[userId] ?? (db.collectionsByUser[userId] = []);

  if (action.type === 'create') {
    const name = action.name.trim().slice(0, 80);
    if (name.length < 1) {
      return { collections: list, newlyUnlocked: [], error: 'Collection name is required.' };
    }
    const created: UserCollection = {
      id: `col_${crypto.randomUUID()}`,
      name,
      description: (action.description || '').trim().slice(0, 280),
      isPublic: Boolean(action.isPublic),
      romHashes: [],
      createdAt: new Date().toISOString(),
    };
    list.unshift(created);
  } else if (action.type === 'toggleGame') {
    const col = list.find((c) => c.id === action.collectionId);
    if (!col) return { collections: list, newlyUnlocked: [], error: 'Collection not found.' };
    if (col.romHashes.includes(action.romHash)) {
      col.romHashes = col.romHashes.filter((h) => h !== action.romHash);
    } else {
      col.romHashes.push(action.romHash);
    }
  } else if (action.type === 'delete') {
    db.collectionsByUser[userId] = list.filter((c) => c.id !== action.collectionId);
  }

  persistDb();
  const evalRes = evaluateAndPersistProgress(userId);
  return {
    collections: db.collectionsByUser[userId] ?? [],
    newlyUnlocked: evalRes.newlyUnlockedAchievements,
  };
}

export function commitCloudSaveWithBackup(
  userId: string,
  save: SaveSlotRecord
): {
  saved: SaveSlotRecord;
  backups: SaveSlotBackupRecord[];
  newlyUnlocked: UserAchievementRecord[];
} {
  const userSaves = db.savesByUser[userId] ?? (db.savesByUser[userId] = {});
  const userBackups = db.saveBackupsByUser[userId] ?? (db.saveBackupsByUser[userId] = []);

  const prev = userSaves[save.id];
  if (prev && prev.checksum !== save.checksum) {
    userBackups.unshift({
      id: `bak_${crypto.randomUUID()}`,
      slotId: prev.id,
      romHash: prev.romHash,
      romTitle: prev.romTitle,
      systemId: prev.systemId,
      slotNumber: prev.slotNumber,
      slotLabel: prev.slotLabel || `Slot 0${prev.slotNumber}`,
      saveType: prev.saveType,
      payloadBase64: prev.payloadBase64,
      byteSize: prev.byteSize,
      checksum: prev.checksum,
      deviceLabel: prev.deviceLabel,
      backedUpAt: new Date().toISOString(),
    });
    if (userBackups.length > 60) userBackups.length = 60;
  }

  const syncedRecord: SaveSlotRecord = {
    ...save,
    syncStatus: 'synced',
  };
  userSaves[save.id] = syncedRecord;
  persistDb();

  const evalRes = evaluateAndPersistProgress(userId);
  return {
    saved: syncedRecord,
    backups: userBackups,
    newlyUnlocked: evalRes.newlyUnlockedAchievements,
  };
}

export function deleteCloudSaveForUser(userId: string, slotId: string): void {
  if (db.savesByUser[userId]?.[slotId]) {
    delete db.savesByUser[userId][slotId];
    persistDb();
  }
}

export function restoreSaveBackupForUser(
  userId: string,
  backupId: string
): { restored?: SaveSlotRecord; error?: string } {
  const backups = db.saveBackupsByUser[userId] ?? [];
  const backup = backups.find((b) => b.id === backupId);
  if (!backup) return { error: 'Backup version not found.' };

  const restored: SaveSlotRecord = {
    id: backup.slotId,
    romHash: backup.romHash,
    romTitle: backup.romTitle,
    systemId: backup.systemId,
    slotNumber: backup.slotNumber,
    slotLabel: backup.slotLabel,
    saveType: backup.saveType,
    payloadBase64: backup.payloadBase64,
    byteSize: backup.byteSize,
    checksum: backup.checksum,
    deviceLabel: backup.deviceLabel,
    updatedAt: new Date().toISOString(),
    syncStatus: 'synced',
  };

  const res = commitCloudSaveWithBackup(userId, restored);
  return { restored: res.saved };
}

function canViewAccount(viewerId: string | null, target: StoredAccount): boolean {
  if (viewerId && viewerId === target.id) return true;
  if (target.privacy.profileVisibility === 'public') return true;
  if (target.privacy.profileVisibility === 'followers' && viewerId) {
    return db.follows.some((f) => f.followerId === viewerId && f.followingId === target.id);
  }
  return false;
}

export function getPublicProfile(
  viewerId: string | null,
  username: string
): PublicProfileSummary | null {
  const clean = username.trim().toLowerCase();
  const target = Object.values(db.accounts).find((a) => a.username.toLowerCase() === clean);
  if (!target || !canViewAccount(viewerId, target)) return null;

  const followersCount = db.follows.filter((f) => f.followingId === target.id).length;
  const followingCount = db.follows.filter((f) => f.followerId === target.id).length;
  const isFollowing = viewerId
    ? db.follows.some((f) => f.followerId === viewerId && f.followingId === target.id)
    : false;

  const games = Object.values(db.gamesByUser[target.id] ?? {});
  const achievements = db.achievementsByUser[target.id] ?? [];
  const milestones = db.milestonesByUser[target.id] ?? [];
  const snap = buildEvaluationSnapshot(target.id);

  const showStats = target.privacy.showStats || viewerId === target.id;
  const showPlaying = target.privacy.showCurrentlyPlaying || viewerId === target.id;

  return {
    id: target.id,
    username: target.username,
    displayName: target.displayName,
    bio: target.bio,
    favoriteConsoles: target.favoriteConsoles,
    favoriteGames: target.favoriteGames,
    currentlyPlaying: showPlaying ? target.currentlyPlaying : null,
    companion: target.companion,
    profileVisibility: target.privacy.profileVisibility,
    showStats,
    createdAt: target.createdAt,
    followersCount,
    followingCount,
    isFollowing,
    stats: showStats
      ? {
          totalPlaySeconds: snap.totalPlaySeconds,
          gamesImported: snap.gamesImported,
          gamesCompleted: snap.gamesCompleted,
          achievementsUnlocked: achievements.length,
          milestonesReached: milestones.length,
        }
      : null,
    recentAchievements: [...achievements]
      .sort((a, b) => Date.parse(b.unlockedAt) - Date.parse(a.unlockedAt))
      .slice(0, 8),
    milestones: [...milestones].sort((a, b) => Date.parse(b.reachedAt) - Date.parse(a.reachedAt)),
    sharedGames: games.filter((g) => g.sharedPublicly || (viewerId === target.id && g.favorite)),
  };
}

export function toggleFollowUser(
  followerId: string,
  targetUsername: string
): { following: boolean; followersCount: number; newlyUnlocked: UserAchievementRecord[]; error?: string } {
  const clean = targetUsername.trim().toLowerCase();
  const target = Object.values(db.accounts).find((a) => a.username.toLowerCase() === clean);
  if (!target) return { following: false, followersCount: 0, newlyUnlocked: [], error: 'Player not found.' };
  if (target.id === followerId) {
    return { following: false, followersCount: 0, newlyUnlocked: [], error: 'You cannot follow yourself.' };
  }

  const idx = db.follows.findIndex(
    (f) => f.followerId === followerId && f.followingId === target.id
  );
  let following: boolean;
  if (idx >= 0) {
    db.follows.splice(idx, 1);
    following = false;
  } else {
    db.follows.push({
      followerId,
      followingId: target.id,
      createdAt: new Date().toISOString(),
    });
    following = true;
  }

  persistDb();
  const evalFollower = evaluateAndPersistProgress(followerId);
  evaluateAndPersistProgress(target.id);

  const followersCount = db.follows.filter((f) => f.followingId === target.id).length;
  return { following, followersCount, newlyUnlocked: evalFollower.newlyUnlockedAchievements };
}

export function getCommunityFeed(viewerId: string | null, scope: 'following' | 'global'): SocialActivityItem[] {
  const followingIds = new Set(
    viewerId ? db.follows.filter((f) => f.followerId === viewerId).map((f) => f.followingId) : []
  );

  return db.activities
    .filter((act) => {
      if (act.activityType === 'started_playing' || act.activityType === 'imported_game') {
        return false;
      }
      const owner = db.accounts[act.userId];
      if (!owner || !owner.privacy.showActivity) return false;
      if (!canViewAccount(viewerId, owner)) return false;
      if (scope === 'following') {
        if (!viewerId) return false;
        return act.userId === viewerId || followingIds.has(act.userId);
      }
      return act.visibility === 'public' || act.userId === viewerId;
    })
    .slice(0, 50)
    .map((act) => {
      const owner = db.accounts[act.userId];
      return {
        ...act,
        username: owner.username,
        displayName: owner.displayName,
        companion: owner.companion,
      };
    });
}

export function toggleActivityLike(
  userId: string,
  activityId: string
): { liked: boolean; likesCount: number; newlyUnlocked: UserAchievementRecord[]; error?: string } {
  const act = db.activities.find((a) => a.id === activityId);
  const acc = db.accounts[userId];
  if (!act || !acc) return { liked: false, likesCount: 0, newlyUnlocked: [], error: 'Activity not found.' };

  const idx = act.likes.indexOf(userId);
  let liked: boolean;
  if (idx >= 0) {
    act.likes.splice(idx, 1);
    liked = false;
  } else {
    act.likes.push(userId);
    acc.communityInteractionsCount += 1;
    liked = true;
  }
  persistDb();
  const evalRes = evaluateAndPersistProgress(userId);
  return { liked, likesCount: act.likes.length, newlyUnlocked: evalRes.newlyUnlockedAchievements };
}

export function addActivityComment(
  userId: string,
  activityId: string,
  rawBody: string
): { comment?: ActivityComment; newlyUnlocked: UserAchievementRecord[]; error?: string } {
  const act = db.activities.find((a) => a.id === activityId);
  const acc = db.accounts[userId];
  if (!act || !acc) return { newlyUnlocked: [], error: 'Activity not found.' };
  const body = rawBody.trim().slice(0, 280);
  if (body.length < 1) return { newlyUnlocked: [], error: 'Comment cannot be empty.' };

  const comment: ActivityComment = {
    id: `cmt_${crypto.randomUUID()}`,
    userId: acc.id,
    username: acc.username,
    displayName: acc.displayName,
    body,
    createdAt: new Date().toISOString(),
  };
  act.comments.push(comment);
  acc.communityInteractionsCount += 1;
  persistDb();
  const evalRes = evaluateAndPersistProgress(userId);
  return { comment, newlyUnlocked: evalRes.newlyUnlockedAchievements };
}

export function getExploreData(viewerId: string | null, searchQuery = '') {
  const q = searchQuery.trim().toLowerCase();
  const publicAccounts = Object.values(db.accounts).filter((acc) => canViewAccount(viewerId, acc));

  const players = publicAccounts
    .filter(
      (acc) =>
        !q ||
        acc.username.toLowerCase().includes(q) ||
        acc.displayName.toLowerCase().includes(q) ||
        acc.bio.toLowerCase().includes(q)
    )
    .map((acc) => getPublicProfile(viewerId, acc.username))
    .filter((p): p is PublicProfileSummary => p !== null)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const currentlyPlaying = publicAccounts
    .filter((acc) => acc.privacy.showCurrentlyPlaying && acc.currentlyPlaying !== null)
    .map((acc) => ({
      username: acc.username,
      displayName: acc.displayName,
      companion: acc.companion,
      game: acc.currentlyPlaying!,
    }));

  // Shared game cards (strictly metadata, never ROM files)
  const sharedGames: Array<{
    ownerUsername: string;
    ownerDisplayName: string;
    game: GameMetadataRecord;
  }> = [];
  const consoleCounts = new Map<SystemId, number>();

  for (const acc of publicAccounts) {
    const games = Object.values(db.gamesByUser[acc.id] ?? {});
    for (const g of games) {
      consoleCounts.set(g.systemId, (consoleCounts.get(g.systemId) ?? 0) + 1);
      if (g.sharedPublicly) {
        sharedGames.push({
          ownerUsername: acc.username,
          ownerDisplayName: acc.displayName,
          game: g,
        });
      }
    }
  }

  const popularConsoles = Array.from(consoleCounts.entries())
    .map(([systemId, count]) => ({
      systemId,
      name: CONSOLE_SYSTEMS[systemId]?.name ?? systemId,
      shortName: CONSOLE_SYSTEMS[systemId]?.shortName ?? systemId,
      count,
    }))
    .sort((a, b) => b.count - a.count);

  const achievementHunters = [...players]
    .filter((p) => (p.stats?.achievementsUnlocked ?? 0) > 0)
    .sort((a, b) => (b.stats?.achievementsUnlocked ?? 0) - (a.stats?.achievementsUnlocked ?? 0))
    .slice(0, 6);

  return {
    players,
    currentlyPlaying,
    sharedGames: sharedGames.slice(0, 20),
    popularConsoles,
    achievementHunters,
    totalAchievementDefs: ACHIEVEMENT_DEFINITIONS.length,
    totalMilestoneDefs: MILESTONE_DEFINITIONS.length,
  };
}
