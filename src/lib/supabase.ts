import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { SaveSlotRecord } from './emulatorLogic';
import {
  DEFAULT_COMPANION_CONFIG,
  type CloudRomRecord,
  type CommunityCheatCode,
  type CompanionConfig,
  type GameMetadataRecord,
  type PartyRoomRecord,
  type PlatformUser,
  type SocialActivityItem,
  type SoulLinkEncounter,
  type SoulLinkSession,
  type UserAchievementRecord,
  type UserMilestoneRecord,
} from './platformTypes';
import { sanitizeCoverUrl, sanitizePlainText } from './romSanitizer';
import type { CheatFormat, SystemId } from './systems';
import {
  ROM_CHUNK_CONCURRENCY,
  ROM_CHUNK_SIZE_BYTES,
  USER_CLOUD_ROM_QUOTA_BYTES,
  assembleChunks,
  checkUserQuota,
  formatChunkPath,
  runWithConcurrency,
  splitBufferIntoChunks,
  type CloudRomTransferProgress,
} from './cloudRomChunker';

export interface CloudCheatRecord {
  id: string;
  romHash: string;
  systemId: SystemId;
  name: string;
  codeFormat: CheatFormat;
  codeValue: string;
  enabled: boolean;
  createdAt: string;
  syncStatus: 'local' | 'synced';
}

let runtimeEndpoint = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
let runtimePublicKey = (
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  ''
).trim();

export let isSupabaseConfigured = Boolean(
  runtimeEndpoint.startsWith('https://') && runtimePublicKey.length > 16
);

let clientInstance: SupabaseClient | null = null;
let runtimeConfigPromise: Promise<boolean> | null = null;

export async function ensureCloudConfigured(): Promise<boolean> {
  if (isSupabaseConfigured) return true;
  if (typeof window === 'undefined') return false;
  if (!runtimeConfigPromise) {
    runtimeConfigPromise = fetch('/api/runtime-config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((cfg: { configured?: boolean; endpoint?: string; publicKey?: string } | null) => {
        if (cfg?.configured && cfg.endpoint?.startsWith('https://') && (cfg.publicKey?.length || 0) > 16) {
          runtimeEndpoint = cfg.endpoint.trim().replace(/\/$/, '');
          runtimePublicKey = cfg.publicKey!.trim();
          isSupabaseConfigured = true;
          return true;
        }
        return false;
      })
      .catch(() => false);
  }
  return runtimeConfigPromise;
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!clientInstance) {
    clientInstance = createClient(runtimeEndpoint, runtimePublicKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return clientInstance;
}

export async function getSupabaseClientAsync(): Promise<SupabaseClient | null> {
  await ensureCloudConfigured();
  return getSupabaseClient();
}

export async function getCurrentSupabaseUser(): Promise<User | null> {
  const client = await getSupabaseClientAsync();
  if (!client) return null;
  const { data: sessionData } = await client.auth.getSession();
  if (sessionData.session?.user) return sessionData.session.user;
  const { data } = await client.auth.getUser();
  return data.user ?? null;
}

export async function getCurrentCloudAccessToken(): Promise<string | null> {
  const client = await getSupabaseClientAsync();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function setSupabaseSession(
  accessToken: string,
  refreshToken: string
): Promise<{ user: User | null; error: string | null }> {
  const client = await getSupabaseClientAsync();
  if (!client) {
    return { user: null, error: 'Cloud storage client is not configured.' };
  }
  const { data, error } = await client.auth.setSession({
    access_token: accessToken,
    refresh_token: refreshToken,
  });
  if (error) {
    return { user: null, error: error.message };
  }
  return { user: data.user ?? data.session?.user ?? null, error: null };
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let chunk = '';
    for (let j = 0; j < slice.length; j++) {
      chunk += String.fromCharCode(slice[j]);
    }
    parts.push(chunk);
  }
  return btoa(parts.join(''));
}

export function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function makeCleanHandle(raw: string | undefined, fallback: string, userId: string): string {
  const base = (raw || fallback || 'player')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 20);
  if (base.length >= 3) return base;
  return `player_${userId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6) || '001'}`;
}

export function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function ensureSupabaseProfile(
  user: User,
  displayName?: string,
  username?: string
): Promise<void> {
  const client = await getSupabaseClientAsync();
  if (!client) return;

  const meta = (user.user_metadata ?? {}) as { display_name?: string; username?: string };
  const cleanName =
    (displayName || meta.display_name || user.email?.split('@')[0] || 'Player')
      .trim()
      .slice(0, 60) || 'Player';
  const cleanUser = makeCleanHandle(username || meta.username, cleanName, user.id);

  const { data: existing } = await client
    .from('profiles')
    .select('id, username, display_name')
    .eq('id', user.id)
    .maybeSingle();

  if (existing?.id) return;

  const { error } = await client.from('profiles').upsert(
    {
      id: user.id,
      username: cleanUser,
      display_name: cleanName,
      favorite_consoles: [],
      favorite_games: [],
      companion_config: DEFAULT_COMPANION_CONFIG,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );

  if (error) {
    // Retry with unique suffix if username collided
    const uniqueUser = `${cleanUser.slice(0, 17)}_${user.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6)}`;
    await client
      .from('profiles')
      .upsert(
        {
          id: user.id,
          username: uniqueUser,
          display_name: cleanName,
          favorite_consoles: [],
          favorite_games: [],
          companion_config: DEFAULT_COMPANION_CONFIG,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
      .then(() => {});
  }
}

export async function resolveCloudLoginEmail(identifier: string): Promise<string | null> {
  const clean = identifier.trim();
  if (!clean) return null;
  if (clean.includes('@')) return clean.toLowerCase();

  const client = await getSupabaseClientAsync();
  if (!client) return null;

  const { data, error } = await client.rpc('resolve_login_email', {
    p_identifier: clean.replace(/^@/, ''),
  });
  if (error || typeof data !== 'string' || !data.includes('@')) return null;
  return data.trim().toLowerCase();
}

export async function signInSupabaseWithIdentifier(
  identifier: string,
  password: string
): Promise<{ user: User | null; accessToken: string | null; error: string | null }> {
  const email = await resolveCloudLoginEmail(identifier);
  if (!email) {
    return { user: null, accessToken: null, error: 'Account not found.' };
  }
  return signInSupabase(email, password);
}

export async function signInSupabase(
  email: string,
  password: string
): Promise<{ user: User | null; accessToken: string | null; error: string | null }> {
  const client = await getSupabaseClientAsync();
  if (!client) {
    return { user: null, accessToken: null, error: null };
  }
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) return { user: null, accessToken: null, error: error.message };
  if (data.user && data.session) {
    await ensureSupabaseProfile(data.user).catch(() => {});
  }
  return {
    user: data.user,
    accessToken: data.session?.access_token ?? null,
    error: null,
  };
}

export async function signUpSupabase(
  email: string,
  password: string,
  displayName?: string,
  username?: string
): Promise<{ user: User | null; accessToken: string | null; error: string | null }> {
  const client = await getSupabaseClientAsync();
  if (!client) {
    return { user: null, accessToken: null, error: null };
  }
  const cleanName = (displayName || '').trim().slice(0, 60) || 'Player';
  const cleanUser = username?.trim() ? username.trim().toLowerCase().slice(0, 24) : undefined;
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: {
      data: {
        display_name: cleanName,
        ...(cleanUser ? { username: cleanUser } : {}),
      },
    },
  });
  if (error) return { user: null, accessToken: null, error: error.message };

  if (data.user && data.session) {
    await ensureSupabaseProfile(data.user, cleanName, cleanUser).catch(() => {});
  }

  return {
    user: data.user,
    accessToken: data.session?.access_token ?? null,
    error: null,
  };
}

export function onSupabaseAuthStateChange(callback: (user: User | null) => void): () => void {
  let active = true;
  let unsubscribe: (() => void) | null = null;

  const attach = (client: SupabaseClient) => {
    if (!active) return;
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      callback(session?.user ?? null);
    });
    unsubscribe = () => data.subscription.unsubscribe();
  };

  const immediate = getSupabaseClient();
  if (immediate) {
    attach(immediate);
  } else {
    void getSupabaseClientAsync().then((hydrated) => {
      if (hydrated) attach(hydrated);
    });
  }

  return () => {
    active = false;
    unsubscribe?.();
  };
}

export async function signOutSupabase(): Promise<void> {
  const client = await getSupabaseClientAsync();
  if (!client) return;
  await client.auth.signOut().catch(() => {});
}

