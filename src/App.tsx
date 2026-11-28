import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { AchievementToast } from './components/AchievementToast';
import { AchievementsView } from './components/AchievementsView';
import { AppShell, type AppRoute } from './components/AppShell';
import { AuthView } from './components/AuthView';
import { CommunityView } from './components/CommunityView';
import { CompanionStudioView } from './components/CompanionStudioView';
import { DinoCompanionWidget } from './components/DinoCompanionWidget';
import { EmulatorStage } from './components/EmulatorStage';
import { GameDetailView } from './components/GameDetailView';
import { HowItWorksView } from './components/HowItWorksView';
import { LandingView } from './components/LandingView';
import { LegalView } from './components/LegalView';
import { LibraryView } from './components/LibraryView';
import { NotFoundView } from './components/NotFoundView';
import { ProfileView } from './components/ProfileView';
import { SavesVaultView } from './components/SavesVaultView';
import { SettingsView } from './components/SettingsView';
import { StatsView } from './components/StatsView';
import {
  ACHIEVEMENT_DEFINITIONS,
  type AchievementDefinition,
} from './lib/achievementsCatalog';
import type { PerformancePreset, SaveSlotRecord } from './lib/emulatorLogic';
import {
  detectDeviceLabel,
  getRomBinaryWithCloudFallback,
  getRomById,
  importRomFile,
  listAllRoms,
  listLocalSaveBackups,
  listLocalSaves,
  listSaves,
  mergeLocalAndCloudRoms,
  removeUserRom,
  syncRomToCloudVault,
  touchRomLastPlayed,
  type RomEntry,
} from './lib/localDb';
import {
  bridgeExternalSession,
  fetchWorkspaceState,
  getAuthToken,
  mutateCollection,
  patchMyProfile,
  setAuthToken,
  upsertMyGameMetadata,
} from './lib/platformApi';
import {
  DEFAULT_COMPANION_CONFIG,
  type CloudRomRecord,
  type CompanionConfig,
  type CompanionMood,
  type GameMetadataRecord,
  type GameSessionRecord,
  type PlatformUser,
  type SaveSlotBackupRecord,
  type UserAchievementRecord,
  type UserCollection,
  type UserEvaluationSnapshot,
  type UserMilestoneRecord,
} from './lib/platformTypes';
import {
  fetchRemoteCloudRoms,
  getCurrentCloudAccessToken,
  getCurrentSupabaseUser,
  signOutSupabase,
} from './lib/supabase';
import { ACCEPTED_ROM_EXTENSIONS, CONSOLE_SYSTEMS, type SystemId } from './lib/systems';

interface ParsedLocation {
  route: AppRoute;
  paramId: string | null;
  systemFilter: 'all' | SystemId;
  searchQuery: string;
  playGate: boolean;
  pathname: string;
}

const EMPTY_SNAPSHOT: UserEvaluationSnapshot = {
  totalPlaySeconds: 0,
  gamesImported: 0,
  gamesPlayed: 0,
  gamesCompleted: 0,
  distinctSystemsPlayed: 0,
  distinctGenerationsImported: 0,
  savesCreated: 0,
  saveBackupsCount: 0,
  cloudSyncedCount: 0,
  distinctDevicesCount: 1,
  collectionsCount: 0,
  completedCollectionsCount: 0,
  cheatsActiveCount: 0,
  controllerConnected: false,
  profileUpdated: false,
  bossesDefeatedCount: 0,
  returnedAfter30Days: false,
  playedLateNight: false,
  followersCount: 0,
  followingCount: 0,
  mutualFriendsCount: 0,
  sharedGamesCount: 0,
  reviewsWrittenCount: 0,
  communityInteractionsCount: 0,
  accountAgeDays: 0,
};

