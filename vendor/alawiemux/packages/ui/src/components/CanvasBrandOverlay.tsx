import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { WatermarkMode } from '@alawiemux/types';
import { BrandMark } from './BrandMark';

interface CanvasBrandOverlayProps {
  readonly active: boolean;
  readonly bootNonce: number;
  readonly mode: WatermarkMode;
  readonly logoSrc?: string;
  readonly brandName?: string;
}

export function CanvasBrandOverlay({
  active,
  bootNonce,
  mode,
  logoSrc,
  brandName = 'AlawiEMUx',
}: CanvasBrandOverlayProps) {
  const [splashVisible, setSplashVisible] = useState(false);

  useEffect(() => {
    if (!active || mode === 'hidden' || bootNonce === 0) {
      setSplashVisible(false);
      return;
    }
    setSplashVisible(true);
    const timer = window.setTimeout(() => setSplashVisible(false), 1500);
    return () => window.clearTimeout(timer);
  }, [active, bootNonce, mode]);

  if (!active || mode === 'hidden') return null;

  return (
    <>
      <AnimatePresence>
        {splashVisible && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28 }}
            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/55 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0, y: 6 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 1.03, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              className="liquid-glass flex items-center gap-3 rounded-full px-5 py-3"
            >
              <BrandMark
                {...(logoSrc !== undefined ? { logoSrc } : {})}
                brandName={brandName}
                size="sm"
              />
              <div className="pr-1">
                <div className="text-sm font-semibold tracking-tight text-white">{brandName}</div>
                <div className="mt-1 h-[2px] w-full rounded-full bg-[var(--emu-accent,#34D399)]" />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {!splashVisible && mode === 'always' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-3 bottom-3 z-10 select-none rounded-full border border-white/10 bg-black/35 px-3 py-1 text-[11px] font-medium tracking-wide text-white/65 backdrop-blur-md"
        >
          {brandName}
        </div>
      )}
    </>
  );
}
