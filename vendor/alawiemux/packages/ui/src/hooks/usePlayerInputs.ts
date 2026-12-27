import { useCallback, useEffect, useRef, useState } from 'react';
import type { AlawiEMUx } from '@alawiemux/sdk';
import { INPUT_BIT, type InputBitName, type SystemId } from '@alawiemux/types';
import {
  CONSOLE_CONTROL_PROFILES,
  resolveConsoleControlProfile,
  type ConsoleControlFamilyId,
  type ConsoleControlProfile,
} from '../controls/consoleProfiles';

export interface StoredProfileBindings {
  readonly keys: Partial<Record<InputBitName, string>>;
  readonly gamepad: Partial<Record<InputBitName, number>>;
}

export type CaptureTarget = {
  readonly device: 'keyboard' | 'gamepad';
  readonly bit: InputBitName;
};

const STORAGE_PREFIX = 'alawiemux.controls.v2:';

function buildDefaultBindings(profile: ConsoleControlProfile): StoredProfileBindings {
  const keys: Partial<Record<InputBitName, string>> = {};
  const gamepad: Partial<Record<InputBitName, number>> = {};
  for (const btn of profile.buttons) {
    keys[btn.bit] = btn.defaultKey;
    gamepad[btn.bit] = btn.defaultGamepadButton;
  }
  return { keys, gamepad };
}

function loadProfileBindings(profile: ConsoleControlProfile): StoredProfileBindings {
  const defaults = buildDefaultBindings(profile);
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${profile.id}`);
    if (raw === null) return defaults;
    const parsed = JSON.parse(raw) as Partial<StoredProfileBindings>;
    return {
      keys: { ...defaults.keys, ...(parsed.keys ?? {}) },
      gamepad: { ...defaults.gamepad, ...(parsed.gamepad ?? {}) },
    };
  } catch {
    return defaults;
  }
}

function saveProfileBindings(
  profileId: ConsoleControlFamilyId,
  bindings: StoredProfileBindings
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${profileId}`, JSON.stringify(bindings));
  } catch {
    // Ignore restricted WebView storage errors.
  }
}

export interface PlayerInputCallbacks {
  readonly onToggleMenu: () => void;
  readonly onQuickSave: () => void;
  readonly onQuickLoad: () => void;
  readonly menuOpen: boolean;
}

