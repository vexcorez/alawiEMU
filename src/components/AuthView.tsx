import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  FolderOpen,
  Gamepad2,
  Lock,
  LogOut,
  Settings,
  ShieldCheck,
  Sparkles,
  Trophy,
  User as UserIcon,
} from 'lucide-react';
import { detectDeviceLabel } from '../lib/localDb';
import {
  bridgeExternalSession,
  loginPlatformAccount,
  setAuthToken,
  signupPlatformAccount,
} from '../lib/platformApi';
import type { PlatformUser } from '../lib/platformTypes';
import {
  ensureCloudConfigured,
  setSupabaseSession,
  signInSupabase,
  signInSupabaseWithIdentifier,
} from '../lib/supabase';
import { DinoSprite } from './DinoSprite';
import { RevealBlock, TactileButton } from './MotionPrimitives';

const BRAND_ICON_SRC = '/assets/aistudio/Gemini_Generated_Image_tgqduztgqduztgqd__1__37be840f.png';

interface AuthViewProps {
  initialMode: 'signup' | 'login';
  user: PlatformUser | null;
  playGateReason?: boolean;
  onAuthSuccess: (user: PlatformUser, newlyUnlockedIds?: string[]) => void;
  onSignOut: () => Promise<void>;
  onNavigate: (path: string) => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  initialMode,
  user,
  playGateReason = false,
  onAuthSuccess,
  onSignOut,
  onNavigate,
}) => {
  const [mode, setMode] = useState<'signup' | 'login'>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const switchMode = (next: 'signup' | 'login') => {
    setMode(next);
    setError(null);
    const qs = playGateReason ? '?gate=play' : '';
    window.history.replaceState({}, '', `${next === 'signup' ? '/signup' : '/login'}${qs}`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (mode === 'signup') {
      if (displayName.trim().length < 2) {
        setError('Enter a display name (at least 2 characters).');
        return;
      }
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setError('Enter a valid email address.');
        return;
      }
      if (username.trim() && !/^[a-zA-Z0-9_-]{3,24}$/.test(username.trim())) {
        setError('Username must be 3–24 characters using letters, numbers, underscores, or hyphens.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    } else {
      if (!trimmedEmail) {
        setError('Enter your email address or @username.');
        return;
      }
      if (password.length < 6) {
        setError('Enter your account password.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const deviceLabel = detectDeviceLabel();

      if (mode === 'signup') {
        const res = await signupPlatformAccount({
          email: trimmedEmail,
          password,
          displayName: displayName.trim(),
          username: username.trim() || undefined,
          deviceLabel,
        });
        if (res.error || !res.user) {
          setAuthToken(null);
          setError(res.error || 'Could not create your alawiEMU account.');
          return;
        }

        const cloudReady = await ensureCloudConfigured();
        if (!cloudReady) {
          setAuthToken(null);
          setError(
            'Cloud database client is not configured on this deployment yet. Verify your database URL and public API key in environment variables and redeploy.'
          );
          return;
        }

        let cloudActivated = false;
        let cloudErr: string | null = null;

        if (res.cloudSession?.accessToken && res.cloudSession?.refreshToken) {
          const applied = await setSupabaseSession(
            res.cloudSession.accessToken,
            res.cloudSession.refreshToken
          ).catch(() => ({ user: null, error: 'Could not activate cloud session.' }));
          cloudActivated = Boolean(applied.user);
          cloudErr = applied.error;
        }

        if (!cloudActivated) {
          const cloudSignIn = await signInSupabase(trimmedEmail, password).catch(() => ({
            user: null,
            accessToken: null,
            error: 'Could not start a live cloud session.',
          }));
          cloudActivated = Boolean(cloudSignIn.user && cloudSignIn.accessToken);
          cloudErr = cloudSignIn.error || cloudErr;
        }

        if (!cloudActivated) {
          setAuthToken(null);
          setError(
            cloudErr ||
              'Your account was not verified in the cloud database session. Check your database auth settings and try again.'
          );
          return;
        }

        onAuthSuccess(res.user, res.newlyUnlocked);
        onNavigate('/library');
      } else {
        const cloudReady = await ensureCloudConfigured();
        if (cloudReady) {
          const directCloud = await signInSupabaseWithIdentifier(trimmedEmail, password).catch(() => ({
            user: null,
            accessToken: null,
            error: null as string | null,
          }));
          if (directCloud.accessToken) {
            const bridged = await bridgeExternalSession(directCloud.accessToken, deviceLabel);
            if (bridged.user) {
              onAuthSuccess(bridged.user);
              onNavigate('/library');
              return;
            }
          }
        }

        const res = await loginPlatformAccount({
          identifier: trimmedEmail,
          password,
          deviceLabel,
        });
        if (res.error || !res.user) {
          setAuthToken(null);
          setError(res.error || 'Invalid email, username, or password.');
          return;
        }

        if (cloudReady) {
          let cloudActivated = false;
          if (res.cloudSession?.accessToken && res.cloudSession?.refreshToken) {
            const applied = await setSupabaseSession(
              res.cloudSession.accessToken,
              res.cloudSession.refreshToken
            ).catch(() => ({ user: null, error: null }));
            cloudActivated = Boolean(applied.user);
          }
          if (!cloudActivated) {
            const loginEmail = res.user.email || (trimmedEmail.includes('@') ? trimmedEmail : '');
            if (loginEmail) {
              const signed = await signInSupabase(loginEmail, password).catch(() => ({
                user: null,
                accessToken: null,
                error: null,
              }));
              cloudActivated = Boolean(signed.user);
            }
          }
          if (!cloudActivated) {
            setAuthToken(null);
            setError('Could not establish a live cloud sync session. Check your credentials and try again.');
            return;
          }
        }

        onAuthSuccess(res.user);
        onNavigate('/library');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-20">
        <RevealBlock className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 sm:p-10 space-y-6">
          <div className="flex items-center gap-4 pb-6 border-b border-neutral-200 dark:border-[#24272E]">
            <DinoSprite config={user.companion} mood="welcome" size={64} />
            <div className="min-w-0">
              <h1 className="font-display text-2xl font-bold truncate">{user.displayName}</h1>
              <p className="font-mono text-xs text-neutral-500 dark:text-neutral-400">
                @{user.username} · {user.email}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 text-sm text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            <p>
              Your alawiEMU account is active. Cartridge playback, Cloud Save Vault backups, achievements, and your dinosaur companion are synced across all your devices.
            </p>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <TactileButton
              type="button"
              onClick={() => onNavigate('/library')}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-semibold cursor-pointer"
            >
              <FolderOpen className="w-4 h-4" />
              <span>Open Library</span>
            </TactileButton>

            <button
              type="button"
              onClick={() => onNavigate(`/u/${encodeURIComponent(user.username)}`)}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:bg-neutral-100 dark:hover:bg-[#21242A] text-sm font-medium cursor-pointer"
            >
              <UserIcon className="w-4 h-4" />
              <span>Public Profile</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/companion')}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:bg-neutral-100 dark:hover:bg-[#21242A] text-sm font-medium cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#7C9A7A]" />
              <span>Companion Studio</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/settings')}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:bg-neutral-100 dark:hover:bg-[#21242A] text-sm font-medium cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              <span>Settings</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void onSignOut();
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] text-neutral-600 dark:text-neutral-400 hover:text-red-500 hover:border-red-500/50 text-sm font-medium ml-auto cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </RevealBlock>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        {/* Left 5 Cols: Clear Account Benefits */}
        <RevealBlock className="lg:col-span-5 space-y-6">
          <div className="inline-flex items-center gap-3">
            <img
              src={BRAND_ICON_SRC}
              alt="alawiEMU pixel dinosaur mascot"
              className="w-10 h-10 object-contain pixelated shrink-0"
            />
            <span className="font-display text-xl font-bold tracking-tight">alawiEMU</span>
          </div>

          <div className="space-y-3">
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
              {mode === 'signup'
                ? 'Create your alawiEMU account and play immediately.'
                : 'Sign in to your alawiEMU ecosystem.'}
            </h1>
            <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 leading-relaxed">
              Your games, your progress, your people, everywhere. Creating an account takes seconds and unlocks instant playback with no email confirmation wait.
            </p>
          </div>

          <ul className="space-y-3 pt-4 border-t border-neutral-200 dark:border-[#24272E] text-sm text-neutral-600 dark:text-neutral-400">
            <li className="flex items-start gap-2.5">
              <Gamepad2 className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52] mt-0.5 shrink-0" />
              <span>Instant access to all supported browser console cores with live playtime tracking.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Cloud className="w-4 h-4 text-[#7C9A7A] mt-0.5 shrink-0" />
              <span>Automatic alawiEMU Cloud Sync with named save slots and backup version history.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Trophy className="w-4 h-4 text-[#7C9A7A] mt-0.5 shrink-0" />
              <span>Unlock 34 achievements, personal milestones, and dinosaur companion cosmetics.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#7C9A7A] mt-0.5 shrink-0" />
              <span>Private Cloud ROM Vault syncs your own backups across devices—never shared publicly in community cards.</span>
            </li>
          </ul>
        </RevealBlock>

        {/* Right 7 Cols: Instant Sign Up / Sign In Form */}
        <RevealBlock delay={0.06} className="lg:col-span-7">
          <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 sm:p-8 space-y-6">
            {playGateReason && (
              <div
                role="status"
                className="rounded-lg border border-[#D4441F]/50 bg-[#D4441F]/10 p-4 flex items-start gap-3 text-xs text-[#141518] dark:text-[#F4F4F5] leading-relaxed"
              >
                <Lock className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52] shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Account required to play cartridges.</span>{' '}
                  Create your free alawiEMU account or sign in below to load ROMs, track playtime, earn achievements, and protect your progress in the Cloud Save Vault.
                </div>
              </div>
            )}

            {/* Mode Switcher */}
            <div
              role="tablist"
              aria-label="Account authentication mode"
              className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-neutral-100 dark:bg-[#111214] border border-neutral-200 dark:border-[#24272E]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => switchMode('signup')}
                className={`py-2.5 min-h-[42px] rounded-md text-sm font-medium transition-colors cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-[#D4441F] text-white'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-white'
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`py-2.5 min-h-[42px] rounded-md text-sm font-medium transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-[#D4441F] text-white'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-white'
                }`}
              >
                Sign In
              </button>
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {mode === 'signup' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="auth-display-name"
                      className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5"
                    >
                      Display Name
                    </label>
                    <input
                      id="auth-display-name"
                      type="text"
                      autoComplete="nickname"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Player name"
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-sm text-[#141518] dark:text-[#F4F4F5] placeholder:text-neutral-500 focus:border-[#D4441F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="auth-username"
                      className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5"
                    >
                      Username <span className="text-neutral-500 font-normal">(optional)</span>
                    </label>
                    <input
                      id="auth-username"
                      type="text"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="retro_runner"
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] font-mono text-sm text-[#141518] dark:text-[#F4F4F5] placeholder:text-neutral-500 focus:border-[#D4441F] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5"
                >
                  {mode === 'signup' ? 'Email Address' : 'Email or Username'}
                </label>
                <input
                  id="auth-email"
                  type={mode === 'signup' ? 'email' : 'text'}
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={mode === 'signup' ? 'you@example.com' : 'you@example.com or username'}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-sm text-[#141518] dark:text-[#F4F4F5] placeholder:text-neutral-500 focus:border-[#D4441F] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                    className="w-full pl-3.5 pr-11 py-2.5 min-h-[44px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-sm text-[#141518] dark:text-[#F4F4F5] placeholder:text-neutral-500 focus:border-[#D4441F] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {mode === 'signup' && (
                <div>
                  <label
                    htmlFor="auth-confirm-password"
                    className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-sm text-[#141518] dark:text-[#F4F4F5] placeholder:text-neutral-500 focus:border-[#D4441F] focus:outline-none"
                  />
                </div>
              )}

              {error && (
                <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                  {error}
                </p>
              )}

              <TactileButton
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-5 min-h-[48px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <span>
                  {submitting
                    ? mode === 'signup'
                      ? 'Creating Account...'
                      : 'Signing In...'
                    : mode === 'signup'
                    ? 'Create Account & Start Playing'
                    : 'Sign In to alawiEMU'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </TactileButton>
            </form>

            <div className="pt-4 border-t border-neutral-200 dark:border-[#24272E] flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
              <span>
                {mode === 'signup' ? 'Already have an account?' : 'New to alawiEMU?'}
              </span>
              <button
                type="button"
                onClick={() => switchMode(mode === 'signup' ? 'login' : 'signup')}
                className="font-medium text-[#D4441F] dark:text-[#FF7A52] hover:underline cursor-pointer"
              >
                {mode === 'signup' ? 'Sign in instead' : 'Create a free account'}
              </button>
            </div>
          </div>
        </RevealBlock>
      </div>
    </div>
  );
};
