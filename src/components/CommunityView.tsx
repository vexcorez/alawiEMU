import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Compass,
  Copy,
  Gamepad2,
  Heart,
  Link2,
  MessageSquare,
  Play,
  Radio,
  Search,
  Send,
  Star,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  fetchCommunityFeed,
  fetchExploreData,
  postActivityComment,
  toggleFollowPlayer,
  toggleLikeActivity,
  type ExplorePayload,
} from '../lib/platformApi';
import type {
  PlatformUser,
  SocialActivityItem,
  UserAchievementRecord,
} from '../lib/platformTypes';
import type { RomEntry } from '../lib/localDb';
import { formatDurationCompact } from '../lib/statsLogic';
import {
  addSupabaseActivityComment,
  fetchSupabaseActivityFeed,
  getCurrentSupabaseUser,
  toggleSupabaseActivityLike,
} from '../lib/supabase';
import { CONSOLE_SYSTEMS, type SystemId } from '../lib/systems';
import { DinoSprite } from './DinoSprite';
import { RevealBlock, TactileButton } from './MotionPrimitives';

export interface JumpInCheckpointPayload {
  romHash: string;
  systemId: SystemId;
  title: string;
  savePayloadBase64: string;
  checkpointLabel: string;
}

interface CommunityViewProps {
  initialTab: 'feed' | 'explore' | 'playing';
  currentUser: PlatformUser | null;
  localRoms?: RomEntry[];
  onNavigate: (path: string) => void;
  onAchievementsUnlocked: (records?: UserAchievementRecord[]) => void;
  onJumpInCheckpoint?: (payload: JumpInCheckpointPayload) => void;
}