function parseBrowserLocation(): ParsedLocation {
  const pathname = window.location.pathname || '/';
  const params = new URLSearchParams(window.location.search);

  const rawSystem = params.get('system') || 'all';
  const systemFilter: 'all' | SystemId =
    rawSystem === 'all' || rawSystem in CONSOLE_SYSTEMS
      ? (rawSystem as 'all' | SystemId)
      : 'all';
  const searchQuery = params.get('q') || '';
  const playGate = params.get('gate') === 'play';

  if (pathname === '/' && params.get('autostart') === '1') {
    return {
      route: 'library',
      paramId: null,
      systemFilter: 'all',
      searchQuery: '',
      playGate: false,
      pathname: '/library',
    };
  }

  if (pathname === '/' || pathname === '/index.html') {
    return { route: 'home', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/library') {
    return { route: 'library', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/saves') {
    return { route: 'saves', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/achievements') {
    return { route: 'achievements', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/companion') {
    return { route: 'companion', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/stats') {
    return { route: 'stats', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/community') {
    return { route: 'community', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/explore') {
    return { route: 'explore', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/settings') {
    return { route: 'settings', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/how-it-works') {
    return { route: 'how-it-works', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/signup' || pathname === '/account') {
    return { route: 'signup', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/login') {
    return { route: 'login', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/legal') {
    return { route: 'legal', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname === '/profile') {
    return { route: 'profile', paramId: null, systemFilter, searchQuery, playGate, pathname };
  }
  if (pathname.startsWith('/u/')) {
    const username = decodeURIComponent(pathname.slice('/u/'.length)).trim();
    return {
      route: username ? 'profile' : 'not-found',
      paramId: username || null,
      systemFilter,
      searchQuery,
      playGate,
      pathname,
    };
  }
  if (pathname.startsWith('/game/')) {
    const gameId = decodeURIComponent(pathname.slice('/game/'.length)).trim();
    return {
      route: gameId ? 'game' : 'not-found',
      paramId: gameId || null,
      systemFilter,
      searchQuery,
      playGate,
      pathname,
    };
  }
  if (pathname.startsWith('/play/')) {
    const playRomId = decodeURIComponent(pathname.slice('/play/'.length)).trim();
    return {
      route: playRomId ? 'play' : 'not-found',
      paramId: playRomId || null,
      systemFilter,
      searchQuery,
      playGate,
      pathname,
    };
  }

  return { route: 'not-found', paramId: null, systemFilter, searchQuery, playGate, pathname };
}

export default function App() {
  const [loc, setLoc] = useState<ParsedLocation>(() => parseBrowserLocation());
  const [user, setUser] = useState<PlatformUser | null>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = window.localStorage.getItem('alawiemu-theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  const [performancePreset, setPerformancePreset] = useState<PerformancePreset>(() => {
    const saved = window.localStorage.getItem('alawiemu-preset');
    return saved === 'low-end' || saved === 'crisp' ? saved : 'balanced';
  });

  // Local + Platform Workspace State
  const [roms, setRoms] = useState<RomEntry[]>([]);
  const [cloudRoms, setCloudRoms] = useState<CloudRomRecord[]>([]);
  const [syncingRomId, setSyncingRomId] = useState<string | null>(null);
  const [localSaves, setLocalSaves] = useState<SaveSlotRecord[]>([]);
  const [cloudSaves, setCloudSaves] = useState<SaveSlotRecord[]>([]);
  const [saves, setSaves] = useState<SaveSlotRecord[]>([]);
  const [saveBackups, setSaveBackups] = useState<SaveSlotBackupRecord[]>([]);
  const [gameMetaList, setGameMetaList] = useState<GameMetadataRecord[]>([]);
  const [collections, setCollections] = useState<UserCollection[]>([]);
  const [sessions, setSessions] = useState<GameSessionRecord[]>([]);
  const [achievements, setAchievements] = useState<UserAchievementRecord[]>([]);
  const [milestones, setMilestones] = useState<UserMilestoneRecord[]>([]);
  const [snapshot, setSnapshot] = useState<UserEvaluationSnapshot>(EMPTY_SNAPSHOT);
  const [loadingVault, setLoadingVault] = useState(true);

  // Guest companion preferences (synced to user.companion when signed in)
  const [guestCompanion, setGuestCompanion] = useState<CompanionConfig>(DEFAULT_COMPANION_CONFIG);
  const [companionMood, setCompanionMood] = useState<CompanionMood>('welcome');
  const [companionMessage, setCompanionMessage] = useState<string | null>(null);
  const [toastAchievement, setToastAchievement] = useState<AchievementDefinition | null>(null);

  const [activeRom, setActiveRom] = useState<RomEntry | null>(null);
  const [romLookupDone, setRomLookupDone] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const gameMetaMap = useMemo(() => {
    const map: Record<string, GameMetadataRecord> = {};
    for (const g of gameMetaList) map[g.romHash] = g;
    return map;
  }, [gameMetaList]);

  const activeCompanionConfig = user ? user.companion : guestCompanion;

  const triggerCompanionReaction = useCallback((mood: CompanionMood, msg?: string) => {
    setCompanionMood(mood);
    if (msg) setCompanionMessage(msg);
    window.setTimeout(() => {
      setCompanionMood('idle');
      setCompanionMessage(null);
    }, 5500);
  }, []);

  const announceUnlockedAchievements = useCallback(
    (records?: UserAchievementRecord[], rawIds?: string[]) => {
      const firstId = records?.[0]?.achievementId ?? rawIds?.[0];
      if (!firstId) return;
      const def = ACHIEVEMENT_DEFINITIONS.find((d) => d.id === firstId);
      if (!def) return;

      setToastAchievement(def);
      triggerCompanionReaction('celebrating', `Unlocked "${def.title}"!`);
      window.setTimeout(() => {
        setToastAchievement((curr) => (curr?.id === def.id ? null : curr));
      }, 5500);
    },
    [triggerCompanionReaction]
  );

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('alawiemu-theme', theme);
  }, [theme]);

  useEffect(() => {
    window.localStorage.setItem('alawiemu-preset', performancePreset);
  }, [performancePreset]);

  useEffect(() => {
    const onPopState = () => setLoc(parseBrowserLocation());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((path: string, replace = false) => {
    if (replace) {
      window.history.replaceState({}, '', path);
    } else {
      window.history.pushState({}, '', path);
    }
    setLoc(parseBrowserLocation());
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const refreshData = useCallback(async () => {
    setLoadingVault(true);
    try {
      const [allLocalRoms, rawLocalSaves, localBaks] = await Promise.all([
        listAllRoms(),
        listLocalSaves(),
        listLocalSaveBackups(),
      ]);
      setLocalSaves(rawLocalSaves);

      const remoteUser = await getCurrentSupabaseUser();
      const remoteBucketRoms = remoteUser ? await fetchRemoteCloudRoms(remoteUser) : [];

      if (!getAuthToken()) {
        setCloudRoms(remoteBucketRoms);
        setRoms(mergeLocalAndCloudRoms(allLocalRoms, remoteBucketRoms));
        setCloudSaves([]);
        const merged = await listSaves();
        setSaves(merged);
        setSaveBackups(localBaks);
        return;
      }

      const ws = await fetchWorkspaceState();
      if (ws.data) {
        const mergedCloudRomMap = new Map<string, CloudRomRecord>();
        for (const r of remoteBucketRoms) {
          mergedCloudRomMap.set(r.romHash.toLowerCase(), r);
        }
        for (const r of ws.data.cloudRoms ?? []) {
          const key = r.romHash.toLowerCase();
          const prev = mergedCloudRomMap.get(key);
          if (!prev || Date.parse(r.uploadedAt) >= Date.parse(prev.uploadedAt)) {
            mergedCloudRomMap.set(key, r);
          }
        }
        const combinedCloudRoms = Array.from(mergedCloudRomMap.values()).sort(
          (a, b) => Date.parse(b.uploadedAt) - Date.parse(a.uploadedAt)
        );

        setUser(ws.data.user);
        setPerformancePreset(ws.data.user.performancePreset);
        setGameMetaList(ws.data.games);
        setCloudRoms(combinedCloudRoms);
        setRoms(mergeLocalAndCloudRoms(allLocalRoms, combinedCloudRoms));
        setCollections(ws.data.collections);
        setSessions(ws.data.sessions);
        setAchievements(ws.data.achievements);
        setMilestones(ws.data.milestones);
        setSnapshot(ws.data.snapshot);
        setCloudSaves(ws.data.saves);

        const merged = await listSaves(undefined, ws.data.saves);
        setSaves(merged);

        const bakMap = new Map<string, SaveSlotBackupRecord>();
        for (const b of localBaks) bakMap.set(b.id, b);
        for (const b of ws.data.saveBackups) bakMap.set(b.id, b);
        setSaveBackups(
          Array.from(bakMap.values()).sort(
            (a, b) => Date.parse(b.backedUpAt) - Date.parse(a.backedUpAt)
          )
        );

        if (ws.data.newlyUnlockedAchievements.length > 0) {
          announceUnlockedAchievements(ws.data.newlyUnlockedAchievements);
        }
      } else {
        setCloudRoms(remoteBucketRoms);
        setRoms(mergeLocalAndCloudRoms(allLocalRoms, remoteBucketRoms));
        setCloudSaves([]);
        const merged = await listSaves();
        setSaves(merged);
        setSaveBackups(localBaks);
      }
    } finally {
      setLoadingVault(false);
    }
  }, [announceUnlockedAchievements]);

  // Attempt silent bridge if an existing external cloud session exists on load
  useEffect(() => {
    let active = true;
    (async () => {
      const token = await getCurrentCloudAccessToken();
      if (token && active) {
        const bridged = await bridgeExternalSession(token, detectDeviceLabel());
        if (bridged.user && active) {
          setUser(bridged.user);
        }
      }
      if (active) {
        await refreshData();
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshData]);

  // Mandatory account gate for /play/:id route
  useEffect(() => {
    if (loc.route === 'play' && !loadingVault && !user) {
      navigate('/signup?gate=play', true);
    }
  }, [loc.route, loadingVault, user, navigate]);

  // Resolve ROM for /play/:id or /game/:id (checks local IndexedDB first, then synced Cloud Vault)
  useEffect(() => {
    if ((loc.route !== 'play' && loc.route !== 'game') || !loc.paramId) {
      setActiveRom(null);
      setRomLookupDone(false);
      return;
    }
    let cancelled = false;
    setRomLookupDone(false);
    getRomById(loc.paramId).then((found) => {
      if (cancelled) return;
      if (found) {
        setActiveRom(found);
        setRomLookupDone(true);
        return;
      }
      const fromCloud = roms.find((r) => r.id === loc.paramId) ?? null;
      if (fromCloud) {
        setActiveRom(fromCloud);
        setRomLookupDone(true);
        return;
      }
      if (!loadingVault) {
        setActiveRom(null);
        setRomLookupDone(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loc.route, loc.paramId, roms, loadingVault]);

  const handleLaunchRom = useCallback(
    (rom: RomEntry) => {
      if (!user) {
        triggerCompanionReaction(
          'encouraging',
          'Create your free alawiEMU account to start playing!'
        );
        navigate('/signup?gate=play');
        return;
      }
      if (rom.cloudSyncStatus !== 'cloud-only') {
        touchRomLastPlayed(rom).catch(() => {});
      }
      void upsertMyGameMetadata({
        romHash: rom.romHash,
        systemId: rom.systemId,
        title: rom.title,
      }).catch(() => {});
      setActiveRom(rom);
      setRomLookupDone(true);
      triggerCompanionReaction(
        'playing',
        rom.cloudSyncStatus === 'cloud-only'
          ? `Fetching ${rom.title} from your Cloud Vault!`
          : `Loading ${rom.title}!`
      );
      navigate(`/play/${encodeURIComponent(rom.id)}`);
    },
    [user, navigate, triggerCompanionReaction]
  );

  const handleImportFiles = useCallback(
    async (files: FileList | File[]) => {
      if (!user) {
        triggerCompanionReaction(
          'encouraging',
          'Sign up first so your ROMs and saves sync to your Cloud Vault!'
        );
        navigate('/signup?gate=play');
        return;
      }

      const list = Array.from(files);
      if (list.length === 0) return;

      let lastImported: RomEntry | null = null;
      let lastSynced = false;
      let lastSyncError: string | undefined;
      for (const file of list) {
        try {
          lastImported = await importRomFile(file);
          await upsertMyGameMetadata({
            romHash: lastImported.romHash,
            systemId: lastImported.systemId,
            title: lastImported.title,
          });
          setImportNotice(`Syncing "${lastImported.title}" to your private alawiEMU Cloud Vault...`);
          const syncRes = await syncRomToCloudVault(lastImported);
          lastSynced = syncRes.ok;
          lastSyncError = syncRes.error;
          if (syncRes.ok) {
            lastImported = { ...lastImported, cloudSyncStatus: 'synced' };
          }
        } catch {
          setImportNotice(`Could not read "${file.name}".`);
        }
      }

      await refreshData();
      if (lastImported) {
        setImportNotice(
          lastSynced
            ? `Synced "${lastImported.title}" (${CONSOLE_SYSTEMS[lastImported.systemId].shortName}) to your private Cloud Vault.`
            : `Loaded "${lastImported.title}" locally. ${lastSyncError || 'Cloud Vault sync pending.'}`
        );
        triggerCompanionReaction(
          'excited',
          lastSynced
            ? `${lastImported.title} synced to your private Cloud Vault!`
            : `${lastImported.title} added to your library!`
        );
        window.setTimeout(() => setImportNotice(null), 5500);
        handleLaunchRom(lastImported);
      }
    },
    [user, navigate, refreshData, handleLaunchRom, triggerCompanionReaction]
  );

  const handleSyncRomToCloud = useCallback(
    async (rom: RomEntry) => {
      if (!user) {
        navigate('/signup?gate=play');
        return;
      }
      setSyncingRomId(rom.id);
      setImportNotice(`Uploading "${rom.title}" to your private Cloud Vault...`);
      try {
        const res = await syncRomToCloudVault(rom);
        if (res.ok) {
          setImportNotice(`Synced "${rom.title}" to your private Cloud Vault.`);
          triggerCompanionReaction('excited', `${rom.title} is now synced across your devices!`);
        } else {
          setImportNotice(res.error || `Could not sync "${rom.title}" to Cloud Vault.`);
        }
        await refreshData();
      } finally {
        setSyncingRomId(null);
        window.setTimeout(() => setImportNotice(null), 4000);
      }
    },
    [user, navigate, refreshData, triggerCompanionReaction]
  );

  const handleDownloadCloudRom = useCallback(
    async (rom: RomEntry) => {
      setSyncingRomId(rom.id);
      setImportNotice(`Downloading "${rom.title}" from your private Cloud Vault...`);
      try {
        const res = await getRomBinaryWithCloudFallback(rom);
        if (res.buffer) {
          setImportNotice(`Cached "${rom.title}" on this device for instant offline play.`);
          triggerCompanionReaction('excited', `${rom.title} downloaded and ready offline!`);
        } else {
          setImportNotice(res.error || `Could not download "${rom.title}".`);
        }
        await refreshData();
      } finally {
        setSyncingRomId(null);
        window.setTimeout(() => setImportNotice(null), 4000);
      }
    },
    [refreshData, triggerCompanionReaction]
  );

  const handleTriggerRomUpload = useCallback(() => {
    if (!user) {
      triggerCompanionReaction(
        'encouraging',
        'Create an account to load ROMs and sync your saves!'
      );
      navigate('/signup?gate=play');
      return;
    }
    fileInputRef.current?.click();
  }, [user, navigate, triggerCompanionReaction]);

  const handleLibraryFilterChange = useCallback(
    (nextSystem: 'all' | SystemId, nextQuery: string) => {
      const params = new URLSearchParams();
      if (nextSystem !== 'all') params.set('system', nextSystem);
      if (nextQuery.trim()) params.set('q', nextQuery.trim());
      const qs = params.toString();
      const target = qs ? `/library?${qs}` : '/library';
      window.history.replaceState({}, '', target);
      setLoc((prev) => ({
        ...prev,
        route: 'library',
        systemFilter: nextSystem,
        searchQuery: nextQuery,
        pathname: '/library',
      }));
    },
    []
  );

  const handleRemoveRom = useCallback(
    async (rom: RomEntry) => {
      await removeUserRom(rom.id, rom.romHash, { deleteFromCloud: true });
      await refreshData();
    },
    [refreshData]
  );

  const handleUpdateCompanion = useCallback(
    async (patch: Partial<CompanionConfig>) => {
      if (!user) {
        setGuestCompanion((prev) => ({ ...prev, ...patch }));
        return;
      }
      setUser((prev) => (prev ? { ...prev, companion: { ...prev.companion, ...patch } } : prev));
      const res = await patchMyProfile({ companion: patch });
      if (res.user) setUser(res.user);
      if (res.newlyUnlocked?.length) {
        announceUnlockedAchievements(res.newlyUnlocked);
        void refreshData();
      }
    },
    [user, announceUnlockedAchievements, refreshData]
  );

  const handleChangePreset = useCallback(
    (preset: PerformancePreset) => {
      setPerformancePreset(preset);
      if (user) {
        void patchMyProfile({ performancePreset: preset }).then((res) => {
          if (res.user) setUser(res.user);
        });
      }
    },
    [user]
  );

  const handleSignOut = useCallback(async () => {
    setAuthToken(null);
    await signOutSupabase().catch(() => {});
    setUser(null);
    setCloudRoms([]);
    setGameMetaList([]);
    setCollections([]);
    setSessions([]);
    setAchievements([]);
    setMilestones([]);
    setSnapshot(EMPTY_SNAPSHOT);
    setCloudSaves([]);
    await refreshData();
    navigate('/');
  }, [refreshData, navigate]);

  const handleCreateCollection = useCallback(
    async (name: string) => {
      const res = await mutateCollection({ type: 'create', name });
      if (res.collections) setCollections(res.collections);
      if (res.newlyUnlocked?.length) {
        announceUnlockedAchievements(res.newlyUnlocked);
      }
      await refreshData();
    },
    [announceUnlockedAchievements, refreshData]
  );

  const handleDeleteCollection = useCallback(async (collectionId: string) => {
    const res = await mutateCollection({ type: 'delete', collectionId });
    if (res.collections) setCollections(res.collections);
  }, []);

  const handleToggleCollectionGame = useCallback(
    async (collectionId: string, romHash: string) => {
      const res = await mutateCollection({ type: 'toggleGame', collectionId, romHash });
      if (res.collections) setCollections(res.collections);
    },
    []
  );

  const isPlayStage = loc.route === 'play' && Boolean(activeRom) && Boolean(user);

  return (
    <MotionConfig reducedMotion="user">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_ROM_EXTENSIONS.join(',')}
        aria-label="Import ROM file"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            handleImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {importNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-16 right-4 z-50 px-4 py-2.5 rounded-lg bg-[#191B1F] border border-[#D4441F] text-xs font-medium text-[#F4F4F5]"
        >
          {importNotice}
        </div>
      )}

      <AchievementToast
        achievement={toastAchievement}
        onDismiss={() => setToastAchievement(null)}
        onOpenAchievements={() => {
          setToastAchievement(null);
          navigate('/achievements');
        }}
      />

      <AppShell
        route={loc.route}
        user={user}
        onNavigate={(path) => navigate(path)}
        onTriggerRomUpload={handleTriggerRomUpload}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        hideChrome={isPlayStage}
      >
        {loc.route === 'home' && (
          <LandingView
            romsCount={roms.length}
            savesCount={saves.length}
            achievementsCount={achievements.length}
            totalAchievements={ACHIEVEMENT_DEFINITIONS.length}
            user={user}
            onNavigate={(path) => navigate(path)}
            onTriggerRomUpload={handleTriggerRomUpload}
            onDropFiles={(files) => handleImportFiles(files)}
          />
        )}

        {loc.route === 'how-it-works' && (
          <HowItWorksView
            performancePreset={performancePreset}
            onChangePreset={handleChangePreset}
            onNavigate={(path) => navigate(path)}
            onTriggerRomUpload={handleTriggerRomUpload}
          />
        )}

        {(loc.route === 'signup' || loc.route === 'login') && (
          <AuthView
            key={loc.route}
            initialMode={loc.route === 'login' ? 'login' : 'signup'}
            user={user}
            playGateReason={loc.playGate}
            onAuthSuccess={(nextUser, newlyUnlockedIds) => {
              setUser(nextUser);
              announceUnlockedAchievements(undefined, newlyUnlockedIds);
              void refreshData();
            }}
            onSignOut={handleSignOut}
            onNavigate={(path) => navigate(path)}
          />
        )}

        {loc.route === 'library' && (
          <LibraryView
            roms={roms}
            cloudSyncedCount={cloudRoms.length}
            syncingRomId={syncingRomId}
            saves={saves}
            gameMetaMap={gameMetaMap}
            collections={collections}
            isSignedIn={Boolean(user)}
            loading={loadingVault}
            activeSystem={loc.systemFilter}
            searchQuery={loc.searchQuery}
            onChangeSystem={(sys) => handleLibraryFilterChange(sys, loc.searchQuery)}
            onChangeSearch={(q) => handleLibraryFilterChange(loc.systemFilter, q)}
            onCreateCollection={handleCreateCollection}
            onDeleteCollection={handleDeleteCollection}
            onLaunchRom={handleLaunchRom}
            onSyncRomToCloud={handleSyncRomToCloud}
            onDownloadCloudRom={handleDownloadCloudRom}
            onOpenGameDetail={(rom) => navigate(`/game/${encodeURIComponent(rom.id)}`)}
            onRemoveRom={handleRemoveRom}
            onTriggerRomUpload={handleTriggerRomUpload}
            onDropFiles={(files) => handleImportFiles(files)}
          />
        )}

        {loc.route === 'game' &&
          (activeRom ? (
            <GameDetailView
              rom={activeRom}
              metadata={gameMetaMap[activeRom.romHash] ?? null}
              saves={saves.filter((s) => s.romHash === activeRom.romHash)}
              collections={collections}
              onSaveMetadata={async (patch) => {
                if (!user) {
                  navigate('/signup?gate=play');
                  return;
                }
                const res = await upsertMyGameMetadata(patch);
                if (res.newlyUnlocked?.length) {
                  announceUnlockedAchievements(res.newlyUnlocked);
                }
                await refreshData();
              }}
              onToggleCollection={handleToggleCollectionGame}
              onLaunchRom={handleLaunchRom}
              onBack={() => navigate('/library')}
            />
          ) : romLookupDone ? (
            <NotFoundView
              missingPath={loc.pathname}
              onNavigate={(path) => navigate(path)}
            />
          ) : (
            <div className="max-w-3xl mx-auto px-6 py-20 text-center font-mono text-sm text-neutral-400">
              Loading cartridge details...
            </div>
          ))}

        {loc.route === 'play' &&
          user &&
          (activeRom ? (
            <EmulatorStage
              rom={activeRom}
              performancePreset={performancePreset}
              onChangePreset={handleChangePreset}
              onBack={() => navigate('/library')}
              onRomCached={() => {
                void refreshData();
              }}
              onSavesUpdated={() => {
                triggerCompanionReaction('excited', 'Save synced to your Cloud Save Vault!');
                void refreshData();
              }}
              onAchievementsUnlocked={(records) => {
                announceUnlockedAchievements(records);
                void refreshData();
              }}
              onGamepadDetected={() => {
                void patchMyProfile({ controllerConnected: true }).then((res) => {
                  if (res.newlyUnlocked?.length) {
                    announceUnlockedAchievements(res.newlyUnlocked);
                  }
                });
              }}
              onCheatsCountChange={(count) => {
                if (count > 0) {
                  void patchMyProfile({ cheatsActiveCount: count }).then((res) => {
                    if (res.newlyUnlocked?.length) {
                      announceUnlockedAchievements(res.newlyUnlocked);
                    }
                  });
                }
              }}
            />
          ) : romLookupDone ? (
            <NotFoundView
              missingPath={loc.pathname}
              onNavigate={(path) => navigate(path)}
            />
          ) : (
            <div className="max-w-3xl mx-auto px-6 py-20 text-center font-mono text-sm text-neutral-400">
              Loading cartridge slot...
            </div>
          ))}

        {loc.route === 'saves' && (
          <SavesVaultView
            user={user}
            localSaves={localSaves}
            cloudSaves={cloudSaves}
            saves={saves}
            backups={saveBackups}
            loading={loadingVault}
            onRefreshSaves={refreshData}
            onSignOut={handleSignOut}
            onNavigate={(path) => navigate(path)}
          />
        )}

        {loc.route === 'achievements' && (
          <AchievementsView
            unlocked={achievements}
            milestones={milestones}
            snapshot={snapshot}
            isSignedIn={Boolean(user)}
            onNavigate={(path) => navigate(path)}
          />
        )}

        {loc.route === 'companion' && (
          <CompanionStudioView
            config={activeCompanionConfig}
            unlockedAchievements={achievements}
            onUpdateConfig={(patch) => {
              void handleUpdateCompanion(patch);
            }}
            onNavigate={(path) => navigate(path)}
          />
        )}

        {loc.route === 'stats' && (
          <StatsView
            username={user?.username ?? 'guest'}
            displayName={user?.displayName ?? 'Player'}
            companion={activeCompanionConfig}
            games={gameMetaList}
            sessions={sessions}
            savesCount={saves.length}
            achievements={achievements}
            milestones={milestones}
            isSignedIn={Boolean(user)}
            onNavigate={(path) => navigate(path)}
          />
        )}

        {(loc.route === 'community' || loc.route === 'explore') && (
          <CommunityView
            initialTab={loc.route === 'explore' ? 'explore' : 'feed'}
            currentUser={user}
            onNavigate={(path) => navigate(path)}
            onAchievementsUnlocked={(records) => {
              announceUnlockedAchievements(records);
              void refreshData();
            }}
          />
        )}

        {loc.route === 'profile' &&
          (loc.paramId || user ? (
            <ProfileView
              username={loc.paramId || user!.username}
              currentUser={user}
              onNavigate={(path) => navigate(path)}
              onAchievementsUnlocked={(records) => {
                announceUnlockedAchievements(records);
                void refreshData();
              }}
            />
          ) : (
            <AuthView
              initialMode="signup"
              user={null}
              onAuthSuccess={(nextUser, newlyUnlockedIds) => {
                setUser(nextUser);
                announceUnlockedAchievements(undefined, newlyUnlockedIds);
                void refreshData();
              }}
              onSignOut={handleSignOut}
              onNavigate={(path) => navigate(path)}
            />
          ))}

        {loc.route === 'settings' &&
          (user ? (
            <SettingsView
              user={user}
              performancePreset={performancePreset}
              onChangePreset={handleChangePreset}
              onSaveProfile={async (patch) => {
                const res = await patchMyProfile(patch);
                if (res.user) setUser(res.user);
                if (res.newlyUnlocked?.length) {
                  announceUnlockedAchievements(res.newlyUnlocked);
                }
                if (!res.error) void refreshData();
                return { error: res.error };
              }}
              onSignOut={handleSignOut}
              onNavigate={(path) => navigate(path)}
            />
          ) : (
            <AuthView
              initialMode="login"
              user={null}
              onAuthSuccess={(nextUser, newlyUnlockedIds) => {
                setUser(nextUser);
                announceUnlockedAchievements(undefined, newlyUnlockedIds);
                void refreshData();
              }}
              onSignOut={handleSignOut}
              onNavigate={(path) => navigate(path)}
            />
          ))}

        {loc.route === 'legal' && <LegalView />}

        {loc.route === 'not-found' && (
          <NotFoundView
            missingPath={loc.pathname}
            onNavigate={(path) => navigate(path)}
          />
        )}
      </AppShell>

      {!isPlayStage && loc.route !== 'companion' && (
        <DinoCompanionWidget
          config={activeCompanionConfig}
          mood={companionMood}
          message={companionMessage}
          onUpdateConfig={(patch) => {
            void handleUpdateCompanion(patch);
          }}
          onOpenStudio={() => navigate('/companion')}
        />
      )}
    </MotionConfig>
  );
}
