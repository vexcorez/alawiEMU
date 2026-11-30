import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { AchievementToast } from './components/AchievementToast';
import { AchievementsView } from './components/AchievementsView';
import { AppShell, type AppRoute } from './components/AppShell';
import { AuthView } from './components/AuthView';
import type { JumpInCheckpointPayload } from './components/CommunityView';
import { DinoCompanionWidget } from './components/DinoCompanionWidget';
import { GameDetailView } from './components/GameDetailView';
import { HowItWorksView } from './components/HowItWorksView';
import { LandingView } from './components/LandingView';
import { LegalView } from './components/LegalView';
import { LibraryView } from './components/LibraryView';
import { NotFoundView } from './components/NotFoundView';
import { OnboardingModal } from './components/OnboardingModal';
import { ProfileView } from './components/ProfileView';
import { SavesVaultView } from './components/SavesVaultView';
import { SettingsView } from './components/SettingsView';
import {
  ACHIEVEMENT_DEFINITIONS,
  type AchievementDefinition,
} from './lib/achievementsCatalog';
import { loadAndImportDemoCartridge, type DemoCartridgeDefinition } from './lib/demoRoms';
import type { PerformancePreset, SaveSlotRecord } from './lib/emulatorLogic';
import {
  detectDeviceLabel,
  getRomBinaryWithCloudFallback,
  getRomById,
  importRomFile,
  listAllRoms,
  listLocalGameMetadata,
  listLocalSaveBackups,
  listLocalSaves,
  listSaves,
  mergeLocalAndCloudRoms,
  putLocalGameMetadata,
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
import { playSecretChime } from './lib/retroAudio';
import {
  fetchRemoteCloudRoms,
  fetchSupabaseProfileExtras,
  getCurrentCloudAccessToken,
  getCurrentSupabaseUser,
  saveSupabaseProfileExtras,
  signOutSupabase,
  upsertCloudRomMetadata,
} from './lib/supabase';
import { ACCEPTED_ROM_EXTENSIONS, CONSOLE_SYSTEMS, type SystemId } from './lib/systems';

// Code-split heavy interactive routes via React.lazy + Suspense
const EmulatorStage = lazy(() =>
  import('./components/EmulatorStage').then((m) => ({ default: m.EmulatorStage }))
);
const StatsView = lazy(() =>
  import('./components/StatsView').then((m) => ({ default: m.StatsView }))
);
const CommunityView = lazy(() =>
  import('./components/CommunityView').then((m) => ({ default: m.CommunityView }))
);
const PartyRoomView = lazy(() =>
  import('./components/PartyRoomView').then((m) => ({ default: m.PartyRoomView }))
);
const CompanionStudioView = lazy(() =>
  import('./components/CompanionStudioView').then((m) => ({ default: m.CompanionStudioView }))
);

interface ParsedLocation {
  route: AppRoute;
  paramId: string | null;
  systemFilter: 'all' | SystemId;
  searchQuery: string;
  playGate: boolean;
  partyCode: string | null;
  pathname: string;
}

interface V2AchievementCounters {
  soulLinkRunsCount: number;
  ramScansCount: number;
  partySessionsCount: number;
  konamiUnlocked: boolean;
  demoCartBooted: boolean;
  checkpointsSharedCount: number;
  communityCheatsSharedCount: number;
  customCoversCount: number;
  shelfModeUsed: boolean;
  playerCardExported: boolean;
  rexCustomizedCount: number;
}

const DEFAULT_V2_COUNTERS: V2AchievementCounters = {
  soulLinkRunsCount: 0,
  ramScansCount: 0,
  partySessionsCount: 0,
  konamiUnlocked: false,
  demoCartBooted: false,
  checkpointsSharedCount: 0,
  communityCheatsSharedCount: 0,
  customCoversCount: 0,
  shelfModeUsed: false,
  playerCardExported: false,
  rexCustomizedCount: 0,
};

const KONAMI_SEQUENCE = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'KeyB',
  'KeyA',
];

