import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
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
  const payload = {
    id: params.userId,
    username: cleanUsername,
    display_name: cleanDisplayName,
    updated_at: new Date().toISOString(),
  };

  try {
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
        'Could not save your profile row in the cloud database. Make sure the latest database migration SQL has been executed.'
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

  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  // Security headers compatible with AI Studio iframe embedding & Vercel
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Health endpoint (never exposes secret values or backend vendor branding)
  app.get('/api/health', (_req, res) => {
    const { url, anonKey, serviceKey } = getCloudConfig();
    const urlConfigured = Boolean(url.startsWith('https://'));
    const anonKeyConfigured = anonKey.length > 16;
    const serviceKeyConfigured = serviceKey.length > 16;
    const hasAnyCloudEnv = Object.keys(process.env).some((k) => k.toUpperCase().includes('SUPA'));
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      environment: process.env.VERCEL_ENV || (process.env.VERCEL ? 'vercel' : 'standalone'),
      hasAnyCloudEnv,
      urlConfigured,
      anonKeyConfigured,
      serviceKeyConfigured,
      cloudSyncReady: Boolean(urlConfigured && anonKeyConfigured),
      adminProvisioningReady: Boolean(urlConfigured && serviceKeyConfigured),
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
  app.patch('/api/me/profile', async (req, res) => {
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
    const { url, serviceKey } = getCloudConfig();
    if (result.user && url.startsWith('https://') && serviceKey.length > 16) {
      const adminClient = createServerCloudClient(url, serviceKey);
      await upsertRemoteProfileRow({
        client: adminClient,
        userId: result.user.id,
        displayName: result.user.displayName,
        username: result.user.username,
      });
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