const INLINE_SAVE_LIMIT_BYTES = 1_500_000; // 1.5 MB inline DB threshold; larger states use private rom-saves bucket
const MAX_INLINE_FALLBACK_BYTES = 4_000_000;
const OPTIONAL_SAVE_COLUMNS = ['slot_label', 'storage_path', 'thumbnail_data_url'] as const;

function sanitizeSaveSyncError(message: string | undefined, fallback: string): string {
  if (!message) return fallback;
  const lower = message.toLowerCase();
  if (lower.includes('jwt') || lower.includes('expired') || lower.includes('auth') || lower.includes('permission')) {
    return 'Cloud session expired. Sign in again to sync saves.';
  }
  if (lower.includes('payload') || lower.includes('too large') || lower.includes('413')) {
    return 'Save state exceeds storage limit.';
  }
  if (lower.includes('bucket') || lower.includes('storage')) {
    return 'Could not upload save data to Cloud Vault storage.';
  }
  if (lower.includes('network') || lower.includes('fetch')) {
    return 'Network error reaching Cloud Vault.';
  }
  return fallback;
}

export async function pushSaveToSupabase(
  user: User,
  save: SaveSlotRecord
): Promise<{ ok: boolean; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Remote cloud sync unavailable.' };

  const safeHash = save.romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  let storagePath: string | null = null;
  let inlinePayload: string | null = save.payloadBase64;

  // Store large save states (N64, NDS, PS1, PSP) directly in the private rom-saves bucket
  if (save.byteSize > INLINE_SAVE_LIMIT_BYTES && save.payloadBase64) {
    const bytes = base64ToUint8Array(save.payloadBase64);
    const candidatePath = `${user.id}/${safeHash}/${save.saveType}_slot${save.slotNumber}.bin`;
    const { error: uploadErr } = await client.storage
      .from('rom-saves')
      .upload(candidatePath, bytes, {
        contentType: 'application/octet-stream',
        upsert: true,
      });
    if (!uploadErr) {
      storagePath = candidatePath;
      inlinePayload = null;
    } else if (save.byteSize > MAX_INLINE_FALLBACK_BYTES) {
      return {
        ok: false,
        error: 'Large save upload failed. Check storage bucket permissions.',
      };
    }
  }

  const defaultSlotLabel =
    save.saveType === 'sram'
      ? 'In-Game Save'
      : save.saveType === 'autosave'
        ? 'Auto-Save'
        : `Slot 0${save.slotNumber}`;
  const cleanSlotLabel = (save.slotLabel || '').trim().slice(0, 80) || defaultSlotLabel;

  const rowPayload: Record<string, unknown> = {
    user_id: user.id,
    rom_hash: save.romHash,
    rom_title: save.romTitle.slice(0, 160),
    system_id: save.systemId,
    slot_number: save.slotNumber,
    slot_label: cleanSlotLabel,
    save_type: save.saveType,
    payload_base64: inlinePayload,
    storage_path: storagePath,
    byte_size: save.byteSize,
    checksum: save.checksum,
    device_label: save.deviceLabel.slice(0, 60),
    thumbnail_data_url: save.thumbnailDataUrl ?? null,
    updated_at: save.updatedAt,
  };

  let attemptPayload: Record<string, unknown> = { ...rowPayload };
  let error: { message?: string } | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await client
      .from('save_slots')
      .upsert(attemptPayload, { onConflict: 'user_id,rom_hash,slot_number,save_type' });
    error = res.error;
    if (!error) break;

    const msg = (error.message || '').toLowerCase();
    const missingCols = OPTIONAL_SAVE_COLUMNS.filter((col) => msg.includes(col) && col in attemptPayload);
    if (missingCols.length > 0) {
      const nextPayload = { ...attemptPayload };
      for (const col of missingCols) delete nextPayload[col];
      attemptPayload = nextPayload;
      continue;
    }

    // Fallback when unique constraint does not match PostgREST onConflict columns
    if (msg.includes('on conflict') || msg.includes('constraint')) {
      const existing = await client
        .from('save_slots')
        .select('id')
        .eq('user_id', user.id)
        .eq('rom_hash', save.romHash)
        .eq('slot_number', save.slotNumber)
        .eq('save_type', save.saveType)
        .maybeSingle();
      if (existing.data?.id) {
        const upd = await client.from('save_slots').update(attemptPayload).eq('id', existing.data.id);
        error = upd.error;
      } else {
        const ins = await client.from('save_slots').insert(attemptPayload);
        error = ins.error;
      }
      if (!error) break;
    }
    break;
  }

  if (error) {
    return {
      ok: false,
      error: sanitizeSaveSyncError(error.message, 'Could not sync save to cloud vault.'),
    };
  }
  return { ok: true };
}

export async function downloadSavePayloadFromBucket(storagePath: string): Promise<string | null> {
  const client = await getSupabaseClientAsync();
  if (!client || !storagePath) return null;
  const { data, error } = await client.storage.from('rom-saves').download(storagePath);
  if (error || !data) return null;
  const buf = await data.arrayBuffer();
  return uint8ArrayToBase64(new Uint8Array(buf));
}

export async function hydrateSaveSlotPayload(
  user: User,
  save: Pick<SaveSlotRecord, 'romHash' | 'slotNumber' | 'saveType'>
): Promise<string | null> {
  const client = await getSupabaseClientAsync();
  if (!client) return null;

  let selectCols = ['payload_base64', 'storage_path'];
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await client
      .from('save_slots')
      .select(selectCols.join(', '))
      .eq('user_id', user.id)
      .eq('rom_hash', save.romHash)
      .eq('slot_number', save.slotNumber)
      .eq('save_type', save.saveType)
      .maybeSingle();

    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (msg.includes('storage_path') && selectCols.includes('storage_path')) {
        selectCols = selectCols.filter((c) => c !== 'storage_path');
        continue;
      }
      return null;
    }

    const row = data as { payload_base64?: unknown; storage_path?: unknown } | null;
    if (!row) return null;
    if (typeof row.payload_base64 === 'string' && row.payload_base64.length > 0) {
      return row.payload_base64;
    }
    if (typeof row.storage_path === 'string' && row.storage_path.length > 0) {
      return await downloadSavePayloadFromBucket(row.storage_path).catch(() => null);
    }
    return null;
  }
  return null;
}

// In-memory TTL cache for signed storage URLs to avoid redundant sign calls on re-renders
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

export async function getSignedStorageUrlCached(
  bucket: 'rom-binaries' | 'rom-saves',
  path: string,
  ttlSeconds = 300
): Promise<string | null> {
  const key = `${bucket}:${path}`;
  const cached = signedUrlCache.get(key);
  if (cached && cached.expiresAt > Date.now() + 15_000) {
    return cached.url;
  }
  const client = await getSupabaseClientAsync();
  if (!client) return null;
  const { data, error } = await client.storage.from(bucket).createSignedUrl(path, ttlSeconds);
  if (error || !data?.signedUrl) return null;
  signedUrlCache.set(key, {
    url: data.signedUrl,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
  return data.signedUrl;
}

export async function fetchCloudSaves(
  user: User,
  romHash?: string,
  hydrateBucketPayloads = false
): Promise<SaveSlotRecord[]> {
  const client = await getSupabaseClientAsync();
  if (!client) return [];

  const shouldHydrate = hydrateBucketPayloads || Boolean(romHash);
  const baseCols = [
    'rom_hash',
    'rom_title',
    'system_id',
    'slot_number',
    'slot_label',
    'save_type',
    ...(shouldHydrate ? ['payload_base64'] : []),
    'storage_path',
    'byte_size',
    'checksum',
    'device_label',
    'thumbnail_data_url',
    'updated_at',
  ];

  let selectCols = [...baseCols];
  let rawData: unknown[] | null = null;
  let error: { message?: string } | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    let query = client
      .from('save_slots')
      .select(selectCols.join(', '))
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false });

    if (romHash) {
      query = query.eq('rom_hash', romHash);
    }

    const res = await query;
    rawData = res.data as unknown[] | null;
    error = res.error;
    if (!error) break;

    const msg = (error.message || '').toLowerCase();
    const missingCols = OPTIONAL_SAVE_COLUMNS.filter((col) => msg.includes(col) && selectCols.includes(col));
    if (missingCols.length === 0) break;
    selectCols = selectCols.filter(
      (c) => !missingCols.includes(c as (typeof OPTIONAL_SAVE_COLUMNS)[number])
    );
  }

  if (error || !rawData) return [];

  const rows = rawData as Array<Record<string, unknown>>;
  const records: SaveSlotRecord[] = await Promise.all(
    rows.map(async (row) => {
      let payloadBase64 = typeof row.payload_base64 === 'string' ? row.payload_base64 : '';
      const storagePath = typeof row.storage_path === 'string' ? row.storage_path : '';
      if (!payloadBase64 && storagePath && shouldHydrate) {
        const fetched = await downloadSavePayloadFromBucket(storagePath).catch(() => null);
        if (fetched) payloadBase64 = fetched;
      }
      return {
        id: `${row.rom_hash}:${row.save_type}:${row.slot_number}`,
        romHash: String(row.rom_hash),
        romTitle: String(row.rom_title || 'Untitled'),
        systemId: String(row.system_id) as SystemId,
        slotNumber: Number(row.slot_number) || 0,
        slotLabel: typeof row.slot_label === 'string' && row.slot_label ? row.slot_label : undefined,
        saveType: row.save_type as 'sram' | 'state' | 'autosave',
        payloadBase64,
        byteSize: Number(row.byte_size) || 0,
        checksum: String(row.checksum || ''),
        deviceLabel: String(row.device_label || 'Cloud Device'),
        thumbnailDataUrl:
          typeof row.thumbnail_data_url === 'string' ? row.thumbnail_data_url : undefined,
        updatedAt: String(row.updated_at || new Date().toISOString()),
        syncStatus: 'synced' as const,
      };
    })
  );

  return records;
}

