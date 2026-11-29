import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { SaveSlotRecord } from './emulatorLogic';
import type { CloudRomRecord } from './platformTypes';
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

export async function fetchCloudSaves(
  user: User,
  romHash?: string,
  hydrateBucketPayloads = false
): Promise<SaveSlotRecord[]> {
  const client = await getSupabaseClientAsync();
  if (!client) return [];

  let query = client
    .from('save_slots')
    .select('*')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });

  if (romHash) {
    query = query.eq('rom_hash', romHash);
  }

  const { data, error } = await query;
  if (error || !data) return [];

  const shouldHydrate = hydrateBucketPayloads || Boolean(romHash);
  const records: SaveSlotRecord[] = await Promise.all(
    data.map(async (row) => {
      let payloadBase64: string = row.payload_base64 || '';
      if (!payloadBase64 && row.storage_path && shouldHydrate) {
        const fetched = await downloadSavePayloadFromBucket(row.storage_path).catch(() => null);
        if (fetched) payloadBase64 = fetched;
      }
      return {
        id: `${row.rom_hash}:${row.save_type}:${row.slot_number}`,
        romHash: row.rom_hash,
        romTitle: row.rom_title,
        systemId: row.system_id as SystemId,
        slotNumber: row.slot_number,
        slotLabel: row.slot_label || undefined,
        saveType: row.save_type,
        payloadBase64,
        byteSize: row.byte_size,
        checksum: row.checksum,
        deviceLabel: row.device_label || 'Cloud Device',
        thumbnailDataUrl: row.thumbnail_data_url || undefined,
        updatedAt: row.updated_at,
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

  const { error } = await client.from('cheats').upsert({
    id: cheat.id,
    user_id: user.id,
    rom_hash: cheat.romHash,
    system_id: cheat.systemId,
    name: cheat.name,
    code_format: cheat.codeFormat,
    code_value: cheat.codeValue,
    enabled: cheat.enabled,
    created_at: cheat.createdAt,
  });

  if (error) return { ok: false, error: 'Could not sync cheat entry.' };
  return { ok: true };
}

export async function fetchCloudCheats(user: User, romHash?: string): Promise<CloudCheatRecord[]> {
  const client = await getSupabaseClientAsync();
  if (!client) return [];

  let query = client.from('cheats').select('*').eq('user_id', user.id);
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

  const uploadedAt = new Date().toISOString();
  const title = params.title.slice(0, 160);
  const filename = params.filename.slice(0, 200);
  const regionHint = params.regionHint.slice(0, 40);
  const deviceLabel = params.deviceLabel.slice(0, 60);

  const { error: dbErr } = await client.from('cloud_rom_vault').upsert(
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
      uploaded_at: uploadedAt,
    },
    { onConflict: 'user_id,rom_hash' }
  );

  if (dbErr) {
    return { ok: false, error: 'Could not index cartridge in Cloud Vault database.' };
  }

  return {
    ok: true,
    cloudRom: {
      id: `rom-${safeHash.slice(0, 12)}`,
      romHash: safeHash,
      title,
      filename,
      systemId: params.systemId,
      fileSizeBytes: params.buffer.byteLength,
      regionHint,
      uploadedAt,
      deviceLabel,
    },
  };
}

export async function fetchRemoteCloudRoms(user: User): Promise<CloudRomRecord[]> {
  const client = await getSupabaseClientAsync();
  if (!client) return [];

  const { data, error } = await client
    .from('cloud_rom_vault')
    .select('*')
    .eq('user_id', user.id)
    .order('uploaded_at', { ascending: false });

  if (error || !data) return [];

  return data.map((row) => ({
    id: `rom-${String(row.rom_hash).slice(0, 12)}`,
    romHash: String(row.rom_hash).toLowerCase(),
    title: row.title || row.filename || 'Untitled Cartridge',
    filename: row.filename || `${row.rom_hash}.bin`,
    systemId: row.system_id as SystemId,
    fileSizeBytes: Number(row.file_size_bytes) || 0,
    regionHint: row.region_hint || 'Unknown Region',
    uploadedAt: row.uploaded_at || new Date().toISOString(),
    deviceLabel: row.device_label || 'Cloud Device',
  }));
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

