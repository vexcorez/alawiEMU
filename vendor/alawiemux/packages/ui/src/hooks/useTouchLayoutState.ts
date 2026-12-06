import { useCallback, useState } from 'react';
import {
  createDefaultTouchLayout,
  loadTouchLayout,
  saveTouchLayout,
  type SystemTouchLayout,
  type TouchControlZoneId,
  type TouchZoneGeometry,
} from '@alawiemux/mobile-input';
import type { SystemId } from '@alawiemux/types';

export function useTouchLayoutState(onNotify: (msg: string) => void) {
  const [editingTouchLayout, setEditingTouchLayout] = useState(false);
  const [touchLayout, setTouchLayout] = useState<SystemTouchLayout>(() => loadTouchLayout('wasm4'));

  const loadForSystem = useCallback((systemId: SystemId) => {
    setTouchLayout(loadTouchLayout(systemId));
  }, []);

  const updateTouchZone = useCallback(
    (zoneId: TouchControlZoneId, patch: Partial<TouchZoneGeometry>) => {
      setTouchLayout((prev) => {
        const current = prev.zones[zoneId];
        const next: SystemTouchLayout = {
          ...prev,
          zones: { ...prev.zones, [zoneId]: { ...current, ...patch } },
        };
        saveTouchLayout(next);
        return next;
      });
    },
    []
  );

  const setTouchGlobalOpacity = useCallback((opacity: number) => {
    const clamped = Math.max(0.25, Math.min(1, opacity));
    setTouchLayout((prev) => {
      const nextZones = { ...prev.zones };
      for (const id of Object.keys(nextZones) as TouchControlZoneId[]) {
        nextZones[id] = { ...nextZones[id], opacity: clamped };
      }
      const next: SystemTouchLayout = { ...prev, zones: nextZones };
      saveTouchLayout(next);
      return next;
    });
  }, []);

  const setTouchGlobalScale = useCallback((scale: number) => {
    const clamped = Math.max(0.75, Math.min(1.35, scale));
    setTouchLayout((prev) => {
      const nextZones = { ...prev.zones };
      for (const id of Object.keys(nextZones) as TouchControlZoneId[]) {
        nextZones[id] = { ...nextZones[id], scale: clamped };
      }
      const next: SystemTouchLayout = { ...prev, zones: nextZones };
      saveTouchLayout(next);
      return next;
    });
  }, []);

  const setTouchHaptics = useCallback((hapticsEnabled: boolean) => {
    setTouchLayout((prev) => {
      const next: SystemTouchLayout = { ...prev, hapticsEnabled };
      saveTouchLayout(next);
      return next;
    });
  }, []);

  const resetTouchLayout = useCallback(
    (systemId: SystemId) => {
      const fresh = createDefaultTouchLayout(systemId);
      saveTouchLayout(fresh);
      setTouchLayout(fresh);
      onNotify('Touch layout reset');
    },
    [onNotify]
  );

  return {
    editingTouchLayout,
    setEditingTouchLayout,
    touchLayout,
    loadForSystem,
    updateTouchZone,
    setTouchGlobalOpacity,
    setTouchGlobalScale,
    setTouchHaptics,
    resetTouchLayout,
  };
}
