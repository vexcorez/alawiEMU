import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { CoreCacheSummary } from '@alawiemux/types';
import { BrandMark } from './BrandMark';

interface BootPreloadOverlayProps {
  readonly enabled: boolean;
  readonly coreCache: CoreCacheSummary;
  readonly logoSrc?: string;
  readonly brandName?: string;
}

interface EssentialCoreItem {
  readonly coreName: string;
  readonly shortLabel: string;
  readonly fullName: string;
}

const ESSENTIAL_CORES: readonly EssentialCoreItem[] = [
  { coreName: 'pcsx_rearmed', shortLabel: 'PS1', fullName: 'PlayStation 1' },
  { coreName: 'desmume', shortLabel: 'NDS', fullName: 'Nintendo DS' },
  { coreName: 'mupen64plus_next', shortLabel: 'N64', fullName: 'Nintendo 64' },
  { coreName: 'mgba', shortLabel: 'GBA', fullName: 'Game Boy Advance' },
  { coreName: 'snes9x', shortLabel: 'SNES', fullName: 'Super Nintendo' },
  { coreName: 'fceumm', shortLabel: 'NES', fullName: 'Nintendo NES' },
  { coreName: 'gambatte', shortLabel: 'GBC', fullName: 'Game Boy Color' },
  { coreName: 'genesis_plus_gx', shortLabel: 'Genesis', fullName: 'Sega Genesis' },
];

const CORE_LABEL_MAP = new Map(ESSENTIAL_CORES.map((item) => [item.coreName, item.fullName]));

export function BootPreloadOverlay({
  enabled,
  coreCache,
  logoSrc,
  brandName = 'AlawiEMUx',
}: BootPreloadOverlayProps) {
  const [dismissed, setDismissed] = useState(!enabled);
  const [sawPreloading, setSawPreloading] = useState(false);
  const mountTimeRef = useRef(Date.now());

  const cachedSet = useMemo(() => new Set(coreCache.cachedCoreNames), [coreCache.cachedCoreNames]);

  const essentialTotal = Math.max(1, coreCache.essentialTotal || ESSENTIAL_CORES.length);
  const essentialCached = Math.min(essentialTotal, coreCache.essentialCached);
  const allEssentialReady = essentialCached >= essentialTotal;

  const progressPct = allEssentialReady
    ? 100
    : Math.max(
        6,
        Math.round(Math.max(coreCache.progressRatio, essentialCached / essentialTotal) * 100)
      );

  useEffect(() => {
    if (coreCache.preloading) {
      setSawPreloading(true);
    }
  }, [coreCache.preloading]);

  useEffect(() => {
    if (!enabled || dismissed) return;

    const elapsed = Date.now() - mountTimeRef.current;

    if (allEssentialReady) {
      const waitMs = Math.max(420, 720 - elapsed);
      const timer = window.setTimeout(() => setDismissed(true), waitMs);
      return () => window.clearTimeout(timer);
    }

    if (sawPreloading && !coreCache.preloading) {
      const timer = window.setTimeout(() => setDismissed(true), 480);
      return () => window.clearTimeout(timer);
    }

    // Safety fallback so an offline browser never stalls on the boot screen.
    const safetyTimer = window.setTimeout(() => {
      if (!coreCache.preloading) {
        setDismissed(true);
      }
    }, 1200);
    return () => window.clearTimeout(safetyTimer);
  }, [enabled, dismissed, allEssentialReady, sawPreloading, coreCache.preloading]);

  const activeFriendlyName =
    coreCache.activeCoreName !== null
      ? (CORE_LABEL_MAP.get(coreCache.activeCoreName) ?? coreCache.activeCoreName)
      : null;

  const statusHeadline = allEssentialReady
    ? 'Core Cache Ready'
    : activeFriendlyName !== null
      ? `Caching ${activeFriendlyName}...`
      : 'Caching Core Archives...';

  return (
    <AnimatePresence>
      {enabled && !dismissed && (
        <motion.div
          key="boot-preload-overlay"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.03, filter: 'blur(12px)' }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#060908]/94 px-6 backdrop-blur-2xl"
        >
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 280, damping: 28 }}
            className="liquid-glass-sheet relative flex w-full max-w-[460px] flex-col items-center rounded-[32px] px-7 py-8 text-center"
          >
            <motion.div
              animate={{ scale: [1, 1.045, 1] }}
              transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
              className="relative mb-5"
            >
              <BrandMark
                {...(logoSrc !== undefined ? { logoSrc } : {})}
                brandName={brandName}
                size="xl"
              />
            </motion.div>

            <h1 className="text-xl font-semibold tracking-tight text-white">{brandName}</h1>
            <p className="mt-1 text-xs text-white/60">WebAssembly Multi-Console Runtime</p>

            <div className="mt-6 flex h-5 items-center justify-center overflow-hidden">
              <AnimatePresence mode="wait">
                <motion.span
                  key={statusHeadline}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.22, ease: 'easeOut' }}
                  className="text-xs font-medium text-white/90"
                >
                  {statusHeadline}
                </motion.span>
              </AnimatePresence>
            </div>

            <div className="mt-3 w-full">
              <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/10">
                <motion.div
                  className="h-full rounded-full"
                  style={{
                    background:
                      'linear-gradient(90deg, rgba(52,211,153,0.75) 0%, var(--emu-accent, #34D399) 100%)',
                  }}
                  initial={{ width: '8%' }}
                  animate={{ width: `${progressPct}%` }}
                  transition={{ type: 'spring', stiffness: 120, damping: 22 }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] tabular-nums text-white/50">
                <span>
                  {essentialCached} of {essentialTotal} core archives cached
                </span>
                <span>{progressPct}%</span>
              </div>
            </div>

            <div className="mt-5 grid w-full grid-cols-4 gap-2">
              {ESSENTIAL_CORES.map((item) => {
                const ready = cachedSet.has(item.coreName);
                const active = !ready && coreCache.activeCoreName === item.coreName;
                return (
                  <div
                    key={item.coreName}
                    className={`flex items-center justify-center gap-1.5 rounded-2xl border px-2 py-1.5 text-[11px] font-medium transition-colors duration-300 ${
                      ready
                        ? 'border-emerald-400/35 bg-emerald-400/12 text-emerald-100'
                        : active
                          ? 'border-white/25 bg-white/10 text-white'
                          : 'border-white/8 bg-white/[0.03] text-white/40'
                    }`}
                  >
                    {ready ? (
                      <Check className="h-3 w-3 text-emerald-300" />
                    ) : active ? (
                      <Loader2 className="h-3 w-3 animate-spin text-white/80" />
                    ) : null}
                    <span>{item.shortLabel}</span>
                  </div>
                );
              })}
            </div>

            {!allEssentialReady && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => setDismissed(true)}
                className="mt-6 rounded-full border border-white/12 bg-white/[0.06] px-4 py-1.5 text-[11px] font-medium text-white/75 transition hover:bg-white/12 hover:text-white"
              >
                Continue in Background
              </motion.button>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
