import { useCallback, useEffect, useState } from 'react';
import type { AlawiEMUx } from '@alawiemux/sdk';
import type { CheatCodeEntry } from '@alawiemux/types';

const CHEAT_STORAGE_PREFIX = 'alawiemux.cheats.v1:';

function readStoredCheats(cartridgeKey: string): CheatCodeEntry[] {
  if (typeof localStorage === 'undefined' || cartridgeKey.length === 0) return [];
  try {
    const raw = localStorage.getItem(`${CHEAT_STORAGE_PREFIX}${cartridgeKey}`);
    if (raw === null) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CheatCodeEntry =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.code === 'string' &&
        typeof item.description === 'string' &&
        typeof item.enabled === 'boolean'
    );
  } catch {
    return [];
  }
}

function writeStoredCheats(cartridgeKey: string, cheats: readonly CheatCodeEntry[]): void {
  if (typeof localStorage === 'undefined' || cartridgeKey.length === 0) return;
  try {
    localStorage.setItem(`${CHEAT_STORAGE_PREFIX}${cartridgeKey}`, JSON.stringify(cheats));
  } catch {
    // Ignore storage quota errors in restricted WebViews.
  }
}

function parseChtFile(text: string): CheatCodeEntry[] {
  const map = new Map<number, { desc?: string; code?: string; enable?: boolean }>();
  for (const rawLine of text.split(/\r?\n/)) {
    const match = rawLine.trim().match(/^cheat(\d+)_(desc|code|enable)\s*=\s*"?(.*?)"?$/i);
    if (match === null) continue;
    const index = Number(match[1]);
    const field = (match[2] ?? '').toLowerCase();
    const value = match[3] ?? '';
    const slot = map.get(index) ?? {};
    if (field === 'desc') slot.desc = value;
    if (field === 'code') slot.code = value;
    if (field === 'enable') slot.enable = value.toLowerCase() === 'true';
    map.set(index, slot);
  }
  const now = new Date().toISOString();
  const entries: CheatCodeEntry[] = [];
  for (const [index, slot] of Array.from(map.entries()).sort((a, b) => a[0] - b[0])) {
    if (!slot.code) continue;
    entries.push({
      id: `cht-${Date.now()}-${index}`,
      description: slot.desc && slot.desc.length > 0 ? slot.desc : `Code #${index + 1}`,
      code: slot.code.trim(),
      enabled: slot.enable ?? true,
      createdAt: now,
    });
  }
  return entries;
}

export function usePlayerCheatStore(engine: AlawiEMUx, cartridgeSha256: string | null) {
  const key = cartridgeSha256 ?? 'default';
  const [cheats, setCheats] = useState<CheatCodeEntry[]>(() => readStoredCheats(key));

  useEffect(() => {
    const loaded = readStoredCheats(key);
    setCheats(loaded);
    if (cartridgeSha256 !== null && loaded.length > 0) {
      engine.applyCheats(loaded);
    }
  }, [engine, key, cartridgeSha256]);

  const commit = useCallback(
    (next: CheatCodeEntry[]) => {
      setCheats(next);
      writeStoredCheats(key, next);
      engine.applyCheats(next);
    },
    [engine, key]
  );

  const addCheat = useCallback(
    (description: string, code: string) => {
      const cleanCode = code.trim();
      if (cleanCode.length === 0) return;
      const entry: CheatCodeEntry = {
        id: `cheat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        description: description.trim() || 'Custom Code',
        code: cleanCode,
        enabled: true,
        createdAt: new Date().toISOString(),
      };
      commit([...cheats, entry]);
    },
    [cheats, commit]
  );

  const toggleCheat = useCallback(
    (id: string) => {
      commit(cheats.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c)));
    },
    [cheats, commit]
  );

  const removeCheat = useCallback(
    (id: string) => {
      commit(cheats.filter((c) => c.id !== id));
    },
    [cheats, commit]
  );

  const importChtText = useCallback(
    (text: string): number => {
      const parsed = parseChtFile(text);
      if (parsed.length === 0) return 0;
      commit([...cheats, ...parsed]);
      return parsed.length;
    },
    [cheats, commit]
  );

  return { cheats, addCheat, toggleCheat, removeCheat, importChtText };
}