export async function deleteCloudSave(user: User, save: SaveSlotRecord): Promise<boolean> {
  const client = await getSupabaseClientAsync();
  if (!client) return false;
  const safeHash = save.romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (safeHash.length >= 16) {
    await client.storage
      .from('rom-saves')
      .remove([`${user.id}/${safeHash}/${save.saveType}_slot${save.slotNumber}.bin`])
      .catch(() => {});
  }
  const { error } = await client
    .from('save_slots')
    .delete()
    .eq('user_id', user.id)
    .eq('rom_hash', save.romHash)
    .eq('slot_number', save.slotNumber)
    .eq('save_type', save.saveType);
  return !error;
}

export async function pushCheatToSupabase(
  user: User,
  cheat: CloudCheatRecord
): Promise<{ ok: boolean; id?: string; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Cloud sync unavailable.' };

  const row = {
    ...(isValidUuid(cheat.id) ? { id: cheat.id } : {}),
    user_id: user.id,
    rom_hash: cheat.romHash,
    system_id: cheat.systemId,
    name: sanitizePlainText(cheat.name, 100),
    code_format: cheat.codeFormat,
    code_value: sanitizePlainText(cheat.codeValue, 2048),
    enabled: cheat.enabled,
    created_at: cheat.createdAt,
  };

  const op = isValidUuid(cheat.id)
    ? client.from('cheats').upsert(row, { onConflict: 'id' }).select('id').single()
    : client.from('cheats').insert(row).select('id').single();

  const { data, error } = await op;

  if (error || !data) return { ok: false, error: 'Could not sync cheat entry.' };
  return { ok: true, id: String(data.id) };
}

export async function deleteCheatFromSupabase(user: User, cheatId: string): Promise<boolean> {
  if (!isValidUuid(cheatId)) return false;
  const client = await getSupabaseClientAsync();
  if (!client) return false;
  const { error } = await client.from('cheats').delete().eq('user_id', user.id).eq('id', cheatId);
  return !error;
}

export async function fetchCloudCheats(user: User, romHash?: string): Promise<CloudCheatRecord[]> {
  const client = await getSupabaseClientAsync();
  if (!client) return [];

  let query = client
    .from('cheats')
    .select('id, rom_hash, system_id, name, code_format, code_value, enabled, created_at')
    .eq('user_id', user.id);
  if (romHash) query = query.eq('rom_hash', romHash);

  const { data, error } = await query;
  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    romHash: row.rom_hash,
    systemId: row.system_id as SystemId,
    name: row.name,
    codeFormat: row.code_format as CheatFormat,
    codeValue: row.code_value,
    enabled: Boolean(row.enabled),
    createdAt: row.created_at,
    syncStatus: 'synced',
  }));
}

export async function uploadRomToRemoteBucket(
  user: User,
  params: {
    romHash: string;
    title: string;
    filename: string;
    systemId: SystemId;
    regionHint: string;
    deviceLabel: string;
    buffer: ArrayBuffer;
    onProgress?: (progress: CloudRomTransferProgress) => void;
  }
): Promise<{ ok: boolean; cloudRom?: CloudRomRecord; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Cloud Vault service is not configured.' };
  const safeHash = params.romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (safeHash.length < 16) return { ok: false, error: 'Invalid cartridge fingerprint.' };

  // Enforce per-user Cloud ROM storage quota (250 MB)
  const { data: existingRows } = await client
    .from('cloud_rom_vault')
    .select('rom_hash, file_size_bytes')
    .eq('user_id', user.id);
  const existingSizes = ((existingRows || []) as Array<{ rom_hash?: string; file_size_bytes?: number }>)
    .filter((r) => String(r.rom_hash || '').toLowerCase() !== safeHash)
    .map((r) => Number(r.file_size_bytes) || 0);
  const quota = checkUserQuota(existingSizes, params.buffer.byteLength, USER_CLOUD_ROM_QUOTA_BYTES);
  if (!quota.allowed) {
    const remMb = (quota.remainingBytes / (1024 * 1024)).toFixed(1);
    let quotaErr = `Cloud storage limit reached (${remMb} MB free of 250 MB). Delete an old game to free space.`;
    if (quota.reason === 'file_too_large') {
      quotaErr = 'This ROM exceeds the 700 MB maximum cloud size for a single file.';
    } else if (quota.reason === 'big_rom_limit') {
      quotaErr = 'You already have one large ROM (over 200 MB) in Cloud Vault. Delete it before uploading another large game.';
    } else if (quota.reason === 'over_quota_locked') {
      quotaErr = 'Your Cloud Vault is currently over 250 MB because of a large ROM. Delete that large ROM to free space before adding more games.';
    }
    return {
      ok: false,
      error: quotaErr,
    };
  }

  let storagePath = `${user.id}/${safeHash}.bin`;

  if (params.buffer.byteLength > ROM_CHUNK_SIZE_BYTES) {
    const chunks = splitBufferIntoChunks(params.buffer, ROM_CHUNK_SIZE_BYTES);
    let completed = 0;
    params.onProgress?.({ phase: 'uploading', completedChunks: 0, totalChunks: chunks.length, percent: 0 });

    const uploadResults = await runWithConcurrency(chunks, ROM_CHUNK_CONCURRENCY, async (chunk, idx) => {
      const partPath = formatChunkPath(user.id, safeHash, idx);
      const copy = new Uint8Array(chunk.byteLength);
      copy.set(chunk);
      const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
      const { error: chunkErr } = await client.storage.from('rom-binaries').upload(partPath, blob, {
        contentType: 'application/octet-stream',
        upsert: true,
      });
      completed += 1;
      params.onProgress?.({
        phase: 'uploading',
        completedChunks: completed,
        totalChunks: chunks.length,
        percent: Math.round((completed / chunks.length) * 100),
      });
      return chunkErr;
    });

    const failedErr = uploadResults.find(Boolean);
    if (failedErr) {
      return { ok: false, error: 'Failed while uploading ROM chunks to Cloud Vault.' };
    }

    const manifestPath = `${user.id}/chunks/${safeHash}/manifest.json`;
    const manifestBlob = new Blob(
      [JSON.stringify({ chunkCount: chunks.length, totalBytes: params.buffer.byteLength })],
      { type: 'application/json' }
    );
    await client.storage
      .from('rom-binaries')
      .upload(manifestPath, manifestBlob, { contentType: 'application/json', upsert: true })
      .catch(() => {});
    storagePath = manifestPath;
  } else {
    params.onProgress?.({ phase: 'uploading', completedChunks: 0, totalChunks: 1, percent: 0 });
    const fileBlob = new Blob([params.buffer], { type: 'application/octet-stream' });
    const { error: uploadErr } = await client.storage
      .from('rom-binaries')
      .upload(storagePath, fileBlob, {
        contentType: 'application/octet-stream',
        upsert: true,
      });
    if (uploadErr) {
      const rawMsg = (uploadErr.message || '').toLowerCase();
      if (rawMsg.includes('size') || rawMsg.includes('large') || rawMsg.includes('413')) {
        return { ok: false, error: 'Cartridge exceeds your Cloud Vault single-file size limit.' };
      }
      if (rawMsg.includes('bucket') || rawMsg.includes('not found')) {
        return { ok: false, error: 'Cloud ROM storage bucket is not set up yet.' };
      }
      if (rawMsg.includes('policy') || rawMsg.includes('security') || rawMsg.includes('unauthorized')) {
        return { ok: false, error: 'Cloud Vault permission denied. Sign out and sign back in.' };
      }
      return { ok: false, error: 'Could not upload cartridge binary to Cloud Vault.' };
    }
    params.onProgress?.({ phase: 'uploading', completedChunks: 1, totalChunks: 1, percent: 100 });
  }

  const now = new Date().toISOString();
  const title = sanitizePlainText(params.title, 160) || 'Untitled Cartridge';
  const filename = sanitizePlainText(params.filename, 200);
  const regionHint = sanitizePlainText(params.regionHint, 40) || 'Unknown Region';
  const deviceLabel = sanitizePlainText(params.deviceLabel, 60) || 'Web Browser';

  const vaultRow = {
    user_id: user.id,
    rom_hash: safeHash,
    title,
    filename,
    system_id: params.systemId,
    file_size_bytes: params.buffer.byteLength,
    region_hint: regionHint,
    storage_path: storagePath,
    device_label: deviceLabel,
    uploaded_at: now,
  };

  let indexed = false;
  const { data: upserted, error: dbErr } = await client
    .from('cloud_rom_vault')
    .upsert(vaultRow, { onConflict: 'user_id,rom_hash' })
    .select('rom_hash, title, filename, system_id, file_size_bytes, region_hint, uploaded_at, device_label')
    .maybeSingle();

  if (!dbErr && upserted) {
    indexed = true;
  } else {
    const existingVault = await client
      .from('cloud_rom_vault')
      .select('id')
      .eq('user_id', user.id)
      .eq('rom_hash', safeHash)
      .maybeSingle();
    if (existingVault.data?.id) {
      const upd = await client
        .from('cloud_rom_vault')
        .update(vaultRow)
        .eq('id', existingVault.data.id)
        .select('rom_hash')
        .maybeSingle();
      indexed = !upd.error && Boolean(upd.data);
    } else {
      const ins = await client
        .from('cloud_rom_vault')
        .insert(vaultRow)
        .select('rom_hash')
        .maybeSingle();
      indexed = !ins.error && Boolean(ins.data);
    }
  }

  if (!indexed) {
    return { ok: false, error: 'Could not index cartridge in Cloud Vault database.' };
  }

  // Ensure a matching row exists in rom_library so metadata edits/playtime always persist cleanly
  const existingLib = await client
    .from('rom_library')
    .select('id, custom_title, custom_artwork_url')
    .eq('user_id', user.id)
    .eq('rom_hash', safeHash)
    .maybeSingle();

  if (!existingLib.data) {
    await client
      .from('rom_library')
      .insert({
        user_id: user.id,
        rom_hash: safeHash,
        title,
        system_id: params.systemId,
        file_size_bytes: params.buffer.byteLength,
        play_time_seconds: 0,
        last_played_at: now,
        created_at: now,
        completion_status: 'playing',
        is_favorite: false,
        personal_review: '',
        personal_notes: '',
        shared_publicly: false,
      })
      .then(() => {}, () => {});
  }

  return {
    ok: true,
    cloudRom: {
      id: `rom-${safeHash.slice(0, 12)}`,
      romHash: safeHash,
      title,
      customTitle:
        typeof existingLib.data?.custom_title === 'string' && existingLib.data.custom_title
          ? existingLib.data.custom_title
          : undefined,
      coverUrl:
        typeof existingLib.data?.custom_artwork_url === 'string' && existingLib.data.custom_artwork_url
          ? sanitizeCoverUrl(existingLib.data.custom_artwork_url)
          : undefined,
      filename,
      systemId: params.systemId,
      fileSizeBytes: params.buffer.byteLength,
      regionHint,
      uploadedAt: now,
      updatedAt: now,
      deviceLabel,
    },
  };
}

