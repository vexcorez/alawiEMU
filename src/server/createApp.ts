import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { validateCheatCode, validateSavePayload } from '../lib/emulatorLogic.ts';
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

function getCloudConfig(): { url: string; anonKey: string; serviceKey: string } {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const anonKey = (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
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

async function upsertRemoteProfileRow(params: {
  url: string;
  apiKey: string;
  bearerToken: string;
  userId: string;
  displayName: string;
  username?: string;
}): Promise<void> {
  const cleanUsername = buildSafeProfileUsername(params.username, params.displayName, params.userId);
  const payload = {
    id: params.userId,
    username: cleanUsername,
    display_name: params.displayName.trim().slice(0, 60) || 'Player',
    updated_at: new Date().toISOString(),
  };

  try {
    const res = await fetch(`${params.url}/rest/v1/profiles?on_conflict=id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: params.apiKey,
        Authorization: `Bearer ${params.bearerToken}`,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(payload),
    });

    // If username collided with another account, retry once with a short unique suffix
    if (!res.ok && res.status === 409) {
      const suffixed = `${cleanUsername.slice(0, 17)}_${params.userId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6)}`;
      await fetch(`${params.url}/rest/v1/profiles?on_conflict=id`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: params.apiKey,
          Authorization: `Bearer ${params.bearerToken}`,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify({ ...payload, username: suffixed }),
      });
    }
  } catch {
    // Non-fatal fallback
  }
}

async function fetchRemoteProfileRow(params: {
  url: string;
  apiKey: string;
  bearerToken: string;
  userId: string;
}): Promise<{ username?: string; display_name?: string } | null> {
  try {
    const res = await fetch(
      `${params.url}/rest/v1/profiles?id=eq.${encodeURIComponent(params.userId)}&select=username,display_name&limit=1`,
      {
        headers: {
          apikey: params.apiKey,
          Authorization: `Bearer ${params.bearerToken}`,
        },
      }
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ username?: string; display_name?: string }>;
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

async function provisionCloudAuthAndProfile(params: {
  email: string;
  password: string;
  displayName: string;
  username?: string;
}): Promise<{ userId?: string; alreadyExists?: boolean; error?: string }> {
  const { url, anonKey, serviceKey } = getCloudConfig();
  if (!url || !url.startsWith('https://')) return {};

  // Path A: Admin API with service role key (instant email confirmation + guaranteed profile row)
  if (serviceKey) {
    try {
      const res = await fetch(`${url}/auth/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
        body: JSON.stringify({
          email: params.email,
          password: params.password,
          email_confirm: true,
          user_metadata: {
            display_name: params.displayName,
            username: params.username || undefined,
          },
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        msg?: string;
        message?: string;
        error_code?: string;
      };

      if (res.ok && data.id) {
        await upsertRemoteProfileRow({
          url,
          apiKey: serviceKey,
          bearerToken: serviceKey,
          userId: data.id,
          displayName: params.displayName,
          username: params.username,
        });
        return { userId: data.id };
      }

      const errText = `${data.error_code || ''} ${data.msg || ''} ${data.message || ''}`.toLowerCase();
      if (res.status === 422 || errText.includes('already') || errText.includes('exists')) {
        return { alreadyExists: true };
      }
    } catch {
      // Fall through to anon signup
    }
  }

  // Path B: Public Auth signup with anon key (creates real auth user even if service key isn't configured)
  if (anonKey) {
    try {
      const res = await fetch(`${url}/auth/v1/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: anonKey,
        },
        body: JSON.stringify({
          email: params.email,
          password: params.password,
          data: {
            display_name: params.displayName,
            username: params.username || undefined,
          },
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        user?: { id?: string };
        access_token?: string;
        session?: { access_token?: string };
        msg?: string;
        message?: string;
        error_code?: string;
      };

      const createdId = data.user?.id || data.id;
      const accessToken = data.session?.access_token || data.access_token;

      if (res.ok && createdId) {
        if (accessToken) {
          await upsertRemoteProfileRow({
            url,
            apiKey: anonKey,
            bearerToken: accessToken,
            userId: createdId,
            displayName: params.displayName,
            username: params.username,
          });
        }
        return { userId: createdId };
      }

      const errText = `${data.error_code || ''} ${data.msg || ''} ${data.message || ''}`.toLowerCase();
      if (errText.includes('already') || errText.includes('registered')) {
        return { alreadyExists: true };
      }
    } catch {
      // Fall back to local account creation
    }
  }

  return {};
}

async function resolveEmailByRemoteUsername(username: string): Promise<string | null> {
  const { url, anonKey, serviceKey } = getCloudConfig();
  if (!url) return null;
  const clean = username.trim().replace(/^@/, '');
  if (clean.length < 2) return null;

  // Path 1: SECURITY DEFINER RPC (works even without service role key)
  if (anonKey) {
    try {
      const rpcRes = await fetch(`${url}/rest/v1/rpc/resolve_login_email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
        body: JSON.stringify({ p_identifier: clean }),
      });
      if (rpcRes.ok) {
        const resolved = (await rpcRes.json()) as string | null;
        if (typeof resolved === 'string' && resolved.includes('@')) {
          return resolved.trim().toLowerCase();
        }
      }
    } catch {
      // Fall through to service key lookup
    }
  }

  // Path 2: Service role key lookup on public.profiles -> auth admin user
  if (!serviceKey) return null;
  const cleanHandle = clean.toLowerCase();
  if (!/^[a-z0-9_-]{2,24}$/.test(cleanHandle)) return null;

  try {
    const profileRes = await fetch(
      `${url}/rest/v1/profiles?or=(username.ilike.${encodeURIComponent(cleanHandle)},username.ilike.${encodeURIComponent(cleanHandle)}_%25,display_name.ilike.${encodeURIComponent(cleanHandle)})&select=id&limit=1`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      }
    );
    if (!profileRes.ok) return null;
    const rows = (await profileRes.json()) as Array<{ id?: string }>;
    const userId = rows[0]?.id;
    if (!userId) return null;

    const userRes = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (!userRes.ok) return null;
    const userObj = (await userRes.json()) as { email?: string };
    return userObj.email ? userObj.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

async function tryAutoConfirmExistingEmail(email: string): Promise<boolean> {
  const { url, serviceKey } = getCloudConfig();
  if (!url || !serviceKey) return false;
  try {
    const listRes = await fetch(
      `${url}/auth/v1/admin/users?filter=${encodeURIComponent(email)}&per_page=10`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      }
    );
    if (!listRes.ok) return false;
    const payload = (await listRes.json()) as { users?: Array<{ id: string; email?: string }> };
    const match = payload.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (!match?.id) return false;

    const patchRes = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(match.id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({ email_confirm: true }),
    });
    return patchRes.ok;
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
  error?: string;
} | null> {
  const { url, anonKey, serviceKey } = getCloudConfig();
  if (!url || !anonKey || !url.startsWith('https://')) return null;

  let email = identifier.trim().toLowerCase();
  if (!email.includes('@')) {
    const resolved = await resolveEmailByRemoteUsername(email);
    if (!resolved) return null;
    email = resolved;
  }

  const attemptPasswordGrant = async () => {
    const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
      },
      body: JSON.stringify({ email, password }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      error_description?: string;
      msg?: string;
      error_code?: string;
      user?: {
        id?: string;
        email?: string;
        user_metadata?: { display_name?: string; username?: string };
      };
    };
    return { ok: res.ok, body };
  };

  try {
    let grant = await attemptPasswordGrant();

    // Auto-heal older accounts stuck in unconfirmed state if service role key is present
    const errText = `${grant.body.error_code || ''} ${grant.body.error_description || ''} ${grant.body.msg || ''}`.toLowerCase();
    if (!grant.ok && errText.includes('confirm')) {
      const confirmed = await tryAutoConfirmExistingEmail(email);
      if (confirmed) {
        grant = await attemptPasswordGrant();
      } else {
        return {
          error:
            'Your account email has not been confirmed yet. Check your inbox or confirm it in your account settings.',
        };
      }
    }

    if (!grant.ok || !grant.body.user?.id || !grant.body.user?.email) return null;
    const data = grant.body;
    const user = data.user!;
    const userId = user.id!;
    const userEmail = user.email!;

    const tokenForProfile = data.access_token || serviceKey;
    const keyForProfile = data.access_token ? anonKey : serviceKey;
    const profileRow = tokenForProfile
      ? await fetchRemoteProfileRow({
          url,
          apiKey: keyForProfile,
          bearerToken: tokenForProfile,
          userId,
        })
      : null;

    const resolvedDisplayName =
      profileRow?.display_name ||
      user.user_metadata?.display_name ||
      userEmail.split('@')[0] ||
      'Player';
    const resolvedUsername = profileRow?.username || user.user_metadata?.username;

    if (!profileRow && tokenForProfile) {
      await upsertRemoteProfileRow({
        url,
        apiKey: keyForProfile,
        bearerToken: tokenForProfile,
        userId,
        displayName: resolvedDisplayName,
        username: resolvedUsername,
      });
    }

    return upsertExternalAccount({
      externalId: userId,
      email: userEmail,
      displayName: resolvedDisplayName,
      username: resolvedUsername,
      deviceLabel,
    });
  } catch {
    return null;
  }
}

