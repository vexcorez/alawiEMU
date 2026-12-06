import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Sparkles, X } from 'lucide-react';
import { ACHIEVEMENT_DEFINITIONS } from '../lib/achievementsCatalog';
import { VARIANT_PALETTE } from '../lib/companionCatalog';
import type { PublicProfileSummary } from '../lib/platformTypes';
import { formatDurationCompact } from '../lib/statsLogic';
import { TactileButton } from './MotionPrimitives';

interface PlayerCardModalProps {
  open: boolean;
  profile: PublicProfileSummary;
  onClose: () => void;
  onExported?: () => void;
}

export const PlayerCardModal: React.FC<PlayerCardModalProps> = ({
  open,
  profile,
  onClose,
  onExported,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 1200;
    const H = 630;
    canvas.width = W;
    canvas.height = H;

    // 1. Matte Obsidian Retro Hardware Canvas
    ctx.fillStyle = '#111214';
    ctx.fillRect(0, 0, W, H);

    // Subtle CRT scanline texture
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    for (let y = 0; y < H; y += 6) {
      ctx.fillRect(0, y, W, 2);
    }

    // Outer pixel-framed bezel
    ctx.strokeStyle = '#2B2F36';
    ctx.lineWidth = 6;
    ctx.strokeRect(24, 24, W - 48, H - 48);

    // Top Vermilion Hardware Accent Bar
    ctx.fillStyle = '#F97316';
    ctx.fillRect(24, 24, W - 48, 14);

    // Top Brand Stamp
    ctx.fillStyle = '#F4F4F5';
    ctx.font = 'bold 28px monospace';
    ctx.fillText('alawiEMU // TRAINER ARCHIVE CARD', 58, 86);

    ctx.fillStyle = '#22C55E';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(`@${profile.username.toUpperCase()}`, W - 360, 84);

    // Left Pixel Avatar Frame (Draw Rex pixel silhouette directly onto Canvas)
    const pal = VARIANT_PALETTE[profile.companion.variant] || VARIANT_PALETTE.sage;
    ctx.fillStyle = '#191B1F';
    ctx.fillRect(58, 122, 236, 236);
    ctx.strokeStyle = '#383E49';
    ctx.lineWidth = 3;
    ctx.strokeRect(58, 122, 236, 236);

    const px = 8;
    const ox = 80;
    const oy = 144;
    const drawPx = (x: number, y: number, w: number, h: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(ox + x * px, oy + y * px, w * px, h * px);
    };
    drawPx(9, 4, 7, 1, '#0B0C0E');
    drawPx(8, 5, 9, 1, '#0B0C0E');
    drawPx(7, 6, 11, 5, '#0B0C0E');
    drawPx(6, 11, 10, 7, '#0B0C0E');
    drawPx(3, 16, 4, 3, '#0B0C0E');
    drawPx(7, 18, 9, 3, '#0B0C0E');
    drawPx(9, 5, 7, 1, pal.bodyLight);
    drawPx(8, 6, 9, 4, pal.body);
    drawPx(7, 11, 6, 7, pal.body);
    drawPx(12, 11, 3, 7, pal.belly);
    drawPx(10, 6, 2, 2, '#0B0C0E');
    drawPx(10, 6, 1, 1, '#FFFFFF');
    drawPx(15, 11, 5, 7, '#0B0C0E');
    drawPx(16, 10, 3, 2, pal.cart);
    drawPx(16, 12, 3, 5, '#4B505A');
    drawPx(16, 12, 3, 2, '#8FA38A');

    // Companion Name Tag under sprite
    ctx.fillStyle = '#9CA3AF';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(`ARCHIVIST: ${(profile.companion.name || 'Rex').toUpperCase()}`, 58, 392);

    // Player Display Name & Bio
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 52px system-ui, -apple-system, sans-serif';
    ctx.fillText(profile.displayName.slice(0, 22), 334, 178);

    ctx.fillStyle = '#A1A1AA';
    ctx.font = '22px system-ui, -apple-system, sans-serif';
    const bioLine = (profile.bio || 'Preserving classic cartridges and cloud saves across hardware generations.').slice(0, 66);
    ctx.fillText(bioLine, 334, 218);

    // 4 Core Stat Blocks
    const totalHours = formatDurationCompact(profile.stats?.totalPlaySeconds ?? 0);
    const achCount = profile.stats?.achievementsUnlocked ?? profile.recentAchievements.length;
    const soulRecord = `${profile.soulLinkWins ?? 0}W - ${profile.soulLinkLosses ?? 0}L`;
    const statItems = [
      { label: 'PLAYTIME', value: totalHours, accent: '#22C55E' },
      { label: 'CARTRIDGES', value: String(profile.stats?.gamesImported ?? 0), accent: '#F4F4F5' },
      { label: 'ACHIEVEMENTS', value: `${achCount}/${ACHIEVEMENT_DEFINITIONS.length}`, accent: '#E2B64F' },
      { label: 'SOUL LINK', value: soulRecord, accent: '#FB923C' },
    ];

    statItems.forEach((item, i) => {
      const bx = 334 + i * 204;
      const by = 252;
      ctx.fillStyle = '#191B1F';
      ctx.fillRect(bx, by, 188, 96);
      ctx.strokeStyle = '#2B2F36';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, 188, 96);

      ctx.fillStyle = '#71717A';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(item.label, bx + 16, by + 30);

      ctx.fillStyle = item.accent;
      ctx.font = 'bold 30px monospace';
      ctx.fillText(item.value, bx + 16, by + 72);
    });

    // Bottom Section: Top 3 Cartridges + Rarest Badges
    ctx.fillStyle = '#71717A';
    ctx.font = 'bold 15px monospace';
    ctx.fillText('TOP CARTRIDGES', 58, 444);
    ctx.fillText('RAREST TROPHIES', 640, 444);

    const topGames = profile.sharedGames.slice(0, 3);
    if (topGames.length === 0) {
      ctx.fillStyle = '#52525B';
      ctx.font = '18px monospace';
      ctx.fillText('Share cartridges on your profile to feature them here', 58, 486);
    } else {
      topGames.forEach((g, idx) => {
        const y = 478 + idx * 38;
        ctx.fillStyle = '#F97316';
        ctx.font = 'bold 16px monospace';
        ctx.fillText(`[${g.systemId.toUpperCase()}]`, 58, y);
        ctx.fillStyle = '#F4F4F5';
        ctx.font = 'bold 19px system-ui, sans-serif';
        ctx.fillText((g.customTitle || g.title).slice(0, 32), 134, y);
      });
    }

    const unlockedDefs = profile.recentAchievements
      .map((a) => ACHIEVEMENT_DEFINITIONS.find((d) => d.id === a.achievementId))
      .filter((d): d is NonNullable<typeof d> => Boolean(d))
      .slice(0, 3);

    if (unlockedDefs.length === 0) {
      ctx.fillStyle = '#52525B';
      ctx.font = '18px monospace';
      ctx.fillText('Boot a cartridge to mint your first trophy', 640, 486);
    } else {
      unlockedDefs.forEach((def, idx) => {
        const y = 478 + idx * 38;
        ctx.fillStyle = '#E2B64F';
        ctx.font = 'bold 16px monospace';
        ctx.fillText(`[${def.rarity.toUpperCase()}]`, 640, y);
        ctx.fillStyle = '#F4F4F5';
        ctx.font = 'bold 19px system-ui, sans-serif';
        ctx.fillText(def.title.slice(0, 28), 790, y);
      });
    }

    // Footer bar
    ctx.fillStyle = '#52525B';
    ctx.font = '14px monospace';
    ctx.fillText(`alawiemu.vercel.app/u/${profile.username}`, 58, H - 42);
  }, [open, profile]);

  if (!open) return null;

  const handleDownloadPng = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `alawiemu-${profile.username}-card.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
    onExported?.();
  };

  const handleCopyPng = async () => {
    if (!canvasRef.current) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvasRef.current?.toBlob((b) => resolve(b), 'image/png')
      );
      if (blob && navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopied(true);
        onExported?.();
        window.setTimeout(() => setCopied(false), 2200);
        return;
      }
    } catch {
      // Fallback to copying profile link
    }
    navigator.clipboard?.writeText(`${window.location.origin}/u/${profile.username}`).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Trainer & Player Card"
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-3xl rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-neutral-200 dark:border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#F97316]" />
            <h2 className="font-display text-base font-bold">Shareable Trainer / Player Card (1200×630)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close card preview"
            className="p-2 rounded-lg text-neutral-500 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="rounded-xl overflow-hidden border border-neutral-300 dark:border-white/10 bg-[#101217]">
            <canvas ref={canvasRef} className="w-full h-auto block" />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => void handleCopyPng()}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#22C55E] text-xs font-semibold cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Copied Image!' : 'Copy Card to Clipboard'}</span>
            </button>
            <TactileButton
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download PNG Card</span>
            </TactileButton>
          </div>
        </div>
      </div>
    </div>
  );
};