export const CommunityView: React.FC<CommunityViewProps> = ({
  initialTab,
  currentUser,
  localRoms = [],
  onNavigate,
  onAchievementsUnlocked,
  onJumpInCheckpoint,
}) => {
  const [tab, setTab] = useState<'feed' | 'explore' | 'playing'>(initialTab);
  const [feedScope, setFeedScope] = useState<'global' | 'following'>('global');
  const [authorFilter, setAuthorFilter] = useState<'all' | 'others' | 'mine'>('all');
  const [feed, setFeed] = useState<SocialActivityItem[]>([]);
  const [explore, setExplore] = useState<ExplorePayload | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [openCommentsId, setOpenCommentsId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);

  const ownedRomHashes = useMemo(
    () => new Set(localRoms.map((r) => r.romHash.toLowerCase())),
    [localRoms]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [feedItems, cloudPosts, exploreData] = await Promise.all([
        fetchCommunityFeed(currentUser ? feedScope : 'global'),
        fetchSupabaseActivityFeed(40).catch(() => []),
        fetchExploreData(searchQuery),
      ]);

      const mergedMap = new Map<string, SocialActivityItem>();
      for (const item of feedItems) {
        mergedMap.set(item.id, item);
      }
      for (const item of cloudPosts) {
        if (!mergedMap.has(item.id)) {
          mergedMap.set(item.id, item);
        }
      }
      const merged = Array.from(mergedMap.values())
        .filter((item) => item.activityType !== 'started_playing' && item.activityType !== 'imported_game')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setFeed(merged);
      setExplore(exploreData);
    } finally {
      setLoading(false);
    }
  }, [currentUser, feedScope, searchQuery]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleLike = async (item: SocialActivityItem) => {
    if (!currentUser) {
      onNavigate('/signup');
      return;
    }
    setActionError(null);
    const prevFeed = feed;
    const alreadyLiked = item.likes.includes(currentUser.id);
    setFeed((cur) =>
      cur.map((entry) =>
        entry.id === item.id
          ? {
              ...entry,
              likes: alreadyLiked
                ? entry.likes.filter((id) => id !== currentUser.id)
                : [...entry.likes, currentUser.id],
            }
          : entry
      )
    );

    try {
      if (item.source === 'cloud') {
        const sbUser = await getCurrentSupabaseUser();
        if (!sbUser) throw new Error('Sign in with your cloud account to like community posts.');
        const res = await toggleSupabaseActivityLike(sbUser, item.id, alreadyLiked);
        if (!res.ok) throw new Error(res.error || 'Could not update like.');
      } else {
        const res = await toggleLikeActivity(item.id);
        if (res.newlyUnlocked?.length) onAchievementsUnlocked(res.newlyUnlocked);
      }
    } catch (err) {
      setFeed(prevFeed);
      setActionError(err instanceof Error ? err.message : 'Could not update like.');
    }
  };

  const handleCommentSubmit = async (e: React.FormEvent, item: SocialActivityItem) => {
    e.preventDefault();
    if (!currentUser) {
      onNavigate('/signup');
      return;
    }
    const text = (commentDrafts[item.id] || '').trim();
    if (!text) return;

    setActionError(null);
    const prevFeed = feed;
    const optimisticComment = {
      id: `opt-${Date.now()}`,
      userId: currentUser.id,
      username: currentUser.username,
      displayName: currentUser.displayName,
      body: text,
      createdAt: new Date().toISOString(),
    };
    setCommentDrafts((prev) => ({ ...prev, [item.id]: '' }));
    setFeed((cur) =>
      cur.map((entry) =>
        entry.id === item.id
          ? { ...entry, comments: [...entry.comments, optimisticComment] }
          : entry
      )
    );

    try {
      if (item.source === 'cloud') {
        const sbUser = await getCurrentSupabaseUser();
        if (!sbUser) throw new Error('Sign in with your cloud account to comment.');
        const res = await addSupabaseActivityComment(
          sbUser,
          item.id,
          currentUser.username,
          currentUser.displayName,
          text
        );
        if (!res.ok) throw new Error(res.error || 'Could not post comment.');
      } else {
        const res = await postActivityComment(item.id, text);
        if (res.newlyUnlocked?.length) onAchievementsUnlocked(res.newlyUnlocked);
      }
      await loadData();
    } catch (err) {
      setFeed(prevFeed);
      setCommentDrafts((prev) => ({ ...prev, [item.id]: text }));
      setActionError(err instanceof Error ? err.message : 'Could not post comment.');
    }
  };

  const handleFollow = async (username: string) => {
    if (!currentUser) {
      onNavigate('/signup');
      return;
    }
    const res = await toggleFollowPlayer(username);
    if (res.newlyUnlocked?.length) onAchievementsUnlocked(res.newlyUnlocked);
    await loadData();
  };

  const switchTab = (next: 'feed' | 'explore' | 'playing') => {
    setTab(next);
    window.history.replaceState(
      {},
      '',
      next === 'explore' ? '/explore' : next === 'playing' ? '/community?tab=playing' : '/community'
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-8">
      <RevealBlock className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-neutral-200 dark:border-white/10">
        <div className="space-y-1.5">
          <h1 className="font-display text-3xl font-bold tracking-tight">
            {tab === 'explore'
              ? 'Explore Players'
              : tab === 'playing'
              ? 'Now Playing'
              : 'Community Feed'}
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Completed games, shared cards, rare trophies, checkpoints, and cheat codes from real players.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <TactileButton
            type="button"
            onClick={() => onNavigate('/party')}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold cursor-pointer"
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Host / Join Party Room</span>
          </TactileButton>

          <div
            role="tablist"
            aria-label="Community sections"
            className="inline-flex rounded-lg p-1 bg-neutral-200/70 dark:bg-[#14161C] border border-neutral-300 dark:border-white/10"
          >
            {(
              [
                { id: 'feed', label: 'Activity Feed' },
                { id: 'explore', label: 'Explore' },
                { id: 'playing', label: 'Currently Playing' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => switchTab(t.id)}
                className={`px-3.5 py-2 min-h-[38px] rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                  tab === t.id
                    ? 'bg-[#141518] dark:bg-[#2B2F36] text-white'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </RevealBlock>

      {actionError && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-600 dark:text-red-300 flex items-center justify-between"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: ACTIVITY FEED */}
      {tab === 'feed' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <section className="lg:col-span-8 space-y-5">
            {currentUser && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFeedScope('global')}
                    className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-medium cursor-pointer ${
                      feedScope === 'global'
                        ? 'bg-[#141518] dark:bg-[#2B2F36] text-white'
                        : 'text-neutral-500 hover:text-[#141518] dark:hover:text-white'
                    }`}
                  >
                    All Players
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeedScope('following')}
                    className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-medium cursor-pointer ${
                      feedScope === 'following'
                        ? 'bg-[#141518] dark:bg-[#2B2F36] text-white'
                        : 'text-neutral-500 hover:text-[#141518] dark:hover:text-white'
                    }`}
                  >
                    Following
                  </button>
                </div>

                <div className="flex items-center gap-1 rounded-lg bg-neutral-100 dark:bg-[#14161C] border border-neutral-200 dark:border-white/10 p-0.5 text-[11px]">
                  {(
                    [
                      { id: 'all', label: 'Everyone' },
                      { id: 'others', label: 'Other Players' },
                      { id: 'mine', label: 'Only You' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAuthorFilter(f.id)}
                      className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                        authorFilter === f.id
                          ? 'bg-[#F97316] text-[#08090B]'
                          : 'text-neutral-500 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {loading ? (
              <div className="space-y-3" aria-busy="true">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-28 rounded-xl bg-neutral-200 dark:bg-[#14161C] border border-neutral-300 dark:border-white/10 animate-pulse"
                  />
                ))}
              </div>
            ) : feed.filter((item) => {
                if (!currentUser || authorFilter === 'all') return true;
                if (authorFilter === 'mine') return item.userId === currentUser.id;
                return item.userId !== currentUser.id;
              }).length === 0 ? (
              <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-8 space-y-3">
                <h2 className="font-display text-xl font-bold">Nothing here yet</h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-lg">
                  Complete a game, share a card, or publish a checkpoint to see posts here.
                </p>
                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <TactileButton
                    type="button"
                    onClick={() => switchTab('explore')}
                    className="px-4 py-2.5 min-h-[42px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold cursor-pointer"
                  >
                    Browse Players
                  </TactileButton>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {feed
                  .filter((item) => {
                    if (!currentUser || authorFilter === 'all') return true;
                    if (authorFilter === 'mine') return item.userId === currentUser.id;
                    return item.userId !== currentUser.id;
                  })
                  .map((item) => {
                    const isOwnPost = Boolean(currentUser && item.userId === currentUser.id);
                    const typeBadge =
                      item.activityType === 'completed_game'
                        ? 'Completed'
                        : item.activityType === 'shared_game'
                          ? 'Shared Game'
                          : item.activityType === 'checkpoint'
                            ? 'Checkpoint'
                            : item.activityType === 'cheat_code'
                              ? 'Cheat Code'
                              : item.activityType === 'soul_link_recap'
                                ? 'Soul Link'
                                : 'Trophy';
                  const liked = currentUser ? item.likes.includes(currentUser.id) : false;
                  const commentsOpen = openCommentsId === item.id;
                  const payload = item.payload || {};
                  const checkpointB64 =
                    typeof payload.savePayloadBase64 === 'string'
                      ? payload.savePayloadBase64
                      : undefined;
                  const cheatCodeValue =
                    typeof payload.codeValue === 'string' ? payload.codeValue : undefined;
                  const hasMatchingRom = Boolean(
                    item.romHash && ownedRomHashes.has(item.romHash.toLowerCase())
                  );
                  const canJumpIn =
                    item.activityType === 'checkpoint' &&
                    Boolean(checkpointB64) &&
                    Boolean(item.romHash) &&
                    Boolean(item.systemId);

                  return (
                    <article
                      key={item.id}
                      className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-5 space-y-3.5"
                    >
                      <div className="flex items-start gap-3.5">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/u/${encodeURIComponent(item.username)}`)}
                          className="shrink-0 rounded-lg border border-neutral-200 dark:border-white/10 overflow-hidden cursor-pointer"
                        >
                          <DinoSprite config={item.companion} mood="idle" size={46} showBackground />
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <button
                              type="button"
                              onClick={() => onNavigate(`/u/${encodeURIComponent(item.username)}`)}
                              className="font-semibold text-[#141518] dark:text-[#F4F4F5] hover:text-[#F97316] cursor-pointer"
                            >
                              {item.displayName}
                            </button>
                            <span className="text-neutral-500">@{item.username}</span>
                            {isOwnPost ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#F97316]/15 text-[10px] font-bold text-[#F97316]">
                                You
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-[#22C55E]/15 text-[10px] font-semibold text-[#22C55E]">
                                {typeBadge}
                              </span>
                            )}
                            <span className="text-neutral-500" aria-hidden="true">·</span>
                            <span className="text-neutral-500">
                              {new Date(item.createdAt).toLocaleDateString()}
                            </span>
                          </div>

                          <h3 className="mt-1 font-display text-base font-bold">{item.title}</h3>
                          {item.subtitle && (
                            <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">
                              {item.subtitle}
                            </p>
                          )}
                          {item.systemId && (
                            <div className="mt-1 text-xs text-[#22C55E]">
                              {CONSOLE_SYSTEMS[item.systemId]?.name}
                            </div>
                          )}

                          {/* Jump-In Save Checkpoint Card */}
                          {canJumpIn && checkpointB64 && (
                            <div className="mt-3 rounded-lg border border-[#F97316]/35 bg-neutral-50 dark:bg-[#101217] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="space-y-0.5">
                                <div className="text-[11px] text-[#F97316] dark:text-[#FB923C] uppercase tracking-wider">
                                  Jump-In Save Checkpoint
                                </div>
                                <div className="text-xs text-neutral-600 dark:text-neutral-300">
                                  {hasMatchingRom
                                    ? 'Verified cartridge hash in your vault. Boot straight into this exact save moment.'
                                    : 'Save state metadata only (zero ROM sharing). Import the matching cartridge to jump in.'}
                                </div>
                              </div>
                              {hasMatchingRom && onJumpInCheckpoint ? (
                                <TactileButton
                                  type="button"
                                  onClick={() =>
                                    onJumpInCheckpoint({
                                      romHash: item.romHash!,
                                      systemId: item.systemId!,
                                      title: item.title,
                                      savePayloadBase64: checkpointB64,
                                      checkpointLabel: item.subtitle || item.title,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold shrink-0 cursor-pointer"
                                >
                                  <Play className="w-3.5 h-3.5" />
                                  <span>Boot Checkpoint</span>
                                </TactileButton>
                              ) : (
                                <span className="text-[11px] text-neutral-500 shrink-0">
                                  Hash: {item.romHash?.slice(0, 8)}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Shared Game Genie / RAM X-Ray Code Card */}
                          {item.activityType === 'cheat_code' && cheatCodeValue && (
                            <div className="mt-3 rounded-lg border border-[#22C55E]/35 bg-neutral-50 dark:bg-[#101217] p-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="text-[11px] text-[#22C55E] inline-flex items-center gap-1">
                                  <Code2 className="w-3.5 h-3.5" />
                                  <span>Published RAM / Game Genie Code</span>
                                </div>
                                <div className="mt-1 text-xs font-bold text-[#141518] dark:text-white break-all">
                                  {cheatCodeValue}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(cheatCodeValue).catch(() => {});
                                  setCopiedCodeId(item.id);
                                  window.setTimeout(() => setCopiedCodeId(null), 1600);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-md border border-neutral-300 dark:border-white/10 text-xs shrink-0 cursor-pointer"
                              >
                                {copiedCodeId === item.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}

                          {/* Soul Link Run Recap Card */}
                          {item.activityType === 'soul_link_recap' && (
                            <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#F97316] dark:text-[#FB923C]">
                              <Link2 className="w-3.5 h-3.5" />
                              <span>Pokémon Soul Link Chronicle</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-neutral-200 dark:border-white/10 flex items-center gap-4 text-xs">
                        <button
                          type="button"
                          onClick={() => handleLike(item)}
                          className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-md cursor-pointer ${
                            liked
                              ? 'text-[#F97316] dark:text-[#FB923C] font-semibold'
                              : 'text-neutral-500 hover:text-[#141518] dark:hover:text-white'
                          }`}
                        >
                          <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                          <span className="tabular-nums">{item.likes.length}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setOpenCommentsId(commentsOpen ? null : item.id)}
                          className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-md text-neutral-500 hover:text-[#141518] dark:hover:text-white cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span className="tabular-nums">{item.comments.length}</span>
                        </button>
                      </div>

                      {commentsOpen && (
                        <div className="pt-3 border-t border-neutral-200 dark:border-white/10 space-y-3">
                          {item.comments.map((c) => (
                            <div key={c.id} className="text-xs space-y-0.5">
                              <span className="font-semibold">{c.displayName}</span>{' '}
                              <span className="text-neutral-500">@{c.username}</span>
                              <p className="text-neutral-600 dark:text-neutral-300">{c.body}</p>
                            </div>
                          ))}
                          <form
                            onSubmit={(e) => handleCommentSubmit(e, item)}
                            className="flex items-center gap-2"
                          >
                            <input
                              type="text"
                              value={commentDrafts[item.id] || ''}
                              onChange={(e) =>
                                setCommentDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                              }
                              placeholder="Write a quick comment..."
                              className="flex-1 px-3 py-2 min-h-[38px] rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-xs"
                            />
                            <button
                              type="submit"
                              aria-label="Send comment"
                              className="px-3 py-2 min-h-[38px] rounded-lg bg-[#F97316] text-[#08090B] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Sidebar: Live Currently Playing + Quick Explore */}
          <aside className="lg:col-span-4 space-y-6">
            <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold flex items-center gap-2">
                  <Gamepad2 className="w-4 h-4 text-[#F97316] dark:text-[#FB923C]" />
                  <span>Playing Right Now</span>
                </h2>
                <button
                  type="button"
                  onClick={() => switchTab('playing')}
                  className="text-xs text-[#F97316] dark:text-[#FB923C] hover:underline cursor-pointer"
                >
                  All
                </button>
              </div>

              {!explore || explore.currentlyPlaying.length === 0 ? (
                <p className="text-xs text-neutral-500 leading-relaxed">
                  No public live sessions active right now. Launch any game while signed in with live status enabled to appear here.
                </p>
              ) : (
                <ul className="space-y-3">
                  {explore.currentlyPlaying.slice(0, 5).map((entry) => (
                    <li key={entry.username} className="flex items-center gap-3">
                      <DinoSprite config={entry.companion} mood="playing" size={38} showBackground />
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/u/${encodeURIComponent(entry.username)}`)}
                          className="text-xs font-semibold hover:underline truncate block cursor-pointer"
                        >
                          {entry.displayName}
                        </button>
                        <div className="text-xs text-neutral-500 truncate">
                          {entry.game.title} · {CONSOLE_SYSTEMS[entry.game.systemId]?.shortName}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-5 space-y-3">
              <h2 className="font-display text-base font-bold flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#22C55E]" />
                <span>Achievement Hunters</span>
              </h2>
              {!explore || explore.achievementHunters.length === 0 ? (
                <p className="text-xs text-neutral-500">
                  Be the first player on the leaderboard by creating an account and unlocking achievements.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {explore.achievementHunters.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/u/${encodeURIComponent(p.username)}`)}
                        className="font-medium hover:text-[#F97316] truncate cursor-pointer"
                      >
                        {p.displayName} <span className="text-neutral-500">@{p.username}</span>
                      </button>
                      <span className="tabular-nums text-neutral-500 shrink-0">
                        {p.stats?.achievementsUnlocked ?? 0} unlocked
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* TAB 2: EXPLORE */}
      {tab === 'explore' && (
        <div className="space-y-10">
          <div className="relative max-w-md">
            <label htmlFor="community-player-search" className="sr-only">
              Search players by username
            </label>
            <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="community-player-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search players by @username or display name..."
              className="w-full pl-10 pr-4 py-2.5 min-h-[44px] rounded-lg bg-white dark:bg-[#14161C] border border-neutral-300 dark:border-white/10 text-sm"
            />
          </div>

          {/* Players Directory */}
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#F97316] dark:text-[#FB923C]" />
              <h2 className="font-display text-xl font-bold">Community Players</h2>
            </div>

            {!explore || explore.players.length === 0 ? (
              <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-6 text-sm text-neutral-500">
                {searchQuery.trim()
                  ? `No public players matched "${searchQuery}".`
                  : 'No public player profiles yet. Create your account to become the first player in the alawiEMU directory.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {explore.players.map((player) => {
                  const isSelf = currentUser?.id === player.id;
                  return (
                    <article
                      key={player.id}
                      className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="flex items-start gap-3.5">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/u/${encodeURIComponent(player.username)}`)}
                          className="shrink-0 rounded-lg border border-neutral-200 dark:border-white/10 overflow-hidden cursor-pointer"
                        >
                          <DinoSprite config={player.companion} mood="idle" size={52} showBackground />
                        </button>
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onNavigate(`/u/${encodeURIComponent(player.username)}`)}
                            className="font-display text-base font-bold hover:text-[#F97316] truncate block cursor-pointer"
                          >
                            {player.displayName}
                          </button>
                          <div className="text-xs text-neutral-500">@{player.username}</div>
                          {player.bio && (
                            <p className="mt-1.5 text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2">
                              {player.bio}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-neutral-200 dark:border-white/10 flex items-center justify-between gap-3">
                        <div className="text-xs text-neutral-500 tabular-nums">
                          {player.followersCount} follower{player.followersCount === 1 ? '' : 's'}
                          {player.stats ? ` · ${player.stats.achievementsUnlocked} trophies` : ''}
                        </div>
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => handleFollow(player.username)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-medium cursor-pointer ${
                              player.isFollowing
                                ? 'border border-neutral-300 dark:border-white/10 text-neutral-600 dark:text-neutral-300'
                                : 'bg-[#F97316] hover:bg-[#EA580C] text-[#08090B]'
                            }`}
                          >
                            {player.isFollowing ? (
                              <>
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>Following</span>
                              </>
                            ) : (
                              <>
                                <UserPlus className="w-3.5 h-3.5" />
                                <span>Follow</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Shared Game Cards (Metadata Only, Zero ROM Sharing) */}
          <section className="space-y-4 pt-6 border-t border-neutral-200 dark:border-white/10">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#22C55E]" />
                <h2 className="font-display text-xl font-bold">Community Shared Games &amp; Reviews</h2>
              </div>
              <span className="text-xs text-neutral-500">Metadata &amp; Reviews Only</span>
            </div>

            {!explore || explore.sharedGames.length === 0 ? (
              <p className="text-sm text-neutral-500">
                No games have been shared to public profiles yet. Open any game in your library and toggle &ldquo;Share Game Card on Profile&rdquo; to showcase your rating and review.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {explore.sharedGames.map(({ ownerUsername, ownerDisplayName, game }) => (
                  <article
                    key={`${ownerUsername}-${game.romHash}`}
                    className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-neutral-500">
                      <span>
                        {CONSOLE_SYSTEMS[game.systemId]?.shortName} · {game.status} ·{' '}
                        {formatDurationCompact(game.playTimeSeconds)}
                      </span>
                      {game.rating && (
                        <span className="inline-flex items-center gap-1 text-amber-500 font-semibold">
                          <Star className="w-3.5 h-3.5 fill-current" />
                          {game.rating}/5
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-lg font-bold">{game.customTitle || game.title}</h3>
                    {game.review && (
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                        &ldquo;{game.review}&rdquo;
                      </p>
                    )}
                    <div className="pt-2 text-xs text-neutral-500">
                      Shared by{' '}
                      <button
                        type="button"
                        onClick={() => onNavigate(`/u/${encodeURIComponent(ownerUsername)}`)}
                        className="font-medium text-[#F97316] dark:text-[#FB923C] hover:underline cursor-pointer"
                      >
                        {ownerDisplayName} (@{ownerUsername})
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: CURRENTLY PLAYING */}
      {tab === 'playing' && (
        <section className="space-y-4">
          {!explore || explore.currentlyPlaying.length === 0 ? (
            <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-8 space-y-3">
              <h2 className="font-display text-xl font-bold">Nobody is broadcasting a live session</h2>
              <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-lg">
                Players who opt into live status in Privacy Settings appear here automatically whenever they launch a cartridge.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {explore.currentlyPlaying.map((entry) => (
                <article
                  key={entry.username}
                  className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-5 flex items-start gap-4"
                >
                  <DinoSprite config={entry.companion} mood="playing" size={56} showBackground />
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs text-[#22C55E]">
                      {CONSOLE_SYSTEMS[entry.game.systemId]?.name}
                    </div>
                    <h3 className="font-display text-base font-bold truncate">{entry.game.title}</h3>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/u/${encodeURIComponent(entry.username)}`)}
                      className="text-xs text-neutral-500 hover:text-[#F97316] cursor-pointer"
                    >
                      {entry.displayName} (@{entry.username})
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
