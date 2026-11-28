import React from 'react';
import { ArrowLeft, FolderOpen } from 'lucide-react';
import { MascotImage } from './MascotImage';
import { RevealBlock, TactileButton } from './MotionPrimitives';

const NOT_FOUND_MASCOT_SRC = '/src/assets/images/mascot_dino_404_1795895127400.jpg';

interface NotFoundViewProps {
  missingPath: string;
  onNavigate: (path: string) => void;
}

export const NotFoundView: React.FC<NotFoundViewProps> = ({
  missingPath,
  onNavigate,
}) => {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-24">
      <RevealBlock className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-6 rounded-xl overflow-hidden border border-neutral-200 dark:border-[#2B2F36] bg-[#141619]">
          <MascotImage
            src={NOT_FOUND_MASCOT_SRC}
            alt="alawiEMU plush dinosaur looking puzzled at an empty retro console cartridge slot"
            className="w-full h-full object-cover"
            priority
          />
        </div>

        <div className="lg:col-span-6 space-y-5">
          <div className="font-mono text-sm font-semibold text-[#D4441F] dark:text-[#FF7A52] tabular-nums">
            Error 404 · Empty Slot
          </div>

          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
            Cartridge not found in this slot.
          </h1>

          <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 leading-relaxed">
            alawiEMU checked the pins on <span className="font-mono text-xs text-[#141518] dark:text-neutral-200">{missingPath}</span>, but nothing booted. Blow the dust out and jump back to your library.
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <TactileButton
              type="button"
              onClick={() => onNavigate('/library')}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-semibold cursor-pointer"
            >
              <FolderOpen className="w-4 h-4" />
              <span>Open ROM Library</span>
            </TactileButton>

            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:bg-neutral-200/70 dark:hover:bg-[#191B1F] text-sm font-medium cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back Home</span>
            </button>
          </div>
        </div>
      </RevealBlock>
    </div>
  );
};
