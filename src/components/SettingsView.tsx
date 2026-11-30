import React, { useState } from 'react';
import { Check, Laptop, LogOut, Shield, Sliders, Sparkles, User as UserIcon } from 'lucide-react';
import type { PerformancePreset, ShaderMode } from '../lib/emulatorLogic';
import type {
  PlatformUser,
  PrivacySettings,
  ProfileVisibility,
} from '../lib/platformTypes';
import { SYSTEM_LIST, type SystemId } from '../lib/systems';
import { RevealBlock, TactileButton } from './MotionPrimitives';

interface SettingsViewProps {
  user: PlatformUser;
  performancePreset: PerformancePreset;
  onChangePreset: (preset: PerformancePreset) => void;
  onSaveProfile: (patch: {
    displayName?: string;
    username?: string;
    bio?: string;
    favoriteConsoles?: SystemId[];
    privacy?: Partial<PrivacySettings>;
    performancePreset?: PerformancePreset;
    preferredShader?: ShaderMode;
    companion?: { enabled?: boolean };
  }) => Promise<{ error?: string }>;
  onSignOut: () => Promise<void>;
  onNavigate: (path: string) => void;
  onReplayOnboarding?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  performancePreset,
  onChangePreset,
  onSaveProfile,
  onSignOut,
  onNavigate,
  onReplayOnboarding,
}) => {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [username, setUsername] = useState(user.username);
  const [bio, setBio] = useState(user.bio);
  const [favoriteConsoles, setFavoriteConsoles] = useState<SystemId[]>(user.favoriteConsoles);
  const [privacy, setPrivacy] = useState<PrivacySettings>(user.privacy);
  const [shader, setShader] = useState<ShaderMode>(user.preferredShader);
  const [companionEnabled, setCompanionEnabled] = useState(user.companion.enabled);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleConsole = (id: SystemId) => {
    setFavoriteConsoles((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 5) return prev;
      return [...prev, id];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await onSaveProfile({
        displayName,
        username,
        bio,
        favoriteConsoles,
        privacy,
        performancePreset,
        preferredShader: shader,
        companion: { enabled: companionEnabled },
      });
      if (res.error) {
        setErrorMsg(res.error);
      } else {
        setStatusMsg('Account, privacy, and hardware settings saved.');
        window.setTimeout(() => setStatusMsg(null), 3000);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-8">
      <RevealBlock className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-neutral-200 dark:border-[#24272E]">
        <div>
          <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
            Account · Privacy · Hardware · Devices
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">Account Settings</h1>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate(`/u/${encodeURIComponent(user.username)}`)}
            className="px-4 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] text-xs font-medium cursor-pointer"
          >
            View My Profile
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-red-500/60 hover:text-red-500 text-xs font-medium cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </RevealBlock>

      <form onSubmit={handleSubmit} className="space-y-8">
        {/* Profile Identity */}
        <section className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-5">
          <div className="flex items-center gap-2">
            <UserIcon className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52]" />
            <h2 className="font-display text-lg font-bold">Public Gaming Identity</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="settings-display-name" className="block text-xs font-medium text-neutral-500 mb-1.5">
                Display Name
              </label>
              <input
                id="settings-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-sm"
              />
            </div>

            <div>
              <label htmlFor="settings-username" className="block text-xs font-medium text-neutral-500 mb-1.5">
                Unique Username (@handle)
              </label>
              <input
                id="settings-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] font-mono text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="settings-bio" className="block text-xs font-medium text-neutral-500 mb-1.5">
              Short Biography (max 280 chars)
            </label>
            <textarea
              id="settings-bio"
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Favorite handhelds, genres, or classic series..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-sm"
            />
          </div>

          <div>
            <div className="text-xs font-medium text-neutral-500 mb-2">
              Favorite Consoles (up to 5)
            </div>
            <div className="flex flex-wrap gap-2">
              {SYSTEM_LIST.map((sys) => {
                const selected = favoriteConsoles.includes(sys.id);
                return (
                  <button
                    key={sys.id}
                    type="button"
                    onClick={() => toggleConsole(sys.id)}
                    className={`px-3 py-1.5 min-h-[36px] rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                      selected
                        ? 'border-[#D4441F] bg-[#D4441F]/10 text-[#D4441F] dark:text-[#FF7A52]'
                        : 'border-neutral-300 dark:border-[#2B2F36] text-neutral-600 dark:text-neutral-400'
                    }`}
                  >
                    {selected && <Check className="w-3 h-3" />}
                    <span>{sys.shortName}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Privacy Controls */}
        <section className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#7C9A7A]" />
            <h2 className="font-display text-lg font-bold">Privacy &amp; Visibility</h2>
          </div>

          <div>
            <label htmlFor="settings-visibility" className="block text-xs font-medium text-neutral-500 mb-1.5">
              Profile Visibility
            </label>
            <select
              id="settings-visibility"
              value={privacy.profileVisibility}
              onChange={(e) =>
                setPrivacy((p) => ({ ...p, profileVisibility: e.target.value as ProfileVisibility }))
              }
              className="w-full sm:w-72 px-3.5 py-2.5 min-h-[44px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-sm"
            >
              <option value="public">Public (discoverable in Explore)</option>
              <option value="followers">Followers Only</option>
              <option value="private">Private (only visible to you)</option>
            </select>
          </div>

          <div className="space-y-3 pt-2">
            {(
              [
                {
                  key: 'showCurrentlyPlaying',
                  title: 'Show Currently Playing Status',
                  desc: 'Allow followed players to see what game and console you are currently playing.',
                },
                {
                  key: 'showActivity',
                  title: 'Share Milestones & Activity to Feed',
                  desc: 'Post game completions, rare achievements, and shared game cards to your feed.',
                },
                {
                  key: 'showStats',
                  title: 'Display Public Gaming Statistics',
                  desc: 'Show total playtime, completion counts, and trophy totals on your profile.',
                },
              ] as const
            ).map((opt) => (
              <label key={opt.key} className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={privacy[opt.key]}
                  onChange={(e) => setPrivacy((p) => ({ ...p, [opt.key]: e.target.checked }))}
                  className="mt-1 accent-[#D4441F]"
                />
                <span className="text-sm">
                  <strong className="block font-medium">{opt.title}</strong>
                  <span className="text-xs text-neutral-500">{opt.desc}</span>
                </span>
              </label>
            ))}
          </div>
        </section>

        {/* Hardware, Companion & Devices */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52]" />
              <h2 className="font-display text-base font-bold">Hardware &amp; Companion</h2>
            </div>

            <div>
              <label htmlFor="settings-preset" className="block text-xs text-neutral-500 mb-1.5">
                Default Hardware Profile
              </label>
              <select
                id="settings-preset"
                value={performancePreset}
                onChange={(e) => onChangePreset(e.target.value as PerformancePreset)}
                className="w-full px-3 py-2 min-h-[42px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-xs"
              >
                <option value="low-end">Low-End Safe (1x scale, auto frameskip)</option>
                <option value="balanced">Balanced (60fps, 10s rewind)</option>
                <option value="crisp">Crisp Native (2x scale, 20s rewind)</option>
              </select>
            </div>

            <div>
              <label htmlFor="settings-shader" className="block text-xs text-neutral-500 mb-1.5">
                Default Display Filter
              </label>
              <select
                id="settings-shader"
                value={shader}
                onChange={(e) => setShader(e.target.value as ShaderMode)}
                className="w-full px-3 py-2 min-h-[42px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-xs"
              >
                <option value="clean">Clean Pixel</option>
                <option value="lcd">Handheld LCD Grid</option>
                <option value="crt">CRT Scanlines</option>
              </select>
            </div>

            <label className="flex items-center gap-2.5 text-xs pt-2 cursor-pointer">
              <input
                type="checkbox"
                checked={companionEnabled}
                onChange={(e) => setCompanionEnabled(e.target.checked)}
                className="accent-[#D4441F]"
              />
              <span>Show interactive dinosaur companion widget</span>
            </label>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('/companion')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D4441F] dark:text-[#FF7A52] hover:underline cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Open Companion Studio</span>
              </button>
              {onReplayOnboarding && (
                <button
                  type="button"
                  onClick={onReplayOnboarding}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#D4441F] text-xs font-medium cursor-pointer"
                >
                  <span>Replay Boot Setup</span>
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Laptop className="w-4 h-4 text-[#7C9A7A]" />
              <h2 className="font-display text-base font-bold">Synced Devices</h2>
            </div>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Devices that have authenticated with your alawiEMU account ({user.email}).
            </p>
            <ul className="space-y-2 text-xs font-mono">
              {user.devices.map((dev) => (
                <li
                  key={dev}
                  className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-[#24272E] bg-neutral-50 dark:bg-[#141619]"
                >
                  {dev}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-red-500">
            {errorMsg}
          </p>
        )}
        {statusMsg && (
          <p role="status" className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            {statusMsg}
          </p>
        )}

        <div className="flex justify-end">
          <TactileButton
            type="submit"
            disabled={saving}
            className="px-6 py-3 min-h-[46px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-semibold cursor-pointer"
          >
            {saving ? 'Saving Changes...' : 'Save Settings'}
          </TactileButton>
        </div>
      </form>
    </div>
  );
};
