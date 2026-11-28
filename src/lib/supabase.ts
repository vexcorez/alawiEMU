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

const CLOUD_ENDPOINT = import.meta.env.VITE_SUPABASE_URL?.trim() || '';
const CLOUD_PUBLIC_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || '';

export const isSupabaseConfigured = Boolean(
  CLOUD_ENDPOINT.startsWith('https://') && CLOUD_PUBLIC_KEY.length > 16
);

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!clientInstance) {
    clientInstance = createClient(CLOUD_ENDPOINT, CLOUD_PUBLIC_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return clientInstance;
}

export async function getCurrentSupabaseUser(): Promise<User | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getUser();
  return data.user ?? null;
}

export async function getCurrentCloudAccessToken(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function signInSupabase(
  email: string,
  password: string
): Promise<{ user: User | null; accessToken: string | null; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) {
    return { user: null, accessToken: null, error: null };
  }
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) return { user: null, accessToken: null, error: error.message };
  return {
    user: data.user,
    accessToken: data.session?.access_token ?? null,
    error: null,
  };
}

export async function signUpSupabase(
  email: string,
  password: string,
  displayName?: string
): Promise<{ user: User | null; accessToken: string | null; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) {
    return { user: null, accessToken: null, error: null };
  }
  const cleanName = (displayName || '').trim().slice(0, 60) || 'Player';
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: {
      data: { display_name: cleanName },
    },
  });
  if (error) return { user: null, accessToken: null, error: error.message };

  if (data.user && data.session) {
    await client
      .from('profiles')
      .upsert({
        id: data.user.id,
        display_name: cleanName,
        updated_at: new Date().toISOString(),
      })
      .then(() => {});
  }

  return {
    user: data.user,
    accessToken: data.session?.access_token ?? null,
    error: null,
  };
}

export function onSupabaseAuthStateChange(callback: (user: User | null) => void): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    callback(session?.user ?? null);
  });
  return () => data.subscription.unsubscribe();
}

export async function signOutSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.auth.signOut().catch(() => {});
}

export async function pushSaveToSupabase(
  user: User,
  save: SaveSlotRecord
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Remote cloud sync unavailable.' };

  try {
    const valRes = await fetch('/api/validate/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        romHash: save.romHash,
        romTitle: save.romTitle,
        systemId: save.systemId,
        slotNumber: save.slotNumber,
        saveType: save.saveType,
        byteSize: save.byteSize,
        checksum: save.checksum,
      }),
    });
    if (!valRes.ok) {
      const errData = await valRes.json().catch(() => ({}));
      return {
        ok: false,
        error: errData.errors?.[0] || 'Save payload validation failed.',
      };
    }
  } catch {
    // Allow graceful offline fallback
  }

  const { error } = await client.from('save_slots').upsert(
    {
      user_id: user.id,
      rom_hash: save.romHash,
      rom_title: save.romTitle,
      system_id: save.systemId,
      slot_number: save.slotNumber,
      save_type: save.saveType,
      payload_base64: save.payloadBase64,
      byte_size: save.byteSize,
      checksum: save.checksum,
      device_label: save.deviceLabel,
      thumbnail_data_url: save.thumbnailDataUrl ?? null,
      updated_at: save.updatedAt,
    },
    { onConflict: 'user_id,rom_hash,slot_number,save_type' }
  );

  if (error) return { ok: false, error: 'Could not sync save to cloud vault.' };
  return { ok: true };
}

export async function fetchCloudSaves(user: User, romHash?: string): Promise<SaveSlotRecord[]> {
  const client = getSupabaseClient();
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

  return data.map((row) => ({
    id: `${row.rom_hash}:${row.save_type}:${row.slot_number}`,
    romHash: row.rom_hash,
    romTitle: row.rom_title,
    systemId: row.system_id as SystemId,
    slotNumber: row.slot_number,
    slotLabel: row.slot_label || undefined,
    saveType: row.save_type,
    payloadBase64: row.payload_base64 || '',
    byteSize: row.byte_size,
    checksum: row.checksum,
    deviceLabel: row.device_label || 'Cloud Device',
    thumbnailDataUrl: row.thumbnail_data_url || undefined,
    updatedAt: row.updated_at,
    syncStatus: 'synced',
  }));
}

export async function deleteCloudSave(user: User, save: SaveSlotRecord): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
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
  const client = getSupabaseClient();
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
  const client = getSupabaseClient();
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
): Promise<{ ok: boolean; cloudRom?: CloudRomRecord }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false };
  const safeHash = params.romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (safeHash.length < 16) return { ok: false };

  const storagePath = `${user.id}/${safeHash}.bin`;
  const { error: uploadErr } = await client.storage
    .from('rom-binaries')
    .upload(storagePath, params.buffer, {
      contentType: 'application/octet-stream',
      upsert: true,
    });
  if (uploadErr) return { ok: false };

  const uploadedAt = new Date().toISOString();
  const title = params.title.slice(0, 160);
  const filename = params.filename.slice(0, 200);
  const regionHint = params.regionHint.slice(0, 40);
  const deviceLabel = params.deviceLabel.slice(0, 60);

  await client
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
        uploaded_at: uploadedAt,
      },
      { onConflict: 'user_id,rom_hash' }
    )
    .then(() => {});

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
  const client = getSupabaseClient();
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
  const client = getSupabaseClient();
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
  const client = getSupabaseClient();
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

