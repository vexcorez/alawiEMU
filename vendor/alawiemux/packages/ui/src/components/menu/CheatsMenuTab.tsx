import { useRef, useState } from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import type { CheatCodeEntry } from '@alawiemux/types';

interface CheatsMenuTabProps {
  readonly cheats: readonly CheatCodeEntry[];
  readonly onAddCheat: (description: string, code: string) => void;
  readonly onToggleCheat: (id: string) => void;
  readonly onRemoveCheat: (id: string) => void;
  readonly onImportCht: (text: string) => void;
}

export function CheatsMenuTab({
  cheats,
  onAddCheat,
  onToggleCheat,
  onRemoveCheat,
  onImportCht,
}: CheatsMenuTabProps) {
  const [description, setDescription] = useState('');
  const [code, setCode] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim().length === 0) return;
    onAddCheat(description, code);
    setDescription('');
    setCode('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold text-white">Cheats</h3>
          <p className="text-xs text-[#98AAA3]">Action Replay, GameShark, and Game Genie codes.</p>
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="liquid-glass-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/14 bg-white/8 px-3.5 text-xs font-medium text-white hover:bg-white/16"
        >
          <Upload className="h-3.5 w-3.5 text-[var(--emu-accent,#34D399)]" strokeWidth={1.75} />
          <span>Import .cht</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".cht,.txt"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file !== undefined) {
              onImportCht(await file.text());
            }
            e.target.value = '';
          }}
        />
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Label (e.g. Infinite Lives)"
          className="min-h-[42px] rounded-2xl border border-white/12 bg-black/35 px-3.5 text-xs text-white placeholder:text-white/35 focus:border-[var(--emu-accent,#34D399)] focus:outline-none"
        />
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Code (e.g. 7E0DBE09 or SXIOPO)"
          className="min-h-[42px] rounded-2xl border border-white/12 bg-black/35 px-3.5 font-mono text-xs text-white placeholder:text-white/35 focus:border-[var(--emu-accent,#34D399)] focus:outline-none"
        />
        <button
          type="submit"
          disabled={code.trim().length === 0}
          className="liquid-glass-btn inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full bg-[var(--emu-accent,#34D399)] px-5 text-xs font-semibold text-[#06120D] disabled:opacity-35"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          <span>Add</span>
        </button>
      </form>

      <div className="divide-y divide-white/8 overflow-hidden rounded-[22px] border border-white/10 bg-white/[0.04]">
        {cheats.length === 0 ? (
          <div className="px-4 py-7 text-center text-xs text-[#98AAA3]">
            No cheat codes added for this game yet.
          </div>
        ) : (
          cheats.map((entry) => (
            <div key={entry.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-white">{entry.description}</div>
                <div className="truncate font-mono text-[11px] text-[#98AAA3]">{entry.code}</div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  role="switch"
                  aria-checked={entry.enabled}
                  onClick={() => onToggleCheat(entry.id)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 ${
                    entry.enabled ? 'bg-[var(--emu-accent,#34D399)]' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                      entry.enabled ? 'translate-x-5.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>

                <button
                  type="button"
                  aria-label={`Delete ${entry.description}`}
                  onClick={() => onRemoveCheat(entry.id)}
                  className="liquid-glass-btn inline-flex h-8 w-8 items-center justify-center rounded-full text-white/55 hover:bg-white/10 hover:text-[#F87171]"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
