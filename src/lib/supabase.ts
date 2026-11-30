import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { SaveSlotRecord } from './emulatorLogic';
import {
  DEFAULT_COMPANION_CONFIG,
  type CloudRomRecord,
  type CommunityCheatCode,
  type CompanionConfig,
  type GameMetadataRecord,
  type PartyRoomRecord,
  type SocialActivityItem,
  type SoulLinkEncounter,
  type SoulLinkSession,
} from './platformTypes';
import { sanitizeCoverUrl, sanitizePlainText } from './romSanitizer';
import type { CheatFormat, SystemId } from './systems';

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
    }
  }

  const rowPayload = {
    user_id: user.id,
    rom_hash: save.romHash,
    rom_title: save.romTitle.slice(0, 160),
    system_id: save.systemId,
    slot_number: save.slotNumber,
    slot_label: (save.slotLabel || '').slice(0, 80),
    save_type: save.saveType,
    payload_base64: inlinePayload,
    storage_path: storagePath,
    byte_size: save.byteSize,
    checksum: save.checksum,
    device_label: save.deviceLabel.slice(0, 60),
    thumbnail_data_url: save.thumbnailDataUrl ?? null,
    updated_at: save.updatedAt,
  };

  let { error } = await client
    .from('save_slots')
    .upsert(rowPayload, { onConflict: 'user_id,rom_hash,slot_number,save_type' });

  // Backward-compatible fallback if older schema hasn't added slot_label yet
  if (error && error.message?.toLowerCase().includes('slot_label')) {
    const { slot_label: _ignored, ...compatPayload } = rowPayload;
    const retry = await client
      .from('save_slots')
      .upsert(compatPayload, { onConflict: 'user_id,rom_hash,slot_number,save_type' });
    error = retry.error;
  }

  if (error) return { ok: false, error: 'Could not sync save to cloud vault.' };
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
  const columns = shouldHydrate
    ? 'rom_hash, rom_title, system_id, slot_number, slot_label, save_type, payload_base64, storage_path, byte_size, checksum, device_label, thumbnail_data_url, updated_at'
    : 'rom_hash, rom_title, system_id, slot_number, slot_label, save_type, storage_path, byte_size, checksum, device_label, thumbnail_data_url, updated_at';

  let query = client
    .from('save_slots')
    .select(columns)
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });

  if (romHash) {
    query = query.eq('rom_hash', romHash);
  }

  const initial = await query;
  let rawData: unknown[] | null = initial.data as unknown[] | null;
  let error = initial.error;

  // Backward-compatible retry if older DB schema lacks slot_label column
  if (error && error.message?.toLowerCase().includes('slot_label')) {
    const fallbackCols = columns.replace('slot_label, ', '');
    let fallbackQuery = client
      .from('save_slots')
      .select(fallbackCols)
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false });
    if (romHash) fallbackQuery = fallbackQuery.eq('rom_hash', romHash);
    const retry = await fallbackQuery;
    rawData = retry.data as unknown[] | null;
    error = retry.error;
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
): Promise<{ ok: boolean; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Cloud sync unavailable.' };

  const { data, error } = await client
    .from('cheats')
    .upsert({
      id: cheat.id,
      user_id: user.id,
      rom_hash: cheat.romHash,
      system_id: cheat.systemId,
      name: sanitizePlainText(cheat.name, 100),
      code_format: cheat.codeFormat,
      code_value: sanitizePlainText(cheat.codeValue, 120),
      enabled: cheat.enabled,
      created_at: cheat.createdAt,
    })
    .select('id')
    .single();

  if (error || !data) return { ok: false, error: 'Could not sync cheat entry.' };
  return { ok: true };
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
  }
): Promise<{ ok: boolean; cloudRom?: CloudRomRecord; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Cloud Vault service is not configured.' };
  const safeHash = params.romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (safeHash.length < 16) return { ok: false, error: 'Invalid cartridge fingerprint.' };

  const storagePath = `${user.id}/${safeHash}.bin`;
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

  const now = new Date().toISOString();
  const title = sanitizePlainText(params.title, 160) || 'Untitled Cartridge';
  const filename = sanitizePlainText(params.filename, 200);
  const regionHint = sanitizePlainText(params.regionHint, 40) || 'Unknown Region';
  const deviceLabel = sanitizePlainText(params.deviceLabel, 60) || 'Web Browser';

  const { data: upserted, error: dbErr } = await client
    .from('cloud_rom_vault')
    .upsert(
      {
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
        updated_at: now,
      },
      { onConflict: 'user_id,rom_hash' }
    )
    .select('rom_hash, title, custom_title, cover_url, filename, system_id, file_size_bytes, region_hint, uploaded_at, updated_at, device_label, metadata')
    .single();

  if (dbErr || !upserted) {
    // Fallback for pre-v2 schema without updated_at/custom_title
    const fallback = await client
      .from('cloud_rom_vault')
      .upsert(
        {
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
        },
        { onConflict: 'user_id,rom_hash' }
      )
      .select('rom_hash')
      .single();
    if (fallback.error || !fallback.data) {
      return { ok: false, error: 'Could not index cartridge in Cloud Vault database.' };
    }
  }

  return {
    ok: true,
    cloudRom: {
      id: `rom-${safeHash.slice(0, 12)}`,
      romHash: safeHash,
      title,
      customTitle: upserted?.custom_title || undefined,
      coverUrl: upserted?.cover_url || undefined,
      metadata: (upserted?.metadata as Partial<GameMetadataRecord>) || undefined,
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

/**
 * Persists custom game title, cover art URL, rating, notes, status, and display
 * overrides directly to cloud_rom_vault with strict RLS & non-empty verification.
 */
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

  const metadataJson: Record<string, unknown> = {
    status: patch.status || 'playing',
    favorite: Boolean(patch.favorite),
    rating: typeof patch.rating === 'number' ? Math.max(1, Math.min(5, patch.rating)) : null,
    review: sanitizePlainText(patch.review, 1000),
    notes: sanitizePlainText(patch.notes, 2000),
    sharedPublicly: Boolean(patch.sharedPublicly),
    aspectRatio: patch.aspectRatio || 'native',
    shaderOverride: patch.shaderOverride || 'sharp',
    bossesDefeated: Math.max(0, Number(patch.bossesDefeated) || 0),
    playTimeSeconds: Math.max(0, Number(patch.playTimeSeconds) || 0),
    lastPlayedAt: patch.lastPlayedAt || now,
    addedAt: patch.addedAt || now,
  };

  const { data, error } = await client
    .from('cloud_rom_vault')
    .upsert(
      {
        user_id: user.id,
        rom_hash: safeHash,
        title: cleanTitle,
        custom_title: cleanCustomTitle || null,
        cover_url: cleanCoverUrl || null,
        system_id: patch.systemId,
        metadata: metadataJson,
        updated_at: now,
      },
      { onConflict: 'user_id,rom_hash' }
    )
    .select('rom_hash, custom_title, cover_url, updated_at')
    .single();

  if (error || !data) {
    const msg = error?.message || '';
    if (msg.toLowerCase().includes('custom_title') || msg.toLowerCase().includes('metadata')) {
      return {
        ok: false,
        error: 'Database schema update required for custom titles & covers. Run migration v2.',
      };
    }
    return {
      ok: false,
      error: 'Could not save game metadata to your cloud vault. Changes were reverted.',
    };
  }

  return {
    ok: true,
    updatedAt: String(data.updated_at || now),
    coverUrl: data.cover_url || '',
    customTitle: data.custom_title || '',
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

  // Also upload copy into user's storage folder prefix for durability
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

  let { data, error } = await client
    .from('cloud_rom_vault')
    .select(
      'rom_hash, title, custom_title, cover_url, filename, system_id, file_size_bytes, region_hint, uploaded_at, updated_at, device_label, metadata'
    )
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });

  // Backward-compatible fallback if v2 migration hasn't been executed yet
  if (error) {
    const fallback = await client
      .from('cloud_rom_vault')
      .select(
        'rom_hash, title, filename, system_id, file_size_bytes, region_hint, uploaded_at, device_label'
      )
      .eq('user_id', user.id)
      .order('uploaded_at', { ascending: false });
    data = fallback.data as typeof data;
    error = fallback.error;
  }

  if (error || !data) return [];

  return (data as unknown as Array<Record<string, unknown>>).map((row) => {
    const romHash = String(row.rom_hash || '').toLowerCase();
    const rawMeta = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Partial<GameMetadataRecord>;
    return {
      id: `rom-${romHash.slice(0, 12)}`,
      romHash,
      title: String(row.title || row.filename || 'Untitled Cartridge'),
      customTitle: typeof row.custom_title === 'string' && row.custom_title ? row.custom_title : undefined,
      coverUrl: typeof row.cover_url === 'string' && row.cover_url ? sanitizeCoverUrl(row.cover_url) : undefined,
      metadata: rawMeta,
      filename: String(row.filename || `${romHash}.bin`),
      systemId: String(row.system_id || 'gba') as SystemId,
      fileSizeBytes: Number(row.file_size_bytes) || 0,
      regionHint: String(row.region_hint || 'Unknown Region'),
      uploadedAt: String(row.uploaded_at || new Date().toISOString()),
      updatedAt: String(row.updated_at || row.uploaded_at || new Date().toISOString()),
      deviceLabel: String(row.device_label || 'Cloud Device'),
    };
  });
}

export async function downloadRomFromRemoteBucket(
  user: User,
  romHash: string
): Promise<ArrayBuffer | null> {
  const client = await getSupabaseClientAsync();
  if (!client) return null;
  const safeHash = romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (safeHash.length < 16) return null;

  const { data, error } = await client.storage
    .from('rom-binaries')
    .download(`${user.id}/${safeHash}.bin`);
  if (error || !data) return null;
  return data.arrayBuffer();
}

export async function deleteRomFromRemoteBucket(user: User, romHash: string): Promise<void> {
  const client = await getSupabaseClientAsync();
  if (!client) return;
  const safeHash = romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (safeHash.length < 16) return;

  await client.storage.from('rom-binaries').remove([`${user.id}/${safeHash}.bin`]).catch(() => {});
  await client
    .from('cloud_rom_vault')
    .delete()
    .eq('user_id', user.id)
    .eq('rom_hash', safeHash)
    .then(() => {});
}

// ----------------------------------------------------------------------------
// Profile Companion / Onboarding Persistence
// ----------------------------------------------------------------------------
export async function fetchSupabaseProfileExtras(user: User): Promise<{
  companionConfig: CompanionConfig | null;
  onboardingCompleted: boolean | null;
  rexName: string | null;
  soulLinkWins: number;
  soulLinkLosses: number;
}> {
  const client = await getSupabaseClientAsync();
  if (!client) {
    return { companionConfig: null, onboardingCompleted: null, rexName: null, soulLinkWins: 0, soulLinkLosses: 0 };
  }
  const { data, error } = await client
    .from('profiles')
    .select('companion_config, onboarding_completed, rex_name, soul_link_wins, soul_link_losses')
    .eq('id', user.id)
    .maybeSingle();

  if (error || !data) {
    return { companionConfig: null, onboardingCompleted: null, rexName: null, soulLinkWins: 0, soulLinkLosses: 0 };
  }

  const rawCfg =
    data.companion_config && typeof data.companion_config === 'object'
      ? (data.companion_config as Partial<CompanionConfig>)
      : null;

  return {
    companionConfig: rawCfg
      ? {
          ...DEFAULT_COMPANION_CONFIG,
          ...rawCfg,
          name: typeof data.rex_name === 'string' && data.rex_name ? data.rex_name : rawCfg.name || 'Rex',
        }
      : null,
    onboardingCompleted:
      typeof data.onboarding_completed === 'boolean' ? data.onboarding_completed : null,
    rexName: typeof data.rex_name === 'string' ? data.rex_name : null,
    soulLinkWins: Number(data.soul_link_wins) || 0,
    soulLinkLosses: Number(data.soul_link_losses) || 0,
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

  const payload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (updates.companion) payload.companion_config = updates.companion;
  if (typeof updates.onboardingCompleted === 'boolean') {
    payload.onboarding_completed = updates.onboardingCompleted;
  }
  if (typeof updates.rexName === 'string') {
    payload.rex_name = sanitizePlainText(updates.rexName, 32) || 'Rex';
  }
  if (typeof updates.soulLinkWins === 'number') payload.soul_link_wins = updates.soulLinkWins;
  if (typeof updates.soulLinkLosses === 'number') payload.soul_link_losses = updates.soulLinkLosses;

  const { data, error } = await client
    .from('profiles')
    .update(payload)
    .eq('id', user.id)
    .select('id')
    .single();

  if (error || !data) {
    return { ok: false, error: 'Could not sync companion settings to cloud profile.' };
  }
  return { ok: true };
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

  if (error || !data) return { ok: false, error: 'Could not sync Soul Link encounters.' };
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
// Social Community Posts (Checkpoints, Game Genie Codes, Soul Link Recaps)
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

  const { data, error } = await client
    .from('activity_posts')
    .insert({
      user_id: user.id,
      username: sanitizePlainText(post.username, 40) || 'player',
      display_name: sanitizePlainText(post.displayName, 60) || 'Player',
      post_type: post.postType,
      title: sanitizePlainText(post.title, 160),
      body: sanitizePlainText(post.body, 800),
      rom_hash: post.romHash ? post.romHash.toLowerCase().slice(0, 64) : null,
      system_id: post.systemId || null,
      payload: post.payload || {},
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

  const { data: posts, error } = await client
    .from('activity_posts')
    .select('id, user_id, username, display_name, post_type, title, body, rom_hash, system_id, payload, visibility, created_at')
    .eq('visibility', 'public')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !posts || posts.length === 0) return [];

  const postIds = posts.map((p) => p.id);
  const [likesRes, commentsRes] = await Promise.all([
    client.from('activity_likes').select('post_id, user_id').in('post_id', postIds),
    client
      .from('activity_comments')
      .select('id, post_id, user_id, username, display_name, body, created_at')
      .in('post_id', postIds)
      .order('created_at', { ascending: true }),
  ]);

  const likesByPost = new Map<string, string[]>();
  for (const row of likesRes.data || []) {
    const list = likesByPost.get(row.post_id) || [];
    list.push(row.user_id);
    likesByPost.set(row.post_id, list);
  }

  const commentsByPost = new Map<string, SocialActivityItem['comments']>();
  for (const row of commentsRes.data || []) {
    const list = commentsByPost.get(row.post_id) || [];
    list.push({
      id: row.id,
      userId: row.user_id,
      username: row.username,
      displayName: row.display_name,
      body: row.body,
      createdAt: row.created_at,
    });
    commentsByPost.set(row.post_id, list);
  }

  return posts.map((p) => ({
    id: p.id,
    userId: p.user_id,
    username: p.username,
    displayName: p.display_name,
    companion: DEFAULT_COMPANION_CONFIG,
    activityType: p.post_type as SocialActivityItem['activityType'],
    title: p.title,
    subtitle: p.body || '',
    romHash: p.rom_hash || undefined,
    systemId: (p.system_id as SystemId) || undefined,
    payload: (p.payload && typeof p.payload === 'object' ? p.payload : {}) as Record<string, unknown>,
    visibility: (p.visibility as SocialActivityItem['visibility']) || 'public',
    likes: likesByPost.get(p.id) || [],
    comments: commentsByPost.get(p.id) || [],
    createdAt: p.created_at,
    source: 'cloud',
  }));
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
      .eq('post_id', postId)
      .eq('user_id', user.id);
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await client
      .from('activity_likes')
      .insert({ post_id: postId, user_id: user.id });
    if (error && !error.message.includes('duplicate')) {
      return { ok: false, error: error.message };
    }
  }
  return { ok: true };
}

export async function addSupabaseActivityComment(
  user: User,
  postId: string,
  username: string,
  displayName: string,
  body: string
): Promise<{ ok: boolean; commentId?: string; error?: string }> {
  const client = await getSupabaseClientAsync();
  if (!client) return { ok: false, error: 'Unavailable' };
  const cleanBody = sanitizePlainText(body, 400);
  if (!cleanBody) return { ok: false, error: 'Comment cannot be empty.' };

  const { data, error } = await client
    .from('activity_comments')
    .insert({
      post_id: postId,
      user_id: user.id,
      username: sanitizePlainText(username, 40) || 'player',
      display_name: sanitizePlainText(displayName, 60) || 'Player',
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

  const { data, error } = await client
    .from('activity_posts')
    .select('id, user_id, username, display_name, title, body, rom_hash, system_id, payload, created_at')
    .eq('post_type', 'cheat_code')
    .eq('rom_hash', romHash.toLowerCase())
    .eq('visibility', 'public')
    .order('created_at', { ascending: false })
    .limit(25);

  if (error || !data) return [];

  return data
    .map((row) => {
      const p = (row.payload && typeof row.payload === 'object' ? row.payload : {}) as Record<string, unknown>;
      const codeValue = typeof p.codeValue === 'string' ? p.codeValue : '';
      if (!codeValue) return null;
      return {
        id: row.id,
        userId: row.user_id,
        username: row.username,
        displayName: row.display_name,
        romHash: String(row.rom_hash || romHash),
        systemId: (row.system_id as SystemId) || 'gba',
        name: typeof p.name === 'string' ? p.name : row.title,
        codeFormat: typeof p.codeFormat === 'string' ? p.codeFormat : 'Action Replay',
        codeValue,
        notes: row.body || undefined,
        createdAt: row.created_at,
      } as CommunityCheatCode;
    })
    .filter((item): item is CommunityCheatCode => item !== null);
}

