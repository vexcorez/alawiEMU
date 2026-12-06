import { useEffect, useState } from 'react';

function detectTouchPrimaryDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarsePointer =
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(pointer: coarse)').matches ||
      window.matchMedia('(hover: none) and (pointer: coarse)').matches);
  const fineHoverMouse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const hasTouch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
  if (coarsePointer) return true;
  if (fineHoverMouse) return false;
  return hasTouch && window.innerWidth <= 1024;
}

export function useDeviceTouchDetection(): boolean {
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(() => detectTouchPrimaryDevice());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const coarseMql = window.matchMedia('(pointer: coarse)');
    const fineMql = window.matchMedia('(hover: hover) and (pointer: fine)');
    const update = () => setIsTouchDevice(detectTouchPrimaryDevice());

    update();
    coarseMql.addEventListener?.('change', update);
    fineMql.addEventListener?.('change', update);
    window.addEventListener('resize', update);

    return () => {
      coarseMql.removeEventListener?.('change', update);
      fineMql.removeEventListener?.('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return isTouchDevice;
}
