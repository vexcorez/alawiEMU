import React from 'react';
import { ArrowLeft, FolderOpen, HardDrive, Home, Users } from 'lucide-react';
import { DEFAULT_COMPANION_CONFIG } from '../lib/platformTypes';
import { DinoSprite } from './DinoSprite';
import { RevealBlock, TactileButton } from './MotionPrimitives';

interface NotFoundViewProps {
  missingPath: string;
  onNavigate: (path: string) => void;
}

export const NotFoundView: React.FC<NotFoundViewProps> = ({
  missingPath,
  onNavigate,
}) => {
  const handleGoBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back();
      return;
    }
    onNavigate('/');
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-24">
      <RevealBlock className="bento-tile p-8 sm:p-12 grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
        <div className="md:col-span-5 rounded-2xl border border-neutral-200 dark:border-white/10 bg-neutral-100 dark:bg-[#101217] p-8 flex flex-col items-center justify-center gap-3">
          <DinoSprite
            config={DEFAULT_COMPANION_CONFIG}
            mood="sweating"
            size={120}
            showBackground
          />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
            Slot Empty · 0x404
          </span>
        </div>

        <div className="md:col-span-7 space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#F97316]/15 text-[#F97316] text-xs font-bold tabular-nums">
              404 · Page Not Found
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-neutral-300 dark:border-white/10 text-[10px] font-medium text-neutral-500">
              Early Beta
            </span>
          </div>

          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
            Cartridge not found in this slot.
          </h1>

          <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 leading-relaxed">
            alawiEMU checked{' '}
            <code className="px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-[#101217] text-xs font-semibold text-[#141518] dark:text-neutral-200 break-all">
              {missingPath || '/'}
            </code>
            , but no route matched. Pick a destination below to jump right back in.
          </p>

          <div className="pt-1 flex flex-wrap items-center gap-2.5">
            <TactileButton
              type="button"
              onClick={() => onNavigate('/library')}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] text-xs font-bold cursor-pointer"
            >
              <FolderOpen className="w-4 h-4" />
              <span>ROM Library</span>
            </TactileButton>

            <button
              type="button"
              onClick={() => onNavigate('/saves')}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#101217] hover:border-[#22C55E] text-xs font-semibold cursor-pointer"
            >
              <HardDrive className="w-4 h-4 text-[#22C55E]" />
              <span>Save Vault</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/party')}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#101217] hover:border-[#F97316] text-xs font-semibold cursor-pointer"
            >
              <Users className="w-4 h-4 text-[#F97316]" />
              <span>Party Room</span>
            </button>

            <button
              type="button"
              onClick={handleGoBack}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl border border-neutral-300 dark:border-white/10 hover:border-[#F97316]/50 text-xs font-medium cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Go Back</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl border border-neutral-300 dark:border-white/10 hover:border-[#F97316]/50 text-xs font-medium cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Home</span>
            </button>
          </div>
        </div>
      </RevealBlock>
    </div>
  );
};
