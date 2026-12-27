import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  FolderPlus,
  Heart,
  ImagePlus,
  Play,
  Plus,
  Share2,
  Sparkles,
  Star,
  Sword,
  Trash2,
  Trophy,
} from 'lucide-react';
import { formatByteSize, type SaveSlotRecord } from '../lib/emulatorLogic';
import {
  getPerGameAutoSave,
  setPerGameAutoSave,
  type PerGameAutoSaveMode,
} from '../lib/autoSavePrefs';
import { saveCheatRecord, updateRomSystemId, type RomEntry } from '../lib/localDb';
import { generateUuid } from '../lib/supabase';
import type {
  CommunityCheatCode,
  CompletionStatus,
  GameMetadataRecord,
  UserCollection,
} from '../lib/platformTypes';
import { sanitizeCoverUrl } from '../lib/romSanitizer';
import { formatDurationCompact } from '../lib/statsLogic';
import { fetchCommunityCheatsForRom } from '../lib/supabase';
import { CONSOLE_SYSTEMS, SYSTEM_LIST, VENDOR_ORDER, type CheatFormat, type SystemId } from '../lib/systems';
import { RevealBlock, TactileButton } from './MotionPrimitives';

interface GameDetailViewProps {
  rom: RomEntry;
  metadata: GameMetadataRecord | null;
  saves: SaveSlotRecord[];
  collections: UserCollection[];
  onSaveMetadata: (
    patch: Partial<GameMetadataRecord> & { romHash: string; systemId: RomEntry['systemId']; title: string }
  ) => Promise<{ ok: boolean; error?: string } | void>;
  onToggleCollection: (collectionId: string, romHash: string) => Promise<void>;
  onLaunchRom: (rom: RomEntry) => void;
  onDeleteRom?: (rom: RomEntry, deleteSaves: boolean) => Promise<void>;
  onBack: () => void;
}

const STATUS_OPTIONS: Array<{ id: CompletionStatus; label: string }> = [
  { id: 'playing', label: 'Currently Playing' },
  { id: 'completed', label: 'Completed' },
  { id: 'backlog', label: 'Play Later' },
  { id: 'paused', label: 'Paused' },
];

