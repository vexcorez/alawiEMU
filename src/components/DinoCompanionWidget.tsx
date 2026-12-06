import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EyeOff, Minimize2, Sparkles } from 'lucide-react';
import { getCompanionDialogue } from '../lib/companionCatalog';
import type { CompanionConfig, CompanionMood } from '../lib/platformTypes';
import { DinoSprite } from './DinoSprite';
import { SPRING_TACTILE } from './MotionPrimitives';

interface DinoCompanionWidgetProps {
  config: CompanionConfig;
  mood: CompanionMood;
  message?: string | null;
  onUpdateConfig: (patch: Partial<CompanionConfig>) => void;
  onOpenStudio: () => void;
}

export const DinoCompanionWidget: React.FC<DinoCompanionWidgetProps> = ({
  config,
  mood,
  message,
  onUpdateConfig,
  onOpenStudio,
}) => {
  const [idleSleep, setIdleSleep] = useState(false);

  // Gently fall asleep after 90s of pointer/keyboard inactivity
  useEffect(() => {
    if (!config.enabled) return;
    let timer = window.setTimeout(() => setIdleSleep(true), 90000);
    const wake = () => {
      setIdleSleep(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdleSleep(true), 90000);
    };
    window.addEventListener('pointerdown', wake, { passive: true });
    window.addEventListener('keydown', wake, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [config.enabled]);

  if (!config.enabled) return null;

  const effectiveMood: CompanionMood =
    mood === 'celebrating' || mood === 'excited' || mood === 'playing'
      ? mood
      : idleSleep
      ? 'sleeping'
      : mood;

  const dialogue = getCompanionDialogue(effectiveMood, message ?? undefined);

  return (
    <div
      aria-label="alawiEMU Dinosaur Companion"
      className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-5 right-3 sm:right-5 z-30 flex flex-col items-end gap-2 pointer-events-none"
    >
      <AnimatePresence mode="wait">
        {config.minimized ? (
          <motion.button
            key="minimized-dino"
            type="button"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={SPRING_TACTILE}
            onClick={() => onUpdateConfig({ minimized: false })}
            aria-label="Expand dinosaur companion"
            className="pointer-events-auto w-12 h-12 rounded-xl border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#14161C] hover:border-[#F97316] flex items-center justify-center cursor-pointer"
          >
            <DinoSprite config={config} mood={effectiveMood} size={40} />
          </motion.button>
        ) : (
          <motion.div
            key="expanded-dino"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={SPRING_TACTILE}
            className="pointer-events-auto w-[280px] sm:w-[300px] rounded-xl border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#14161C] p-3 flex items-start gap-3"
          >
            <button
              type="button"
              onClick={onOpenStudio}
              aria-label="Open Companion Studio"
              className="shrink-0 rounded-lg border border-neutral-200 dark:border-white/10 overflow-hidden cursor-pointer hover:border-[#F97316] transition-colors"
            >
              <DinoSprite config={config} mood={effectiveMood} size={62} showBackground />
            </button>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Companion · {effectiveMood}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => onUpdateConfig({ minimized: true })}
                    aria-label="Minimize companion"
                    className="w-7 h-7 rounded-md hover:bg-neutral-100 dark:hover:bg-[#24272E] flex items-center justify-center text-neutral-500 hover:text-[#141518] dark:hover:text-white cursor-pointer"
                  >
                    <Minimize2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateConfig({ enabled: false })}
                    aria-label="Disable companion"
                    className="w-7 h-7 rounded-md hover:bg-neutral-100 dark:hover:bg-[#24272E] flex items-center justify-center text-neutral-500 hover:text-red-500 cursor-pointer"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-xs text-[#141518] dark:text-neutral-200 leading-snug">
                {dialogue}
              </p>

              <button
                type="button"
                onClick={onOpenStudio}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#F97316] dark:text-[#FB923C] hover:underline cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>Customize Companion</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
