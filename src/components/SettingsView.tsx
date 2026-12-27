import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  DownloadCloud,
  Gamepad2,
  HardDrive,
  Laptop,
  Loader2,
  LogOut,
  RefreshCw,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  User as UserIcon,
} from 'lucide-react';
import { CorePreloader, listUniqueCoreArchives } from '@alawiemux/runtime';
import type { CoreCacheSummary } from '@alawiemux/types';
import {
  BIOS_CATALOG,
  deleteBiosFile,
  listStoredBios,
  saveBiosFile,
  type StoredBiosRecord,
} from '../lib/biosVault';
import { formatByteSize, type PerformancePreset, type ShaderMode } from '../lib/emulatorLogic';
import {
  loadAutoSavePrefs,
  saveAutoSavePrefs,
  type AutoSaveIntervalMinutes,
} from '../lib/autoSavePrefs';
import type {
  PlatformUser,
  PrivacySettings,
  ProfileVisibility,
} from '../lib/platformTypes';
import { SYSTEM_LIST, VENDOR_ORDER, type ConsoleVendor, type SystemId } from '../lib/systems';
import { ControllerTester } from './ControllerTester';
import { RevealBlock, TactileButton } from './MotionPrimitives';
import { HoldButton } from './reactbits';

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
  onExportData?: () => Promise<{ data?: Record<string, unknown>; error?: string }>;
  onDeleteUserData?: (params: { confirmText: string; deleteAccount: boolean }) => Promise<{ error?: string }>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  performancePreset,
  onChangePreset,
  onSaveProfile,
  onSignOut,
  onNavigate,
  onReplayOnboarding,
  onExportData,
  onDeleteUserData,
}) => {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [username, setUsername] = useState(user.username);
  const [bio, setBio] = useState(user.bio);
  const [favoriteConsoles, setFavoriteConsoles] = useState<SystemId[]>(user.favoriteConsoles);
  const [consoleVendorTab, setConsoleVendorTab] = useState<ConsoleVendor>('Nintendo');
  const [privacy, setPrivacy] = useState<PrivacySettings>(user.privacy);
  const [shader, setShader] = useState<ShaderMode>(user.preferredShader);
  const [companionEnabled, setCompanionEnabled] = useState(user.companion.enabled);
  const [autoSavePrefs, setAutoSavePrefs] = useState(() => loadAutoSavePrefs());
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exportingData, setExportingData] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteFullAccount, setDeleteFullAccount] = useState(true);
  const [deletingData, setDeletingData] = useState(false);
  const [deleteErr, setDeleteErr] = useState<string | null>(null);

  const preloader = useMemo(() => new CorePreloader(), []);
  const coreSpecs = useMemo(() => listUniqueCoreArchives(), []);
  const [cacheSummary, setCacheSummary] = useState<CoreCacheSummary>(() =>
    preloader.getSummary()
  );
  const [storedBios, setStoredBios] = useState<StoredBiosRecord[]>([]);
  const [biosNotice, setBiosNotice] = useState<string | null>(null);

  useEffect(() => {
    const unsub = preloader.subscribe((next) => setCacheSummary(next));
    void preloader.inspectCache().catch(() => {});
    void listStoredBios().then(setStoredBios);
    return () => {
      unsub();
      preloader.cancel();
    };
  }, [preloader]);

  const handleBiosUpload = async (file: File) => {
    setBiosNotice(null);
    try {
      const saved = await saveBiosFile(file);
      const next = await listStoredBios();
      setStoredBios(next);
      setBiosNotice(
        saved.verified
          ? `Verified BIOS mounted: ${saved.filename}`
          : `Saved BIOS: ${saved.filename} (custom / unverified checksum)`
      );
    } catch {
      setBiosNotice('Could not store BIOS file in browser vault.');
    }
  };

  const handleBiosDelete = async (filename: string) => {
    await deleteBiosFile(filename);
    setStoredBios(await listStoredBios());
    setBiosNotice(`Removed ${filename} from BIOS Vault.`);
  };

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
      <RevealBlock className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-neutral-200 dark:border-white/10">
        <div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Account · Privacy · Hardware · Offline Cores
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">Account Settings</h1>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate(`/u/${encodeURIComponent(user.username)}`)}
            className="px-4 py-2 min-h-[40px] rounded-xl border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#14161C] hover:border-[#F97316] text-xs font-medium cursor-pointer"
          >
            View My Profile
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#14161C] hover:border-red-500/60 hover:text-red-500 text-xs font-medium cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </RevealBlock>

      <form onSubmit={handleSubmit} className="space-y-8">
        {/* Profile Identity */}
        <section className="bento-tile p-6 space-y-5">
          <div className="flex items-center gap-2">
            <UserIcon className="w-4 h-4 text-[#F97316] dark:text-[#FB923C]" />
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
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-sm"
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
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-sm"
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
              className="w-full px-3.5 py-2.5 rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-sm"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-xs font-medium text-neutral-500">
                Favorite Consoles ({favoriteConsoles.length}/5)
              </span>
              <div className="flex flex-wrap gap-1">
                {VENDOR_ORDER.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setConsoleVendorTab(v)}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                      consoleVendorTab === v
                        ? 'bg-[#F97316] text-[#08090B]'
                        : 'text-neutral-500 hover:text-white'
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {SYSTEM_LIST.filter((s) => s.vendor === consoleVendorTab).map((sys) => {
                const selected = favoriteConsoles.includes(sys.id);
                return (
                  <button
                    key={sys.id}
                    type="button"
                    onClick={() => toggleConsole(sys.id)}
                    className={`px-3 py-1.5 min-h-[34px] rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                      selected
                        ? 'border-[#F97316] bg-[#F97316]/10 text-[#F97316] dark:text-[#FB923C]'
                        : 'border-neutral-300 dark:border-white/10 text-neutral-600 dark:text-neutral-400'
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
        <section className="bento-tile p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#22C55E]" />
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
              className="w-full sm:w-72 px-3.5 py-2.5 min-h-[44px] rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-sm"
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
                  className="mt-1 accent-[#F97316]"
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
          <div className="bento-tile p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#F97316] dark:text-[#FB923C]" />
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
                className="w-full px-3 py-2 min-h-[42px] rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-xs"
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
                className="w-full px-3 py-2 min-h-[42px] rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-xs"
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
                className="accent-[#F97316]"
              />
              <span>Show interactive dinosaur companion widget</span>
            </label>

            <div className="pt-3 border-t border-neutral-200 dark:border-white/10 space-y-2.5">
              <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSavePrefs.enabled}
                  onChange={(e) => {
                    const next = saveAutoSavePrefs({ enabled: e.target.checked });
                    setAutoSavePrefs(next);
                  }}
                  className="accent-[#F97316]"
                />
                <span>
                  <strong className="font-medium">Rolling Auto-Save States</strong>
                  <span className="block text-[11px] text-neutral-500">
                    Replaces the previous auto-save every interval to keep only your latest progress.
                  </span>
                </span>
              </label>

              {autoSavePrefs.enabled && (
                <div>
                  <label htmlFor="settings-autosave-interval" className="block text-xs text-neutral-500 mb-1">
                    Auto-Save Interval
                  </label>
                  <select
                    id="settings-autosave-interval"
                    value={autoSavePrefs.intervalMinutes}
                    onChange={(e) => {
                      const val = Number(e.target.value) as AutoSaveIntervalMinutes;
                      setAutoSavePrefs(saveAutoSavePrefs({ intervalMinutes: val }));
                    }}
                    className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-xs"
                  >
                    <option value={10}>Every 10 minutes</option>
                    <option value={12}>Every 12 minutes</option>
                    <option value={15}>Every 15 minutes</option>
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('/companion')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F97316] dark:text-[#FB923C] hover:underline cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Open Companion Studio</span>
              </button>
              {onReplayOnboarding && (
                <button
                  type="button"
                  onClick={onReplayOnboarding}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#F97316] text-xs font-medium cursor-pointer"
                >
                  <span>Replay Boot Setup</span>
                </button>
              )}
            </div>
          </div>

          <div className="bento-tile p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Laptop className="w-4 h-4 text-[#22C55E]" />
              <h2 className="font-display text-base font-bold">Synced Devices</h2>
            </div>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Devices that have authenticated with your alawiEMU account ({user.email}).
            </p>
            <ul className="space-y-2 text-xs">
              {user.devices.map((dev) => (
                <li
                  key={dev}
                  className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#101217]"
                >
                  {dev}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Controller & Keybind Tester */}
        <section className="bento-tile p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gamepad2 className="w-4 h-4 text-[#22C55E]" />
              <h2 className="font-display text-base font-bold">Controller &amp; Keyboard Tester</h2>
            </div>
            <span className="text-[11px] text-neutral-500">Live Input Check</span>
          </div>
          <ControllerTester />
        </section>

        {/* BIOS & Firmware Vault */}
        <section className="bento-tile p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#22C55E]" />
                <h2 className="font-display text-base font-bold">BIOS &amp; Firmware Vault</h2>
              </div>
              <p className="text-xs text-neutral-500">
                Upload your own console BIOS files (stored locally only, auto-mounted on boot). Required for Sega CD, 3DO, PC-FX, Amiga, Atari 5200/Lynx, ColecoVision &amp; Neo Geo.
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold cursor-pointer shrink-0">
              <Upload className="w-3.5 h-3.5" />
              <span>Upload BIOS</span>
              <input
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleBiosUpload(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {biosNotice && (
            <p role="status" className="text-xs font-medium text-emerald-500">
              {biosNotice}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
            {BIOS_CATALOG.map((entry) => {
              const found = storedBios.find(
                (s) => s.filename.toLowerCase() === entry.filename.toLowerCase()
              );
              return (
                <div
                  key={entry.filename}
                  className={`px-3 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                    found
                      ? 'border-[#22C55E]/40 bg-[#22C55E]/10'
                      : entry.required
                        ? 'border-amber-500/35 bg-amber-500/5'
                        : 'border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#101217]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{entry.filename}</div>
                    <div className="text-[10px] text-neutral-500 truncate">
                      {entry.label} · {found ? (found.verified ? 'Verified' : 'Mounted') : entry.required ? 'Required' : 'Optional'}
                    </div>
                  </div>
                  {found && (
                    <button
                      type="button"
                      onClick={() => void handleBiosDelete(found.filename)}
                      aria-label={`Remove ${found.filename}`}
                      className="p-1.5 rounded-md text-neutral-400 hover:text-red-500 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Offline WASM Core Cache Manager */}
        <section className="bento-tile p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-[#F97316]" />
                <h2 className="font-display text-base font-bold">Offline Core Cache</h2>
              </div>
              <p className="text-xs text-neutral-500">
                <span className="tabular-nums font-medium">{cacheSummary.cachedCores}</span> /{' '}
                <span className="tabular-nums">{cacheSummary.totalCores}</span> WASM cores cached for offline PWA play ·{' '}
                <span className="tabular-nums">{formatByteSize(cacheSummary.cachedBytes)}</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={cacheSummary.preloading}
                onClick={() => void preloader.preloadEssential()}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#08090B] text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {cacheSummary.preloading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <DownloadCloud className="w-3.5 h-3.5" />
                )}
                <span>
                  {cacheSummary.preloading
                    ? `Caching ${cacheSummary.activeCoreName || '...'} (${Math.round(cacheSummary.progressRatio * 100)}%)`
                    : `Preload Essential (${cacheSummary.essentialCached}/${cacheSummary.essentialTotal})`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void preloader.inspectCache()}
                aria-label="Inspect core cache"
                className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[36px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#F97316] text-xs cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <HoldButton
                size="sm"
                holdTime={950}
                radius={10}
                backgroundColor="#181A20"
                fillColor="#EF4444"
                textColor="#F4F4F5"
                fillTextColor="#ffffff"
                doneLabel="Cleared"
                onHold={() => void preloader.clearCache()}
              >
                Clear Cache
              </HoldButton>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            {coreSpecs.map((spec) => {
              const isCached = cacheSummary.cachedCoreNames.includes(spec.coreName);
              return (
                <button
                  key={spec.systemId}
                  type="button"
                  disabled={cacheSummary.preloading}
                  onClick={() => void preloader.preloadSystem(spec.systemId)}
                  className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                    isCached
                      ? 'border-[#22C55E]/40 bg-[#22C55E]/10'
                      : 'border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#101217] hover:border-[#F97316]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold uppercase">{spec.systemId}</span>
                    <span
                      className={`text-[10px] font-medium ${
                        isCached ? 'text-[#22C55E]' : 'text-neutral-500'
                      }`}
                    >
                      {isCached ? 'Cached' : 'Fetch'}
                    </span>
                  </div>
                  <div className="text-[10px] text-neutral-500 truncate mt-0.5">{spec.coreName}</div>
                </button>
              );
            })}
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
            className="px-6 py-3 min-h-[46px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-sm font-semibold cursor-pointer"
          >
            {saving ? 'Saving Changes...' : 'Save Settings'}
          </TactileButton>
        </div>
      </form>

      {/* Data Export & Full Deletion Request */}
      {(onExportData || onDeleteUserData) && (
        <section className="bento-tile p-6 space-y-4 border-red-500/20">
          <div className="space-y-1">
            <h2 className="font-display text-base font-bold">Your Data &amp; Deletion</h2>
            <p className="text-xs text-neutral-500">
              Download your account data anytime or delete all games, saves, and profile records permanently.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {onExportData && (
              <button
                type="button"
                disabled={exportingData}
                onClick={async () => {
                  setExportingData(true);
                  const res = await onExportData();
                  setExportingData(false);
                  if (res.data) {
                    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `alawiemu-data-${user.username}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] rounded-lg border border-neutral-300 dark:border-white/15 hover:border-[#22C55E] text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#22C55E]" />
                <span>{exportingData ? 'Preparing...' : 'Download My Data (JSON)'}</span>
              </button>
            )}
            {onDeleteUserData && (
              <button
                type="button"
                onClick={() => {
                  setDeleteConfirmText('');
                  setDeleteErr(null);
                  setDeleteModalOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] rounded-lg border border-red-500/40 text-red-500 hover:bg-red-500/10 text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Request Data / Account Deletion</span>
              </button>
            )}
          </div>
        </section>
      )}

      {deleteModalOpen && onDeleteUserData && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm data deletion"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#14161C] p-6 space-y-4 shadow-2xl">
            <h2 className="font-display text-lg font-bold text-white">Delete Your Cloud &amp; Local Data</h2>
            <p className="text-xs text-neutral-400 leading-relaxed">
              This removes your ROMs, save slots, trophies, and community posts from both this browser and our database.
            </p>
            <label className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={deleteFullAccount}
                onChange={(e) => setDeleteFullAccount(e.target.checked)}
                className="accent-[#F97316]"
              />
              <span>Also permanently close and delete my login account</span>
            </label>
            <div>
              <label htmlFor="delete-confirm-input" className="block text-xs text-neutral-400 mb-1">
                Type <strong>DELETE</strong> to confirm:
              </label>
              <input
                id="delete-confirm-input"
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                className="w-full px-3 py-2 rounded-lg bg-[#101217] border border-white/10 text-sm text-white"
              />
            </div>
            {deleteErr && <p className="text-xs text-red-400">{deleteErr}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingData}
                onClick={() => setDeleteModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-white/10 text-xs text-neutral-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingData || deleteConfirmText !== 'DELETE'}
                onClick={async () => {
                  setDeletingData(true);
                  setDeleteErr(null);
                  const res = await onDeleteUserData({
                    confirmText: deleteConfirmText,
                    deleteAccount: deleteFullAccount,
                  });
                  setDeletingData(false);
                  if (res.error) setDeleteErr(res.error);
                  else setDeleteModalOpen(false);
                }}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
              >
                {deletingData ? 'Deleting...' : 'Confirm Permanent Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