export async function upsertCloudRomMetadata(
  user: User,
  patch: Partial<GameMetadataRecord> & { romHash: string; systemId: SystemId; title: string }
): Promise<{ ok: boolean; updatedAt?: string; coverUrl?: string; customTitle?: string; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Cloud persistence is not configured on this server.' };

  const safeHash = patch.romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (safeHash.length < 16) return { ok: false, error: 'Invalid cartridge hash.' };

  const cleanTitle = sanitizePlainText(patch.title, 160) || 'Untitled Cartridge';
  const cleanCustomTitle = sanitizePlainText(patch.customTitle, 160);
  const cleanCoverUrl = sanitizeCoverUrl(patch.customArtworkUrl);
  const now = new Date().toISOString();

  const rowPayload: Record<string, unknown> = {
    user_id: user.id,
    rom_hash: safeHash,
    title: cleanTitle,
    system_id: patch.systemId,
    custom_title: cleanCustomTitle || null,
    custom_artwork_url: cleanCoverUrl || null,
    completion_status: patch.status || 'playing',
    is_favorite: Boolean(patch.favorite),
    personal_rating: typeof patch.rating === 'number' ? Math.max(1, Math.min(5, patch.rating)) : null,
    personal_review: sanitizePlainText(patch.review, 1000) || '',
    personal_notes: sanitizePlainText(patch.notes, 2000) || '',
    shared_publicly: Boolean(patch.sharedPublicly),
    play_time_seconds: Math.max(0, Number(patch.playTimeSeconds) || 0),
    last_played_at: patch.lastPlayedAt || now,
  };

  const existing = await client
    .from('rom_library')
    .select('id')
    .eq('user_id', user.id)
    .eq('rom_hash', safeHash)
    .maybeSingle();

  let savedRow: Record<string, unknown> | null = null;
  if (existing.data?.id) {
    const upd = await client
      .from('rom_library')
      .update(rowPayload)
      .eq('id', existing.data.id)
      .select('rom_hash, custom_title, custom_artwork_url')
      .maybeSingle();
    if (!upd.error && upd.data) savedRow = upd.data as Record<string, unknown>;
  } else {
    const ins = await client
      .from('rom_library')
      .insert({ ...rowPayload, file_size_bytes: 0, created_at: patch.addedAt || now })
      .select('rom_hash, custom_title, custom_artwork_url')
      .maybeSingle();
    if (!ins.error && ins.data) savedRow = ins.data as Record<string, unknown>;
  }

  if (!savedRow) {
    return {
      ok: false,
      error: 'Could not save game details to your cloud library.',
    };
  }

  return {
    ok: true,
    updatedAt: now,
    coverUrl: typeof savedRow.custom_artwork_url === 'string' ? savedRow.custom_artwork_url : '',
    customTitle: typeof savedRow.custom_title === 'string' ? savedRow.custom_title : '',
  };
}

export async function uploadCustomCoverAsset(
  user: User,
  romHash: string,
  file: File
): Promise<{ ok: boolean; dataUrl?: string; error?: string }> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    return { ok: false, error: 'Please choose a PNG, JPG, or WebP cover image.' };
  }
  if (file.size > 450_000) {
    return { ok: false, error: 'Cover image must be under 450 KB.' };
  }
  const reader = new FileReader();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.readAsDataURL(file);
  }).catch(() => '');

  const safeUrl = sanitizeCoverUrl(dataUrl);
  if (!safeUrl) return { ok: false, error: 'Unsupported cover image format.' };

  const client = await getSupabaseClientAsync();
  const safeHash = romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (client && safeHash.length >= 16) {
    const ext = file.type.includes('png') ? 'png' : file.type.includes('webp') ? 'webp' : 'jpg';
    await client.storage
      .from('rom-binaries')
      .upload(`${user.id}/covers/${safeHash}.${ext}`, file, {
        contentType: file.type,
        upsert: true,
      })
      .catch(() => {});
  }

  return { ok: true, dataUrl: safeUrl };
}

