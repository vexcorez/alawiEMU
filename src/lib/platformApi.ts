import type { PerformancePreset, SaveSlotRecord, ShaderMode } from './emulatorLogic';
import type {
  ActivityComment,
  CloudRomRecord,
  CompanionConfig,
  GameMetadataRecord,
  GameSessionRecord,
  PlatformUser,
  PrivacySettings,
  PublicProfileSummary,
  SaveSlotBackupRecord,
  SocialActivityItem,
  UserAchievementRecord,
  UserCollection,
  UserEvaluationSnapshot,
  UserMilestoneRecord,
} from './platformTypes';
import type { SystemId } from './systems';

// Signed session token held strictly in JS memory (never written to localStorage/sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

async function apiRequest<T>(
  url: string,
  options: { method?: string; body?: unknown } = {}
): Promise<{ data?: T; error?: string; status: number }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }

  try {
    const res = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const parsed = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        status: res.status,
        error: typeof parsed.error === 'string' ? parsed.error : 'Request could not be completed.',
      };
    }
    return { status: res.status, data: parsed as T };
  } catch {
    return { status: 0, error: 'Unable to reach alawiEMU services. Check your connection.' };
  }
}

export interface WorkspacePayload {
  user: PlatformUser;
  games: GameMetadataRecord[];
  cloudRoms: CloudRomRecord[];
  collections: UserCollection[];
  sessions: GameSessionRecord[];
  achievements: UserAchievementRecord[];
  milestones: UserMilestoneRecord[];
  saves: SaveSlotRecord[];
  saveBackups: SaveSlotBackupRecord[];
  snapshot: UserEvaluationSnapshot;
  newlyUnlockedAchievements: UserAchievementRecord[];
  newlyReachedMilestones: UserMilestoneRecord[];
}

export interface ExplorePayload {
  players: PublicProfileSummary[];
  currentlyPlaying: Array<{
    username: string;
    displayName: string;
    companion: CompanionConfig;
    game: { romHash: string; title: string; systemId: SystemId; startedAt: string };
  }>;
  sharedGames: Array<{
    ownerUsername: string;
    ownerDisplayName: string;
    game: GameMetadataRecord;
  }>;
  popularConsoles: Array<{ systemId: SystemId; name: string; shortName: string; count: number }>;
  achievementHunters: PublicProfileSummary[];
  totalAchievementDefs: number;
  totalMilestoneDefs: number;
}

export interface CloudSessionTokens {
  accessToken: string;
  refreshToken: string;
}

export async function signupPlatformAccount(params: {
  email: string;
  password: string;
  displayName: string;
  username?: string;
  deviceLabel?: string;
}): Promise<{
  user?: PlatformUser;
  newlyUnlocked?: string[];
  cloudSession?: CloudSessionTokens;
  error?: string;
}> {
  const res = await apiRequest<{
    user: PlatformUser;
    token: string;
    newlyUnlocked: string[];
    cloudSession?: CloudSessionTokens;
  }>('/api/auth/signup', { method: 'POST', body: params });
  if (res.error || !res.data) return { error: res.error || 'Could not create account.' };
  setAuthToken(res.data.token);
  return {
    user: res.data.user,
    newlyUnlocked: res.data.newlyUnlocked,
    cloudSession: res.data.cloudSession,
  };
}

export async function loginPlatformAccount(params: {
  identifier: string;
  password: string;
  deviceLabel?: string;
}): Promise<{ user?: PlatformUser; cloudSession?: CloudSessionTokens; error?: string }> {
  const res = await apiRequest<{
    user: PlatformUser;
    token: string;
    cloudSession?: CloudSessionTokens;
  }>('/api/auth/login', {
    method: 'POST',
    body: params,
  });
  if (res.error || !res.data) return { error: res.error || 'Invalid credentials.' };
  setAuthToken(res.data.token);
  return { user: res.data.user, cloudSession: res.data.cloudSession };
}

