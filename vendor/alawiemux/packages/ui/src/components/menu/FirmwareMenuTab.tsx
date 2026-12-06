import { useRef } from 'react';
import { CheckCircle2, Download, FolderUp, Trash2 } from 'lucide-react';
import type { CoreCacheSummary } from '@alawiemux/types';

interface FirmwareMenuTabProps {
  readonly mountedBios: readonly string[];
  readonly coreCache: CoreCacheSummary;
  readonly onUploadBios: (file: File) => void;
  readonly onPreloadEssential: () => void;
  readonly onPreloadAll: () => void;
  readonly onClearCache: () => void;
}

export function FirmwareMenuTab({
  mountedBios,
  coreCache,
  onUploadBios,
  onPreloadEssential,
  onPreloadAll,
  onClearCache,
}: FirmwareMenuTabProps) {
  const biosInputRef = useRef<HTMLInputElement | null>(null);
  const hasCustomBios = mountedBios.length > 0;

  return (
    <div className="space-y-5">
      <div className="space-y-3 rounded-[22px] border border-white/10 bg-white/[0.04] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">Console Firmware &amp; BIOS</h3>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--emu-accent,#34D399)]/35 bg-[var(--emu-accent,#34D399)]/12 px-2.5 py-1 text-xs font-medium text-[var(--emu-accent,#34D399)]">
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{hasCustomBios ? 'Custom BIOS Mounted' : 'HLE Firmware Active'}</span>
          </span>
        </div>

        <p className="text-xs leading-relaxed text-[#98AAA3]">
          PS1, N64, GBA, NDS, SNES, and Genesis boot via built-in HLE; raw optical images
          auto-generate CUE tables, or mount an optional BIOS below.
        </p>

        <button
          type="button"
          onClick={() => biosInputRef.current?.click()}
          className="liquid-glass-btn flex min-h-[78px] w-full flex-col items-center justify-center gap-1.5 rounded-[20px] border border-dashed border-white/20 bg-black/25 px-4 py-4 text-center hover:border-[var(--emu-accent,#34D399)]/70 hover:bg-white/[0.06]"
        >
          <FolderUp className="h-4 w-4 text-[var(--emu-accent,#34D399)]" strokeWidth={1.75} />
          <span className="text-xs font-medium text-white">
            Select Optional Firmware (.bin, .rom)
          </span>
          <span className="text-[11px] text-[#98AAA3]">
            Examples: scph5501.bin, gba_bios.bin, bios7.bin, bios9.bin
          </span>
        </button>

        <input
          ref={biosInputRef}
          type="file"
          accept=".bin,.rom,.bios"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file !== undefined) onUploadBios(file);
            e.target.value = '';
          }}
        />

        {hasCustomBios && (
          <div className="space-y-1.5 border-t border-white/10 pt-3 text-xs text-white/85">
            <div className="text-[11px] font-medium text-[#98AAA3]">Mounted Firmware Files</div>
            <div className="flex flex-wrap gap-1.5 font-mono text-xs">
              {mountedBios.map((name) => (
                <span
                  key={name}
                  className="rounded-full border border-white/12 bg-white/6 px-2.5 py-0.5 text-[11px]"
                >
                  {name}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-3 rounded-[22px] border border-white/10 bg-white/[0.04] p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Preloaded Console Cores</h3>
            <p className="text-xs text-[#98AAA3] tabular-nums">
              {coreCache.cachedCores} of {coreCache.totalCores} console cores cached offline
            </p>
          </div>
        </div>

        {coreCache.preloading && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-[#98AAA3] tabular-nums">
              <span>Preloading {coreCache.activeCoreName ?? 'console cores'}...</span>
              <span>{Math.round(coreCache.progressRatio * 100)}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-[var(--emu-accent,#34D399)] transition-all duration-300"
                style={{ width: `${Math.round(coreCache.progressRatio * 100)}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={coreCache.preloading}
            onClick={onPreloadEssential}
            className="liquid-glass-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/14 bg-white/8 px-3.5 text-xs font-medium text-white hover:bg-white/16 disabled:opacity-35"
          >
            <Download className="h-3.5 w-3.5 text-[var(--emu-accent,#34D399)]" strokeWidth={1.75} />
            <span>Preload Essentials</span>
          </button>

          <button
            type="button"
            disabled={coreCache.preloading}
            onClick={onPreloadAll}
            className="liquid-glass-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/14 bg-white/8 px-3.5 text-xs font-medium text-white hover:bg-white/16 disabled:opacity-35"
          >
            <Download className="h-3.5 w-3.5 text-[var(--emu-accent,#34D399)]" strokeWidth={1.75} />
            <span>Preload All Consoles</span>
          </button>

          {coreCache.cachedCores > 0 && (
            <button
              type="button"
              disabled={coreCache.preloading}
              onClick={onClearCache}
              className="liquid-glass-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 text-xs text-white/65 hover:bg-white/10 hover:text-[#F87171] disabled:opacity-35"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Clear Cache</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