export async function fetchRemoteCloudRoms(user: User): Promise<CloudRomRecord[]> {
  const client = await getSupabaseClientAsync();
  if (!client) return [];

  const [vaultRes, libraryRes] = await Promise.all([
    client
      .from('cloud_rom_vault')
      .select('rom_hash, title, filename, system_id, file_size_bytes, region_hint, uploaded_at, device_label')
      .eq('user_id', user.id)
      .order('uploaded_at', { ascending: false }),
    client
      .from('rom_library')
      .select(
        'rom_hash, title, system_id, custom_title, completion_status, is_favorite, personal_rating, personal_review, personal_notes, custom_artwork_url, shared_publicly, play_time_seconds, last_played_at, created_at'
      )
      .eq('user_id', user.id),
  ]);

  if (vaultRes.error || !vaultRes.data) return [];

  const libByHash = new Map<string, Record<string, unknown>>();
  for (const libRow of (libraryRes.data || []) as Array<Record<string, unknown>>) {
    const h = String(libRow.rom_hash || '').toLowerCase();
    if (h) libByHash.set(h, libRow);
  }

  return (vaultRes.data as unknown as Array<Record<string, unknown>>).map((row) => {
    const romHash = String(row.rom_hash || '').toLowerCase();
    const lib = libByHash.get(romHash);
    const customTitle = typeof lib?.custom_title === 'string' && lib.custom_title ? lib.custom_title : undefined;
    const coverUrl =
      typeof lib?.custom_artwork_url === 'string' && lib.custom_artwork_url
        ? sanitizeCoverUrl(lib.custom_artwork_url)
        : undefined;
    const metadata: Partial<GameMetadataRecord> | undefined = lib
      ? {
          status: (lib.completion_status as GameMetadataRecord['status']) || 'playing',
          favorite: Boolean(lib.is_favorite),
          rating: typeof lib.personal_rating === 'number' ? lib.personal_rating : null,
          review: typeof lib.personal_review === 'string' ? lib.personal_review : '',
          notes: typeof lib.personal_notes === 'string' ? lib.personal_notes : '',
          sharedPublicly: Boolean(lib.shared_publicly),
          playTimeSeconds: Number(lib.play_time_seconds) || 0,
          lastPlayedAt: typeof lib.last_played_at === 'string' ? lib.last_played_at : undefined,
          addedAt: typeof lib.created_at === 'string' ? lib.created_at : undefined,
          customTitle,
          customArtworkUrl: coverUrl,
        }
      : undefined;

    return {
      id: `rom-${romHash.slice(0, 12)}`,
      romHash,
      title: String(row.title || row.filename || 'Untitled Cartridge'),
      customTitle,
      coverUrl,
      metadata,
      filename: String(row.filename || `${romHash}.bin`),
      systemId: String(row.system_id || 'gba') as SystemId,
      fileSizeBytes: Number(row.file_size_bytes) || 0,
      regionHint: String(row.region_hint || 'Unknown Region'),
      uploadedAt: String(row.uploaded_at || new Date().toISOString()),
      updatedAt: String(lib?.last_played_at || row.uploaded_at || new Date().toISOString()),
      deviceLabel: String(row.device_label || 'Cloud Device'),
    };
  });
}

export async function fetchRemoteRomLibrary(user: User): Promise<GameMetadataRecord[]> {
  const client = await getSupabaseClientAsync();
  if (!client) return [];
  const { data, error } = await client
    .from('rom_library')
    .select(
      'rom_hash, system_id, title, custom_title, custom_artwork_url, completion_status, is_favorite, personal_rating, personal_review, personal_notes, shared_publicly, play_time_seconds, last_played_at, created_at'
    )
    .eq('user_id', user.id)
    .order('last_played_at', { ascending: false });

  if (error || !data) return [];
  return (data as Array<Record<string, unknown>>).map((row) => ({
    romHash: String(row.rom_hash || '').toLowerCase(),
    systemId: (String(row.system_id || 'gba') as SystemId),
    title: String(row.title || 'Untitled Cartridge'),
    customTitle: typeof row.custom_title === 'string' && row.custom_title ? row.custom_title : undefined,
    customArtworkUrl:
      typeof row.custom_artwork_url === 'string' && row.custom_artwork_url
        ? sanitizeCoverUrl(row.custom_artwork_url)
        : undefined,
    status: (row.completion_status as GameMetadataRecord['status']) || 'playing',
    favorite: Boolean(row.is_favorite),
    rating: typeof row.personal_rating === 'number' ? row.personal_rating : null,
    review: typeof row.personal_review === 'string' ? row.personal_review : '',
    notes: typeof row.personal_notes === 'string' ? row.personal_notes : '',
    sharedPublicly: Boolean(row.shared_publicly),
    playTimeSeconds: Number(row.play_time_seconds) || 0,
    lastPlayedAt: String(row.last_played_at || row.created_at || new Date().toISOString()),
    addedAt: String(row.created_at || new Date().toISOString()),
  }));
}

export async function downloadRomFromRemoteBucket(
  user: User,
  romHash: string,
  onProgress?: (progress: CloudRomTransferProgress) => void,
  expectedBytes?: number
): Promise<ArrayBuffer | null> {
  const client = await getSupabaseClientAsync();
  if (!client) return null;
  const safeHash = romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (safeHash.length < 16) return null;

  // Skip wasted manifest.json 404 probe when we already know the ROM fits in a single request
  const definitelySingleFile =
    typeof expectedBytes === 'number' && expectedBytes > 0 && expectedBytes <= ROM_CHUNK_SIZE_BYTES;

  if (!definitelySingleFile) {
    const manifestRes = await client.storage
      .from('rom-binaries')
      .download(`${user.id}/chunks/${safeHash}/manifest.json`)
      .catch(() => ({ data: null, error: null }));

    if (manifestRes?.data) {
      try {
        const parsed = JSON.parse(await manifestRes.data.text()) as {
          chunkCount?: number;
          totalBytes?: number;
        };
        const count = Number(parsed.chunkCount) || 0;
        if (count > 0) {
          let completed = 0;
          const chunkPaths = Array.from({ length: count }, (_, i) =>
            formatChunkPath(user.id, safeHash, i)
          );
          onProgress?.({ phase: 'downloading', completedChunks: 0, totalChunks: count, percent: 0 });

          // Batch-sign URLs once to avoid per-chunk auth overhead on multi-stream downloads
          const signedUrlByIndex = new Map<number, string>();
          try {
            const signedRes = await client.storage
              .from('rom-binaries')
              .createSignedUrls(chunkPaths, 300);
            if (!signedRes.error && Array.isArray(signedRes.data)) {
              signedRes.data.forEach((entry, i) => {
                if (entry?.signedUrl) signedUrlByIndex.set(i, entry.signedUrl);
              });
            }
          } catch {
            // Fall through to SDK .download() per chunk
          }

          const indices = Array.from({ length: count }, (_, i) => i);
          const parts = await runWithConcurrency(indices, ROM_CHUNK_CONCURRENCY, async (idx) => {
            const signedUrl = signedUrlByIndex.get(idx);
            let buf: ArrayBuffer | null = null;
            if (signedUrl) {
              try {
                const resp = await fetch(signedUrl);
                if (resp.ok) buf = await resp.arrayBuffer();
              } catch {
                buf = null;
              }
            }
            if (!buf) {
              const { data, error } = await client.storage
                .from('rom-binaries')
                .download(chunkPaths[idx]!);
              if (error || !data) throw new Error('Missing ROM chunk');
              buf = await data.arrayBuffer();
            }
            completed += 1;
            onProgress?.({
              phase: 'downloading',
              completedChunks: completed,
              totalChunks: count,
              percent: Math.round((completed / count) * 100),
            });
            return new Uint8Array(buf);
          });
          return assembleChunks(parts, parsed.totalBytes);
        }
      } catch {
        // Fallback to single-file binary below
      }
    }
  }

  onProgress?.({ phase: 'downloading', completedChunks: 0, totalChunks: 1, percent: 0 });
  const { data, error } = await client.storage
    .from('rom-binaries')
    .download(`${user.id}/${safeHash}.bin`);
  if (error || !data) return null;
  const buf = await data.arrayBuffer();
  onProgress?.({ phase: 'downloading', completedChunks: 1, totalChunks: 1, percent: 100 });
  return buf;
}

export async function deleteRomFromRemoteBucket(
  user: User,
  romHash: string,
  options: { deleteSaves?: boolean } = {}
): Promise<void> {
  const client = await getSupabaseClientAsync();
  if (!client) return;
  const safeHash = romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (safeHash.length < 16) return;

  await client.storage
    .from('rom-binaries')
    .remove([
      `${user.id}/${safeHash}.bin`,
      `${user.id}/covers/${safeHash}.png`,
      `${user.id}/covers/${safeHash}.jpg`,
      `${user.id}/covers/${safeHash}.webp`,
    ])
    .catch(() => {});

  const { data: chunkFiles } = await client.storage
    .from('rom-binaries')
    .list(`${user.id}/chunks/${safeHash}`)
    .catch(() => ({ data: null }));
  if (chunkFiles && chunkFiles.length > 0) {
    await client.storage
      .from('rom-binaries')
      .remove(chunkFiles.map((f) => `${user.id}/chunks/${safeHash}/${f.name}`))
      .catch(() => {});
  }

  await Promise.all([
    client.from('cloud_rom_vault').delete().eq('user_id', user.id).eq('rom_hash', safeHash),
    client.from('rom_library').delete().eq('user_id', user.id).eq('rom_hash', safeHash),
  ]).catch(() => {});

  if (options.deleteSaves) {
    const { data: saveFiles } = await client.storage
      .from('rom-saves')
      .list(`${user.id}/${safeHash}`)
      .catch(() => ({ data: null }));
    if (saveFiles && saveFiles.length > 0) {
      await client.storage
        .from('rom-saves')
        .remove(saveFiles.map((f) => `${user.id}/${safeHash}/${f.name}`))
        .catch(() => {});
    }
    await client.from('save_slots').delete().eq('user_id', user.id).eq('rom_hash', safeHash);
  }
}