export const GameDetailView: React.FC<GameDetailViewProps> = ({
  rom,
  metadata,
  saves,
  collections,
  onSaveMetadata,
  onToggleCollection,
  onLaunchRom,
  onDeleteRom,
  onBack,
}) => {
  const sys = CONSOLE_SYSTEMS[rom.systemId];
  const [customTitle, setCustomTitle] = useState(metadata?.customTitle || rom.title);
  const [selectedSystemId, setSelectedSystemId] = useState<SystemId>(rom.systemId);
  const [autoSaveMode, setAutoSaveMode] = useState<PerGameAutoSaveMode>(() =>
    getPerGameAutoSave(rom.romHash)
  );
  const [status, setStatus] = useState<CompletionStatus>(metadata?.status || 'backlog');
  const [favorite, setFavorite] = useState(Boolean(metadata?.favorite));
  const [rating, setRating] = useState<number | null>(metadata?.rating ?? null);
  const [review, setReview] = useState(metadata?.review || '');
  const [notes, setNotes] = useState(metadata?.notes || '');
  const [sharedPublicly, setSharedPublicly] = useState(Boolean(metadata?.sharedPublicly));
  const [artworkUrl, setArtworkUrl] = useState(metadata?.customArtworkUrl || '');
  const [bossesDefeated, setBossesDefeated] = useState(metadata?.bossesDefeated ?? 0);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [alsoDeleteSaves, setAlsoDeleteSaves] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [communityCheats, setCommunityCheats] = useState<CommunityCheatCode[]>([]);
  const [importedCheatIds, setImportedCheatIds] = useState<Record<string, boolean>>({});
  const artInputRef = useRef<HTMLInputElement | null>(null);

  // Sync form fields only when the cartridge changes or remote timestamp updates
  useEffect(() => {
    setCustomTitle(metadata?.customTitle || rom.title);
    setSelectedSystemId(rom.systemId);
    setAutoSaveMode(getPerGameAutoSave(rom.romHash));
    setStatus(metadata?.status || 'backlog');
    setFavorite(Boolean(metadata?.favorite));
    setRating(metadata?.rating ?? null);
    setReview(metadata?.review || '');
    setNotes(metadata?.notes || '');
    setSharedPublicly(Boolean(metadata?.sharedPublicly));
    setArtworkUrl(metadata?.customArtworkUrl || '');
    setBossesDefeated(metadata?.bossesDefeated ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rom.romHash, metadata?.updatedAt]);

  useEffect(() => {
    let active = true;
    void fetchCommunityCheatsForRom(rom.romHash).then((list) => {
      if (active) setCommunityCheats(list);
    });
    return () => {
      active = false;
    };
  }, [rom.romHash]);

  const playSeconds = Math.max(rom.playTimeSeconds, metadata?.playTimeSeconds ?? 0);

  const handleArtworkSelect = async (file: File) => {
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setErrorMsg('Choose a PNG, JPEG, or WebP cover image.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('Photo must be under 15 MB.');
      return;
    }
    setErrorMsg(null);
    try {
      const bitmapUrl = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image load failed'));
        img.src = bitmapUrl;
      });
      const maxW = 600;
      const maxH = 800;
      const scale = Math.min(1, maxW / (img.width || maxW), maxH / (img.height || maxH));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      let compressed = '';
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        compressed = canvas.toDataURL('image/webp', 0.82);
        if (!compressed.startsWith('data:image/webp') || compressed.length > 260_000) {
          compressed = canvas.toDataURL('image/jpeg', 0.78);
        }
      }
      URL.revokeObjectURL(bitmapUrl);
      const clean = sanitizeCoverUrl(compressed);
      if (clean) {
        setArtworkUrl(clean);
        setNotice('Photo attached. Click "Save Game Details" to save.');
      } else {
        setErrorMsg('Could not process that image.');
      }
    } catch {
      setErrorMsg('Could not read that photo.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    setErrorMsg(null);
    const prevSnapshot = {
      customTitle: metadata?.customTitle || rom.title,
      artworkUrl: metadata?.customArtworkUrl || '',
      status: metadata?.status || ('backlog' as CompletionStatus),
      favorite: Boolean(metadata?.favorite),
      rating: metadata?.rating ?? null,
      review: metadata?.review || '',
      notes: metadata?.notes || '',
      sharedPublicly: Boolean(metadata?.sharedPublicly),
      bossesDefeated: metadata?.bossesDefeated ?? 0,
    };

    const safeArtwork = artworkUrl.trim() ? sanitizeCoverUrl(artworkUrl) : '';
    if (artworkUrl.trim() && !safeArtwork) {
      setErrorMsg('Cover URL must be a valid https:// image link or uploaded PNG/JPG/WebP.');
      setSaving(false);
      return;
    }

    try {
      if (selectedSystemId !== rom.systemId) {
        await updateRomSystemId(rom.id, selectedSystemId);
      }
      const result = await onSaveMetadata({
        romHash: rom.romHash,
        systemId: selectedSystemId,
        title: rom.title,
        customTitle: customTitle.trim() || rom.title,
        customArtworkUrl: safeArtwork || undefined,
        status,
        favorite,
        rating,
        review,
        notes,
        sharedPublicly,
        bossesDefeated,
        playTimeSeconds: playSeconds,
        lastPlayedAt: rom.lastPlayedAt,
      });

      if (result && !result.ok) {
        // Explicit rollback on persistence rejection
        setCustomTitle(prevSnapshot.customTitle);
        setArtworkUrl(prevSnapshot.artworkUrl);
        setStatus(prevSnapshot.status);
        setFavorite(prevSnapshot.favorite);
        setRating(prevSnapshot.rating);
        setReview(prevSnapshot.review);
        setNotes(prevSnapshot.notes);
        setSharedPublicly(prevSnapshot.sharedPublicly);
        setBossesDefeated(prevSnapshot.bossesDefeated);
        setErrorMsg(result.error || 'Could not persist metadata changes.');
      } else {
        setNotice('Game details & cover synced to your Cloud Vault.');
        window.setTimeout(() => setNotice(null), 3200);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleImportCommunityCheat = async (code: CommunityCheatCode) => {
    await saveCheatRecord({
      id: generateUuid(),
      romHash: rom.romHash,
      systemId: rom.systemId,
      name: code.name,
      codeFormat: (code.codeFormat as CheatFormat) || 'Action Replay',
      codeValue: code.codeValue,
      enabled: true,
      createdAt: new Date().toISOString(),
      syncStatus: 'local',
    });
    setImportedCheatIds((prev) => ({ ...prev, [code.id]: true }));
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-8">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Library</span>
        </button>

        <div className="flex items-center gap-2.5">
          {onDeleteRom && (
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-lg border border-red-500/35 text-red-500 hover:bg-red-500/10 text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Game</span>
            </button>
          )}
          <TactileButton
            type="button"
            onClick={() => onLaunchRom(rom)}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-sm font-semibold cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>{playSeconds > 0 ? 'Continue Playing' : 'Launch Game'}</span>
          </TactileButton>
        </div>
      </div>

      {confirmDeleteOpen && onDeleteRom && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Delete game confirmation"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#14161C] p-6 space-y-4 shadow-2xl">
            <h2 className="font-display text-lg font-bold text-white">Delete {customTitle}?</h2>
            <p className="text-xs text-neutral-400">
              This removes the game from this device and your Cloud Vault to free storage space.
            </p>
            <label className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={alsoDeleteSaves}
                onChange={(e) => setAlsoDeleteSaves(e.target.checked)}
                className="accent-[#F97316]"
              />
              <span>Also delete all save slots for this game</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteOpen(false)}
                className="px-4 py-2 rounded-lg border border-white/10 text-xs font-medium text-neutral-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  await onDeleteRom(rom, alsoDeleteSaves);
                  setDeleting(false);
                }}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Deleting...' : 'Delete Game'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Cartridge Hero */}
      <RevealBlock className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-4 space-y-3">
          <div className="aspect-[4/3] rounded-xl overflow-hidden border border-neutral-200 dark:border-white/10 bg-[#141619] flex flex-col items-center justify-center text-center p-4">
            {artworkUrl ? (
              <img
                src={artworkUrl}
                alt={`${customTitle} custom cover art`}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="space-y-2">
                <div className="text-xs text-[#FB923C]">{sys.shortName}</div>
                <div className="font-display text-lg font-bold text-white">{customTitle}</div>
                <div className="text-[11px] text-neutral-500">
                  {rom.regionHint} · {formatByteSize(rom.fileSizeBytes)}
                </div>
              </div>
            )}
          </div>

          <input
            ref={artInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleArtworkSelect(f);
              e.target.value = '';
            }}
          />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => artInputRef.current?.click()}
              className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#F97316] text-xs font-medium cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>{artworkUrl ? 'Replace Photo' : 'Upload Photo'}</span>
            </button>
            {artworkUrl && (
              <button
                type="button"
                onClick={() => setArtworkUrl('')}
                className="px-3 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-red-500 hover:text-red-500 text-xs font-medium cursor-pointer"
              >
                Remove
              </button>
            )}
          </div>

          <input
            type="url"
            aria-label="Or paste https cover image URL"
            value={artworkUrl.startsWith('data:') ? '' : artworkUrl}
            onChange={(e) => setArtworkUrl(e.target.value)}
            placeholder="Or paste https:// cover image URL..."
            className="w-full px-3 py-2 rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-xs"
          />
        </div>

        <div className="lg:col-span-8 space-y-5">
          <div>
            <div className="text-xs text-neutral-500">
              {sys.name} · {rom.filename} · SHA {rom.romHash.slice(0, 12)}
            </div>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">{customTitle}</h1>
          </div>

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-neutral-200 dark:border-white/10 text-xs">
            <div>
              <dt className="text-neutral-500">Playtime</dt>
              <dd className="mt-1 text-base font-semibold tabular-nums inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#22C55E]" />
                {formatDurationCompact(playSeconds)}
              </dd>
            </div>
            <div>
              <dt className="text-neutral-500">Status</dt>
              <dd className="mt-1 text-base font-semibold capitalize">{status}</dd>
            </div>
            <div>
              <dt className="text-neutral-500">Save Slots</dt>
              <dd className="mt-1 text-base font-semibold tabular-nums">{saves.length}</dd>
            </div>
            <div>
              <dt className="text-neutral-500">Last Played</dt>
              <dd className="mt-1 text-sm font-medium">
                {new Date(rom.lastPlayedAt).toLocaleDateString()}
              </dd>
            </div>
          </dl>

          {/* Collections assignment */}
          {collections.length > 0 && (
            <div className="pt-4 border-t border-neutral-200 dark:border-white/10 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-500">
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Collections</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {collections.map((col) => {
                  const included = col.romHashes.includes(rom.romHash);
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => onToggleCollection(col.id, rom.romHash)}
                      className={`px-3 py-1.5 min-h-[36px] rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                        included
                          ? 'border-[#F97316] bg-[#F97316]/10 text-[#F97316] dark:text-[#FB923C]'
                          : 'border-neutral-300 dark:border-white/10 text-neutral-600 dark:text-neutral-400'
                      }`}
                    >
                      {included && <Check className="w-3 h-3" />}
                      <span>{col.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </RevealBlock>

      {/* Personal Journal, Rating, Review & Sharing Form */}
      <form
        onSubmit={handleSave}
        className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
      >
        <div className="lg:col-span-7 bento-tile p-6 space-y-5">
          <h2 className="font-display text-lg font-bold">Customize &amp; Notes</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="game-custom-title" className="block text-xs font-medium text-neutral-500 mb-1.5">
                Custom Display Title
              </label>
              <input
                id="game-custom-title"
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[42px] rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-sm"
              />
            </div>

            <div>
              <label htmlFor="game-status" className="block text-xs font-medium text-neutral-500 mb-1.5">
                Completion Status
              </label>
              <select
                id="game-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as CompletionStatus)}
                className="w-full px-3.5 py-2.5 min-h-[42px] rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-sm"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="game-system-override" className="block text-xs font-medium text-neutral-500 mb-1.5">
              Console Core Override (fix misdetected .zip / .iso / .bin ROMs)
            </label>
            <select
              id="game-system-override"
              value={selectedSystemId}
              onChange={(e) => setSelectedSystemId(e.target.value as SystemId)}
              className="w-full px-3.5 py-2.5 min-h-[42px] rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-sm"
            >
              {VENDOR_ORDER.map((vendor) => (
                <optgroup key={vendor} label={vendor}>
                  {SYSTEM_LIST.filter((s) => s.vendor === vendor).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.shortName})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="game-autosave-override" className="block text-xs font-medium text-neutral-500 mb-1.5">
              Auto-Save for This Game (Rolling 10–15 min slot)
            </label>
            <select
              id="game-autosave-override"
              value={autoSaveMode}
              onChange={(e) => {
                const next = e.target.value as PerGameAutoSaveMode;
                setAutoSaveMode(next);
                setPerGameAutoSave(rom.romHash, next);
              }}
              className="w-full px-3.5 py-2.5 min-h-[42px] rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-sm"
            >
              <option value="inherit">Follow Global Setting</option>
              <option value="on">Always On for This Game</option>
              <option value="off">Off for This Game</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <div>
              <div className="text-xs font-medium text-neutral-500 mb-1.5">Personal Rating</div>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Rate ${star} out of 5`}
                    onClick={() => setRating(rating === star ? null : star)}
                    className={`w-9 h-9 rounded-md border flex items-center justify-center cursor-pointer ${
                      (rating ?? 0) >= star
                        ? 'border-amber-500/60 bg-amber-500/10 text-amber-500'
                        : 'border-neutral-300 dark:border-white/10 text-neutral-500'
                    }`}
                  >
                    <Star className={`w-4 h-4 ${(rating ?? 0) >= star ? 'fill-current' : ''}`} />
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFavorite((f) => !f)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border text-xs font-medium cursor-pointer ${
                  favorite
                    ? 'border-[#F97316] bg-[#F97316]/10 text-[#F97316] dark:text-[#FB923C]'
                    : 'border-neutral-300 dark:border-white/10 text-neutral-600 dark:text-neutral-400'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${favorite ? 'fill-current' : ''}`} />
                <span>{favorite ? 'Favorited' : 'Favorite'}</span>
              </button>

              <button
                type="button"
                onClick={() => setBossesDefeated((b) => b + 1)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#22C55E] text-xs font-medium cursor-pointer"
              >
                <Sword className="w-3.5 h-3.5 text-[#22C55E]" />
                <span>Bosses Defeated: {bossesDefeated}</span>
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="game-review" className="block text-xs font-medium text-neutral-500 mb-1.5">
              Description or Review
            </label>
            <textarea
              id="game-review"
              rows={3}
              value={review}
              onChange={(e) => setReview(e.target.value)}
              placeholder="Write a short description or thoughts about this game..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-sm"
            />
          </div>

          <div>
            <label htmlFor="game-notes" className="block text-xs font-medium text-neutral-500 mb-1.5">
              Private Notes (boss weaknesses, passwords, puzzle hints)
            </label>
            <textarea
              id="game-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Strictly private notes synced only to your account..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-sm"
            />
          </div>

          <div className="pt-3 border-t border-neutral-200 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <label className="inline-flex items-start gap-2.5 text-xs text-neutral-600 dark:text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={sharedPublicly}
                onChange={(e) => setSharedPublicly(e.target.checked)}
                className="mt-0.5 accent-[#F97316]"
              />
              <span>
                <strong className="inline-flex items-center gap-1">
                  <Share2 className="w-3.5 h-3.5 text-[#22C55E]" />
                  Share Game Card on Profile
                </strong>
                <span className="block text-neutral-500 mt-0.5">
                  Shares only title, console, rating, review, and playtime. Your ROM files stay strictly private to your account.
                </span>
              </span>
            </label>

            <TactileButton
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 min-h-[44px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Game Details'}
            </TactileButton>
          </div>

          {errorMsg && (
            <p role="alert" className="text-xs font-medium text-red-500">
              {errorMsg}
            </p>
          )}
          {notice && (
            <p role="status" className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              {notice}
            </p>
          )}
        </div>

        {/* Right 5 Cols: Saves, Community Cheats & Milestones */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-6 space-y-4">
            <h2 className="font-display text-base font-bold">Bound Save Slots ({saves.length})</h2>
            {saves.length === 0 ? (
              <p className="text-xs text-neutral-500">
                No saves uploaded for this cartridge yet. Open the Console Deck during gameplay to store named save states.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {saves.map((s) => (
                  <li
                    key={s.id}
                    className="p-3 rounded-lg border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#141619] text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">
                        {s.slotLabel || `Slot 0${s.slotNumber}`} · {s.saveType.toUpperCase()}
                      </span>
                      <span className="text-neutral-500">{formatByteSize(s.byteSize)}</span>
                    </div>
                    <div className="mt-1 text-[11px] text-neutral-500">
                      {s.deviceLabel} · {new Date(s.updatedAt).toLocaleString()}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#22C55E]" />
                <h2 className="font-display text-base font-bold">Community Game Genie Codes</h2>
              </div>
              <span className="text-[11px] text-neutral-500">{communityCheats.length}</span>
            </div>
            {communityCheats.length === 0 ? (
              <p className="text-xs text-neutral-500">
                No community codes published for this cartridge hash yet. Discover a working address in RAM X-Ray Studio during gameplay to publish one here.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {communityCheats.map((code) => {
                  const added = Boolean(importedCheatIds[code.id]);
                  return (
                    <li
                      key={code.id}
                      className="p-3 rounded-lg border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#141619] text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{code.name}</span>
                        <button
                          type="button"
                          disabled={added}
                          onClick={() => void handleImportCommunityCheat(code)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F97316] hover:bg-[#EA580C] disabled:bg-emerald-600 text-[#08090B] text-[11px] font-semibold cursor-pointer"
                        >
                          {added ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                          <span>{added ? 'Added' : 'Add'}</span>
                        </button>
                      </div>
                      <div className="font-mono text-[11px] text-[#FB923C]">{code.codeValue}</div>
                      <div className="text-[11px] text-neutral-500">
                        {code.codeFormat} · by @{code.username}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-6 space-y-3">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-[#F97316] dark:text-[#FB923C]" />
              <h2 className="font-display text-base font-bold">Game Milestones</h2>
            </div>
            <ul className="space-y-2 text-xs text-neutral-600 dark:text-neutral-400">
              <li>• Mark status as Completed to unlock &ldquo;Roll Credits&rdquo; and earn the Pixel Crown.</li>
              <li>• Log a Boss Defeat above to unlock &ldquo;Boss Clear&rdquo;.</li>
              <li>• Add a star rating + review and share your game card to unlock &ldquo;Retro Critic&rdquo; &amp; &ldquo;Shelf Showcase&rdquo;.</li>
            </ul>
          </div>
        </div>
      </form>
    </div>
  );
};
