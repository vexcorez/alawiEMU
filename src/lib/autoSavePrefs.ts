export type AutoSaveIntervalMinutes = 10 | 12 | 15;
export type PerGameAutoSaveMode = 'inherit' | 'on' | 'off';

export interface AutoSavePrefs {
  enabled: boolean;
  intervalMinutes: AutoSaveIntervalMinutes;
  perGame: Record<string, PerGameAutoSaveMode>;
}

const STORAGE_KEY = 'alawiemu_autosave_prefs_v1';

export const DEFAULT_AUTO_SAVE_PREFS: AutoSavePrefs = {
  enabled: true,
  intervalMinutes: 10,
  perGame: {},
};

function hasStorage(): boolean {
  return typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function';
}

export function loadAutoSavePrefs(): AutoSavePrefs {
  if (!hasStorage()) return { ...DEFAULT_AUTO_SAVE_PREFS, perGame: {} };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUTO_SAVE_PREFS, perGame: {} };
    const parsed = JSON.parse(raw) as Partial<AutoSavePrefs>;
    const interval: AutoSaveIntervalMinutes =
      parsed.intervalMinutes === 10 ||
      parsed.intervalMinutes === 12 ||
      parsed.intervalMinutes === 15
        ? parsed.intervalMinutes
        : 10;
    const perGame: Record<string, PerGameAutoSaveMode> = {};
    if (parsed.perGame && typeof parsed.perGame === 'object') {
      for (const [k, v] of Object.entries(parsed.perGame)) {
        if (v === 'on' || v === 'off' || v === 'inherit') {
          perGame[k.toLowerCase()] = v;
        }
      }
    }
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      intervalMinutes: interval,
      perGame,
    };
  } catch {
    return { ...DEFAULT_AUTO_SAVE_PREFS, perGame: {} };
  }
}

export function saveAutoSavePrefs(
  patch: Partial<Pick<AutoSavePrefs, 'enabled' | 'intervalMinutes'>>
): AutoSavePrefs {
  const current = loadAutoSavePrefs();
  const next: AutoSavePrefs = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    intervalMinutes:
      patch.intervalMinutes === 10 ||
      patch.intervalMinutes === 12 ||
      patch.intervalMinutes === 15
        ? patch.intervalMinutes
        : current.intervalMinutes,
    perGame: current.perGame,
  };
  if (hasStorage()) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function getPerGameAutoSave(romHash: string): PerGameAutoSaveMode {
  const key = romHash.trim().toLowerCase();
  const prefs = loadAutoSavePrefs();
  return prefs.perGame[key] ?? 'inherit';
}

export function setPerGameAutoSave(romHash: string, mode: PerGameAutoSaveMode): AutoSavePrefs {
  const key = romHash.trim().toLowerCase();
  const current = loadAutoSavePrefs();
  const nextPerGame = { ...current.perGame };
  if (mode === 'inherit') {
    delete nextPerGame[key];
  } else {
    nextPerGame[key] = mode;
  }
  const next: AutoSavePrefs = { ...current, perGame: nextPerGame };
  if (hasStorage()) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function resolveAutoSaveEnabled(prefs: AutoSavePrefs, romHash: string): boolean {
  const mode = prefs.perGame[romHash.trim().toLowerCase()] ?? 'inherit';
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return prefs.enabled;
}

export function isAutoSaveEnabledForRom(romHash: string): boolean {
  return resolveAutoSaveEnabled(loadAutoSavePrefs(), romHash);
}
