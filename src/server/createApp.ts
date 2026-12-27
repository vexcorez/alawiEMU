import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { validateCheatCode, validateSavePayload, type SaveSlotRecord } from '../lib/emulatorLogic.ts';
import {
  DEFAULT_COMPANION_CONFIG,
  type GameSessionRecord,
  type PublicProfileSummary,
  type SaveSlotBackupRecord,
  type UserCollection,
} from '../lib/platformTypes.ts';
import {
  ACCEPTED_ROM_EXTENSIONS,
  CONSOLE_SYSTEMS,
  type CheatFormat,
  type SystemId,
} from '../lib/systems.ts';
import {
  addActivityComment,
  authenticateAccount,
  commitCloudSaveWithBackup,
  createAccount,
  deleteCloudRomRecord,
  deleteCloudSaveForUser,
  deleteGameSavesByRom,
  deleteUserAccountData,
  getCloudRomRecord,
  getCommunityFeed,
  getExploreData,
  getPublicProfile,
  getUserWorkspaceState,
  manageCollection,
  recordGameSession,
  restoreSaveBackupForUser,
  toggleActivityLike,
  toggleFollowUser,
  updateProfile,
  upsertCloudRomRecord,
  upsertExternalAccount,
  upsertGameMetadata,
  verifySessionToken,
} from './platformStore.ts';

const ROMS_STORAGE_ROOT = process.env.VERCEL
  ? path.resolve('/tmp', 'alawiemu-roms')
  : path.resolve(process.cwd(), '.alawiemu-roms');
const MAX_CLOUD_ROM_BYTES = 128 * 1024 * 1024; // 128 MB max per ROM binary
const ACCEPTED_EXT_SET = new Set(ACCEPTED_ROM_EXTENSIONS.map((e) => e.toLowerCase()));

function extractBearer(req: express.Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

function getAuthenticatedUserId(req: express.Request): string | null {
  return verifySessionToken(extractBearer(req));
}

function resolveConfinedRomPath(userId: string, romHash: string): string | null {
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(userId)) return null;
  if (!/^[a-fA-F0-9]{16,128}$/.test(romHash)) return null;
  const safeHash = romHash.toLowerCase();
  const userDir = path.resolve(ROMS_STORAGE_ROOT, userId);
  const filePath = path.resolve(userDir, `${safeHash}.bin`);
  if (!userDir.startsWith(`${ROMS_STORAGE_ROOT}${path.sep}`)) return null;
  if (!filePath.startsWith(`${userDir}${path.sep}`)) return null;
  return filePath;
}

function computeServerRomSampleHash(buf: Buffer): string {
  const sample = buf.byteLength > 2 * 1024 * 1024 ? buf.subarray(0, 2 * 1024 * 1024) : buf;
  return crypto.createHash('sha256').update(sample).digest('hex').slice(0, 32);
}

function safeDecodeHeader(val: string | string[] | undefined, fallback: string, maxLen: number): string {
  const raw = Array.isArray(val) ? val[0] : val;
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return decodeURIComponent(raw).trim().slice(0, maxLen) || fallback;
  } catch {
    return raw.trim().slice(0, maxLen) || fallback;
  }
}

function safeDecodeParam(raw: string | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
}

const OPTIONAL_CLOUD_SAVE_COLUMNS = ['slot_label', 'storage_path', 'thumbnail_data_url'] as const;