export function usePlayerInputs(
  engine: AlawiEMUx,
  systemId: SystemId | null,
  callbacks: PlayerInputCallbacks
) {
  const activeProfile = resolveConsoleControlProfile(systemId);
  const [selectedFamily, setSelectedFamily] = useState<ConsoleControlFamilyId>(activeProfile.id);
  const [bindingsByFamily, setBindingsByFamily] = useState<
    Record<ConsoleControlFamilyId, StoredProfileBindings>
  >(() => ({
    'classic-2btn': loadProfileBindings(CONSOLE_CONTROL_PROFILES['classic-2btn']),
    'snes-handheld': loadProfileBindings(CONSOLE_CONTROL_PROFILES['snes-handheld']),
    n64: loadProfileBindings(CONSOLE_CONTROL_PROFILES.n64),
    playstation: loadProfileBindings(CONSOLE_CONTROL_PROFILES.playstation),
    'sega-6btn': loadProfileBindings(CONSOLE_CONTROL_PROFILES['sega-6btn']),
  }));
  const [captureTarget, setCaptureTarget] = useState<CaptureTarget | null>(null);
  const [gamepadConnected, setGamepadConnected] = useState<string | null>(null);

  const keyboardMaskRef = useRef(0);
  const gamepadMaskRef = useRef(0);
  const chordHeldRef = useRef(false);
  const captureRef = useRef<CaptureTarget | null>(null);
  captureRef.current = captureTarget;
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  useEffect(() => {
    setSelectedFamily(activeProfile.id);
  }, [activeProfile.id]);

  const activeBindings = bindingsByFamily[activeProfile.id];
  const editedProfile = CONSOLE_CONTROL_PROFILES[selectedFamily];
  const editedBindings = bindingsByFamily[selectedFamily];

  const updateKeyBinding = useCallback(
    (familyId: ConsoleControlFamilyId, bit: InputBitName, code: string) => {
      setBindingsByFamily((prev) => {
        const nextForFamily: StoredProfileBindings = {
          ...prev[familyId],
          keys: { ...prev[familyId].keys, [bit]: code },
        };
        saveProfileBindings(familyId, nextForFamily);
        return { ...prev, [familyId]: nextForFamily };
      });
      setCaptureTarget(null);
    },
    []
  );

  const updateGamepadBinding = useCallback(
    (familyId: ConsoleControlFamilyId, bit: InputBitName, buttonIndex: number) => {
      setBindingsByFamily((prev) => {
        const nextForFamily: StoredProfileBindings = {
          ...prev[familyId],
          gamepad: { ...prev[familyId].gamepad, [bit]: buttonIndex },
        };
        saveProfileBindings(familyId, nextForFamily);
        return { ...prev, [familyId]: nextForFamily };
      });
      setCaptureTarget(null);
    },
    []
  );

  const resetFamilyBindings = useCallback((familyId: ConsoleControlFamilyId) => {
    const fresh = buildDefaultBindings(CONSOLE_CONTROL_PROFILES[familyId]);
    saveProfileBindings(familyId, fresh);
    setBindingsByFamily((prev) => ({ ...prev, [familyId]: fresh }));
    setCaptureTarget(null);
  }, []);

  useEffect(() => {
    const codeToBit = new Map<string, number>();
    for (const [action, code] of Object.entries(activeBindings.keys)) {
      const bit = INPUT_BIT[action as InputBitName];
      if (bit !== undefined && typeof code === 'string') codeToBit.set(code, bit);
    }

    const pushCombined = () => {
      engine.syncInputMask(keyboardMaskRef.current | gamepadMaskRef.current);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const cap = captureRef.current;
      if (cap !== null && cap.device === 'keyboard') {
        event.preventDefault();
        if (event.code === 'Escape') setCaptureTarget(null);
        else updateKeyBinding(selectedFamily, cap.bit, event.code);
        return;
      }

      const target = event.target as HTMLElement | null;
      const isEditable =
        target !== null &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (event.code === 'Escape' || event.code === 'F1') {
        event.preventDefault();
        callbacksRef.current.onToggleMenu();
        return;
      }
      if (isEditable || callbacksRef.current.menuOpen) return;

      if (event.code === 'F5') {
        event.preventDefault();
        callbacksRef.current.onQuickSave();
        return;
      }
      if (event.code === 'F8') {
        event.preventDefault();
        callbacksRef.current.onQuickLoad();
        return;
      }

      const bit = codeToBit.get(event.code);
      if (bit !== undefined) {
        event.preventDefault();
        keyboardMaskRef.current |= bit;
        pushCombined();
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const bit = codeToBit.get(event.code);
      if (bit !== undefined) {
        keyboardMaskRef.current &= ~bit;
        pushCombined();
      }
    };

    const onBlur = () => {
      if (keyboardMaskRef.current !== 0) {
        keyboardMaskRef.current = 0;
        pushCombined();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [engine, activeBindings, selectedFamily, updateKeyBinding]);

  useEffect(() => {
    let rafId = 0;

    const pollGamepads = () => {
      const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
      let activePad: Gamepad | null = null;
      for (const pad of pads) {
        if (pad !== null && pad.connected) {
          activePad = pad;
          break;
        }
      }

      if (activePad !== null) {
        setGamepadConnected((prev) => (prev === activePad.id ? prev : activePad.id));
        const cap = captureRef.current;
        if (cap !== null && cap.device === 'gamepad') {
          for (let idx = 0; idx < activePad.buttons.length; idx += 1) {
            if (activePad.buttons[idx]?.pressed) {
              updateGamepadBinding(selectedFamily, cap.bit, idx);
              break;
            }
          }
          rafId = window.requestAnimationFrame(pollGamepads);
          return;
        }

        const btn = (idx: number) => activePad.buttons[idx]?.pressed === true;
        const axisX = activePad.axes[0] ?? 0;
        const axisY = activePad.axes[1] ?? 0;
        const rightAxisX = activePad.axes[2] ?? 0;
        const rightAxisY = activePad.axes[3] ?? 0;
        const dz = (v: number) => (Math.abs(v) < 0.12 ? 0 : v);
        if (!callbacksRef.current.menuOpen) {
          engine.setAnalogAxes(dz(axisX), dz(axisY), dz(rightAxisX), dz(rightAxisY));
        }

        let mask = 0;
        for (const [action, buttonIdx] of Object.entries(activeBindings.gamepad)) {
          const bit = INPUT_BIT[action as InputBitName];
          if (bit !== undefined && typeof buttonIdx === 'number' && btn(buttonIdx)) {
            mask |= bit;
          }
        }
        if (axisY < -0.45) mask |= INPUT_BIT.UP;
        if (axisY > 0.45) mask |= INPUT_BIT.DOWN;
        if (axisX < -0.45) mask |= INPUT_BIT.LEFT;
        if (axisX > 0.45) mask |= INPUT_BIT.RIGHT;

        const menuChord = (btn(8) && btn(9)) || (btn(10) && btn(11));
        if (menuChord && !chordHeldRef.current) {
          chordHeldRef.current = true;
          callbacksRef.current.onToggleMenu();
        } else if (!menuChord) {
          chordHeldRef.current = false;
        }

        if (mask !== gamepadMaskRef.current) {
          gamepadMaskRef.current = mask;
          if (!callbacksRef.current.menuOpen) {
            engine.syncInputMask(keyboardMaskRef.current | mask);
          }
        }
      } else {
        setGamepadConnected((prev) => (prev === null ? prev : null));
        if (gamepadMaskRef.current !== 0) {
          gamepadMaskRef.current = 0;
          engine.syncInputMask(keyboardMaskRef.current);
        }
      }

      rafId = window.requestAnimationFrame(pollGamepads);
    };

    rafId = window.requestAnimationFrame(pollGamepads);
    return () => window.cancelAnimationFrame(rafId);
  }, [engine, activeBindings, selectedFamily, updateGamepadBinding]);

  return {
    activeProfile,
    selectedFamily,
    setSelectedFamily,
    editedProfile,
    editedBindings,
    captureTarget,
    setCaptureTarget,
    gamepadConnected,
    resetFamilyBindings,
  };
}
