import React, { useCallback, useEffect, useState } from 'react';
import {
  Gamepad2,
  IdCard,
  Settings,
  Sparkles,
  Star,
  Trophy,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { ACHIEVEMENT_DEFINITIONS, MILESTONE_DEFINITIONS } from '../lib/achievementsCatalog';
import { fetchPublicProfile, toggleFollowPlayer } from '../lib/platformApi';
import type {
  PlatformUser,
  PublicProfileSummary,
  UserAchievementRecord,
} from '../lib/platformTypes';
import { formatDurationCompact } from '../lib/statsLogic';
import { CONSOLE_SYSTEMS } from '../lib/systems';
import { DinoSprite } from './DinoSprite';
import { RevealBlock, TactileButton } from './MotionPrimitives';
import { PlayerCardModal } from './PlayerCardModal';

interface ProfileViewProps {
  username: string;
  currentUser: PlatformUser | null;
  onNavigate: (path: string) => void;
  onAchievementsUnlocked: (records?: UserAchievementRecord[]) => void;
  onPlayerCardExported?: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  username,
  currentUser,
  onNavigate,
  onAchievementsUnlocked,
  onPlayerCardExported,
}) => {
  const [profile, setProfile] = useState<PublicProfileSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [cardModalOpen, setCardModalOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = await fetchPublicProfile(username);
      setProfile(p);
    } finally {
      setLoading(false);
    }
  }, [username]);

  useEffect(() => {
    load();
  }, [load]);

  const handleToggleFollow = async () => {
    if (!currentUser) {
      onNavigate('/signup');
      return;
    }
    const res = await toggleFollowPlayer(username);
    if (res.newlyUnlocked?.length) onAchievementsUnlocked(res.newlyUnlocked);
    await load();
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6" aria-busy="true">
        <div className="h-44 rounded-xl bg-neutral-200 dark:bg-[#191B1F] animate-pulse" />
        <div className="h-32 rounded-xl bg-neutral-200 dark:bg-[#191B1F] animate-pulse" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold">Profile unavailable</h1>
        <p className="text-sm text-neutral-500">
          This gaming profile does not exist or is restricted by the player&apos;s privacy settings.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/explore')}
          className="px-4 py-2.5 min-h-[42px] rounded-lg bg-[#D4441F] text-white text-xs font-semibold cursor-pointer"
        >
          Return to Explore
        </button>
      </div>
    );
  }

  const isOwnProfile = currentUser?.id === profile.id;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-8">
      {/* Profile Header */}
      <RevealBlock className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="flex items-start gap-5">
          <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] overflow-hidden shrink-0">
            <DinoSprite
              config={profile.companion}
              mood={profile.currentlyPlaying ? 'playing' : 'welcome'}
              size={92}
              showBackground
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
                {profile.displayName}
              </h1>
              <span className="font-mono text-xs text-neutral-500">@{profile.username}</span>
            </div>

            {profile.bio ? (
              <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-xl leading-relaxed">
                {profile.bio}
              </p>
            ) : isOwnProfile ? (
              <p className="text-xs text-neutral-500">
                Add a short bio and favorite consoles in Account Settings to personalize your profile.
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-neutral-500 tabular-nums">
              <span>{profile.followersCount} Followers</span>
              <span aria-hidden="true">·</span>
              <span>{profile.followingCount} Following</span>
              <span aria-hidden="true">·</span>
              <span>Joined {new Date(profile.createdAt).toLocaleDateString()}</span>
            </div>

            {profile.favoriteConsoles.length > 0 && (
              <div className="text-xs text-neutral-500">
                Favorite Hardware:{' '}
                <span className="text-[#141518] dark:text-neutral-200 font-medium">
                  {profile.favoriteConsoles
                    .map((id) => CONSOLE_SYSTEMS[id]?.shortName ?? id)
                    .join(' · ')}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setCardModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] bg-neutral-50 dark:bg-[#111214] hover:border-[#D4441F] text-xs font-medium cursor-pointer"
          >
            <IdCard className="w-3.5 h-3.5 text-[#D4441F] dark:text-[#FF7A52]" />
            <span>Trainer Card</span>
          </button>

          {isOwnProfile ? (
            <>
              <TactileButton
                type="button"
                onClick={() => onNavigate('/companion')}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Companion Studio</span>
              </TactileButton>
              <button
                type="button"
                onClick={() => onNavigate('/settings')}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] text-xs font-medium cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Edit Profile &amp; Privacy</span>
              </button>
            </>
          ) : (
            <TactileButton
              type="button"
              onClick={handleToggleFollow}
              className={`inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-lg text-xs font-semibold cursor-pointer ${
                profile.isFollowing
                  ? 'border border-neutral-300 dark:border-[#2B2F36] bg-neutral-100 dark:bg-[#24272E] text-[#141518] dark:text-white'
                  : 'bg-[#D4441F] hover:bg-[#BE3A18] text-white'
              }`}
            >
              {profile.isFollowing ? (
                <>
                  <UserCheck className="w-4 h-4" />
                  <span>Following</span>
                </>
              ) : (
                <>
                  <UserPlus className="w-4 h-4" />
                  <span>Follow Player</span>
                </>
              )}
            </TactileButton>
          )}
        </div>
      </RevealBlock>

      <PlayerCardModal
        open={cardModalOpen}
        profile={profile}
        onClose={() => setCardModalOpen(false)}
        onExported={onPlayerCardExported}
      />

      {/* Live Currently Playing */}
      {profile.currentlyPlaying && (
        <div className="rounded-xl border border-[#7C9A7A]/50 bg-white dark:bg-[#191B1F] p-4 flex items-center gap-3 text-sm">
          <Gamepad2 className="w-5 h-5 text-[#7C9A7A] shrink-0" />
          <div>
            <span className="font-mono text-xs text-[#7C9A7A]">Currently Playing</span>
            <div className="font-semibold">
              {profile.currentlyPlaying.title}{' '}
              <span className="font-mono text-xs text-neutral-500">
                ({CONSOLE_SYSTEMS[profile.currentlyPlaying.systemId]?.name})
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Gaming Stats */}
      {profile.stats && (
        <dl className="grid grid-cols-2 sm:grid-cols-5 gap-4">
          {[
            { label: 'Playtime', value: formatDurationCompact(profile.stats.totalPlaySeconds) },
            { label: 'Library', value: String(profile.stats.gamesImported) },
            { label: 'Completed', value: String(profile.stats.gamesCompleted) },
            { label: 'Achievements', value: String(profile.stats.achievementsUnlocked) },
            { label: 'Milestones', value: String(profile.stats.milestonesReached) },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-4"
            >
              <dt className="text-xs text-neutral-500">{item.label}</dt>
              <dd className="mt-1 font-mono text-xl font-bold tabular-nums">{item.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {/* Shared Games + Achievements */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <section className="lg:col-span-7 space-y-4">
          <h2 className="font-display text-xl font-bold">Shared Games &amp; Favorites</h2>
          {profile.sharedGames.length === 0 ? (
            <p className="text-sm text-neutral-500 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6">
              No games showcased yet.
            </p>
          ) : (
            <div className="space-y-3">
              {profile.sharedGames.map((g) => (
                <article
                  key={g.romHash}
                  className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-5 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs font-mono text-neutral-500">
                    <span>
                      {CONSOLE_SYSTEMS[g.systemId]?.shortName} · {g.status} ·{' '}
                      {formatDurationCompact(g.playTimeSeconds)}
                    </span>
                    {g.rating && (
                      <span className="inline-flex items-center gap-1 text-amber-500 font-semibold">
                        <Star className="w-3.5 h-3.5 fill-current" />
                        {g.rating}/5
                      </span>
                    )}
                  </div>
                  <h3 className="font-display text-lg font-bold">{g.customTitle || g.title}</h3>
                  {g.review && (
                    <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                      &ldquo;{g.review}&rdquo;
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-5 space-y-4">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <Trophy className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52]" />
              <span>Recent Achievements</span>
            </h2>
            {profile.recentAchievements.length === 0 ? (
              <p className="text-xs text-neutral-500">No achievements unlocked yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {profile.recentAchievements.map((rec) => {
                  const def = ACHIEVEMENT_DEFINITIONS.find((d) => d.id === rec.achievementId);
                  if (!def) return null;
                  return (
                    <li key={def.id} className="text-xs flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold">{def.title}</div>
                        <div className="text-neutral-500 capitalize">{def.rarity}</div>
                      </div>
                      <span className="font-mono text-[11px] text-neutral-500 shrink-0">
                        {new Date(rec.unlockedAt).toLocaleDateString()}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-5 space-y-3">
            <h2 className="font-display text-base font-bold">Milestones</h2>
            {profile.milestones.length === 0 ? (
              <p className="text-xs text-neutral-500">No personal milestones reached yet.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {profile.milestones.map((m) => {
                  const def = MILESTONE_DEFINITIONS.find((d) => d.id === m.milestoneId);
                  if (!def) return null;
                  return (
                    <li key={m.milestoneId} className="flex items-center justify-between gap-2">
                      <span className="font-medium">{def.title}</span>
                      <span className="font-mono text-neutral-500">
                        {new Date(m.reachedAt).toLocaleDateString()}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