// ----------------------------------------------------------------------------
// Profile Companion, Customization & Onboarding Persistence
// ----------------------------------------------------------------------------
interface StoredCompanionJson extends Partial<CompanionConfig> {
  onboardingCompleted?: boolean;
  soulLinkWins?: number;
  soulLinkLosses?: number;
}

export async function fetchSupabaseProfileExtras(user: User): Promise<{
  companionConfig: CompanionConfig | null;
  onboardingCompleted: boolean | null;
  rexName: string | null;
  soulLinkWins: number;
  soulLinkLosses: number;
  profilePatch?: Partial<PlatformUser>;
}> {
  const client = await getSupabaseClientAsync();
  if (!client) {
    return { companionConfig: null, onboardingCompleted: null, rexName: null, soulLinkWins: 0, soulLinkLosses: 0 };
  }
  const { data, error } = await client
    .from('profiles')
    .select(
      'username, display_name, bio, favorite_consoles, favorite_games, performance_preset, preferred_shader, profile_visibility, show_activity, show_currently_playing, show_stats, companion_config'
    )
    .eq('id', user.id)
    .maybeSingle();

  if (error || !data) {
    return { companionConfig: null, onboardingCompleted: null, rexName: null, soulLinkWins: 0, soulLinkLosses: 0 };
  }

  const rawCfg =
    data.companion_config && typeof data.companion_config === 'object'
      ? (data.companion_config as StoredCompanionJson)
      : null;

  const rexName = rawCfg && typeof rawCfg.name === 'string' && rawCfg.name ? rawCfg.name : null;

  const profilePatch: Partial<PlatformUser> = {};
  if (typeof data.username === 'string' && data.username.trim()) {
    profilePatch.username = data.username.trim();
  }
  if (typeof data.display_name === 'string' && data.display_name.trim()) {
    profilePatch.displayName = data.display_name.trim();
  }
  if (typeof data.bio === 'string') {
    profilePatch.bio = data.bio;
  }
  if (Array.isArray(data.favorite_consoles)) {
    profilePatch.favoriteConsoles = data.favorite_consoles as SystemId[];
  }
  if (Array.isArray(data.favorite_games)) {
    profilePatch.favoriteGames = data.favorite_games as string[];
  }
  if (
    data.performance_preset === 'low-end' ||
    data.performance_preset === 'balanced' ||
    data.performance_preset === 'crisp'
  ) {
    profilePatch.performancePreset = data.performance_preset;
  }
  if (
    data.preferred_shader === 'clean' ||
    data.preferred_shader === 'lcd' ||
    data.preferred_shader === 'crt'
  ) {
    profilePatch.preferredShader = data.preferred_shader;
  }
  if (
    typeof data.profile_visibility === 'string' ||
    typeof data.show_activity === 'boolean' ||
    typeof data.show_currently_playing === 'boolean' ||
    typeof data.show_stats === 'boolean'
  ) {
    profilePatch.privacy = {
      profileVisibility:
        (data.profile_visibility as PlatformUser['privacy']['profileVisibility']) || 'public',
      showActivity: typeof data.show_activity === 'boolean' ? data.show_activity : true,
      showCurrentlyPlaying:
        typeof data.show_currently_playing === 'boolean' ? data.show_currently_playing : true,
      showStats: typeof data.show_stats === 'boolean' ? data.show_stats : true,
    };
  }

  return {
    companionConfig: rawCfg
      ? {
          ...DEFAULT_COMPANION_CONFIG,
          ...rawCfg,
          name: rexName || 'Rex',
        }
      : null,
    onboardingCompleted:
      rawCfg && typeof rawCfg.onboardingCompleted === 'boolean' ? rawCfg.onboardingCompleted : null,
    rexName,
    soulLinkWins: rawCfg ? Number(rawCfg.soulLinkWins) || 0 : 0,
    soulLinkLosses: rawCfg ? Number(rawCfg.soulLinkLosses) || 0 : 0,
    profilePatch,
  };
}

export async function saveSupabaseProfileExtras(
  user: User,
  updates: {
    companion?: CompanionConfig;
    onboardingCompleted?: boolean;
    rexName?: string;
    soulLinkWins?: number;
    soulLinkLosses?: number;
  }
): Promise<{ ok: boolean; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Cloud profile service unavailable.' };

  const existing = await client
    .from('profiles')
    .select('id, companion_config')
    .eq('id', user.id)
    .maybeSingle();

  const prevJson =
    existing.data?.companion_config && typeof existing.data.companion_config === 'object'
      ? (existing.data.companion_config as StoredCompanionJson)
      : {};

  const nextCompanionJson: StoredCompanionJson = {
    ...DEFAULT_COMPANION_CONFIG,
    ...prevJson,
    ...(updates.companion || {}),
  };

  if (typeof updates.rexName === 'string') {
    nextCompanionJson.name = sanitizePlainText(updates.rexName, 32) || 'Rex';
  }
  if (typeof updates.onboardingCompleted === 'boolean') {
    nextCompanionJson.onboardingCompleted = updates.onboardingCompleted;
  }
  if (typeof updates.soulLinkWins === 'number') {
    nextCompanionJson.soulLinkWins = updates.soulLinkWins;
  }
  if (typeof updates.soulLinkLosses === 'number') {
    nextCompanionJson.soulLinkLosses = updates.soulLinkLosses;
  }

  const now = new Date().toISOString();
  if (existing.data?.id) {
    const { error } = await client
      .from('profiles')
      .update({ companion_config: nextCompanionJson, updated_at: now })
      .eq('id', user.id);
    if (error) return { ok: false, error: 'Could not sync companion settings to cloud profile.' };
  } else {
    const fallbackUsername =
      (user.email ? user.email.split('@')[0] : 'player').toLowerCase().replace(/[^a-z0-9_]/g, '') || 'player';
    const { error } = await client.from('profiles').insert({
      id: user.id,
      username: fallbackUsername.slice(0, 24),
      display_name: (user.user_metadata?.display_name as string) || fallbackUsername,
      companion_config: nextCompanionJson,
      updated_at: now,
    });
    if (error) return { ok: false, error: 'Could not initialize cloud profile.' };
  }
  return { ok: true };
}

export async function saveSupabaseFullProfile(
  user: User,
  profile: Omit<Partial<PlatformUser>, 'privacy' | 'companion'> & {
    privacy?: Partial<PlatformUser['privacy']>;
    companion?: Partial<PlatformUser['companion']>;
  }
): Promise<{ ok: boolean; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Cloud profile service unavailable.' };

  const existing = await client
    .from('profiles')
    .select('id, companion_config')
    .eq('id', user.id)
    .maybeSingle();

  const prevJson =
    existing.data?.companion_config && typeof existing.data.companion_config === 'object'
      ? (existing.data.companion_config as StoredCompanionJson)
      : {};

  const nextCompanionJson: StoredCompanionJson = {
    ...DEFAULT_COMPANION_CONFIG,
    ...prevJson,
    ...(profile.companion || {}),
    ...(typeof profile.onboardingCompleted === 'boolean'
      ? { onboardingCompleted: profile.onboardingCompleted }
      : {}),
    ...(typeof profile.soulLinkWins === 'number' ? { soulLinkWins: profile.soulLinkWins } : {}),
    ...(typeof profile.soulLinkLosses === 'number' ? { soulLinkLosses: profile.soulLinkLosses } : {}),
  };

  const payload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
    companion_config: nextCompanionJson,
  };
  if (typeof profile.username === 'string' && profile.username.trim()) {
    payload.username = sanitizePlainText(profile.username, 32).toLowerCase().replace(/[^a-z0-9_]/g, '');
  }
  if (typeof profile.displayName === 'string' && profile.displayName.trim()) {
    payload.display_name = sanitizePlainText(profile.displayName, 40);
  }
  if (typeof profile.bio === 'string') payload.bio = sanitizePlainText(profile.bio, 400);
  if (Array.isArray(profile.favoriteConsoles)) payload.favorite_consoles = profile.favoriteConsoles;
  if (Array.isArray(profile.favoriteGames)) payload.favorite_games = profile.favoriteGames;
  if (profile.performancePreset) payload.performance_preset = profile.performancePreset;
  if (profile.preferredShader) payload.preferred_shader = profile.preferredShader;
  if (profile.privacy) {
    if (profile.privacy.profileVisibility) payload.profile_visibility = profile.privacy.profileVisibility;
    if (typeof profile.privacy.showActivity === 'boolean') payload.show_activity = profile.privacy.showActivity;
    if (typeof profile.privacy.showCurrentlyPlaying === 'boolean') {
      payload.show_currently_playing = profile.privacy.showCurrentlyPlaying;
    }
    if (typeof profile.privacy.showStats === 'boolean') payload.show_stats = profile.privacy.showStats;
  }

  if (existing.data?.id) {
    const { error } = await client.from('profiles').update(payload).eq('id', user.id);
    if (error) return { ok: false, error: 'Could not save profile customizations to cloud.' };
  } else {
    const fallbackUsername = makeCleanHandle(profile.username, user.email?.split('@')[0] || 'player', user.id);
    const { error } = await client.from('profiles').insert({
      id: user.id,
      username: fallbackUsername,
      display_name: (typeof profile.displayName === 'string' && profile.displayName.trim()) || fallbackUsername,
      favorite_consoles: [],
      favorite_games: [],
      ...payload,
    });
    if (error) return { ok: false, error: 'Could not create cloud profile.' };
  }
  return { ok: true };
}