export async function bridgeExternalSession(
  accessToken: string,
  deviceLabel: string
): Promise<{ user?: PlatformUser; error?: string }> {
  const res = await apiRequest<{ user: PlatformUser; token: string }>('/api/auth/bridge', {
    method: 'POST',
    body: { accessToken, deviceLabel },
  });
  if (res.error || !res.data) return { error: res.error };
  setAuthToken(res.data.token);
  return { user: res.data.user };
}

export async function fetchWorkspaceState(): Promise<{ data?: WorkspacePayload; error?: string }> {
  const res = await apiRequest<WorkspacePayload>('/api/me/workspace');
  return { data: res.data, error: res.error };
}

export async function patchMyProfile(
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
): Promise<{ user?: PlatformUser; newlyUnlocked?: UserAchievementRecord[]; error?: string }> {
  const res = await apiRequest<{ user: PlatformUser; newlyUnlocked: UserAchievementRecord[] }>(
    '/api/me/profile',
    { method: 'PATCH', body: patch }
  );
  return {
    user: res.data?.user,
    newlyUnlocked: res.data?.newlyUnlocked,
    error: res.error,
  };
}

export async function upsertMyGameMetadata(
  input: Partial<GameMetadataRecord> & { romHash: string; systemId: SystemId; title: string }
): Promise<{ game?: GameMetadataRecord; newlyUnlocked?: UserAchievementRecord[]; error?: string }> {
  const res = await apiRequest<{ game: GameMetadataRecord; newlyUnlocked: UserAchievementRecord[] }>(
    '/api/me/games',
    { method: 'POST', body: input }
  );
  return {
    game: res.data?.game,
    newlyUnlocked: res.data?.newlyUnlocked,
    error: res.error,
  };
}

export async function uploadCloudRomBinary(params: {
  romHash: string;
  title: string;
  filename: string;
  systemId: SystemId;
  regionHint: string;
  deviceLabel: string;
  buffer: ArrayBuffer;
}): Promise<{ cloudRom?: CloudRomRecord; error?: string }> {
  if (!inMemoryToken) {
    return { error: 'Sign in required to sync ROMs to Cloud Vault.' };
  }
  try {
    const res = await fetch(`/api/me/roms/${encodeURIComponent(params.romHash)}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${inMemoryToken}`,
        'Content-Type': 'application/octet-stream',
        'x-rom-filename': encodeURIComponent(params.filename),
        'x-rom-title': encodeURIComponent(params.title),
        'x-rom-system': encodeURIComponent(params.systemId),
        'x-rom-region': encodeURIComponent(params.regionHint),
        'x-rom-device': encodeURIComponent(params.deviceLabel),
      },
      body: params.buffer,
    });
    const parsed = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        error: typeof parsed.error === 'string' ? parsed.error : 'Could not upload cartridge to Cloud Vault.',
      };
    }
    return { cloudRom: parsed.cloudRom as CloudRomRecord };
  } catch {
    return { error: 'Unable to reach alawiEMU Cloud Vault. Cartridge stays saved locally.' };
  }
}

