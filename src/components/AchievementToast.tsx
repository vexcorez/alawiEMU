import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Trophy, X } from 'lucide-react';
import type { AchievementDefinition } from '../lib/achievementsCatalog';
import { SPRING_TACTILE } from './MotionPrimitives';

interface AchievementToastProps {
  achievement: AchievementDefinition | null;
  onDismiss: () => void;
  onOpenAchievements: () => void;
}

const RARITY_ACCENT: Record<AchievementDefinition['rarity'], string> = {
  common: 'text-neutral-300',
  uncommon: 'text-[#7C9A7A]',
  rare: 'text-sky-400',
  epic: 'text-amber-400',
  legendary: 'text-[#FF7A52]',
  secret: 'text-violet-300',
};

export const AchievementToast: React.FC<AchievementToastProps> = ({
  achievement,
  onDismiss,
  onOpenAchievements,
}) => {
  return (
    <AnimatePresence>
      {achievement && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -12, scale: 0.96 }}
          transition={SPRING_TACTILE}
          className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-[calc(100vw-2rem)] max-w-md rounded-xl border border-[#D4441F] bg-[#191B1F] text-[#F4F4F5] p-4 flex items-start gap-3.5"
        >
          <div className="w-10 h-10 rounded-lg bg-[#D4441F]/15 border border-[#D4441F]/50 flex items-center justify-center shrink-0 text-[#FF7A52]">
            <Trophy className="w-5 h-5" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[11px] font-mono">
              <span className="text-neutral-400">Achievement Unlocked</span>
              <span aria-hidden="true">·</span>
              <span className={`capitalize font-semibold ${RARITY_ACCENT[achievement.rarity]}`}>
                {achievement.rarity}
              </span>
            </div>
            <div className="mt-0.5 font-display text-sm font-bold text-white">
              {achievement.title}
            </div>
            <p className="mt-0.5 text-xs text-neutral-400 leading-snug">
              {achievement.description}
            </p>
            <button
              type="button"
              onClick={onOpenAchievements}
              className="mt-2 text-xs font-medium text-[#FF7A52] hover:underline cursor-pointer"
            >
              View in Achievements
            </button>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss achievement notification"
            className="w-8 h-8 rounded-md hover:bg-[#24272E] flex items-center justify-center text-neutral-400 hover:text-white shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