export async function fetchSupabaseAchievements(user: User): Promise<{
  achievements: UserAchievementRecord[];
  milestones: UserMilestoneRecord[];
}> {
  const client = await getSupabaseClientAsync();
  if (!client) return { achievements: [], milestones: [] };

  const [achRes, milRes] = await Promise.all([
    client.from('user_achievements').select('achievement_id, unlocked_at').eq('user_id', user.id),
    client.from('user_milestones').select('milestone_id, reached_at').eq('user_id', user.id),
  ]);

  return {
    achievements: ((achRes.data || []) as Array<{ achievement_id: string; unlocked_at: string }>).map((r) => ({
      achievementId: r.achievement_id,
      unlockedAt: r.unlocked_at,
    })),
    milestones: ((milRes.data || []) as Array<{ milestone_id: string; reached_at: string }>).map((r) => ({
      milestoneId: r.milestone_id,
      reachedAt: r.reached_at,
    })),
  };
}

export async function syncSupabaseAchievements(
  user: User,
  achievements: UserAchievementRecord[],
  milestones: UserMilestoneRecord[]
): Promise<{ ok: boolean }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false };

  const existing = await fetchSupabaseAchievements(user);
  const existingAchIds = new Set(existing.achievements.map((a) => a.achievementId));
  const existingMilIds = new Set(existing.milestones.map((m) => m.milestoneId));

  const missingAch = achievements.filter((a) => a.achievementId && !existingAchIds.has(a.achievementId));
  if (missingAch.length > 0) {
    await client
      .from('user_achievements')
      .insert(
        missingAch.map((a) => ({
          user_id: user.id,
          achievement_id: a.achievementId,
          unlocked_at: a.unlockedAt || new Date().toISOString(),
        }))
      )
      .then(() => {}, () => {});
  }

  const missingMil = milestones.filter((m) => m.milestoneId && !existingMilIds.has(m.milestoneId));
  if (missingMil.length > 0) {
    await client
      .from('user_milestones')
      .insert(
        missingMil.map((m) => ({
          user_id: user.id,
          milestone_id: m.milestoneId,
          reached_at: m.reachedAt || new Date().toISOString(),
        }))
      )
      .then(() => {}, () => {});
  }

  return { ok: true };
}

function isMissingTableError(msg: string | undefined): boolean {
  const lower = (msg || '').toLowerCase();
  return lower.includes('does not exist') || lower.includes('not found') || lower.includes('schema cache');
}