async function mirrorSaveToRemoteCloud(userId: string, save: SaveSlotRecord): Promise<boolean> {
  if (!isUuid(userId)) return false;
  const { url, serviceKey } = getCloudConfig();
  if (!url.startsWith('https://') || serviceKey.length <= 16) return false;

  const client = createServerCloudClient(url, serviceKey);
  const safeHash = save.romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  let storagePath: string | null = null;
  let inlinePayload: string | null = save.payloadBase64;

  if (save.byteSize > 1_500_000 && save.payloadBase64) {
    const bytes = Buffer.from(save.payloadBase64, 'base64');
    const candidatePath = `${userId}/${safeHash}/${save.saveType}_slot${save.slotNumber}.bin`;
    const { error: uploadErr } = await client.storage
      .from('rom-saves')
      .upload(candidatePath, bytes, { contentType: 'application/octet-stream', upsert: true });
    if (!uploadErr) {
      storagePath = candidatePath;
      inlinePayload = null;
    } else if (save.byteSize > 4_000_000) {
      return false;
    }
  }

  const defaultSlotLabel =
    save.saveType === 'sram'
      ? 'In-Game Save'
      : save.saveType === 'autosave'
        ? 'Auto-Save'
        : `Slot 0${save.slotNumber}`;
  const cleanSlotLabel = (save.slotLabel || '').trim().slice(0, 80) || defaultSlotLabel;

  let attemptPayload: Record<string, unknown> = {
    user_id: userId,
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

  for (let attempt = 0; attempt < 3; attempt++) {
    const { error } = await client
      .from('save_slots')
      .upsert(attemptPayload, { onConflict: 'user_id,rom_hash,slot_number,save_type' });
    if (!error) return true;
    const msg = (error.message || '').toLowerCase();
    const missing = OPTIONAL_CLOUD_SAVE_COLUMNS.filter((c) => msg.includes(c) && c in attemptPayload);
    if (missing.length > 0) {
      const next = { ...attemptPayload };
      for (const c of missing) delete next[c];
      attemptPayload = next;
      continue;
    }
    if (msg.includes('on conflict') || msg.includes('constraint')) {
      const existing = await client
        .from('save_slots')
        .select('id')
        .eq('user_id', userId)
        .eq('rom_hash', save.romHash)
        .eq('slot_number', save.slotNumber)
        .eq('save_type', save.saveType)
        .maybeSingle();
      if (existing.data?.id) {
        const upd = await client.from('save_slots').update(attemptPayload).eq('id', existing.data.id);
        return !upd.error;
      }
      const ins = await client.from('save_slots').insert(attemptPayload);
      return !ins.error;
    }
    return false;
  }
  return false;
}

async function syncAchievementsAdmin(
  userId: string,
  achievements: Array<{ achievementId: string; unlockedAt?: string }>,
  milestones: Array<{ milestoneId: string; reachedAt?: string }> = []
): Promise<void> {
  if (!isUuid(userId)) return;
  if (achievements.length === 0 && milestones.length === 0) return;
  const { url, serviceKey } = getCloudConfig();
  if (!url.startsWith('https://') || serviceKey.length <= 16) return;
  const client = createServerCloudClient(url, serviceKey);

  if (achievements.length > 0) {
    const existing = await client
      .from('user_achievements')
      .select('achievement_id')
      .eq('user_id', userId);
    const have = new Set(
      ((existing.data || []) as Array<{ achievement_id: string }>).map((r) => r.achievement_id)
    );
    const missing = achievements.filter((a) => a.achievementId && !have.has(a.achievementId));
    if (missing.length > 0) {
      await client
        .from('user_achievements')
        .insert(
          missing.map((a) => ({
            user_id: userId,
            achievement_id: a.achievementId,
            unlocked_at: a.unlockedAt || new Date().toISOString(),
          }))
        )
        .then(() => {}, () => {});
    }
  }

  if (milestones.length > 0) {
    const existingM = await client
      .from('user_milestones')
      .select('milestone_id')
      .eq('user_id', userId);
    const haveM = new Set(
      ((existingM.data || []) as Array<{ milestone_id: string }>).map((r) => r.milestone_id)
    );
    const missingM = milestones.filter((m) => m.milestoneId && !haveM.has(m.milestoneId));
    if (missingM.length > 0) {
      await client
        .from('user_milestones')
        .insert(
          missingM.map((m) => ({
            user_id: userId,
            milestone_id: m.milestoneId,
            reached_at: m.reachedAt || new Date().toISOString(),
          }))
        )
        .then(() => {}, () => {});
    }
  }
}

async function hydrateWorkspaceFromSupabase(
  userId: string,
  state: NonNullable<ReturnType<typeof getUserWorkspaceState>>
): Promise<NonNullable<ReturnType<typeof getUserWorkspaceState>>> {
  if (!isUuid(userId)) return state;
  const { url, serviceKey } = getCloudConfig();
  if (!url.startsWith('https://') || serviceKey.length <= 16) return state;

  const client = createServerCloudClient(url, serviceKey);
  const [
    profileRes,
    vaultRes,
    libRes,
    achRes,
    milRes,
    remoteSaves,
    sessionsRes,
    colsRes,
    colGamesRes,
    backupsRes,
  ] = await Promise.all([
    client
      .from('profiles')
      .select(
        'username, display_name, bio, favorite_consoles, favorite_games, performance_preset, preferred_shader, profile_visibility, show_activity, show_currently_playing, show_stats, companion_config'
      )
      .eq('id', userId)
      .maybeSingle(),
    client
      .from('cloud_rom_vault')
      .select('rom_hash, title, filename, system_id, file_size_bytes, region_hint, uploaded_at, device_label')
      .eq('user_id', userId)
      .order('uploaded_at', { ascending: false }),
    client
      .from('rom_library')
      .select(
        'rom_hash, system_id, title, custom_title, custom_artwork_url, completion_status, is_favorite, personal_rating, personal_review, personal_notes, shared_publicly, play_time_seconds, last_played_at, created_at'
      )
      .eq('user_id', userId),
    client.from('user_achievements').select('achievement_id, unlocked_at').eq('user_id', userId),
    client.from('user_milestones').select('milestone_id, reached_at').eq('user_id', userId),
    fetchRemoteCloudSavesAdmin(userId, undefined, false).catch(() => [] as SaveSlotRecord[]),
    client
      .from('game_sessions')
      .select('id, rom_hash, rom_title, system_id, duration_seconds, device_label, started_at, ended_at')
      .eq('user_id', userId)
      .order('ended_at', { ascending: false })
      .limit(100),
    client
      .from('user_collections')
      .select('id, name, description, is_public, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    client.from('collection_games').select('collection_id, rom_hash').eq('user_id', userId),
    client
      .from('save_slot_backups')
      .select('id, rom_hash, rom_title, system_id, slot_number, slot_label, save_type, byte_size, checksum, device_label, backed_up_at')
      .eq('user_id', userId)
      .order('backed_up_at', { ascending: false })
      .limit(50),
  ]);

  let nextUser = state.user;
  if (profileRes.data) {
    const p = profileRes.data as Record<string, unknown>;
    const rawCfg =
      p.companion_config && typeof p.companion_config === 'object'
        ? (p.companion_config as Record<string, unknown>)
        : {};
    nextUser = {
      ...nextUser,
      username: typeof p.username === 'string' && p.username ? p.username : nextUser.username,
      displayName: typeof p.display_name === 'string' && p.display_name ? p.display_name : nextUser.displayName,
      bio: typeof p.bio === 'string' ? p.bio : nextUser.bio,
      favoriteConsoles: Array.isArray(p.favorite_consoles)
        ? (p.favorite_consoles as SystemId[])
        : nextUser.favoriteConsoles,
      favoriteGames: Array.isArray(p.favorite_games) ? (p.favorite_games as string[]) : nextUser.favoriteGames,
      performancePreset:
        (p.performance_preset as typeof nextUser.performancePreset) || nextUser.performancePreset,
      preferredShader: (p.preferred_shader as typeof nextUser.preferredShader) || nextUser.preferredShader,
      privacy: {
        profileVisibility:
          (p.profile_visibility as typeof nextUser.privacy.profileVisibility) || nextUser.privacy.profileVisibility,
        showActivity: typeof p.show_activity === 'boolean' ? p.show_activity : nextUser.privacy.showActivity,
        showCurrentlyPlaying:
          typeof p.show_currently_playing === 'boolean'
            ? p.show_currently_playing
            : nextUser.privacy.showCurrentlyPlaying,
        showStats: typeof p.show_stats === 'boolean' ? p.show_stats : nextUser.privacy.showStats,
      },
      companion: {
        ...nextUser.companion,
        ...rawCfg,
        name:
          typeof rawCfg.name === 'string' && rawCfg.name
            ? rawCfg.name
            : nextUser.companion.name || 'Rex',
      },
      onboardingCompleted:
        typeof rawCfg.onboardingCompleted === 'boolean'
          ? rawCfg.onboardingCompleted
          : nextUser.onboardingCompleted,
      soulLinkWins: typeof rawCfg.soulLinkWins === 'number' ? rawCfg.soulLinkWins : nextUser.soulLinkWins,
      soulLinkLosses:
        typeof rawCfg.soulLinkLosses === 'number' ? rawCfg.soulLinkLosses : nextUser.soulLinkLosses,
    };
  }

  const libMap = new Map(state.games.map((g) => [g.romHash.toLowerCase(), g]));
  for (const r of (libRes.data || []) as Array<Record<string, unknown>>) {
    const hash = String(r.rom_hash || '').toLowerCase();
    if (!hash) continue;
    const prev = libMap.get(hash);
    libMap.set(hash, {
      romHash: hash,
      systemId: (String(r.system_id || prev?.systemId || 'gba') as SystemId),
      title: String(r.title || prev?.title || 'Untitled Cartridge'),
      customTitle: typeof r.custom_title === 'string' && r.custom_title ? r.custom_title : prev?.customTitle,
      customArtworkUrl:
        typeof r.custom_artwork_url === 'string' && r.custom_artwork_url
          ? r.custom_artwork_url
          : prev?.customArtworkUrl,
      status:
        (r.completion_status as 'playing' | 'completed' | 'backlog' | 'paused') ||
        prev?.status ||
        'playing',
      favorite: typeof r.is_favorite === 'boolean' ? r.is_favorite : prev?.favorite ?? false,
      rating: typeof r.personal_rating === 'number' ? r.personal_rating : prev?.rating ?? null,
      review: typeof r.personal_review === 'string' ? r.personal_review : prev?.review || '',
      notes: typeof r.personal_notes === 'string' ? r.personal_notes : prev?.notes || '',
      sharedPublicly: typeof r.shared_publicly === 'boolean' ? r.shared_publicly : prev?.sharedPublicly ?? false,
      playTimeSeconds: Math.max(Number(r.play_time_seconds) || 0, prev?.playTimeSeconds || 0),
      lastPlayedAt: String(r.last_played_at || prev?.lastPlayedAt || new Date().toISOString()),
      addedAt: String(r.created_at || prev?.addedAt || new Date().toISOString()),
      updatedAt: String(r.last_played_at || prev?.updatedAt || new Date().toISOString()),
    });
  }

  const cloudRomMap = new Map(state.cloudRoms.map((c) => [c.romHash.toLowerCase(), c]));
  for (const r of (vaultRes.data || []) as Array<Record<string, unknown>>) {
    const hash = String(r.rom_hash || '').toLowerCase();
    if (!hash) continue;
    const lib = libMap.get(hash);
    cloudRomMap.set(hash, {
      id: `rom-${hash.slice(0, 12)}`,
      romHash: hash,
      title: String(r.title || r.filename || 'Untitled Cartridge'),
      customTitle: lib?.customTitle,
      coverUrl: lib?.customArtworkUrl,
      metadata: lib,
      filename: String(r.filename || `${hash}.bin`),
      systemId: (String(r.system_id || 'gba') as SystemId),
      fileSizeBytes: Number(r.file_size_bytes) || 0,
      regionHint: String(r.region_hint || 'Unknown Region'),
      uploadedAt: String(r.uploaded_at || new Date().toISOString()),
      updatedAt: String(lib?.lastPlayedAt || r.uploaded_at || new Date().toISOString()),
      deviceLabel: String(r.device_label || 'Cloud Device'),
    });
  }

  const achMap = new Map(state.achievements.map((a) => [a.achievementId, a]));
  for (const a of (achRes.data || []) as Array<{ achievement_id: string; unlocked_at: string }>) {
    if (a.achievement_id && !achMap.has(a.achievement_id)) {
      achMap.set(a.achievement_id, { achievementId: a.achievement_id, unlockedAt: a.unlocked_at });
    }
  }

  const milMap = new Map(state.milestones.map((m) => [m.milestoneId, m]));
  for (const m of (milRes.data || []) as Array<{ milestone_id: string; reached_at: string }>) {
    if (m.milestone_id && !milMap.has(m.milestone_id)) {
      milMap.set(m.milestone_id, { milestoneId: m.milestone_id, reachedAt: m.reached_at });
    }
  }

  const savesMap = new Map(state.saves.map((s) => [s.id, s]));
  for (const s of remoteSaves) {
    const prev = savesMap.get(s.id);
    if (!prev || Date.parse(s.updatedAt) >= Date.parse(prev.updatedAt)) {
      savesMap.set(s.id, s);
    }
  }

  const sessionsMap = new Map<string, GameSessionRecord>(state.sessions.map((s) => [s.id, s]));
  for (const s of (sessionsRes.data || []) as Array<Record<string, unknown>>) {
    const sid = String(s.id || '');
    if (!sid || sessionsMap.has(sid)) continue;
    sessionsMap.set(sid, {
      id: sid,
      romHash: String(s.rom_hash || '').toLowerCase(),
      romTitle: String(s.rom_title || 'Untitled Game'),
      systemId: (String(s.system_id || 'gba') as SystemId),
      durationSeconds: Number(s.duration_seconds) || 0,
      deviceLabel: String(s.device_label || 'Cloud Device'),
      startedAt: String(s.started_at || s.ended_at || new Date().toISOString()),
      endedAt: String(s.ended_at || s.started_at || new Date().toISOString()),
    });
  }
  const mergedSessions = Array.from(sessionsMap.values()).sort(
    (a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt)
  );

  const hashesByColId = new Map<string, string[]>();
  for (const cg of (colGamesRes.data || []) as Array<{ collection_id?: string; rom_hash?: string }>) {
    const cid = String(cg.collection_id || '');
    const rh = String(cg.rom_hash || '').toLowerCase();
    if (!cid || !rh) continue;
    const arr = hashesByColId.get(cid) ?? [];
    if (!arr.includes(rh)) arr.push(rh);
    hashesByColId.set(cid, arr);
  }
  const colsByName = new Map<string, UserCollection>(
    state.collections.map((c) => [c.name.toLowerCase(), c])
  );
  for (const c of (colsRes.data || []) as Array<Record<string, unknown>>) {
    const cid = String(c.id || '');
    const name = String(c.name || '').trim();
    if (!cid || !name) continue;
    const remoteHashes = hashesByColId.get(cid) ?? [];
    const existing = colsByName.get(name.toLowerCase());
    if (existing) {
      const unionHashes = Array.from(new Set([...existing.romHashes, ...remoteHashes]));
      colsByName.set(name.toLowerCase(), { ...existing, romHashes: unionHashes });
    } else {
      colsByName.set(name.toLowerCase(), {
        id: cid,
        name,
        description: String(c.description || ''),
        isPublic: Boolean(c.is_public),
        romHashes: remoteHashes,
        createdAt: String(c.created_at || new Date().toISOString()),
      });
    }
  }
  const mergedCollections = Array.from(colsByName.values()).sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );

  const backupsMap = new Map<string, SaveSlotBackupRecord>(state.saveBackups.map((b) => [b.id, b]));
  for (const b of (backupsRes.data || []) as Array<Record<string, unknown>>) {
    const bid = String(b.id || '');
    if (!bid || backupsMap.has(bid)) continue;
    const rh = String(b.rom_hash || '');
    const st = String(b.save_type || 'state') as 'sram' | 'state' | 'autosave';
    const sn = Number(b.slot_number) || 0;
    backupsMap.set(bid, {
      id: bid,
      slotId: `${rh}:${st}:${sn}`,
      romHash: rh,
      romTitle: String(b.rom_title || 'Untitled'),
      systemId: (String(b.system_id || 'gba') as SystemId),
      slotNumber: sn,
      slotLabel: String(b.slot_label || `Slot 0${sn}`),
      saveType: st,
      payloadBase64: '',
      byteSize: Number(b.byte_size) || 0,
      checksum: String(b.checksum || ''),
      deviceLabel: String(b.device_label || 'Cloud Device'),
      backedUpAt: String(b.backed_up_at || new Date().toISOString()),
    });
  }
  const mergedBackups = Array.from(backupsMap.values()).sort(
    (a, b) => Date.parse(b.backedUpAt) - Date.parse(a.backedUpAt)
  );

  return {
    ...state,
    user: nextUser,
    games: Array.from(libMap.values()),
    cloudRoms: Array.from(cloudRomMap.values()),
    achievements: Array.from(achMap.values()),
    milestones: Array.from(milMap.values()),
    saves: Array.from(savesMap.values()),
    sessions: mergedSessions,
    collections: mergedCollections,
    saveBackups: mergedBackups,
  };
}

async function fetchRemoteCloudSavesAdmin(
  userId: string,
  romHash?: string,
  includePayload = false
): Promise<SaveSlotRecord[]> {
  if (!isUuid(userId)) return [];
  const { url, serviceKey } = getCloudConfig();
  if (!url.startsWith('https://') || serviceKey.length <= 16) return [];

  const client = createServerCloudClient(url, serviceKey);
  const hydrate = includePayload || Boolean(romHash);
  let selectCols = [
    'rom_hash',
    'rom_title',
    'system_id',
    'slot_number',
    'slot_label',
    'save_type',
    ...(hydrate ? ['payload_base64'] : []),
    'storage_path',
    'byte_size',
    'checksum',
    'device_label',
    'thumbnail_data_url',
    'updated_at',
  ];

  let rows: Array<Record<string, unknown>> | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let query = client
      .from('save_slots')
      .select(selectCols.join(', '))
      .eq('user_id', userId)
      .order('updated_at', { ascending: false });
    if (romHash) query = query.eq('rom_hash', romHash);
    const { data, error } = await query;
    if (!error && data) {
      rows = data as unknown as Array<Record<string, unknown>>;
      break;
    }
    const msg = (error?.message || '').toLowerCase();
    const missing = OPTIONAL_CLOUD_SAVE_COLUMNS.filter((c) => msg.includes(c) && selectCols.includes(c));
    if (missing.length === 0) break;
    selectCols = selectCols.filter(
      (c) => !missing.includes(c as (typeof OPTIONAL_CLOUD_SAVE_COLUMNS)[number])
    );
  }
  if (!rows) return [];

  return Promise.all(
    rows.map(async (row) => {
      let payloadBase64 = typeof row.payload_base64 === 'string' ? row.payload_base64 : '';
      const storagePath = typeof row.storage_path === 'string' ? row.storage_path : '';
      if (!payloadBase64 && storagePath && hydrate) {
        const { data, error } = await client.storage.from('rom-saves').download(storagePath);
        if (!error && data) {
          payloadBase64 = Buffer.from(await data.arrayBuffer()).toString('base64');
        }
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
        thumbnailDataUrl: typeof row.thumbnail_data_url === 'string' ? row.thumbnail_data_url : undefined,
        updatedAt: String(row.updated_at || new Date().toISOString()),
        syncStatus: 'synced' as const,
      };
    })
  );
}

function createAuthRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim() ||
      req.ip ||
      req.socket.remoteAddress ||
      'unknown';
    const now = Date.now();
    const recent = (hits.get(clientIp) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= maxRequests) {
      hits.set(clientIp, recent);
      res.status(429).json({ error: 'Too many authentication attempts. Try again shortly.' });
      return;
    }
    recent.push(now);
    hits.set(clientIp, recent);
    if (hits.size > 1000) {
      for (const [k, times] of hits.entries()) {
        if (times.every((t) => now - t >= windowMs)) hits.delete(k);
      }
    }
    next();
  };
}

function cleanEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

function findEnvBySuffix(suffixes: string[]): string {
  for (const key of Object.keys(process.env)) {
    const upper = key.toUpperCase();
    if (suffixes.some((suffix) => upper === suffix || upper.endsWith(`_${suffix}`))) {
      const val = cleanEnvValue(process.env[key]);
      if (val) return val;
    }
  }
  return '';
}

function getCloudConfig(): { url: string; anonKey: string; serviceKey: string } {
  let url = (
    cleanEnvValue(process.env.VITE_SUPABASE_URL) ||
    cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL) ||
    cleanEnvValue(process.env.SUPABASE_URL) ||
    cleanEnvValue(process.env.SUPABASE_PROJECT_URL) ||
    cleanEnvValue(process.env.PUBLIC_SUPABASE_URL) ||
    findEnvBySuffix(['SUPABASE_URL', 'SUPABASE_PROJECT_URL'])
  ).replace(/\/$/, '');

  if (url && !url.startsWith('http://') && !url.startsWith('https://') && url.includes('.supabase.')) {
    url = `https://${url}`;
  }

  const anonKey =
    cleanEnvValue(process.env.VITE_SUPABASE_ANON_KEY) ||
    cleanEnvValue(process.env.VITE_SUPABASE_PUBLISHABLE_KEY) ||
    cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
    cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY) ||
    cleanEnvValue(process.env.SUPABASE_ANON_KEY) ||
    cleanEnvValue(process.env.SUPABASE_PUBLISHABLE_KEY) ||
    findEnvBySuffix([
      'SUPABASE_ANON_KEY',
      'SUPABASE_PUBLISHABLE_KEY',
      'SUPABASE_PUBLISHABLE_DEFAULT_KEY',
    ]);

  const serviceKey =
    cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY) ||
    cleanEnvValue(process.env.SUPABASE_SECRET_KEY) ||
    cleanEnvValue(process.env.SUPABASE_SERVICE_KEY) ||
    findEnvBySuffix(['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_KEY']);

  return { url, anonKey, serviceKey };
}

function buildSafeProfileUsername(raw: string | undefined, fallback: string, userId: string): string {
  const base = (raw || fallback || 'player')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 20);
  if (base.length >= 3) return base;
  return `player_${userId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6) || '001'}`;
}

function sanitizeCloudError(raw: string | undefined, fallback: string): string {
  const cleaned = (raw || '').replace(/supabase/gi, 'cloud database').trim();
  return cleaned || fallback;
}

function createServerCloudClient(url: string, key: string, accessToken?: string): SupabaseClient {
  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    ...(accessToken
      ? {
          global: {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          },
        }
      : {}),
  });
}

async function upsertRemoteProfileRow(params: {
  client: SupabaseClient;
  userId: string;
  displayName: string;
  username?: string;
}): Promise<{ ok: boolean; username?: string; displayName?: string; error?: string }> {
  const cleanUsername = buildSafeProfileUsername(params.username, params.displayName, params.userId);
  const cleanDisplayName = params.displayName.trim().slice(0, 60) || 'Player';
  const nowIso = new Date().toISOString();
  const payload = {
    id: params.userId,
    username: cleanUsername,
    display_name: cleanDisplayName,
    favorite_consoles: [] as string[],
    favorite_games: [] as string[],
    companion_config: DEFAULT_COMPANION_CONFIG,
    updated_at: nowIso,
  };

  try {
    const existing = await params.client
      .from('profiles')
      .select('id, username, display_name')
      .eq('id', params.userId)
      .maybeSingle();

    if (existing.data?.id) {
      const updated = await params.client
        .from('profiles')
        .update({ username: cleanUsername, display_name: cleanDisplayName, updated_at: nowIso })
        .eq('id', params.userId)
        .select('id, username, display_name')
        .single();
      if (!updated.error && updated.data?.id) {
        return {
          ok: true,
          username: String(updated.data.username || cleanUsername),
          displayName: String(updated.data.display_name || cleanDisplayName),
        };
      }
    }

    const first = await params.client
      .from('profiles')
      .upsert(payload, { onConflict: 'id' })
      .select('id, username, display_name')
      .single();

    if (!first.error && first.data?.id) {
      return {
        ok: true,
        username: String(first.data.username || cleanUsername),
        displayName: String(first.data.display_name || cleanDisplayName),
      };
    }

    const errText = `${first.error?.code || ''} ${first.error?.message || ''}`.toLowerCase();
    // Retry once with a short unique suffix if username collided with another account
    if (errText.includes('23505') || errText.includes('duplicate') || errText.includes('unique')) {
      const suffixed = `${cleanUsername.slice(0, 17)}_${params.userId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6)}`;
      const retry = await params.client
        .from('profiles')
        .upsert({ ...payload, username: suffixed }, { onConflict: 'id' })
        .select('id, username, display_name')
        .single();
      if (!retry.error && retry.data?.id) {
        return {
          ok: true,
          username: String(retry.data.username || suffixed),
          displayName: String(retry.data.display_name || cleanDisplayName),
        };
      }
      return {
        ok: false,
        error: sanitizeCloudError(
          retry.error?.message,
          'Could not save your profile row in the cloud database.'
        ),
      };
    }

    return {
      ok: false,
      error: sanitizeCloudError(
        first.error?.message,
        'Could not save your profile row in the cloud database.'
      ),
    };
  } catch (err) {
    return {
      ok: false,
      error: sanitizeCloudError(
        err instanceof Error ? err.message : undefined,
        'Could not reach the cloud database while saving your profile.'
      ),
    };
  }
}

async function fetchRemoteProfileRow(params: {
  client: SupabaseClient;
  userId: string;
}): Promise<{ username?: string; display_name?: string } | null> {
  try {
    const { data, error } = await params.client
      .from('profiles')
      .select('username, display_name')
      .eq('id', params.userId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      username: typeof data.username === 'string' ? data.username : undefined,
      display_name: typeof data.display_name === 'string' ? data.display_name : undefined,
    };
  } catch {
    return null;
  }
}

async function ensureServerAccountHydrated(userId: string): Promise<boolean> {
  if (getUserWorkspaceState(userId)) return true;
  if (!isUuid(userId)) return false;

  const { url, serviceKey } = getCloudConfig();
  if (!url.startsWith('https://') || serviceKey.length <= 16) return false;

  try {
    const adminClient = createServerCloudClient(url, serviceKey);
    const [profileRow, authUserRes] = await Promise.all([
      fetchRemoteProfileRow({ client: adminClient, userId }),
      adminClient.auth.admin.getUserById(userId).catch(() => ({ data: { user: null }, error: null })),
    ]);

    const authUser = authUserRes?.data?.user ?? null;
    if (!profileRow && !authUser) return false;

    const meta = (authUser?.user_metadata ?? {}) as { display_name?: string; username?: string };
    const email = authUser?.email || `${userId.slice(0, 8)}@users.alawiemu.local`;
    const displayName =
      profileRow?.display_name || meta.display_name || email.split('@')[0] || 'Player';
    const username = profileRow?.username || meta.username;

    upsertExternalAccount({
      externalId: userId,
      email,
      displayName,
      username,
    });
    return Boolean(getUserWorkspaceState(userId));
  } catch {
    return false;
  }
}

interface ProvisionedCloudAccount {
  userId?: string;
  username?: string;
  displayName?: string;
  cloudSession?: { accessToken: string; refreshToken: string };
  alreadyExists?: boolean;
  error?: string;
}

async function provisionCloudAuthAndProfile(params: {
  email: string;
  password: string;
  displayName: string;
  username?: string;
}): Promise<ProvisionedCloudAccount> {
  const { url, anonKey, serviceKey } = getCloudConfig();
  if (!url || !url.startsWith('https://') || (!serviceKey && !anonKey)) {
    return {
      error:
        'Cloud database is not configured on this server yet. Add your database URL and API keys in environment variables and redeploy.',
    };
  }

  let lastError: string | undefined;

  // Path A: Admin API with service role / secret key (instant email confirmation + guaranteed verified profile row)
  if (serviceKey) {
    try {
      const adminClient = createServerCloudClient(url, serviceKey);
      const { data, error } = await adminClient.auth.admin.createUser({
        email: params.email,
        password: params.password,
        email_confirm: true,
        user_metadata: {
          display_name: params.displayName,
          username: params.username || undefined,
        },
      });

      if (!error && data.user?.id) {
        const profileRes = await upsertRemoteProfileRow({
          client: adminClient,
          userId: data.user.id,
          displayName: params.displayName,
          username: params.username,
        });

        if (!profileRes.ok) {
          return {
            error: `Account auth was created, but writing to the profiles table failed: ${profileRes.error}`,
          };
        }

        let cloudSession: { accessToken: string; refreshToken: string } | undefined;
        if (anonKey) {
          const anonClient = createServerCloudClient(url, anonKey);
          const signInRes = await anonClient.auth.signInWithPassword({
            email: params.email,
            password: params.password,
          });
          if (signInRes.data.session?.access_token && signInRes.data.session?.refresh_token) {
            cloudSession = {
              accessToken: signInRes.data.session.access_token,
              refreshToken: signInRes.data.session.refresh_token,
            };
          } else if (signInRes.error) {
            return {
              error: sanitizeCloudError(
                signInRes.error.message,
                'Account was created in the database, but starting a live cloud session failed.'
              ),
            };
          }
        }

        return {
          userId: data.user.id,
          username: profileRes.username,
          displayName: profileRes.displayName,
          cloudSession,
        };
      }

      const rawMsg = error?.message || '';
      const errText = `${error?.code || ''} ${rawMsg}`.toLowerCase();
      if (error?.status === 422 || errText.includes('already') || errText.includes('exists') || errText.includes('registered')) {
        return { alreadyExists: true };
      }
      lastError = sanitizeCloudError(rawMsg, 'Cloud auth rejected account creation.');
    } catch (err) {
      lastError = sanitizeCloudError(
        err instanceof Error ? err.message : undefined,
        'Could not reach the cloud authentication service.'
      );
    }
  }

  // Path B: Public Auth signup with anon / publishable key (requires instant session so profiles + saves actually write)
  if (anonKey) {
    try {
      const anonClient = createServerCloudClient(url, anonKey);
      const { data, error } = await anonClient.auth.signUp({
        email: params.email,
        password: params.password,
        options: {
          data: {
            display_name: params.displayName,
            username: params.username || undefined,
          },
        },
      });

      if (error) {
        const errText = `${error.code || ''} ${error.message || ''}`.toLowerCase();
        if (errText.includes('already') || errText.includes('registered') || errText.includes('exists')) {
          return { alreadyExists: true };
        }
        return { error: sanitizeCloudError(error.message, 'Cloud signup failed.') };
      }

      const createdUser = data.user;
      if (createdUser && Array.isArray(createdUser.identities) && createdUser.identities.length === 0) {
        return { alreadyExists: true };
      }

      if (!createdUser?.id) {
        return { error: lastError || 'Cloud database did not return a created user ID.' };
      }

      if (!data.session?.access_token || !data.session?.refresh_token) {
        return {
          error:
            'Account was registered, but email confirmation is turned on in your database auth settings and blocked instant sign-in. Disable "Confirm email" in your auth provider settings (or add the server service key in deployment environment variables) so accounts activate immediately.',
        };
      }

      const userClient = createServerCloudClient(url, anonKey, data.session.access_token);
      const profileRes = await upsertRemoteProfileRow({
        client: userClient,
        userId: createdUser.id,
        displayName: params.displayName,
        username: params.username,
      });

      if (!profileRes.ok) {
        return {
          error: `Account auth was created, but writing to the profiles table failed: ${profileRes.error}`,
        };
      }

      return {
        userId: createdUser.id,
        username: profileRes.username,
        displayName: profileRes.displayName,
        cloudSession: {
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
        },
      };
    } catch (err) {
      lastError = sanitizeCloudError(
        err instanceof Error ? err.message : undefined,
        'Could not reach the cloud authentication service.'
      );
    }
  }

  return { error: lastError || 'Account could not be saved to the cloud database.' };
}