export async function downloadCloudRomBinary(
  romHash: string
): Promise<{ buffer?: ArrayBuffer; error?: string }> {
  if (!inMemoryToken) {
    return { error: 'Sign in required to download cartridges from Cloud Vault.' };
  }
  try {
    const res = await fetch(`/api/me/roms/${encodeURIComponent(romHash)}/binary`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${inMemoryToken}`,
      },
    });
    if (!res.ok) {
      const parsed = await res.json().catch(() => ({}));
      return {
        error: typeof parsed.error === 'string' ? parsed.error : 'Could not download cartridge from Cloud Vault.',
      };
    }
    const buffer = await res.arrayBuffer();
    return { buffer };
  } catch {
    return { error: 'Network error while downloading cartridge from Cloud Vault.' };
  }
}

export async function deleteCloudRomBinary(romHash: string, deleteSaves = false): Promise<boolean> {
  const qs = deleteSaves ? '?deleteSaves=1' : '';
  const res = await apiRequest(`/api/me/roms/${encodeURIComponent(romHash)}${qs}`, {
    method: 'DELETE',
  });
  return res.status >= 200 && res.status < 300;
}

export async function exportMyAccountData(): Promise<{ data?: Record<string, unknown>; error?: string }> {
  const res = await apiRequest<Record<string, unknown>>('/api/me/export-data');
  return { data: res.data, error: res.error };
}

export async function requestDeleteMyData(params: {
  confirmText: string;
  deleteAccount: boolean;
}): Promise<{ ok?: boolean; accountDeleted?: boolean; error?: string }> {
  const res = await apiRequest<{ ok: boolean; accountDeleted: boolean }>('/api/me/delete-data', {
    method: 'POST',
    body: params,
  });
  return { ok: res.data?.ok, accountDeleted: res.data?.accountDeleted, error: res.error };
}

export async function postGameSession(params: {
  romHash: string;
  romTitle: string;
  systemId: SystemId;
  durationSeconds: number;
  deviceLabel: string;
  localHour?: number;
  isStart?: boolean;
  isEnd?: boolean;
}): Promise<{ newlyUnlocked: UserAchievementRecord[]; user: PlatformUser | null }> {
  const res = await apiRequest<{ newlyUnlocked: UserAchievementRecord[]; user: PlatformUser | null }>(
    '/api/me/sessions',
    { method: 'POST', body: params }
  );
  return res.data ?? { newlyUnlocked: [], user: null };
}

export async function mutateCollection(
  action:
    | { type: 'create'; name: string; description?: string; isPublic?: boolean }
    | { type: 'toggleGame'; collectionId: string; romHash: string }
    | { type: 'delete'; collectionId: string }
): Promise<{ collections?: UserCollection[]; newlyUnlocked?: UserAchievementRecord[]; error?: string }> {
  const res = await apiRequest<{
    collections: UserCollection[];
    newlyUnlocked: UserAchievementRecord[];
  }>('/api/me/collections', { method: 'POST', body: action });
  return {
    collections: res.data?.collections,
    newlyUnlocked: res.data?.newlyUnlocked,
    error: res.error,
  };
}

export async function fetchPlatformCloudSaves(romHash?: string): Promise<SaveSlotRecord[]> {
  if (!inMemoryToken) return [];
  const params = new URLSearchParams();
  if (romHash) {
    params.set('romHash', romHash);
    params.set('includePayload', '1');
  }
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiRequest<{ saves: SaveSlotRecord[] }>(`/api/me/saves${qs}`);
  return Array.isArray(res.data?.saves) ? res.data.saves : [];
}

export async function fetchPlatformSavePayload(slotId: string): Promise<string | null> {
  if (!inMemoryToken || !slotId) return null;
  const res = await apiRequest<{ payloadBase64: string }>(
    `/api/me/saves/${encodeURIComponent(slotId)}/payload`
  );
  return typeof res.data?.payloadBase64 === 'string' && res.data.payloadBase64.length > 0
    ? res.data.payloadBase64
    : null;
}

export async function pushPlatformCloudSave(
  save: SaveSlotRecord
): Promise<{
  saved?: SaveSlotRecord;
  backups?: SaveSlotBackupRecord[];
  newlyUnlocked?: UserAchievementRecord[];
  cloudMirrored?: boolean;
  error?: string;
}> {
  const res = await apiRequest<{
    saved: SaveSlotRecord;
    backups: SaveSlotBackupRecord[];
    newlyUnlocked: UserAchievementRecord[];
    cloudMirrored?: boolean;
  }>('/api/me/saves', { method: 'POST', body: save });
  return {
    saved: res.data?.saved,
    backups: res.data?.backups,
    newlyUnlocked: res.data?.newlyUnlocked,
    cloudMirrored: res.data?.cloudMirrored,
    error: res.error,
  };
}

export async function deletePlatformCloudSave(slotId: string): Promise<void> {
  await apiRequest(`/api/me/saves/${encodeURIComponent(slotId)}`, { method: 'DELETE' });
}

export async function restorePlatformSaveBackup(
  backupId: string
): Promise<{ restored?: SaveSlotRecord; error?: string }> {
  const res = await apiRequest<{ restored: SaveSlotRecord }>(
    `/api/me/saves/restore/${encodeURIComponent(backupId)}`,
    { method: 'POST' }
  );
  return { restored: res.data?.restored, error: res.error };
}

export async function fetchExploreData(query = ''): Promise<ExplorePayload | null> {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
  const res = await apiRequest<ExplorePayload>(`/api/community/explore${qs}`);
  return res.data ?? null;
}

export async function fetchCommunityFeed(
  scope: 'following' | 'global'
): Promise<SocialActivityItem[]> {
  const res = await apiRequest<{ items: SocialActivityItem[] }>(
    `/api/community/feed?scope=${scope}`
  );
  return res.data?.items ?? [];
}

export async function fetchPublicProfile(username: string): Promise<PublicProfileSummary | null> {
  const res = await apiRequest<{ profile: PublicProfileSummary }>(
    `/api/community/profiles/${encodeURIComponent(username)}`
  );
  return res.data?.profile ?? null;
}

export async function toggleFollowPlayer(
  username: string
): Promise<{
  following?: boolean;
  followersCount?: number;
  newlyUnlocked?: UserAchievementRecord[];
  error?: string;
}> {
  const res = await apiRequest<{
    following: boolean;
    followersCount: number;
    newlyUnlocked: UserAchievementRecord[];
  }>(`/api/community/follow/${encodeURIComponent(username)}`, { method: 'POST' });
  return {
    following: res.data?.following,
    followersCount: res.data?.followersCount,
    newlyUnlocked: res.data?.newlyUnlocked,
    error: res.error,
  };
}

export async function toggleLikeActivity(
  activityId: string
): Promise<{ liked?: boolean; likesCount?: number; newlyUnlocked?: UserAchievementRecord[] }> {
  const res = await apiRequest<{
    liked: boolean;
    likesCount: number;
    newlyUnlocked: UserAchievementRecord[];
  }>(`/api/community/activity/${encodeURIComponent(activityId)}/like`, { method: 'POST' });
  return res.data ?? {};
}

export async function postActivityComment(
  activityId: string,
  body: string
): Promise<{ comment?: ActivityComment; newlyUnlocked?: UserAchievementRecord[]; error?: string }> {
  const res = await apiRequest<{
    comment: ActivityComment;
    newlyUnlocked: UserAchievementRecord[];
  }>(`/api/community/activity/${encodeURIComponent(activityId)}/comment`, {
    method: 'POST',
    body: { body },
  });
  return {
    comment: res.data?.comment,
    newlyUnlocked: res.data?.newlyUnlocked,
    error: res.error,
  };
}

export async function indexCloudRomServer(params: {
  romHash: string;
  title: string;
  filename: string;
  systemId: SystemId;
  fileSizeBytes: number;
  regionHint: string;
  deviceLabel: string;
  storagePath?: string;
}): Promise<{ cloudRom?: CloudRomRecord; error?: string }> {
  if (!inMemoryToken) return { error: 'Not signed in.' };
  const res = await apiRequest<{ cloudRom: CloudRomRecord }>('/api/me/roms/index', {
    method: 'POST',
    body: params,
  });
  return { cloudRom: res.data?.cloudRom, error: res.error };
}

export async function syncAchievementsToServer(
  achievements: UserAchievementRecord[],
  milestones: UserMilestoneRecord[] = []
): Promise<void> {
  if (!inMemoryToken || (achievements.length === 0 && milestones.length === 0)) return;
  await apiRequest('/api/me/achievements/sync', {
    method: 'POST',
    body: { achievements, milestones },
  });
}