// ----------------------------------------------------------------------------
// Party Rooms & Soul Link Persistence
// ----------------------------------------------------------------------------
export async function createSupabasePartyRoom(
  user: User,
  params: {
    code: string;
    hostUsername: string;
    title: string;
    gameHash?: string | null;
    gameTitle?: string | null;
    systemId?: SystemId | null;
    allowCrowdModifiers?: boolean;
  }
): Promise<{ ok: boolean; room?: PartyRoomRecord; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Realtime party directory unavailable.' };

  const now = new Date().toISOString();
  const cleanCode = params.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  const { data, error } = await client
    .from('party_rooms')
    .upsert(
      {
        code: cleanCode,
        host_id: user.id,
        host_username: sanitizePlainText(params.hostUsername, 40) || 'player',
        title: sanitizePlainText(params.title, 100) || 'Couch Co-Op Room',
        game_hash: params.gameHash || null,
        game_title: params.gameTitle ? sanitizePlainText(params.gameTitle, 140) : null,
        system_id: params.systemId || null,
        allow_crowd_modifiers: params.allowCrowdModifiers ?? true,
        is_active: true,
        updated_at: now,
      },
      { onConflict: 'code' }
    )
    .select('id, code, host_id, host_username, title, game_hash, game_title, system_id, allow_crowd_modifiers, is_active, created_at, updated_at')
    .single();

  if (error || !data) {
    if (isMissingTableError(error?.message)) {
      return {
        ok: true,
        room: {
          id: `room-${cleanCode}`,
          code: cleanCode,
          hostId: user.id,
          hostUsername: sanitizePlainText(params.hostUsername, 40) || 'player',
          title: sanitizePlainText(params.title, 100) || 'Couch Co-Op Room',
          gameHash: params.gameHash || null,
          gameTitle: params.gameTitle ? sanitizePlainText(params.gameTitle, 140) : null,
          systemId: params.systemId || null,
          allowCrowdModifiers: params.allowCrowdModifiers ?? true,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      };
    }
    return { ok: false, error: 'Could not register party room.' };
  }
  return {
    ok: true,
    room: {
      id: data.id,
      code: data.code,
      hostId: data.host_id,
      hostUsername: data.host_username,
      title: data.title,
      gameHash: data.game_hash,
      gameTitle: data.game_title,
      systemId: (data.system_id as SystemId) || null,
      allowCrowdModifiers: Boolean(data.allow_crowd_modifiers),
      isActive: Boolean(data.is_active),
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    },
  };
}

export async function getSupabasePartyRoom(code: string): Promise<PartyRoomRecord | null> {
  const client = await getSupabaseClientAsync();
  if (!client) return null;
  const cleanCode = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (!cleanCode) return null;

  const { data, error } = await client
    .from('party_rooms')
    .select('id, code, host_id, host_username, title, game_hash, game_title, system_id, allow_crowd_modifiers, is_active, created_at, updated_at')
    .eq('code', cleanCode)
    .maybeSingle();

  if (error || !data) return null;
  return {
    id: data.id,
    code: data.code,
    hostId: data.host_id,
    hostUsername: data.host_username,
    title: data.title,
    gameHash: data.game_hash,
    gameTitle: data.game_title,
    systemId: (data.system_id as SystemId) || null,
    allowCrowdModifiers: Boolean(data.allow_crowd_modifiers),
    isActive: Boolean(data.is_active),
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function upsertSupabaseSoulLink(
  user: User,
  session: {
    roomCode: string;
    romTitle: string;
    encounters: SoulLinkEncounter[];
    status: 'active' | 'completed' | 'failed';
    partnerId?: string | null;
  }
): Promise<{ ok: boolean; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Cloud Soul Link sync unavailable.' };

  const cleanCode = session.roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const { data, error } = await client
    .from('soul_links')
    .upsert(
      {
        room_code: cleanCode,
        host_id: user.id,
        partner_id: session.partnerId ?? null,
        rom_title: sanitizePlainText(session.romTitle, 140),
        encounters: session.encounters,
        status: session.status,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'room_code' }
    )
    .select('room_code')
    .single();

  if (error || !data) {
    if (isMissingTableError(error?.message)) return { ok: true };
    return { ok: false, error: 'Could not sync Soul Link encounters.' };
  }
  return { ok: true };
}

export async function fetchSupabaseSoulLink(roomCode: string): Promise<SoulLinkSession | null> {
  const client = await getSupabaseClientAsync();
  if (!client) return null;
  const cleanCode = roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  if (!cleanCode) return null;

  const { data, error } = await client
    .from('soul_links')
    .select('room_code, host_id, partner_id, rom_title, encounters, status, updated_at')
    .eq('room_code', cleanCode)
    .maybeSingle();

  if (error || !data) return null;
  return {
    roomCode: data.room_code,
    hostId: data.host_id,
    partnerId: data.partner_id,
    romTitle: data.rom_title,
    encounters: Array.isArray(data.encounters) ? (data.encounters as SoulLinkEncounter[]) : [],
    status: (data.status as 'active' | 'completed' | 'failed') || 'active',
    updatedAt: data.updated_at,
  };
}

// ----------------------------------------------------------------------------
// Social Community Posts (user_activity + activity_likes + activity_comments)
// ----------------------------------------------------------------------------
export async function publishSupabaseActivityPost(
  user: User,
  post: {
    username: string;
    displayName: string;
    postType: 'checkpoint' | 'cheat_code' | 'soul_link_recap' | 'shared_game' | 'milestone';
    title: string;
    body: string;
    romHash?: string;
    systemId?: SystemId;
    payload?: Record<string, unknown>;
  }
): Promise<{ ok: boolean; postId?: string; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Community sync unavailable.' };

  const cleanBody = sanitizePlainText(post.body, 800);
  const metadata: Record<string, unknown> = {
    ...(post.payload || {}),
    username: sanitizePlainText(post.username, 40) || 'player',
    displayName: sanitizePlainText(post.displayName, 60) || 'Player',
    ...(post.romHash ? { romHash: post.romHash.toLowerCase().slice(0, 64) } : {}),
  };

  const { data, error } = await client
    .from('user_activity')
    .insert({
      user_id: user.id,
      activity_type: post.postType,
      title: sanitizePlainText(post.title, 160),
      subtitle: cleanBody,
      system_id: post.systemId || null,
      metadata,
      visibility: 'public',
    })
    .select('id')
    .single();

  if (error || !data) return { ok: false, error: 'Could not publish community post.' };
  return { ok: true, postId: data.id };
}

export async function fetchSupabaseActivityFeed(limit = 30): Promise<SocialActivityItem[]> {
  const client = await getSupabaseClientAsync();
  if (!client) return [];

  const { data: rawPosts, error } = await client
    .from('user_activity')
    .select('id, user_id, activity_type, title, subtitle, system_id, metadata, visibility, created_at')
    .eq('visibility', 'public')
    .order('created_at', { ascending: false })
    .limit(limit + 20);

  const posts = (rawPosts || [])
    .filter((p) => p.activity_type !== 'started_playing' && p.activity_type !== 'imported_game')
    .slice(0, limit);

  if (error || posts.length === 0) return [];

  const postIds = posts.map((p) => p.id);
  const [likesRes, commentsRes] = await Promise.all([
    client.from('activity_likes').select('activity_id, user_id').in('activity_id', postIds),
    client
      .from('activity_comments')
      .select('id, activity_id, user_id, body, created_at')
      .in('activity_id', postIds)
      .order('created_at', { ascending: true }),
  ]);

  const userIdSet = new Set<string>();
  for (const p of posts) if (p.user_id) userIdSet.add(String(p.user_id));
  for (const c of commentsRes.data || []) if (c.user_id) userIdSet.add(String(c.user_id));

  const profileByUserId = new Map<
    string,
    { username: string; displayName: string; companion: CompanionConfig }
  >();
  if (userIdSet.size > 0) {
    const { data: profileRows } = await client
      .from('profiles')
      .select('id, username, display_name, companion_config')
      .in('id', Array.from(userIdSet));
    for (const pr of (profileRows || []) as Array<Record<string, unknown>>) {
      const uid = String(pr.id || '');
      const rawCfg =
        pr.companion_config && typeof pr.companion_config === 'object'
          ? (pr.companion_config as Partial<CompanionConfig>)
          : {};
      profileByUserId.set(uid, {
        username: String(pr.username || 'player'),
        displayName: String(pr.display_name || pr.username || 'Player'),
        companion: { ...DEFAULT_COMPANION_CONFIG, ...rawCfg },
      });
    }
  }

  const likesByPost = new Map<string, string[]>();
  for (const row of (likesRes.data || []) as Array<{ activity_id: string; user_id: string }>) {
    const list = likesByPost.get(row.activity_id) || [];
    list.push(row.user_id);
    likesByPost.set(row.activity_id, list);
  }

  const commentsByPost = new Map<string, SocialActivityItem['comments']>();
  for (const row of (commentsRes.data || []) as Array<{
    id: string;
    activity_id: string;
    user_id: string;
    body: string;
    created_at: string;
  }>) {
    const author = profileByUserId.get(row.user_id);
    const list = commentsByPost.get(row.activity_id) || [];
    list.push({
      id: row.id,
      userId: row.user_id,
      username: author?.username || 'player',
      displayName: author?.displayName || 'Player',
      body: row.body,
      createdAt: row.created_at,
    });
    commentsByPost.set(row.activity_id, list);
  }

  return posts.map((p) => {
    const meta = (p.metadata && typeof p.metadata === 'object' ? p.metadata : {}) as Record<string, unknown>;
    const author = profileByUserId.get(String(p.user_id));
    return {
      id: p.id,
      userId: p.user_id,
      username: author?.username || (typeof meta.username === 'string' ? meta.username : 'player'),
      displayName: author?.displayName || (typeof meta.displayName === 'string' ? meta.displayName : 'Player'),
      companion: author?.companion || DEFAULT_COMPANION_CONFIG,
      activityType: p.activity_type as SocialActivityItem['activityType'],
      title: p.title,
      subtitle: p.subtitle || '',
      romHash: typeof meta.romHash === 'string' ? meta.romHash : undefined,
      systemId: (p.system_id as SystemId) || undefined,
      payload: meta,
      visibility: (p.visibility as SocialActivityItem['visibility']) || 'public',
      likes: likesByPost.get(p.id) || [],
      comments: commentsByPost.get(p.id) || [],
      createdAt: p.created_at,
      source: 'cloud',
    };
  });
}

export async function toggleSupabaseActivityLike(
  user: User,
  postId: string,
  currentlyLiked: boolean
): Promise<{ ok: boolean; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Unavailable' };

  if (currentlyLiked) {
    const { error } = await client
      .from('activity_likes')
      .delete()
      .eq('activity_id', postId)
      .eq('user_id', user.id);
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await client
      .from('activity_likes')
      .insert({ activity_id: postId, user_id: user.id });
    if (error && !error.message.includes('duplicate')) {
      return { ok: false, error: error.message };
    }
  }
  return { ok: true };
}

export async function addSupabaseActivityComment(
  user: User,
  postId: string,
  _username: string,
  _displayName: string,
  body: string
): Promise<{ ok: boolean; commentId?: string; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Unavailable' };
  const cleanBody = sanitizePlainText(body, 400);
  if (!cleanBody) return { ok: false, error: 'Comment cannot be empty.' };

  const { data, error } = await client
    .from('activity_comments')
    .insert({
      activity_id: postId,
      user_id: user.id,
      body: cleanBody,
    })
    .select('id')
    .single();

  if (error || !data) return { ok: false, error: 'Could not post comment.' };
  return { ok: true, commentId: data.id };
}

export async function fetchCommunityCheatsForRom(romHash: string): Promise<CommunityCheatCode[]> {
  const client = await getSupabaseClientAsync();
  if (!client || !romHash) return [];

  const targetHash = romHash.toLowerCase();
  const { data, error } = await client
    .from('user_activity')
    .select('id, user_id, title, subtitle, system_id, metadata, created_at')
    .eq('activity_type', 'cheat_code')
    .eq('visibility', 'public')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error || !data) return [];

  return data
    .map((row) => {
      const p = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<string, unknown>;
      const rowHash = typeof p.romHash === 'string' ? p.romHash.toLowerCase() : '';
      if (rowHash && rowHash !== targetHash) return null;
      const codeValue = typeof p.codeValue === 'string' ? p.codeValue : '';
      if (!codeValue) return null;
      return {
        id: row.id,
        userId: row.user_id,
        username: typeof p.username === 'string' ? p.username : 'player',
        displayName: typeof p.displayName === 'string' ? p.displayName : 'Player',
        romHash: rowHash || targetHash,
        systemId: (row.system_id as SystemId) || 'gba',
        name: typeof p.name === 'string' ? p.name : row.title,
        codeFormat: typeof p.codeFormat === 'string' ? p.codeFormat : 'Action Replay',
        codeValue,
        notes: row.subtitle || undefined,
        createdAt: row.created_at,
      } as CommunityCheatCode;
    })
    .filter((item): item is CommunityCheatCode => item !== null)
    .slice(0, 25);
}