async function resolveEmailByRemoteUsername(username: string): Promise<string | null> {
  const { url, anonKey, serviceKey } = getCloudConfig();
  if (!url || !url.startsWith('https://')) return null;
  const clean = username.trim().replace(/^@/, '');
  if (clean.length < 2) return null;

  // Path 1: SECURITY DEFINER RPC (works with anon or publishable key)
  if (anonKey) {
    try {
      const anonClient = createServerCloudClient(url, anonKey);
      const { data, error } = await anonClient.rpc('resolve_login_email', {
        p_identifier: clean,
      });
      if (!error && typeof data === 'string' && data.includes('@')) {
        return data.trim().toLowerCase();
      }
    } catch {
      // Fall through to service key lookup
    }
  }

  // Path 2: Service role / secret key lookup on public.profiles -> auth admin user
  if (!serviceKey) return null;
  const cleanHandle = clean.toLowerCase();
  if (!/^[a-z0-9_-]{2,24}$/.test(cleanHandle)) return null;

  try {
    const adminClient = createServerCloudClient(url, serviceKey);
    const { data: rows, error } = await adminClient
      .from('profiles')
      .select('id')
      .or(`username.ilike.${cleanHandle},username.ilike.${cleanHandle}_%,display_name.ilike.${cleanHandle}`)
      .limit(1);
    if (error || !rows?.[0]?.id) return null;

    const { data: authData, error: authErr } = await adminClient.auth.admin.getUserById(rows[0].id);
    if (authErr || !authData.user?.email) return null;
    return authData.user.email.toLowerCase();
  } catch {
    return null;
  }
}

async function tryAutoConfirmExistingEmail(email: string): Promise<boolean> {
  const { url, serviceKey } = getCloudConfig();
  if (!url || !serviceKey) return false;
  try {
    const adminClient = createServerCloudClient(url, serviceKey);
    const { data, error } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 100 });
    if (error || !data?.users) return false;
    const match = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (!match?.id) return false;
    const { error: updateErr } = await adminClient.auth.admin.updateUserById(match.id, {
      email_confirm: true,
    });
    return !updateErr;
  } catch {
    return false;
  }
}

async function tryVerifyExternalPasswordLogin(
  identifier: string,
  password: string,
  deviceLabel?: string
): Promise<{
  user?: ReturnType<typeof upsertExternalAccount>['user'];
  token?: string;
  cloudSession?: { accessToken: string; refreshToken: string };
  error?: string;
} | null> {
  const { url, anonKey, serviceKey } = getCloudConfig();
  if (!url || !anonKey || !url.startsWith('https://')) return null;

  let email = identifier.trim().toLowerCase();
  if (!email.includes('@')) {
    const resolved = await resolveEmailByRemoteUsername(email);
    if (!resolved) {
      return { error: 'Invalid email, username, or password.' };
    }
    email = resolved;
  }

  try {
    const anonClient = createServerCloudClient(url, anonKey);
    let signInRes = await anonClient.auth.signInWithPassword({ email, password });

    // Auto-heal older accounts stuck in unconfirmed state if service role key is present
    const errText = `${signInRes.error?.code || ''} ${signInRes.error?.message || ''}`.toLowerCase();
    if (signInRes.error && errText.includes('confirm')) {
      const confirmed = await tryAutoConfirmExistingEmail(email);
      if (confirmed) {
        signInRes = await anonClient.auth.signInWithPassword({ email, password });
      } else {
        return {
          error:
            'Your account email has not been confirmed yet. Confirm your email or disable email confirmation in your database auth settings.',
        };
      }
    }

    if (signInRes.error || !signInRes.data.user?.id || !signInRes.data.user?.email || !signInRes.data.session) {
      return {
        error: sanitizeCloudError(signInRes.error?.message, 'Invalid email, username, or password.'),
      };
    }

    const user = signInRes.data.user;
    const session = signInRes.data.session;
    const userId = user.id;
    const userEmail = user.email!;

    const profileClient = serviceKey
      ? createServerCloudClient(url, serviceKey)
      : createServerCloudClient(url, anonKey, session.access_token);

    const profileRow = await fetchRemoteProfileRow({ client: profileClient, userId });
    const meta = (user.user_metadata ?? {}) as { display_name?: string; username?: string };
    const resolvedDisplayName =
      profileRow?.display_name || meta.display_name || userEmail.split('@')[0] || 'Player';
    const resolvedUsername = profileRow?.username || meta.username;

    let finalUsername = resolvedUsername;
    let finalDisplayName = resolvedDisplayName;

    if (!profileRow) {
      const ensured = await upsertRemoteProfileRow({
        client: profileClient,
        userId,
        displayName: resolvedDisplayName,
        username: resolvedUsername,
      });
      if (ensured.ok) {
        finalUsername = ensured.username || resolvedUsername;
        finalDisplayName = ensured.displayName || resolvedDisplayName;
      }
    }

    const bridged = upsertExternalAccount({
      externalId: userId,
      email: userEmail,
      displayName: finalDisplayName,
      username: finalUsername,
      deviceLabel,
    });

    return {
      user: bridged.user,
      token: bridged.token,
      cloudSession: {
        accessToken: session.access_token,
        refreshToken: session.refresh_token,
      },
    };
  } catch (err) {
    return {
      error: sanitizeCloudError(
        err instanceof Error ? err.message : undefined,
        'Could not reach the cloud authentication service.'
      ),
    };
  }
}