export function createApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  // Security headers compatible with AI Studio iframe embedding & Vercel
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Health endpoint (never exposes secrets or backend vendor branding)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      cloudSyncReady: true,
      timestamp: new Date().toISOString(),
    });
  });

  // Instant account creation synced with remote auth + profile storage for cross-device login
  app.post('/api/auth/signup', async (req, res) => {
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

    const result = createAccount({
      id: provisioned.userId,
      email,
      password,
      displayName,
      username,
      deviceLabel,
    });
    if (result.error || !result.user || !result.token) {
      res.status(400).json({ error: result.error || 'Could not create account.' });
      return;
    }

    res.status(201).json({
      user: result.user,
      token: result.token,
      newlyUnlocked: result.newlyUnlocked ?? [],
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const identifier =
      typeof body.identifier === 'string'
        ? body.identifier
        : typeof body.email === 'string'
        ? body.email
        : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const deviceLabel = typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined;

    // Prioritize remote cloud auth verification so cross-device accounts always resolve their real UUID & profile
    const external = await tryVerifyExternalPasswordLogin(identifier, password, deviceLabel);
    if (external?.user && external?.token) {
      res.json({ user: external.user, token: external.token });
      return;
    }

    const result = authenticateAccount({ identifier, password, deviceLabel });
    if (result.user && result.token) {
      // Backfill remote auth & profile for older local-only accounts so cross-device login works next time
      void provisionCloudAuthAndProfile({
        email: result.user.email,
        password,
        displayName: result.user.displayName,
        username: result.user.username,
      }).catch(() => {});
      res.json({ user: result.user, token: result.token });
      return;
    }

    res.status(401).json({
      error: external?.error || result.error || 'Invalid email, username, or password.',
    });
  });

  // Bridges an existing verified external auth token into the alawiEMU platform account store
  app.post('/api/auth/bridge', async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const accessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
    const deviceLabel = typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined;
    const { url, anonKey } = getCloudConfig();

    if (!accessToken || !url || !anonKey) {
      res.status(401).json({ error: 'Authentication session could not be verified.' });
      return;
    }

    try {
      const verifyRes = await fetch(`${url}/auth/v1/user`, {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${accessToken}`,
        },
      });
      if (!verifyRes.ok) {
        res.status(401).json({ error: 'Invalid session token.' });
        return;
      }
      const userData = (await verifyRes.json()) as {
        id?: string;
        email?: string;
        user_metadata?: { display_name?: string; username?: string };
      };
      if (!userData.id || !userData.email) {
        res.status(401).json({ error: 'Incomplete account identity.' });
        return;
      }

      const profileRow = await fetchRemoteProfileRow({
        url,
        apiKey: anonKey,
        bearerToken: accessToken,
        userId: userData.id,
      });

      const resolvedDisplayName =
        profileRow?.display_name ||
        userData.user_metadata?.display_name ||
        userData.email.split('@')[0] ||
        'Player';
      const resolvedUsername = profileRow?.username || userData.user_metadata?.username;

      if (!profileRow) {
        await upsertRemoteProfileRow({
          url,
          apiKey: anonKey,
          bearerToken: accessToken,
          userId: userData.id,
          displayName: resolvedDisplayName,
          username: resolvedUsername,
        });
      }

      const bridged = upsertExternalAccount({
        externalId: userData.id,
        email: userData.email,
        displayName: resolvedDisplayName,
        username: resolvedUsername,
        deviceLabel,
      });
      res.json(bridged);
    } catch {
      res.status(502).json({ error: 'Account service temporarily unavailable.' });
    }
  });

  // Current authenticated user's complete workspace state
  app.get('/api/me/workspace', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const state = getUserWorkspaceState(userId);
    if (!state) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json(state);
  });

  // Profile, privacy, hardware & companion updates
  app.patch('/api/me/profile', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = updateProfile(userId, body);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  // Personal game metadata (custom titles, artwork, status, ratings, reviews, notes, sharing)
  app.post('/api/me/games', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = upsertGameMetadata(userId, body);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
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

  app.delete('/api/me/roms/:romHash', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }

    const rawHash = String(req.params.romHash || '').trim().toLowerCase();
    const targetPath = resolveConfinedRomPath(userId, rawHash);
    if (targetPath) {
      try {
        fs.rmSync(targetPath, { force: true });
      } catch {
        // Ignore missing file on disk
      }
    }
    deleteCloudRomRecord(userId, rawHash);
    res.json({ ok: true });
  });

  // Recorded play sessions & live currently playing status
  app.post('/api/me/sessions', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = recordGameSession(userId, {
      romHash: String(body.romHash || ''),
      romTitle: String(body.romTitle || 'Untitled Game'),
      systemId: body.systemId,
      durationSeconds: Number(body.durationSeconds || 0),
      deviceLabel: String(body.deviceLabel || 'Web Browser'),
      localHour: typeof body.localHour === 'number' ? body.localHour : undefined,
      isStart: Boolean(body.isStart),
      isEnd: Boolean(body.isEnd),
    });
    res.json(result);
  });

  // Custom collections
  app.post('/api/me/collections', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = manageCollection(userId, body);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  // Cloud saves with automatic version backup preservation
  app.post('/api/me/saves', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const check = validateSavePayload(body);
    if (!check.valid) {
      res.status(400).json({ error: check.errors[0] || 'Invalid save payload.' });
      return;
    }
    const result = commitCloudSaveWithBackup(userId, body);
    res.json(result);
  });

  app.delete('/api/me/saves/:slotId', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    deleteCloudSaveForUser(userId, decodeURIComponent(req.params.slotId));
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
  app.get('/api/community/explore', (req, res) => {
    const viewerId = getAuthenticatedUserId(req);
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    res.json(getExploreData(viewerId, q));
  });

  app.get('/api/community/feed', (req, res) => {
    const viewerId = getAuthenticatedUserId(req);
    const scope = req.query.scope === 'following' ? 'following' : 'global';
    res.json({ items: getCommunityFeed(viewerId, scope) });
  });

  app.get('/api/community/profiles/:username', (req, res) => {
    const viewerId = getAuthenticatedUserId(req);
    const profile = getPublicProfile(viewerId, req.params.username);
    if (!profile) {
      res.status(404).json({ error: 'Player profile not found or private.' });
      return;
    }
    res.json({ profile });
  });

  app.post('/api/community/follow/:username', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in to follow players.' });
      return;
    }
    const result = toggleFollowUser(userId, req.params.username);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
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

  return app;
}