function loadV2Counters(): V2AchievementCounters {
  try {
    const raw = window.localStorage.getItem('alawiemu-v2-counters');
    if (!raw) return DEFAULT_V2_COUNTERS;
    return { ...DEFAULT_V2_COUNTERS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_V2_COUNTERS;
  }
}

function loadLocalUnlockedAchievements(): UserAchievementRecord[] {
  try {
    const raw = window.localStorage.getItem('alawiemu-v2-achievements');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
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
  ...DEFAULT_V2_COUNTERS,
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
  const partyCode = params.get('party') ? params.get('party')!.toUpperCase().slice(0, 8) : null;

  if (pathname === '/' && params.get('autostart') === '1') {
    return {
      route: 'library',
      paramId: null,
      systemFilter: 'all',
      searchQuery: '',
      playGate: false,
      partyCode: null,
      pathname: '/library',
    };
  }

  if (pathname === '/' || pathname === '/index.html') {
    return { route: 'home', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/library') {
    return { route: 'library', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/saves') {
    return { route: 'saves', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/achievements') {
    return { route: 'achievements', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/companion') {
    return { route: 'companion', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/stats') {
    return { route: 'stats', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/community') {
    return { route: 'community', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/explore') {
    return { route: 'explore', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/party') {
    return { route: 'party', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname.startsWith('/party/')) {
    const code = decodeURIComponent(pathname.slice('/party/'.length)).trim().toUpperCase();
    return {
      route: 'party',
      paramId: code || null,
      systemFilter,
      searchQuery,
      playGate,
      partyCode: code || partyCode,
      pathname,
    };
  }
  if (pathname === '/settings') {
    return { route: 'settings', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/how-it-works') {
    return { route: 'how-it-works', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/signup' || pathname === '/account') {
    return { route: 'signup', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/login') {
    return { route: 'login', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/legal') {
    return { route: 'legal', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname === '/profile') {
    return { route: 'profile', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
  }
  if (pathname.startsWith('/u/')) {
    const username = decodeURIComponent(pathname.slice('/u/'.length)).trim();
    return {
      route: username ? 'profile' : 'not-found',
      paramId: username || null,
      systemFilter,
      searchQuery,
      playGate,
      partyCode,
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
      partyCode,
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
      partyCode,
      pathname,
    };
  }

  return { route: 'not-found', paramId: null, systemFilter, searchQuery, playGate, partyCode, pathname };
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
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [pendingCheckpointB64, setPendingCheckpointB64] = useState<string | null>(null);
  const [v2Counters, setV2Counters] = useState<V2AchievementCounters>(() => loadV2Counters());
  const [localAchievements, setLocalAchievements] = useState<UserAchievementRecord[]>(() =>
    loadLocalUnlockedAchievements()
  );
  const konamiIndexRef = useRef(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const gameMetaMap = useMemo(() => {
    const map: Record<string, GameMetadataRecord> = {};
    for (const g of gameMetaList) map[g.romHash.toLowerCase()] = g;
    return map;
  }, [gameMetaList]);

  const effectiveSnapshot = useMemo<UserEvaluationSnapshot>(
    () => ({
      ...snapshot,
      ...v2Counters,
    }),
    [snapshot, v2Counters]
  );

  const combinedAchievements = useMemo<UserAchievementRecord[]>(() => {
    const map = new Map<string, UserAchievementRecord>();
    for (const a of achievements) map.set(a.achievementId, a);
    for (const a of localAchievements) {
      if (!map.has(a.achievementId)) map.set(a.achievementId, a);
    }
    return Array.from(map.values());
  }, [achievements, localAchievements]);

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

  // Evaluate v2 client-side achievements whenever counters update
  const bumpV2Counters = useCallback(
    (updater: (prev: V2AchievementCounters) => V2AchievementCounters) => {
      setV2Counters((prev) => {
        const next = updater(prev);
        try {
          window.localStorage.setItem('alawiemu-v2-counters', JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        const evalSnap: UserEvaluationSnapshot = { ...snapshot, ...next };
        setLocalAchievements((existing) => {
          const have = new Set([
            ...existing.map((a) => a.achievementId),
            ...achievements.map((a) => a.achievementId),
          ]);
          const newly: UserAchievementRecord[] = [];
          const nowIso = new Date().toISOString();
          for (const def of ACHIEVEMENT_DEFINITIONS) {
            if (have.has(def.id)) continue;
            if (def.getValue(evalSnap) >= def.targetValue) {
              newly.push({ achievementId: def.id, unlockedAt: nowIso });
            }
          }
          if (newly.length === 0) return existing;
          const merged = [...existing, ...newly];
          try {
            window.localStorage.setItem('alawiemu-v2-achievements', JSON.stringify(merged));
          } catch {
            // Ignore
          }
          announceUnlockedAchievements(newly);
          return merged;
        });
        return next;
      });
    },
    [achievements, announceUnlockedAchievements, snapshot]
  );

  // Global Konami Code easter egg (outside inputs) -> unlocks secret_konami_protocol
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === KONAMI_SEQUENCE[konamiIndexRef.current]) {
        konamiIndexRef.current += 1;
        if (konamiIndexRef.current === KONAMI_SEQUENCE.length) {
          konamiIndexRef.current = 0;
          playSecretChime();
          bumpV2Counters((prev) => ({ ...prev, konamiUnlocked: true }));
          triggerCompanionReaction('celebrating', 'KONAMI PROTOCOL ACTIVATED · +30 LIVES!');
        }
      } else {
        konamiIndexRef.current = e.code === KONAMI_SEQUENCE[0] ? 1 : 0;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bumpV2Counters, triggerCompanionReaction]);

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
      // Parallel initial hydration (zero sequential waterfalls)
      const [allLocalRoms, rawLocalSaves, localBaks, localMetaRows, remoteUser] =
        await Promise.all([
          listAllRoms(),
          listLocalSaves(),
          listLocalSaveBackups(),
          listLocalGameMetadata(),
          getCurrentSupabaseUser(),
        ]);
      setLocalSaves(rawLocalSaves);

      const hasToken = Boolean(getAuthToken());
      const [remoteBucketRoms, profileExtras, ws] = await Promise.all([
        remoteUser ? fetchRemoteCloudRoms(remoteUser) : Promise.resolve([] as CloudRomRecord[]),
        remoteUser ? fetchSupabaseProfileExtras(remoteUser) : Promise.resolve(null),
        hasToken ? fetchWorkspaceState() : Promise.resolve({ data: null }),
      ]);

      // Merge metadata: Supabase cloud_rom_vault is source of truth whenever remote.updatedAt >= local.updatedAt
      const mergedMetaMap = new Map<string, GameMetadataRecord>();
      for (const localRow of localMetaRows) {
        mergedMetaMap.set(localRow.romHash.toLowerCase(), localRow);
      }
      for (const wsRow of ws.data?.games ?? []) {
        const key = wsRow.romHash.toLowerCase();
        const prev = mergedMetaMap.get(key);
        const prevTs = prev?.updatedAt ? Date.parse(prev.updatedAt) : 0;
        const nextTs = wsRow.updatedAt ? Date.parse(wsRow.updatedAt) : 0;
        if (!prev || nextTs >= prevTs) {
          mergedMetaMap.set(key, wsRow);
        }
      }
      for (const remoteRom of remoteBucketRoms) {
        const key = remoteRom.romHash.toLowerCase();
        const prev = mergedMetaMap.get(key);
        const prevTs = prev?.updatedAt ? Date.parse(prev.updatedAt) : 0;
        const remoteTs = remoteRom.updatedAt ? Date.parse(remoteRom.updatedAt) : 0;
        if (!prev || remoteTs >= prevTs) {
          const metaPatch = remoteRom.metadata || {};
          const mergedRec: GameMetadataRecord = {
            romHash: key,
            systemId: remoteRom.systemId,
            title: remoteRom.title,
            customTitle: remoteRom.customTitle || prev?.customTitle,
            customArtworkUrl: remoteRom.coverUrl || prev?.customArtworkUrl,
            status: metaPatch.status || prev?.status || 'playing',
            favorite:
              typeof metaPatch.favorite === 'boolean' ? metaPatch.favorite : prev?.favorite ?? false,
            rating:
              metaPatch.rating !== undefined ? metaPatch.rating : prev?.rating ?? null,
            review: typeof metaPatch.review === 'string' ? metaPatch.review : prev?.review || '',
            notes: typeof metaPatch.notes === 'string' ? metaPatch.notes : prev?.notes || '',
            sharedPublicly:
              typeof metaPatch.sharedPublicly === 'boolean'
                ? metaPatch.sharedPublicly
                : prev?.sharedPublicly ?? false,
            aspectRatio: metaPatch.aspectRatio || prev?.aspectRatio || 'native',
            shaderOverride: metaPatch.shaderOverride || prev?.shaderOverride || 'clean',
            bossesDefeated:
              typeof metaPatch.bossesDefeated === 'number'
                ? metaPatch.bossesDefeated
                : prev?.bossesDefeated ?? 0,
            playTimeSeconds:
              typeof metaPatch.playTimeSeconds === 'number'
                ? metaPatch.playTimeSeconds
                : prev?.playTimeSeconds ?? 0,
            lastPlayedAt: metaPatch.lastPlayedAt || prev?.lastPlayedAt || remoteRom.uploadedAt,
            addedAt: metaPatch.addedAt || prev?.addedAt || remoteRom.uploadedAt,
            updatedAt: remoteRom.updatedAt || remoteRom.uploadedAt,
          };
          mergedMetaMap.set(key, mergedRec);
          void putLocalGameMetadata(mergedRec);
        }
      }

      const finalMetaList = Array.from(mergedMetaMap.values());
      setGameMetaList(finalMetaList);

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

        const nextUser: PlatformUser = profileExtras?.companionConfig
          ? {
              ...ws.data.user,
              companion: { ...ws.data.user.companion, ...profileExtras.companionConfig },
            }
          : ws.data.user;

        setUser(nextUser);
        setPerformancePreset(nextUser.performancePreset);
        setCloudRoms(combinedCloudRoms);
        setRoms(mergeLocalAndCloudRoms(allLocalRoms, combinedCloudRoms));
        setCollections(ws.data.collections);
        setSessions(ws.data.sessions);
        setAchievements(ws.data.achievements);
        setMilestones(ws.data.milestones);
        setSnapshot(ws.data.snapshot);
        setCloudSaves(ws.data.saves);

        // Auto-open First-Boot Cartridge Slot Onboarding for new accounts only
        const localOnboardKey = `alawiemu-onboarded-${nextUser.id}`;
        const localDone = window.localStorage.getItem(localOnboardKey) === '1';
        if (
          profileExtras &&
          profileExtras.onboardingCompleted === false &&
          !localDone &&
          allLocalRoms.length === 0 &&
          combinedCloudRoms.length === 0
        ) {
          setOnboardingOpen(true);
        }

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
      bumpV2Counters((prev) => ({ ...prev, rexCustomizedCount: prev.rexCustomizedCount + 1 }));
      if (!user) {
        setGuestCompanion((prev) => ({ ...prev, ...patch }));
        return;
      }
      const nextCompanion: CompanionConfig = { ...user.companion, ...patch };
      setUser((prev) => (prev ? { ...prev, companion: nextCompanion } : prev));
      const [res, sbUser] = await Promise.all([
        patchMyProfile({ companion: patch }),
        getCurrentSupabaseUser(),
      ]);
      if (sbUser) {
        void saveSupabaseProfileExtras(sbUser, {
          companion: nextCompanion,
          rexName: nextCompanion.name,
        });
      }
      if (res.user) {
        setUser({ ...res.user, companion: nextCompanion });
      }
      if (res.newlyUnlocked?.length) {
        announceUnlockedAchievements(res.newlyUnlocked);
        void refreshData();
      }
    },
    [user, announceUnlockedAchievements, bumpV2Counters, refreshData]
  );

  const handleSaveGameMetadata = useCallback(
    async (
      patch: Partial<GameMetadataRecord> & { romHash: string; systemId: SystemId; title: string }
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!user) {
        navigate('/signup?gate=play');
        return { ok: false, error: 'Sign in to save game metadata.' };
      }

      const key = patch.romHash.toLowerCase();
      const existing = gameMetaMap[key];
      const now = new Date().toISOString();

      // 1. Write directly to cloud_rom_vault with strict RLS & non-empty verification
      const sbUser = await getCurrentSupabaseUser();
      let confirmedUpdatedAt = now;
      if (sbUser) {
        const cloudRes = await upsertCloudRomMetadata(sbUser, {
          ...existing,
          ...patch,
          romHash: key,
        });
        if (!cloudRes.ok) {
          return {
            ok: false,
            error: cloudRes.error || 'Could not save game metadata to your cloud vault.',
          };
        }
        confirmedUpdatedAt = cloudRes.updatedAt || now;
      }

      // 2. Persist verified record into local IndexedDB cache + Express workspace
      const mergedRecord: GameMetadataRecord = {
        romHash: key,
        systemId: patch.systemId,
        title: patch.title,
        customTitle: patch.customTitle ?? existing?.customTitle,
        customArtworkUrl: patch.customArtworkUrl ?? existing?.customArtworkUrl,
        status: patch.status ?? existing?.status ?? 'playing',
        favorite: patch.favorite ?? existing?.favorite ?? false,
        rating: patch.rating !== undefined ? patch.rating : existing?.rating ?? null,
        review: patch.review ?? existing?.review ?? '',
        notes: patch.notes ?? existing?.notes ?? '',
        sharedPublicly: patch.sharedPublicly ?? existing?.sharedPublicly ?? false,
        aspectRatio: patch.aspectRatio ?? existing?.aspectRatio ?? 'native',
        shaderOverride: patch.shaderOverride ?? existing?.shaderOverride ?? 'clean',
        bossesDefeated: patch.bossesDefeated ?? existing?.bossesDefeated ?? 0,
        playTimeSeconds: patch.playTimeSeconds ?? existing?.playTimeSeconds ?? 0,
        lastPlayedAt: patch.lastPlayedAt ?? existing?.lastPlayedAt ?? now,
        addedAt: patch.addedAt ?? existing?.addedAt ?? now,
        updatedAt: confirmedUpdatedAt,
      };

      await putLocalGameMetadata(mergedRecord);
      setGameMetaList((prev) => {
        const filtered = prev.filter((item) => item.romHash.toLowerCase() !== key);
        return [mergedRecord, ...filtered];
      });

      if (patch.customArtworkUrl) {
        bumpV2Counters((prev) => ({
          ...prev,
          customCoversCount: Math.max(prev.customCoversCount + 1, 1),
        }));
      }

      const wsRes = await upsertMyGameMetadata(patch).catch(() => ({ newlyUnlocked: [] }));
      if (wsRes.newlyUnlocked?.length) {
        announceUnlockedAchievements(wsRes.newlyUnlocked);
      }
      return { ok: true };
    },
    [user, gameMetaMap, navigate, bumpV2Counters, announceUnlockedAchievements]
  );

  const handleBootDemoCartridge = useCallback(
    async (demo: DemoCartridgeDefinition) => {
      const romEntry = await loadAndImportDemoCartridge(demo);
      bumpV2Counters((prev) => ({ ...prev, demoCartBooted: true }));
      if (user) {
        const sbUser = await getCurrentSupabaseUser();
        if (sbUser) {
          void saveSupabaseProfileExtras(sbUser, { onboardingCompleted: true });
        }
        window.localStorage.setItem(`alawiemu-onboarded-${user.id}`, '1');
      }
      setOnboardingOpen(false);
      await refreshData();
      setActiveRom(romEntry);
      setRomLookupDone(true);
      navigate(`/play/${encodeURIComponent(romEntry.id)}`);
    },
    [bumpV2Counters, navigate, refreshData, user]
  );

  const handleJumpInCheckpoint = useCallback(
    (payload: JumpInCheckpointPayload) => {
      const target = roms.find(
        (r) => r.romHash.toLowerCase() === payload.romHash.toLowerCase()
      );
      if (!target) {
        setImportNotice('Import the matching cartridge into your vault to boot this checkpoint.');
        window.setTimeout(() => setImportNotice(null), 4000);
        return;
      }
      setPendingCheckpointB64(payload.savePayloadBase64);
      setActiveRom(target);
      setRomLookupDone(true);
      navigate(`/play/${encodeURIComponent(target.id)}`);
    },
    [roms, navigate]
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
            achievementsCount={combinedAchievements.length}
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
              if (loc.route === 'signup') {
                setOnboardingOpen(true);
              }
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
            onOpenOnboarding={() => setOnboardingOpen(true)}
            onShelfModeUsed={() =>
              bumpV2Counters((prev) => ({ ...prev, shelfModeUsed: true }))
            }
          />
        )}

        {loc.route === 'game' &&
          (activeRom ? (
            <GameDetailView
              rom={activeRom}
              metadata={gameMetaMap[activeRom.romHash.toLowerCase()] ?? null}
              saves={saves.filter((s) => s.romHash === activeRom.romHash)}
              collections={collections}
              onSaveMetadata={handleSaveGameMetadata}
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
            <Suspense
              fallback={
                <div className="min-h-screen bg-[#111214] text-neutral-400 flex items-center justify-center font-mono text-sm">
                  Spinning up console runtime...
                </div>
              }
            >
              <EmulatorStage
                rom={activeRom}
                performancePreset={performancePreset}
                currentUser={user}
                companionConfig={activeCompanionConfig}
                initialPartyCode={loc.partyCode}
                initialCheckpointBase64={pendingCheckpointB64}
                onChangePreset={handleChangePreset}
                onBack={() => {
                  setPendingCheckpointB64(null);
                  navigate('/library');
                }}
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
                onRamScanPerformed={() =>
                  bumpV2Counters((prev) => ({ ...prev, ramScansCount: prev.ramScansCount + 1 }))
                }
                onSoulLinkUpdated={() =>
                  bumpV2Counters((prev) => ({
                    ...prev,
                    soulLinkRunsCount: Math.max(prev.soulLinkRunsCount, 1),
                  }))
                }
                onPartySessionStarted={() =>
                  bumpV2Counters((prev) => ({
                    ...prev,
                    partySessionsCount: prev.partySessionsCount + 1,
                  }))
                }
                onCheckpointShared={() =>
                  bumpV2Counters((prev) => ({
                    ...prev,
                    checkpointsSharedCount: prev.checkpointsSharedCount + 1,
                  }))
                }
                onCommunityCheatPublished={() =>
                  bumpV2Counters((prev) => ({
                    ...prev,
                    communityCheatsSharedCount: prev.communityCheatsSharedCount + 1,
                  }))
                }
              />
            </Suspense>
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
            unlocked={combinedAchievements}
            milestones={milestones}
            snapshot={effectiveSnapshot}
            isSignedIn={Boolean(user)}
            onNavigate={(path) => navigate(path)}
          />
        )}

        {loc.route === 'companion' && (
          <Suspense
            fallback={
              <div className="max-w-4xl mx-auto px-6 py-20 text-center font-mono text-sm text-neutral-400">
                Loading Companion Studio...
              </div>
            }
          >
            <CompanionStudioView
              config={activeCompanionConfig}
              unlockedAchievements={combinedAchievements}
              onUpdateConfig={(patch) => {
                void handleUpdateCompanion(patch);
              }}
              onNavigate={(path) => navigate(path)}
            />
          </Suspense>
        )}

        {loc.route === 'stats' && (
          <Suspense
            fallback={
              <div className="max-w-4xl mx-auto px-6 py-20 text-center font-mono text-sm text-neutral-400">
                Loading gaming telemetry...
              </div>
            }
          >
            <StatsView
              username={user?.username ?? 'guest'}
              displayName={user?.displayName ?? 'Player'}
              companion={activeCompanionConfig}
              games={gameMetaList}
              sessions={sessions}
              savesCount={saves.length}
              achievements={combinedAchievements}
              milestones={milestones}
              isSignedIn={Boolean(user)}
              onNavigate={(path) => navigate(path)}
            />
          </Suspense>
        )}

        {(loc.route === 'community' || loc.route === 'explore') && (
          <Suspense
            fallback={
              <div className="max-w-4xl mx-auto px-6 py-20 text-center font-mono text-sm text-neutral-400">
                Loading Community...
              </div>
            }
          >
            <CommunityView
              initialTab={loc.route === 'explore' ? 'explore' : 'feed'}
              currentUser={user}
              localRoms={roms}
              onNavigate={(path) => navigate(path)}
              onAchievementsUnlocked={(records) => {
                announceUnlockedAchievements(records);
                void refreshData();
              }}
              onJumpInCheckpoint={handleJumpInCheckpoint}
            />
          </Suspense>
        )}

        {loc.route === 'party' && (
          <Suspense
            fallback={
              <div className="max-w-4xl mx-auto px-6 py-20 text-center font-mono text-sm text-neutral-400">
                Connecting Party Room relay...
              </div>
            }
          >
            <PartyRoomView
              roomCodeFromUrl={loc.paramId}
              currentUser={user}
              roms={roms}
              onNavigate={(path) => navigate(path)}
              onLaunchRomInParty={(rom, code) => {
                setActiveRom(rom);
                setRomLookupDone(true);
                navigate(`/play/${encodeURIComponent(rom.id)}?party=${encodeURIComponent(code)}`);
              }}
              onPartyActivity={() =>
                bumpV2Counters((prev) => ({
                  ...prev,
                  partySessionsCount: prev.partySessionsCount + 1,
                }))
              }
            />
          </Suspense>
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
              onPlayerCardExported={() =>
                bumpV2Counters((prev) => ({ ...prev, playerCardExported: true }))
              }
            />
          ) : (
            <AuthView
              initialMode="signup"
              user={null}
              onAuthSuccess={(nextUser, newlyUnlockedIds) => {
                setUser(nextUser);
                announceUnlockedAchievements(undefined, newlyUnlockedIds);
                setOnboardingOpen(true);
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
              onReplayOnboarding={() => setOnboardingOpen(true)}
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

      <OnboardingModal
        open={onboardingOpen}
        initialCompanion={activeCompanionConfig}
        onCompleteRexStep={async (rexName, variant) => {
          await handleUpdateCompanion({ name: rexName, variant });
        }}
        onBootDemoCartridge={handleBootDemoCartridge}
        onImportedRom={async (romEntry) => {
          void syncRomToCloudVault(romEntry);
          if (user) {
            window.localStorage.setItem(`alawiemu-onboarded-${user.id}`, '1');
            const sbUser = await getCurrentSupabaseUser();
            if (sbUser) {
              void saveSupabaseProfileExtras(sbUser, { onboardingCompleted: true });
            }
          }
          setOnboardingOpen(false);
          await refreshData();
          handleLaunchRom(romEntry);
        }}
        onFinish={async () => {
          setOnboardingOpen(false);
          if (user) {
            window.localStorage.setItem(`alawiemu-onboarded-${user.id}`, '1');
            const sbUser = await getCurrentSupabaseUser();
            if (sbUser) {
              await saveSupabaseProfileExtras(sbUser, { onboardingCompleted: true });
            }
          }
        }}
      />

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
