import { useRef } from 'react';
import { Download, Save, Upload } from 'lucide-react';
import type { SaveStateSlot } from '@alawiemux/types';

interface SavesMenuTabProps {
  readonly hasCartridge: boolean;
  readonly saveSlots: readonly SaveStateSlot[];
  readonly onSaveSlot: (slot: number) => void;
  readonly onLoadSlot: (slot: number) => void;
  readonly onExportSram: () => void;
  readonly onImportSram: (file: File) => void;
}

const SLOT_NUMBERS = [1, 2, 3, 4, 5, 6] as const;

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SavesMenuTab({
  hasCartridge,
  saveSlots,
  onSaveSlot,
  onLoadSlot,
  onExportSram,
  onImportSram,
}: SavesMenuTabProps) {
  const savInputRef = useRef<HTMLInputElement | null>(null);
  const slotMap = new Map<number, SaveStateSlot>();
  for (const record of saveSlots) slotMap.set(record.slot, record);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-white">Save Slots</h3>
        <p className="text-xs text-[#98AAA3]">State snapshots with frame thumbnails.</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {SLOT_NUMBERS.map((slot) => {
          const record = slotMap.get(slot);
          return (
            <div
              key={slot}
              className="overflow-hidden rounded-[22px] border border-white/10 bg-white/[0.04] transition-colors hover:border-white/18"
            >
              <div className="relative flex aspect-[16/10] w-full items-center justify-center bg-black/55">
                {record?.thumbnailDataUrl !== undefined ? (
                  <img
                    src={record.thumbnailDataUrl}
                    alt={`Save slot ${slot} preview`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-white/40">
                    {record !== undefined ? 'Saved Snapshot' : `Slot ${slot} Empty`}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 px-3.5 py-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white tabular-nums">Slot {slot}</div>
                  <div className="truncate text-[11px] text-[#98AAA3] tabular-nums">
                    {record !== undefined ? formatTimestamp(record.createdAt) : 'Not saved yet'}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={!hasCartridge}
                    onClick={() => onSaveSlot(slot)}
                    className="liquid-glass-btn inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-white/14 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/16 disabled:opacity-35"
                  >
                    <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Save</span>
                  </button>
                  <button
                    type="button"
                    disabled={record === undefined}
                    onClick={() => onLoadSlot(slot)}
                    className="liquid-glass-btn inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[var(--emu-accent,#34D399)] px-3 text-xs font-semibold text-[#06120D] hover:opacity-95 disabled:bg-white/8 disabled:text-white/35"
                  >
                    <Upload className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>Load</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-[22px] border border-white/10 bg-white/[0.04] p-4">
        <div className="mb-3 space-y-0.5">
          <h4 className="text-sm font-semibold text-white">Battery SRAM (.sav)</h4>
          <p className="text-xs text-[#98AAA3]">Export or import raw cartridge SRAM images.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!hasCartridge}
            onClick={onExportSram}
            className="liquid-glass-btn inline-flex min-h-[40px] items-center gap-2 rounded-full border border-white/14 bg-white/8 px-4 text-xs font-medium text-white hover:bg-white/16 disabled:opacity-35"
          >
            <Download className="h-3.5 w-3.5 text-[var(--emu-accent,#34D399)]" strokeWidth={1.75} />
            <span>Export .sav</span>
          </button>

          <button
            type="button"
            disabled={!hasCartridge}
            onClick={() => savInputRef.current?.click()}
            className="liquid-glass-btn inline-flex min-h-[40px] items-center gap-2 rounded-full border border-white/14 bg-white/8 px-4 text-xs font-medium text-white hover:bg-white/16 disabled:opacity-35"
          >
            <Upload className="h-3.5 w-3.5 text-[var(--emu-accent,#34D399)]" strokeWidth={1.75} />
            <span>Import .sav</span>
          </button>

          <input
            ref={savInputRef}
            type="file"
            accept=".sav,.srm,.eep,.fla,.sra"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file !== undefined) onImportSram(file);
              e.target.value = '';
            }}
          />
        </div>
      </div>
    </div>
  );
}