export function createApp(): express.Express {
  const app = express();
  const signupLimiter = createAuthRateLimiter(8, 15 * 60 * 1000);
  const loginLimiter = createAuthRateLimiter(15, 10 * 60 * 1000);

  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  // Standard security headers compatible with iframe embedding & Vercel deployment
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    next();
  });

  // Public health endpoint (exposes operational readiness without internal config flags)
  app.get('/api/health', (_req, res) => {
    const { url, anonKey } = getCloudConfig();
    const cloudSyncReady = Boolean(url.startsWith('https://') && anonKey.length > 16);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      status: 'operational',
      beta: true,
      cloudSyncReady,
      timestamp: new Date().toISOString(),
    });
  });

  // Public runtime cloud endpoint & publishable key (never exposes secret/service role key)
  app.get('/api/runtime-config', (_req, res) => {
    const { url, anonKey } = getCloudConfig();
    const configured = Boolean(url.startsWith('https://') && anonKey.length > 16);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      configured,
      endpoint: configured ? url : '',
      publicKey: configured ? anonKey : '',
    });
  });

  // Account creation strictly verified against remote cloud Auth + public.profiles (never creates ghost local-only accounts)
  app.post('/api/auth/signup', signupLimiter, async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const username = typeof body.username === 'string' ? body.username.trim() : undefined;
    const deviceLabel = typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (displayName.length < 2) {
      res.status(400).json({ error: 'Display name must be at least 2 characters.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const { url, anonKey, serviceKey } = getCloudConfig();
    const hasRemoteCloud = Boolean(url.startsWith('https://') && (serviceKey.length > 16 || anonKey.length > 16));

    // NEVER silently create a local/ephemeral ghost account when cloud database credentials are missing
    if (!hasRemoteCloud) {
      res.status(503).json({
        error:
          'Cloud account storage is not configured on this server yet. Add your cloud database URL and API keys to environment variables and redeploy.',
      });
      return;
    }

    const provisioned = await provisionCloudAuthAndProfile({
      email,
      password,
      displayName,
      username,
    });

    if (provisioned.alreadyExists) {
      res.status(409).json({
        error: 'An alawiEMU account with this email already exists. Try signing in instead.',
      });
      return;
    }

    if (!provisioned.userId) {
      res.status(502).json({
        error:
          provisioned.error ||
          'Could not save your account in the cloud database. Verify your environment keys and database migration.',
      });
      return;
    }

    const result = createAccount({
      id: provisioned.userId,
      email,
      password,
      displayName: provisioned.displayName || displayName,
      username: provisioned.username || username,
      deviceLabel,
    });
    if (result.error || !result.user || !result.token) {
      res.status(400).json({ error: result.error || 'Could not create account.' });
      return;
    }

    res.status(201).json({
      user: result.user,
      token: result.token,
      cloudSession: provisioned.cloudSession,
      newlyUnlocked: result.newlyUnlocked ?? [],
    });
  });

  app.post('/api/auth/login', loginLimiter, async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const identifier =
      typeof body.identifier === 'string'
        ? body.identifier
        : typeof body.email === 'string'
        ? body.email
        : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const deviceLabel = typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined;

    const { url, anonKey } = getCloudConfig();
    const hasRemoteCloud = Boolean(url.startsWith('https://') && anonKey.length > 16);

    if (!hasRemoteCloud) {
      res.status(503).json({
        error:
          'Cloud account storage is not configured on this server yet. Add your cloud database URL and API keys to environment variables and redeploy.',
      });
      return;
    }

    const external = await tryVerifyExternalPasswordLogin(identifier, password, deviceLabel);
    if (external?.user && external?.token) {
      res.json({
        user: external.user,
        token: external.token,
        cloudSession: external.cloudSession,
      });
      return;
    }

    res.status(401).json({
      error: external?.error || 'Invalid email, username, or password.',
    });
  });

  // Bridges an existing verified external auth token into the alawiEMU platform account store
  app.post('/api/auth/bridge', async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const accessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
    const deviceLabel = typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined;
    const { url, anonKey, serviceKey } = getCloudConfig();

    if (!accessToken || !url || !anonKey) {
      res.status(401).json({ error: 'Authentication session could not be verified.' });
      return;
    }

    try {
      const userClient = createServerCloudClient(url, anonKey, accessToken);
      const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
      const userData = authData?.user;
      if (authError || !userData?.id || !userData?.email) {
        res.status(401).json({ error: 'Invalid session token.' });
        return;
      }

      const profileClient = serviceKey ? createServerCloudClient(url, serviceKey) : userClient;
      const profileRow = await fetchRemoteProfileRow({
        client: profileClient,
        userId: userData.id,
      });

      const meta = (userData.user_metadata ?? {}) as { display_name?: string; username?: string };
      const resolvedDisplayName =
        profileRow?.display_name || meta.display_name || userData.email.split('@')[0] || 'Player';
      const resolvedUsername = profileRow?.username || meta.username;

      let finalDisplayName = resolvedDisplayName;
      let finalUsername = resolvedUsername;

      if (!profileRow) {
        const ensured = await upsertRemoteProfileRow({
          client: profileClient,
          userId: userData.id,
          displayName: resolvedDisplayName,
          username: resolvedUsername,
        });
        if (ensured.ok) {
          finalDisplayName = ensured.displayName || resolvedDisplayName;
          finalUsername = ensured.username || resolvedUsername;
        }
      }

      const bridged = upsertExternalAccount({
        externalId: userData.id,
        email: userData.email,
        displayName: finalDisplayName,
        username: finalUsername,
        deviceLabel,
      });
      res.json(bridged);
    } catch {
      res.status(502).json({ error: 'Account service temporarily unavailable.' });
    }
  });

  // Current authenticated user's complete workspace state
  app.get('/api/me/workspace', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    await ensureServerAccountHydrated(userId);
    const state = getUserWorkspaceState(userId);
    if (!state) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const hydrated = await hydrateWorkspaceFromSupabase(userId, state).catch(() => state);
    res.json(hydrated);
  });

  // Profile, privacy, hardware & companion updates
  app.patch('/api/me/profile', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    await ensureServerAccountHydrated(userId);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = updateProfile(userId, body);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    const { url, serviceKey } = getCloudConfig();
    if (result.user && url.startsWith('https://') && serviceKey.length > 16) {
      const adminClient = createServerCloudClient(url, serviceKey);
      await upsertRemoteProfileRow({
        client: adminClient,
        userId: result.user.id,
        displayName: result.user.displayName,
        username: result.user.username,
      });
      if (isUuid(result.user.id)) {
        await adminClient
          .from('profiles')
          .update({
            bio: result.user.bio,
            favorite_consoles: result.user.favoriteConsoles,
            favorite_games: result.user.favoriteGames,
            performance_preset: result.user.performancePreset,
            preferred_shader: result.user.preferredShader,
            profile_visibility: result.user.privacy.profileVisibility,
            show_activity: result.user.privacy.showActivity,
            show_currently_playing: result.user.privacy.showCurrentlyPlaying,
            show_stats: result.user.privacy.showStats,
            companion_config: result.user.companion,
            updated_at: new Date().toISOString(),
          })
          .eq('id', result.user.id)
          .then(() => {}, () => {});
        if (result.newlyUnlocked?.length) {
          await syncAchievementsAdmin(result.user.id, result.newlyUnlocked).catch(() => {});
        }
      }
    }
    res.json(result);
  });

  // Personal game metadata (custom titles, artwork, status, ratings, reviews, notes, sharing)
  app.post('/api/me/games', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    await ensureServerAccountHydrated(userId);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = upsertGameMetadata(userId, body);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    if (result.game && isUuid(userId)) {
      const { url, serviceKey } = getCloudConfig();
      if (url.startsWith('https://') && serviceKey.length > 16) {
        const client = createServerCloudClient(url, serviceKey);
        const safeHash = result.game.romHash.toLowerCase();
        const existing = await client
          .from('rom_library')
          .select('id')
          .eq('user_id', userId)
          .eq('rom_hash', safeHash)
          .maybeSingle();
        const row = {
          user_id: userId,
          rom_hash: safeHash,
          title: result.game.title,
          system_id: result.game.systemId,
          custom_title: result.game.customTitle || null,
          custom_artwork_url: result.game.customArtworkUrl || null,
          completion_status: result.game.status,
          is_favorite: result.game.favorite,
          personal_rating: result.game.rating,
          personal_review: result.game.review || '',
          personal_notes: result.game.notes || '',
          shared_publicly: result.game.sharedPublicly,
          play_time_seconds: result.game.playTimeSeconds,
          last_played_at: result.game.lastPlayedAt,
        };
        if (existing.data?.id) {
          await client.from('rom_library').update(row).eq('id', existing.data.id).then(() => {}, () => {});
        } else {
          await client
            .from('rom_library')
            .insert({ ...row, file_size_bytes: 0, created_at: result.game.addedAt })
            .then(() => {}, () => {});
        }
      }
      if (result.newlyUnlocked?.length) {
        await syncAchievementsAdmin(userId, result.newlyUnlocked).catch(() => {});
      }
    }
    res.json(result);
  });

  // Cloud ROM database indexer (service-role guaranteed fallback after storage upload)
  app.post('/api/me/roms/index', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    await ensureServerAccountHydrated(userId);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const romHash = String(body.romHash || '').trim().toLowerCase();
    const systemId = String(body.systemId || '').trim();
    if (!/^[a-f0-9]{16,128}$/.test(romHash) || !(systemId in CONSOLE_SYSTEMS)) {
      res.status(400).json({ error: 'Invalid cartridge hash or system.' });
      return;
    }
    const title = String(body.title || 'Untitled Cartridge').trim().slice(0, 160);
    const filename = String(body.filename || `${romHash.slice(0, 12)}.rom`).trim().slice(0, 200);
    const fileSizeBytes = Math.max(1, Number(body.fileSizeBytes) || 1);
    const regionHint = String(body.regionHint || 'Unknown Region').trim().slice(0, 40);
    const deviceLabel = String(body.deviceLabel || 'Web Browser').trim().slice(0, 60);
    const storagePath = String(body.storagePath || `${userId}/${romHash}.bin`).slice(0, 300);

    const saved = upsertCloudRomRecord(userId, {
      romHash,
      title,
      filename,
      systemId: systemId as SystemId,
      fileSizeBytes,
      regionHint,
      deviceLabel,
    });

    if (isUuid(userId)) {
      const { url, serviceKey } = getCloudConfig();
      if (url.startsWith('https://') && serviceKey.length > 16) {
        const client = createServerCloudClient(url, serviceKey);
        const now = new Date().toISOString();
        const existingVault = await client
          .from('cloud_rom_vault')
          .select('id')
          .eq('user_id', userId)
          .eq('rom_hash', romHash)
          .maybeSingle();
        const vaultRow = {
          user_id: userId,
          rom_hash: romHash,
          title,
          filename,
          system_id: systemId,
          file_size_bytes: fileSizeBytes,
          region_hint: regionHint,
          storage_path: storagePath,
          device_label: deviceLabel,
          uploaded_at: now,
        };
        if (existingVault.data?.id) {
          await client.from('cloud_rom_vault').update(vaultRow).eq('id', existingVault.data.id);
        } else {
          await client.from('cloud_rom_vault').insert(vaultRow);
        }
        const existingLib = await client
          .from('rom_library')
          .select('id')
          .eq('user_id', userId)
          .eq('rom_hash', romHash)
          .maybeSingle();
          if (!existingLib.data?.id) {
            await client.from('rom_library').insert({
              user_id: userId,
              rom_hash: romHash,
              title,
              system_id: systemId,
              file_size_bytes: fileSizeBytes,
              play_time_seconds: 0,
              last_played_at: now,
              created_at: now,
              completion_status: 'playing',
              is_favorite: false,
              personal_review: '',
              personal_notes: '',
              shared_publicly: false,
            });
          }
      }
    }

    res.status(201).json({ cloudRom: saved.cloudRom });
  });

  app.post('/api/me/achievements/sync', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    await ensureServerAccountHydrated(userId);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const achievements = Array.isArray(body.achievements) ? body.achievements : [];
    const milestones = Array.isArray(body.milestones) ? body.milestones : [];
    await syncAchievementsAdmin(userId, achievements, milestones).catch(() => {});
    res.json({ ok: true });
  });

  // Private Cloud ROM Vault: strictly owner-only raw binary upload, download, and deletion
  app.put(
    '/api/me/roms/:romHash',
    express.raw({ type: 'application/octet-stream', limit: '128mb' }),
    (req, res) => {
      const userId = getAuthenticatedUserId(req);
      if (!userId) {
        res.status(401).json({ error: 'Sign in required.' });
        return;
      }

      const rawHash = String(req.params.romHash || '').trim().toLowerCase();
      if (!/^[a-f0-9]{16,128}$/.test(rawHash)) {
        res.status(400).json({ error: 'Invalid cartridge fingerprint.' });
        return;
      }

      if (!Buffer.isBuffer(req.body) || req.body.byteLength < 1 || req.body.byteLength > MAX_CLOUD_ROM_BYTES) {
        res.status(400).json({ error: 'ROM binary must be between 1 byte and 128 MB.' });
        return;
      }

      const filename = safeDecodeHeader(req.headers['x-rom-filename'], `${rawHash.slice(0, 12)}.rom`, 200);
      const ext = path.extname(filename).toLowerCase();
      if (!ext || !ACCEPTED_EXT_SET.has(ext)) {
        res.status(400).json({ error: 'Unsupported ROM file format.' });
        return;
      }

      const systemIdRaw = safeDecodeHeader(req.headers['x-rom-system'], '', 16);
      if (!(systemIdRaw in CONSOLE_SYSTEMS)) {
        res.status(400).json({ error: 'Unsupported console system.' });
        return;
      }

      // Verify SHA-256 sample fingerprint integrity when a standard 32-char SHA-256 prefix is sent
      const serverHash = computeServerRomSampleHash(req.body);
      if (rawHash.length === 32 && rawHash !== serverHash) {
        res.status(400).json({ error: 'Cartridge fingerprint mismatch.' });
        return;
      }

      const targetPath = resolveConfinedRomPath(userId, rawHash);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid storage key.' });
        return;
      }

      try {
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        const tmpPath = `${targetPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
        fs.writeFileSync(tmpPath, req.body);
        fs.renameSync(tmpPath, targetPath);
      } catch {
        res.status(500).json({ error: 'Could not store cartridge in Cloud Vault.' });
        return;
      }

      const title = safeDecodeHeader(req.headers['x-rom-title'], filename.replace(/\.[^.]+$/, ''), 160);
      const regionHint = safeDecodeHeader(req.headers['x-rom-region'], 'Region Free', 40);
      const deviceLabel = safeDecodeHeader(req.headers['x-rom-device'], 'Web Browser', 60);

      const saved = upsertCloudRomRecord(userId, {
        romHash: rawHash,
        title,
        filename,
        systemId: systemIdRaw as SystemId,
        fileSizeBytes: req.body.byteLength,
        regionHint,
        deviceLabel,
      });

      if (saved.error || !saved.cloudRom) {
        res.status(400).json({ error: saved.error || 'Could not index cloud cartridge.' });
        return;
      }

      res.status(201).json({ cloudRom: saved.cloudRom });
    }
  );

  app.get('/api/me/roms/:romHash/binary', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }

    const rawHash = String(req.params.romHash || '').trim().toLowerCase();
    const record = getCloudRomRecord(userId, rawHash);
    if (!record) {
      res.status(404).json({ error: 'Cloud cartridge not found.' });
      return;
    }

    const targetPath = resolveConfinedRomPath(userId, record.romHash);
    if (!targetPath || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Cloud cartridge binary is unavailable.' });
      return;
    }

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="cartridge.bin"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const stream = fs.createReadStream(targetPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Could not read cloud cartridge.' });
      } else {
        res.end();
      }
    });
    stream.pipe(res);
  });

  app.delete('/api/me/roms/:romHash', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    await ensureServerAccountHydrated(userId);

    const rawHash = String(req.params.romHash || '').trim().toLowerCase();
    const deleteSaves = req.query.deleteSaves === '1' || req.query.deleteSaves === 'true';
    const targetPath = resolveConfinedRomPath(userId, rawHash);
    if (targetPath) {
      try {
        fs.rmSync(targetPath, { force: true });
      } catch {
        // Ignore missing file on disk
      }
    }
    deleteCloudRomRecord(userId, rawHash);
    if (deleteSaves) {
      deleteGameSavesByRom(userId, rawHash);
    }

    if (isUuid(userId) && /^[a-f0-9]{16,128}$/.test(rawHash)) {
      const { url, serviceKey } = getCloudConfig();
      if (url.startsWith('https://') && serviceKey.length > 16) {
        const client = createServerCloudClient(url, serviceKey);
        await client.storage
          .from('rom-binaries')
          .remove([
            `${userId}/${rawHash}.bin`,
            `${userId}/covers/${rawHash}.png`,
            `${userId}/covers/${rawHash}.jpg`,
            `${userId}/covers/${rawHash}.webp`,
          ])
          .catch(() => {});
        const { data: chunkFiles } = await client.storage
          .from('rom-binaries')
          .list(`${userId}/chunks/${rawHash}`)
          .catch(() => ({ data: null }));
        if (chunkFiles && chunkFiles.length > 0) {
          await client.storage
            .from('rom-binaries')
            .remove(chunkFiles.map((f) => `${userId}/chunks/${rawHash}/${f.name}`))
            .catch(() => {});
        }
        await Promise.all([
          client.from('cloud_rom_vault').delete().eq('user_id', userId).eq('rom_hash', rawHash),
          client.from('rom_library').delete().eq('user_id', userId).eq('rom_hash', rawHash),
        ]).catch(() => {});

        if (deleteSaves) {
          const { data: saveFiles } = await client.storage
            .from('rom-saves')
            .list(`${userId}/${rawHash}`)
            .catch(() => ({ data: null }));
          if (saveFiles && saveFiles.length > 0) {
            await client.storage
              .from('rom-saves')
              .remove(saveFiles.map((f) => `${userId}/${rawHash}/${f.name}`))
              .catch(() => {});
          }
          await client.from('save_slots').delete().eq('user_id', userId).eq('rom_hash', rawHash);
        }
      }
    }

    res.json({ ok: true });
  });

  app.get('/api/me/export-data', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    await ensureServerAccountHydrated(userId);
    const baseState = getUserWorkspaceState(userId);
    if (!baseState) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const hydrated = await hydrateWorkspaceFromSupabase(userId, baseState).catch(() => baseState);
    res.json({
      exportedAt: new Date().toISOString(),
      user: hydrated.user,
      games: hydrated.games,
      cloudRoms: hydrated.cloudRoms,
      saves: hydrated.saves.map((s) => ({ ...s, payloadBase64: undefined })),
      achievements: hydrated.achievements,
      milestones: hydrated.milestones,
      collections: hydrated.collections,
    });
  });

  app.post('/api/me/delete-data', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    await ensureServerAccountHydrated(userId);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (body.confirmText !== 'DELETE') {
      res.status(400).json({ error: 'Type DELETE to confirm data deletion.' });
      return;
    }
    const deleteAccount = Boolean(body.deleteAccount);

    const userDir = path.resolve(ROMS_STORAGE_ROOT, userId);
    if (/^[a-zA-Z0-9_-]{4,80}$/.test(userId) && userDir.startsWith(`${ROMS_STORAGE_ROOT}${path.sep}`)) {
      try {
        fs.rmSync(userDir, { recursive: true, force: true });
      } catch {
        // Ignore missing directory
      }
    }
    deleteUserAccountData(userId);

    if (isUuid(userId)) {
      const { url, serviceKey } = getCloudConfig();
      if (url.startsWith('https://') && serviceKey.length > 16) {
        const client = createServerCloudClient(url, serviceKey);
        await Promise.all([
          client.from('save_slots').delete().eq('user_id', userId),
          client.from('save_slot_backups').delete().eq('user_id', userId),
          client.from('cloud_rom_vault').delete().eq('user_id', userId),
          client.from('rom_library').delete().eq('user_id', userId),
          client.from('user_rom_chunks').delete().eq('user_id', userId),
          client.from('user_rom_files').delete().eq('user_id', userId),
          client.from('game_sessions').delete().eq('user_id', userId),
          client.from('collection_games').delete().eq('user_id', userId),
          client.from('user_collections').delete().eq('user_id', userId),
          client.from('cheats').delete().eq('user_id', userId),
          client.from('user_achievements').delete().eq('user_id', userId),
          client.from('user_milestones').delete().eq('user_id', userId),
          client.from('activity_likes').delete().eq('user_id', userId),
          client.from('activity_comments').delete().eq('user_id', userId),
          client.from('user_activity').delete().eq('user_id', userId),
          client.from('user_follows').delete().eq('follower_id', userId),
          client.from('user_follows').delete().eq('following_id', userId),
        ]).catch(() => {});

        // Clean user storage prefixes recursively (including covers, chunks/<hash>, and <hash> save folders)
        const clearStoragePrefix = async (bucket: 'rom-binaries' | 'rom-saves', prefix: string): Promise<void> => {
          const { data: items } = await client.storage.from(bucket).list(prefix, { limit: 200 }).catch(() => ({ data: null }));
          if (!items || items.length === 0) return;
          const filePaths: string[] = [];
          const subDirs: string[] = [];
          for (const item of items) {
            const fullPath = `${prefix}/${item.name}`;
            if (item.id === null) {
              subDirs.push(fullPath);
            } else {
              filePaths.push(fullPath);
            }
          }
          if (filePaths.length > 0) {
            await client.storage.from(bucket).remove(filePaths).catch(() => {});
          }
          for (const dir of subDirs) {
            await clearStoragePrefix(bucket, dir);
          }
        };
        await clearStoragePrefix('rom-binaries', userId);
        await clearStoragePrefix('rom-saves', userId);

        if (deleteAccount) {
          await client.from('profiles').delete().eq('id', userId).then(() => {}, () => {});
          await client.auth.admin.deleteUser(userId).catch(() => {});
        } else {
          await client
            .from('profiles')
            .update({
              bio: '',
              favorite_consoles: [],
              favorite_games: [],
              companion_config: DEFAULT_COMPANION_CONFIG,
              currently_playing_title: null,
              currently_playing_system: null,
              currently_playing_updated_at: null,
            })
            .eq('id', userId)
            .then(() => {}, () => {});
        }
      }
    }

    res.json({ ok: true, accountDeleted: deleteAccount });
  });

  // Recorded play sessions & live currently playing status
  app.post('/api/me/sessions', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    await ensureServerAccountHydrated(userId);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const romHash = String(body.romHash || '').trim().toLowerCase();
    const romTitle = String(body.romTitle || 'Untitled Game').trim().slice(0, 160);
    const systemId = body.systemId;
    const durationSeconds = Math.max(0, Number(body.durationSeconds || 0));
    const deviceLabel = String(body.deviceLabel || 'Web Browser').trim().slice(0, 60);
    const isStart = Boolean(body.isStart);
    const isEnd = Boolean(body.isEnd);

    const result = recordGameSession(userId, {
      romHash,
      romTitle,
      systemId,
      durationSeconds,
      deviceLabel,
      localHour: typeof body.localHour === 'number' ? body.localHour : undefined,
      isStart,
      isEnd,
    });

    if (isUuid(userId)) {
      const { url, serviceKey } = getCloudConfig();
      if (url.startsWith('https://') && serviceKey.length > 16) {
        const client = createServerCloudClient(url, serviceKey);
        const nowIso = new Date().toISOString();
        if (durationSeconds > 0 && romHash && typeof systemId === 'string') {
          const startedAtIso = new Date(Date.now() - durationSeconds * 1000).toISOString();
          await client
            .from('game_sessions')
            .insert({
              user_id: userId,
              rom_hash: romHash,
              rom_title: romTitle,
              system_id: systemId,
              duration_seconds: Math.round(durationSeconds),
              device_label: deviceLabel,
              started_at: startedAtIso,
              ended_at: nowIso,
            })
            .then(() => {}, () => {});
        }
        await client
          .from('profiles')
          .update(
            isEnd
              ? {
                  currently_playing_title: null,
                  currently_playing_system: null,
                  currently_playing_updated_at: null,
                }
              : {
                  currently_playing_title: romTitle,
                  currently_playing_system: typeof systemId === 'string' ? systemId : null,
                  currently_playing_updated_at: nowIso,
                }
          )
          .eq('id', userId)
          .then(() => {}, () => {});
      }
    }

    if (result.newlyUnlocked?.length) {
      await syncAchievementsAdmin(userId, result.newlyUnlocked).catch(() => {});
    }
    res.json(result);
  });

  // Custom collections
  app.post('/api/me/collections', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    await ensureServerAccountHydrated(userId);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const prevCollections = getUserWorkspaceState(userId)?.collections ?? [];
    const targetColBefore =
      typeof body.collectionId === 'string'
        ? prevCollections.find((c) => c.id === body.collectionId)
        : undefined;
    const result = manageCollection(userId, body);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }

    if (isUuid(userId)) {
      const { url, serviceKey } = getCloudConfig();
      if (url.startsWith('https://') && serviceKey.length > 16) {
        const client = createServerCloudClient(url, serviceKey);
        if (body.type === 'create' && result.collections[0]) {
          const created = result.collections[0];
          const ins = await client
            .from('user_collections')
            .insert({
              user_id: userId,
              name: created.name,
              description: created.description || '',
              is_public: created.isPublic,
              created_at: created.createdAt,
            })
            .select('id')
            .maybeSingle();
          if (ins.data?.id) {
            created.id = String(ins.data.id);
          }
        } else if (body.type === 'delete' && typeof body.collectionId === 'string') {
          let dbColId = isUuid(body.collectionId) ? body.collectionId : '';
          if (!dbColId && targetColBefore?.name) {
            const match = await client
              .from('user_collections')
              .select('id')
              .eq('user_id', userId)
              .eq('name', targetColBefore.name)
              .maybeSingle();
            if (match.data?.id) dbColId = String(match.data.id);
          }
          if (dbColId) {
            await client
              .from('collection_games')
              .delete()
              .eq('user_id', userId)
              .eq('collection_id', dbColId)
              .then(() => {}, () => {});
            await client
              .from('user_collections')
              .delete()
              .eq('user_id', userId)
              .eq('id', dbColId)
              .then(() => {}, () => {});
          }
        } else if (
          body.type === 'toggleGame' &&
          typeof body.collectionId === 'string' &&
          typeof body.romHash === 'string'
        ) {
          const cleanHash = body.romHash.toLowerCase();
          const updatedCol = result.collections.find((c) => c.id === body.collectionId);
          let dbColId = isUuid(body.collectionId) ? body.collectionId : '';
          if (!dbColId && updatedCol?.name) {
            const match = await client
              .from('user_collections')
              .select('id')
              .eq('user_id', userId)
              .eq('name', updatedCol.name)
              .maybeSingle();
            if (match.data?.id) dbColId = String(match.data.id);
          }
          if (dbColId) {
            const included = Boolean(updatedCol?.romHashes.includes(body.romHash));
            if (included) {
              await client
                .from('collection_games')
                .upsert(
                  { collection_id: dbColId, user_id: userId, rom_hash: cleanHash },
                  { onConflict: 'collection_id,rom_hash' }
                )
                .then(() => {}, () => {});
            } else {
              await client
                .from('collection_games')
                .delete()
                .eq('user_id', userId)
                .eq('collection_id', dbColId)
                .eq('rom_hash', cleanHash)
                .then(() => {}, () => {});
            }
          }
        }
      }
    }

    if (result.newlyUnlocked?.length) {
      await syncAchievementsAdmin(userId, result.newlyUnlocked).catch(() => {});
    }
    res.json(result);
  });

  // Cloud saves with automatic version backup preservation + Supabase mirroring
  app.get('/api/me/saves', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const romHash =
      typeof req.query.romHash === 'string' && req.query.romHash.trim()
        ? req.query.romHash.trim().toLowerCase()
        : undefined;
    const includePayload = req.query.includePayload === '1' || req.query.includePayload === 'true';

    const workspace = getUserWorkspaceState(userId);
    const allLocalSaves = workspace?.saves ?? [];
    const localSaves = romHash
      ? allLocalSaves.filter((s) => s.romHash === romHash)
      : allLocalSaves;
    const remoteSaves = await fetchRemoteCloudSavesAdmin(userId, romHash, includePayload).catch(() => []);

    const byId = new Map<string, SaveSlotRecord>();
    for (const s of localSaves) byId.set(s.id, s);
    for (const r of remoteSaves) {
      const existing = byId.get(r.id);
      if (!existing || Date.parse(r.updatedAt) >= Date.parse(existing.updatedAt)) {
        const preservedPayload =
          !r.payloadBase64 && existing?.payloadBase64 && existing.checksum === r.checksum
            ? existing.payloadBase64
            : r.payloadBase64;
        byId.set(r.id, { ...r, payloadBase64: preservedPayload });
      }
    }

    const saves = Array.from(byId.values()).sort(
      (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    );
    res.json({ saves });
  });

  app.get('/api/me/saves/:slotId/payload', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const slotId = safeDecodeParam(req.params.slotId);
    const localMatch = getUserWorkspaceState(userId)?.saves.find((s) => s.id === slotId);
    if (localMatch?.payloadBase64) {
      res.json({ payloadBase64: localMatch.payloadBase64 });
      return;
    }

    const parts = slotId.split(':');
    if (parts.length === 3 && isUuid(userId)) {
      const [romHash, saveType, rawSlot] = parts;
      const slotNumber = Number(rawSlot);
      if (romHash && (saveType === 'sram' || saveType === 'state' || saveType === 'autosave') && Number.isFinite(slotNumber)) {
        const { url, serviceKey } = getCloudConfig();
        if (url.startsWith('https://') && serviceKey.length > 16) {
          const client = createServerCloudClient(url, serviceKey);
          const { data } = await client
            .from('save_slots')
            .select('payload_base64, storage_path')
            .eq('user_id', userId)
            .eq('rom_hash', romHash)
            .eq('save_type', saveType)
            .eq('slot_number', slotNumber)
            .maybeSingle();
          if (data?.payload_base64 && typeof data.payload_base64 === 'string') {
            res.json({ payloadBase64: data.payload_base64 });
            return;
          }
          if (data?.storage_path && typeof data.storage_path === 'string') {
            const dl = await client.storage.from('rom-saves').download(data.storage_path);
            if (!dl.error && dl.data) {
              const payloadBase64 = Buffer.from(await dl.data.arrayBuffer()).toString('base64');
              res.json({ payloadBase64 });
              return;
            }
          }
        }
      }
    }

    res.status(404).json({ error: 'Save payload not found.' });
  });

  app.post('/api/me/saves', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    await ensureServerAccountHydrated(userId);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const check = validateSavePayload(body);
    if (!check.valid) {
      res.status(400).json({ error: check.errors[0] || 'Invalid save payload.' });
      return;
    }
    const prevBackupCount = getUserWorkspaceState(userId)?.saveBackups.length ?? 0;
    const commitResult = commitCloudSaveWithBackup(userId, body);
    const cloudMirrored = await mirrorSaveToRemoteCloud(userId, commitResult.saved).catch(() => false);
    if (commitResult.backups.length > prevBackupCount && commitResult.backups[0] && isUuid(userId)) {
      const bak = commitResult.backups[0];
      const { url, serviceKey } = getCloudConfig();
      if (url.startsWith('https://') && serviceKey.length > 16) {
        const client = createServerCloudClient(url, serviceKey);
        await client
          .from('save_slot_backups')
          .insert({
            user_id: userId,
            rom_hash: bak.romHash,
            rom_title: bak.romTitle.slice(0, 160),
            system_id: bak.systemId,
            slot_number: bak.slotNumber,
            slot_label: bak.slotLabel.slice(0, 80),
            save_type: bak.saveType,
            payload_base64: bak.byteSize <= 1_500_000 ? bak.payloadBase64 : null,
            byte_size: bak.byteSize,
            checksum: bak.checksum,
            device_label: bak.deviceLabel.slice(0, 60),
            backed_up_at: bak.backedUpAt,
          })
          .then(() => {}, () => {});
      }
    }
    if (commitResult.newlyUnlocked?.length) {
      await syncAchievementsAdmin(userId, commitResult.newlyUnlocked).catch(() => {});
    }
    res.json({ ...commitResult, cloudMirrored });
  });

  app.delete('/api/me/saves/:slotId', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const slotId = safeDecodeParam(req.params.slotId);
    deleteCloudSaveForUser(userId, slotId);

    const parts = slotId.split(':');
    if (parts.length === 3 && isUuid(userId)) {
      const [romHash, saveType, rawSlot] = parts;
      const slotNumber = Number(rawSlot);
      const { url, serviceKey } = getCloudConfig();
      if (url.startsWith('https://') && serviceKey.length > 16 && romHash && Number.isFinite(slotNumber)) {
        const client = createServerCloudClient(url, serviceKey);
        const safeHash = romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
        if (safeHash.length >= 16) {
          await client.storage
            .from('rom-saves')
            .remove([`${userId}/${safeHash}/${saveType}_slot${slotNumber}.bin`])
            .catch(() => {});
        }
        await client
          .from('save_slots')
          .delete()
          .eq('user_id', userId)
          .eq('rom_hash', romHash)
          .eq('save_type', saveType)
          .eq('slot_number', slotNumber);
      }
    }

    res.json({ ok: true });
  });

  app.post('/api/me/saves/restore/:backupId', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const result = restoreSaveBackupForUser(userId, req.params.backupId);
    if (result.error) {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  // Social: Public Profiles, Following, Feed, Likes, Comments, Explore
  app.get('/api/community/explore', async (req, res) => {
    const viewerId = getAuthenticatedUserId(req);
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const base = getExploreData(viewerId, q);

    const { url, serviceKey } = getCloudConfig();
    if (!url.startsWith('https://') || serviceKey.length <= 16) {
      res.json(base);
      return;
    }

    try {
      const client = createServerCloudClient(url, serviceKey);
      const { data: profileRows } = await client
        .from('profiles')
        .select('id, username, display_name, bio, favorite_consoles, favorite_games, profile_visibility, show_stats, companion_config, created_at')
        .eq('profile_visibility', 'public')
        .order('created_at', { ascending: false })
        .limit(40);

      if (profileRows && profileRows.length > 0) {
        const qLower = q.trim().toLowerCase();
        const existingUsernames = new Set(base.players.map((p) => p.username.toLowerCase()));
        for (const pr of profileRows as Array<Record<string, unknown>>) {
          const uname = String(pr.username || '').trim();
          const dname = String(pr.display_name || uname || 'Player').trim();
          const bioStr = String(pr.bio || '');
          if (!uname || existingUsernames.has(uname.toLowerCase())) continue;
          if (
            qLower &&
            !uname.toLowerCase().includes(qLower) &&
            !dname.toLowerCase().includes(qLower) &&
            !bioStr.toLowerCase().includes(qLower)
          ) {
            continue;
          }
          const rawCfg =
            pr.companion_config && typeof pr.companion_config === 'object'
              ? (pr.companion_config as Record<string, unknown>)
              : {};
          existingUsernames.add(uname.toLowerCase());
          base.players.push({
            id: String(pr.id || ''),
            username: uname,
            displayName: dname,
            bio: bioStr,
            favoriteConsoles: Array.isArray(pr.favorite_consoles) ? (pr.favorite_consoles as SystemId[]) : [],
            favoriteGames: Array.isArray(pr.favorite_games) ? (pr.favorite_games as string[]) : [],
            currentlyPlaying: null,
            companion: {
              enabled: true,
              minimized: true,
              name: typeof rawCfg.name === 'string' ? rawCfg.name : 'Rex',
              hat: (rawCfg.hat as never) || 'none',
              heldItem: (rawCfg.heldItem as never) || 'handheld',
              variant: (rawCfg.variant as never) || 'sage',
              background: (rawCfg.background as never) || 'bench',
              pose: (rawCfg.pose as never) || 'smile',
            },
            profileVisibility: 'public',
            showStats: pr.show_stats !== false,
            createdAt: String(pr.created_at || new Date().toISOString()),
            followersCount: 0,
            followingCount: 0,
            isFollowing: false,
            stats: null,
            recentAchievements: [],
            milestones: [],
            sharedGames: [],
          });
        }
      }
    } catch {
      // Keep local explore fallback on remote failure
    }
    res.json(base);
  });

  app.get('/api/community/feed', async (req, res) => {
    const viewerId = getAuthenticatedUserId(req);
    const scope = req.query.scope === 'following' ? 'following' : 'global';
    const localItems = getCommunityFeed(viewerId, scope);

    const { url, serviceKey } = getCloudConfig();
    if (scope !== 'global' || !url.startsWith('https://') || serviceKey.length <= 16) {
      res.json({ items: localItems });
      return;
    }

    try {
      const client = createServerCloudClient(url, serviceKey);
      const { data: rawPosts } = await client
        .from('user_activity')
        .select('id, user_id, activity_type, title, subtitle, system_id, metadata, visibility, created_at')
        .eq('visibility', 'public')
        .order('created_at', { ascending: false })
        .limit(50);

      const posts = (rawPosts || [])
        .filter((p) => p.activity_type !== 'started_playing' && p.activity_type !== 'imported_game')
        .slice(0, 35);

      if (posts.length > 0) {
        const postIds = posts.map((p) => p.id);
        const [likesRes, commentsRes] = await Promise.all([
          client.from('activity_likes').select('activity_id, user_id').in('activity_id', postIds),
          client
            .from('activity_comments')
            .select('id, activity_id, user_id, body, created_at')
            .in('activity_id', postIds)
            .order('created_at', { ascending: true }),
        ]);

        const uidSet = new Set<string>();
        for (const p of posts) if (p.user_id) uidSet.add(String(p.user_id));
        for (const c of commentsRes.data || []) if (c.user_id) uidSet.add(String(c.user_id));

        const profileMap = new Map<string, { username: string; displayName: string; companion: Record<string, unknown> }>();
        if (uidSet.size > 0) {
          const { data: pRows } = await client
            .from('profiles')
            .select('id, username, display_name, companion_config')
            .in('id', Array.from(uidSet));
          for (const pr of (pRows || []) as Array<Record<string, unknown>>) {
            const rawCfg =
              pr.companion_config && typeof pr.companion_config === 'object'
                ? (pr.companion_config as Record<string, unknown>)
                : {};
            profileMap.set(String(pr.id || ''), {
              username: String(pr.username || 'player'),
              displayName: String(pr.display_name || pr.username || 'Player'),
              companion: rawCfg,
            });
          }
        }

        const likesMap = new Map<string, string[]>();
        for (const row of (likesRes.data || []) as Array<{ activity_id: string; user_id: string }>) {
          const arr = likesMap.get(row.activity_id) || [];
          arr.push(row.user_id);
          likesMap.set(row.activity_id, arr);
        }

        const commentsMap = new Map<string, Array<Record<string, unknown>>>();
        for (const row of (commentsRes.data || []) as Array<{ id: string; activity_id: string; user_id: string; body: string; created_at: string }>) {
          const auth = profileMap.get(row.user_id);
          const arr = commentsMap.get(row.activity_id) || [];
          arr.push({
            id: row.id,
            userId: row.user_id,
            username: auth?.username || 'player',
            displayName: auth?.displayName || 'Player',
            body: row.body,
            createdAt: row.created_at,
          });
          commentsMap.set(row.activity_id, arr);
        }

        const merged = new Map(localItems.map((i) => [i.id, i]));
        for (const p of posts) {
          if (merged.has(p.id)) continue;
          const meta = (p.metadata && typeof p.metadata === 'object' ? p.metadata : {}) as Record<string, unknown>;
          const auth = profileMap.get(String(p.user_id));
          merged.set(p.id, {
            id: p.id,
            userId: p.user_id,
            username: auth?.username || (typeof meta.username === 'string' ? meta.username : 'player'),
            displayName: auth?.displayName || (typeof meta.displayName === 'string' ? meta.displayName : 'Player'),
            companion: {
              enabled: true,
              minimized: true,
              name: typeof auth?.companion.name === 'string' ? auth.companion.name : 'Rex',
              hat: (auth?.companion.hat as never) || 'none',
              heldItem: (auth?.companion.heldItem as never) || 'handheld',
              variant: (auth?.companion.variant as never) || 'sage',
              background: (auth?.companion.background as never) || 'bench',
              pose: (auth?.companion.pose as never) || 'smile',
            },
            activityType: p.activity_type as never,
            title: p.title,
            subtitle: p.subtitle || '',
            romHash: typeof meta.romHash === 'string' ? meta.romHash : undefined,
            systemId: (p.system_id as SystemId) || undefined,
            payload: meta,
            visibility: 'public',
            likes: likesMap.get(p.id) || [],
            comments: (commentsMap.get(p.id) || []) as never,
            createdAt: p.created_at,
            source: 'cloud',
          });
        }

        const combined = Array.from(merged.values()).sort(
          (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
        );
        res.json({ items: combined });
        return;
      }
    } catch {
      // Fallback to localItems below
    }

    res.json({ items: localItems });
  });

  app.get('/api/community/profiles/:username', async (req, res) => {
    const viewerId = getAuthenticatedUserId(req);
    const localProfile = getPublicProfile(viewerId, req.params.username);
    if (localProfile) {
      res.json({ profile: localProfile });
      return;
    }

    const { url, serviceKey } = getCloudConfig();
    const cleanUsername = String(req.params.username || '').trim().replace(/^@/, '');
    if (cleanUsername && url.startsWith('https://') && serviceKey.length > 16) {
      try {
        const client = createServerCloudClient(url, serviceKey);
        const { data: pr } = await client
          .from('profiles')
          .select(
            'id, username, display_name, bio, favorite_consoles, favorite_games, currently_playing_title, currently_playing_system, currently_playing_updated_at, profile_visibility, show_currently_playing, show_stats, companion_config, created_at'
          )
          .ilike('username', cleanUsername)
          .maybeSingle();

        if (pr?.id) {
          const targetId = String(pr.id);
          const visibility = (pr.profile_visibility as PublicProfileSummary['profileVisibility']) || 'public';
          let canView = viewerId === targetId || visibility === 'public';
          let isFollowing = false;

          if (viewerId && isUuid(viewerId)) {
            const followRow = await client
              .from('user_follows')
              .select('follower_id')
              .eq('follower_id', viewerId)
              .eq('following_id', targetId)
              .maybeSingle();
            isFollowing = Boolean(followRow.data);
            if (!canView && visibility === 'followers') canView = isFollowing;
          }

          if (canView) {
            const [followersRes, followingRes, gamesRes, achRes, milRes, sessRes] = await Promise.all([
              client
                .from('user_follows')
                .select('follower_id', { count: 'exact', head: true })
                .eq('following_id', targetId),
              client
                .from('user_follows')
                .select('following_id', { count: 'exact', head: true })
                .eq('follower_id', targetId),
              client
                .from('rom_library')
                .select(
                  'rom_hash, system_id, title, custom_title, custom_artwork_url, completion_status, is_favorite, personal_rating, personal_review, shared_publicly, play_time_seconds, last_played_at, created_at'
                )
                .eq('user_id', targetId),
              client
                .from('user_achievements')
                .select('achievement_id, unlocked_at')
                .eq('user_id', targetId)
                .order('unlocked_at', { ascending: false }),
              client
                .from('user_milestones')
                .select('milestone_id, reached_at')
                .eq('user_id', targetId)
                .order('reached_at', { ascending: false }),
              client.from('game_sessions').select('duration_seconds').eq('user_id', targetId),
            ]);

            const rawCfg =
              pr.companion_config && typeof pr.companion_config === 'object'
                ? (pr.companion_config as Record<string, unknown>)
                : {};
            const showStats = pr.show_stats !== false || viewerId === targetId;
            const showPlaying = pr.show_currently_playing !== false || viewerId === targetId;
            const allGames = (gamesRes.data || []) as Array<Record<string, unknown>>;
            const totalPlaySeconds = (sessRes.data || []).reduce(
              (sum, row) => sum + (Number((row as { duration_seconds?: number }).duration_seconds) || 0),
              0
            );

            const summary: PublicProfileSummary = {
              id: targetId,
              username: String(pr.username || cleanUsername),
              displayName: String(pr.display_name || pr.username || cleanUsername),
              bio: String(pr.bio || ''),
              favoriteConsoles: Array.isArray(pr.favorite_consoles)
                ? (pr.favorite_consoles as SystemId[])
                : [],
              favoriteGames: Array.isArray(pr.favorite_games) ? (pr.favorite_games as string[]) : [],
              currentlyPlaying:
                showPlaying && typeof pr.currently_playing_title === 'string' && pr.currently_playing_title
                  ? {
                      romHash: '',
                      title: pr.currently_playing_title,
                      systemId: (String(pr.currently_playing_system || 'gba') as SystemId),
                      startedAt: String(pr.currently_playing_updated_at || new Date().toISOString()),
                    }
                  : null,
              companion: { ...DEFAULT_COMPANION_CONFIG, ...rawCfg },
              profileVisibility: visibility,
              showStats,
              createdAt: String(pr.created_at || new Date().toISOString()),
              followersCount: followersRes.count ?? 0,
              followingCount: followingRes.count ?? 0,
              isFollowing,
              soulLinkWins: typeof rawCfg.soulLinkWins === 'number' ? rawCfg.soulLinkWins : 0,
              soulLinkLosses: typeof rawCfg.soulLinkLosses === 'number' ? rawCfg.soulLinkLosses : 0,
              stats: showStats
                ? {
                    totalPlaySeconds,
                    gamesImported: allGames.length,
                    gamesCompleted: allGames.filter((g) => g.completion_status === 'completed').length,
                    achievementsUnlocked: (achRes.data || []).length,
                    milestonesReached: (milRes.data || []).length,
                  }
                : null,
              recentAchievements: ((achRes.data || []) as Array<{ achievement_id: string; unlocked_at: string }>)
                .slice(0, 8)
                .map((a) => ({ achievementId: a.achievement_id, unlockedAt: a.unlocked_at })),
              milestones: ((milRes.data || []) as Array<{ milestone_id: string; reached_at: string }>).map((m) => ({
                milestoneId: m.milestone_id,
                reachedAt: m.reached_at,
              })),
              sharedGames: allGames
                .filter((g) => Boolean(g.shared_publicly) || (viewerId === targetId && Boolean(g.is_favorite)))
                .map((g) => ({
                  romHash: String(g.rom_hash || ''),
                  systemId: (String(g.system_id || 'gba') as SystemId),
                  title: String(g.title || 'Untitled'),
                  customTitle: typeof g.custom_title === 'string' ? g.custom_title : undefined,
                  customArtworkUrl:
                    typeof g.custom_artwork_url === 'string' ? g.custom_artwork_url : undefined,
                  status: (String(g.completion_status || 'playing') as 'playing' | 'completed' | 'backlog' | 'paused'),
                  favorite: Boolean(g.is_favorite),
                  rating: typeof g.personal_rating === 'number' ? g.personal_rating : null,
                  review: String(g.personal_review || ''),
                  notes: '',
                  sharedPublicly: Boolean(g.shared_publicly),
                  playTimeSeconds: Number(g.play_time_seconds) || 0,
                  lastPlayedAt: String(g.last_played_at || new Date().toISOString()),
                  addedAt: String(g.created_at || new Date().toISOString()),
                })),
            };
            res.json({ profile: summary });
            return;
          }
        }
      } catch {
        // Fall through to 404 below
      }
    }

    res.status(404).json({ error: 'Player profile not found or private.' });
  });

  app.post('/api/community/follow/:username', async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in to follow players.' });
      return;
    }
    await ensureServerAccountHydrated(userId);
    const localResult = toggleFollowUser(userId, req.params.username);

    const { url, serviceKey } = getCloudConfig();
    if (isUuid(userId) && url.startsWith('https://') && serviceKey.length > 16) {
      try {
        const client = createServerCloudClient(url, serviceKey);
        const cleanTarget = String(req.params.username || '').trim().replace(/^@/, '');
        const { data: targetProfile } = await client
          .from('profiles')
          .select('id')
          .ilike('username', cleanTarget)
          .maybeSingle();
        if (targetProfile?.id && String(targetProfile.id) !== userId) {
          const targetId = String(targetProfile.id);
          const existing = await client
            .from('user_follows')
            .select('follower_id')
            .eq('follower_id', userId)
            .eq('following_id', targetId)
            .maybeSingle();
          let following = false;
          if (existing.data) {
            await client
              .from('user_follows')
              .delete()
              .eq('follower_id', userId)
              .eq('following_id', targetId);
            following = false;
          } else {
            await client
              .from('user_follows')
              .upsert(
                { follower_id: userId, following_id: targetId },
                { onConflict: 'follower_id,following_id' }
              );
            following = true;
          }
          const { count } = await client
            .from('user_follows')
            .select('follower_id', { count: 'exact', head: true })
            .eq('following_id', targetId);
          res.json({
            following,
            followersCount: count ?? localResult.followersCount,
            newlyUnlocked: localResult.newlyUnlocked ?? [],
          });
          return;
        }
      } catch {
        // Fall through to localResult
      }
    }

    if (localResult.error) {
      res.status(400).json({ error: localResult.error });
      return;
    }
    res.json(localResult);
  });

  app.post('/api/community/activity/:activityId/like', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in to react to posts.' });
      return;
    }
    const result = toggleActivityLike(userId, req.params.activityId);
    if (result.error) {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/community/activity/:activityId/comment', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in to comment.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = addActivityComment(userId, req.params.activityId, String(body.body || ''));
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  // Server-side validation for save state metadata
  app.post('/api/validate/save', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = validateSavePayload(body);
    if (!result.valid) {
      res.status(400).json({ valid: false, errors: result.errors });
      return;
    }
    res.json({
      valid: true,
      sanitized: {
        romHash: String(body.romHash).slice(0, 128),
        romTitle: String(body.romTitle).trim().slice(0, 160),
        systemId: String(body.systemId),
        slotNumber: Number(body.slotNumber),
        saveType: body.saveType,
        byteSize: Number(body.byteSize),
        checksum: String(body.checksum).toLowerCase(),
      },
    });
  });

  // Server-side validation for cheat codes
  app.post('/api/validate/cheat', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const format = typeof body.codeFormat === 'string' ? (body.codeFormat as CheatFormat) : null;
    const codeValue = typeof body.codeValue === 'string' ? body.codeValue : '';

    if (name.length < 1 || name.length > 120) {
      res.status(400).json({ valid: false, error: 'Cheat name must be between 1 and 120 characters.' });
      return;
    }
    if (!format) {
      res.status(400).json({ valid: false, error: 'Cheat code format is required.' });
      return;
    }

    const validated = validateCheatCode(format, codeValue);
    if (!validated.valid) {
      res.status(400).json({ valid: false, error: validated.error });
      return;
    }

    res.json({
      valid: true,
      sanitized: {
        name,
        codeFormat: format,
        codeValue: validated.normalizedCode,
      },
    });
  });

  // JSON 404 fallback for unmatched /api/* endpoints
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Global JSON error handler (prevents malformed JSON or unexpected errors from leaking HTML stack traces)
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof SyntaxError && 'body' in (err as unknown as Record<string, unknown>)) {
      res.status(400).json({ error: 'Invalid JSON request payload.' });
      return;
    }
    if (req.path.startsWith('/api')) {
      res.status(500).json({ error: 'Internal server error.' });
      return;
    }
    next(err);
  });

  return app;
}
