-- ============================================================================
-- alawiEMU Incremental Migration Script (Last 2 Updates)
-- Safe & idempotent: run this in Supabase SQL Editor if you already ran the
-- original initial schema. It upgrades existing tables and adds all new
-- Social Platform + Private Cloud ROM Sync tables, policies, and buckets.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- UPDATE 1: Social Retro-Gaming Platform Evolution
-- ----------------------------------------------------------------------------

-- 1A. Upgrade existing public.profiles table
alter table public.profiles
  add column if not exists username text,
  add column if not exists bio text not null default '',
  add column if not exists favorite_consoles text[] not null default '{}',
  add column if not exists favorite_games text[] not null default '{}',
  add column if not exists currently_playing_title text,
  add column if not exists currently_playing_system text,
  add column if not exists currently_playing_updated_at timestamptz,
  add column if not exists profile_visibility text not null default 'public',
  add column if not exists show_activity boolean not null default true,
  add column if not exists show_currently_playing boolean not null default true,
  add column if not exists show_stats boolean not null default true,
  add column if not exists companion_config jsonb not null default '{"enabled":true,"minimized":true,"hat":"none","variant":"sage","background":"bench","pose":"smile"}'::jsonb,
  add column if not exists preferred_shader text not null default 'clean',
  add column if not exists created_at timestamptz not null default now();

create unique index if not exists idx_profiles_username_unique
  on public.profiles (lower(username))
  where username is not null;

-- 1B. Upgrade existing public.rom_library table
alter table public.rom_library
  add column if not exists custom_title text,
  add column if not exists completion_status text not null default 'backlog',
  add column if not exists is_favorite boolean not null default false,
  add column if not exists personal_rating smallint,
  add column if not exists personal_review text not null default '',
  add column if not exists personal_notes text not null default '',
  add column if not exists custom_artwork_url text,
  add column if not exists shared_publicly boolean not null default false;

-- 1C. Upgrade existing public.save_slots table
alter table public.save_slots
  add column if not exists slot_label text not null default '',
  add column if not exists storage_path text;

-- 1D. Custom User Collections
create table if not exists public.user_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  description text not null default '' check (length(description) <= 280),
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.collection_games (
  collection_id uuid not null references public.user_collections(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rom_hash text not null,
  added_at timestamptz not null default now(),
  primary key (collection_id, rom_hash)
);

-- 1E. Automatic Save Slot Version Backups
create table if not exists public.save_slot_backups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  rom_hash text not null,
  rom_title text not null,
  system_id text not null,
  slot_number integer not null,
  slot_label text not null default '',
  save_type text not null check (save_type in ('sram', 'state', 'autosave')),
  payload_base64 text,
  byte_size integer not null check (byte_size >= 0 and byte_size <= 67108864),
  checksum text not null,
  device_label text not null default 'Web Browser',
  backed_up_at timestamptz not null default now()
);

-- 1F. Play Sessions (Accurate Time-Series Statistics & Annual Recap)
create table if not exists public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  rom_hash text not null,
  rom_title text not null,
  system_id text not null,
  duration_seconds integer not null check (duration_seconds >= 0 and duration_seconds <= 86400),
  device_label text not null default 'Web Browser',
  started_at timestamptz not null default now(),
  ended_at timestamptz not null default now()
);

-- 1G. Achievements & Personal Milestones
create table if not exists public.user_achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  achievement_id text not null check (length(achievement_id) between 2 and 64),
  unlocked_at timestamptz not null default now(),
  unique (user_id, achievement_id)
);

create table if not exists public.user_milestones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  milestone_id text not null check (length(milestone_id) between 2 and 64),
  reached_at timestamptz not null default now(),
  unique (user_id, milestone_id)
);

-- 1H. Social Graph: Following, Activity Feed, Likes & Comments
create table if not exists public.user_follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  following_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

create table if not exists public.user_activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_type text not null check (activity_type in ('started_playing', 'completed_game', 'achievement_unlocked', 'milestone_reached', 'imported_game', 'shared_game', 'updated_profile')),
  title text not null check (length(title) between 1 and 180),
  subtitle text not null default '' check (length(subtitle) <= 280),
  system_id text,
  metadata jsonb not null default '{}'::jsonb,
  visibility text not null default 'public' check (visibility in ('public', 'followers', 'private')),
  created_at timestamptz not null default now()
);

create table if not exists public.activity_likes (
  activity_id uuid not null references public.user_activity(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (activity_id, user_id)
);

create table if not exists public.activity_comments (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.user_activity(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (length(body) between 1 and 280),
  created_at timestamptz not null default now()
);

-- Indexes for Update 1
create index if not exists idx_save_backups_user_rom on public.save_slot_backups (user_id, rom_hash, backed_up_at desc);
create index if not exists idx_game_sessions_user_time on public.game_sessions (user_id, started_at desc);
create index if not exists idx_user_activity_created on public.user_activity (created_at desc);
create index if not exists idx_user_follows_following on public.user_follows (following_id);

-- Enable RLS on all Update 1 tables
alter table public.user_collections enable row level security;
alter table public.collection_games enable row level security;
alter table public.save_slot_backups enable row level security;
alter table public.game_sessions enable row level security;
alter table public.user_achievements enable row level security;
alter table public.user_milestones enable row level security;
alter table public.user_follows enable row level security;
alter table public.user_activity enable row level security;
alter table public.activity_likes enable row level security;
alter table public.activity_comments enable row level security;

-- Updated RLS Policies for Profiles & ROM Library (idempotent drop + create)
drop policy if exists "Users can view public profiles or own profile" on public.profiles;
create policy "Users can view public profiles or own profile"
  on public.profiles for select
  using (
    auth.uid() = id
    or profile_visibility = 'public'
    or (
      profile_visibility = 'followers'
      and exists (
        select 1 from public.user_follows f
        where f.follower_id = auth.uid() and f.following_id = profiles.id
      )
    )
  );

drop policy if exists "Users view own or publicly shared game metadata" on public.rom_library;
create policy "Users view own or publicly shared game metadata"
  on public.rom_library for select
  using (auth.uid() = user_id or shared_publicly = true);

-- Owner-only policies for Backups & Sessions
drop policy if exists "Users manage own save backups" on public.save_slot_backups;
create policy "Users manage own save backups"
  on public.save_slot_backups for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own sessions" on public.game_sessions;
create policy "Users manage own sessions"
  on public.game_sessions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Collections Policies
drop policy if exists "Users view own or public collections" on public.user_collections;
create policy "Users view own or public collections"
  on public.user_collections for select
  using (auth.uid() = user_id or is_public = true);

drop policy if exists "Users manage own collections" on public.user_collections;
create policy "Users manage own collections"
  on public.user_collections for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own collection games" on public.collection_games;
create policy "Users manage own collection games"
  on public.collection_games for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Achievements & Milestones Policies
drop policy if exists "Achievements visible per profile privacy" on public.user_achievements;
create policy "Achievements visible per profile privacy"
  on public.user_achievements for select
  using (
    auth.uid() = user_id
    or exists (select 1 from public.profiles p where p.id = user_achievements.user_id and p.profile_visibility = 'public')
  );

drop policy if exists "Users insert own achievements" on public.user_achievements;
create policy "Users insert own achievements"
  on public.user_achievements for insert
  with check (auth.uid() = user_id);

drop policy if exists "Milestones visible per profile privacy" on public.user_milestones;
create policy "Milestones visible per profile privacy"
  on public.user_milestones for select
  using (
    auth.uid() = user_id
    or exists (select 1 from public.profiles p where p.id = user_milestones.user_id and p.profile_visibility = 'public')
  );

drop policy if exists "Users insert own milestones" on public.user_milestones;
create policy "Users insert own milestones"
  on public.user_milestones for insert
  with check (auth.uid() = user_id);

-- Social Graph & Activity Policies
drop policy if exists "Follows readable by authenticated users" on public.user_follows;
create policy "Follows readable by authenticated users"
  on public.user_follows for select
  using (true);

drop policy if exists "Users manage own follows" on public.user_follows;
create policy "Users manage own follows"
  on public.user_follows for insert
  with check (auth.uid() = follower_id);

drop policy if exists "Users remove own follows" on public.user_follows;
create policy "Users remove own follows"
  on public.user_follows for delete
  using (auth.uid() = follower_id);

drop policy if exists "Activities respect visibility" on public.user_activity;
create policy "Activities respect visibility"
  on public.user_activity for select
  using (
    auth.uid() = user_id
    or visibility = 'public'
    or (
      visibility = 'followers'
      and exists (select 1 from public.user_follows f where f.follower_id = auth.uid() and f.following_id = user_activity.user_id)
    )
  );

drop policy if exists "Users insert own activities" on public.user_activity;
create policy "Users insert own activities"
  on public.user_activity for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own activities" on public.user_activity;
create policy "Users delete own activities"
  on public.user_activity for delete
  using (auth.uid() = user_id);

drop policy if exists "Likes readable" on public.activity_likes;
create policy "Likes readable"
  on public.activity_likes for select
  using (true);

drop policy if exists "Users toggle own likes" on public.activity_likes;
create policy "Users toggle own likes"
  on public.activity_likes for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Comments readable" on public.activity_comments;
create policy "Comments readable"
  on public.activity_comments for select
  using (true);

drop policy if exists "Users write own comments" on public.activity_comments;
create policy "Users write own comments"
  on public.activity_comments for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own comments" on public.activity_comments;
create policy "Users delete own comments"
  on public.activity_comments for delete
  using (auth.uid() = user_id);


-- ----------------------------------------------------------------------------
-- UPDATE 2: Private Cloud ROM Vault & Binary Storage
-- ----------------------------------------------------------------------------

create table if not exists public.cloud_rom_vault (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  rom_hash text not null check (length(rom_hash) between 16 and 128),
  title text not null check (length(title) between 1 and 160),
  filename text not null check (length(filename) between 1 and 200),
  system_id text not null check (system_id in ('gba', 'nds', '3ds', 'psp', 'psx', 'n64', 'snes', 'nes', 'gb', 'gbc', 'md')),
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 134217728),
  region_hint text not null default 'Region Free' check (length(region_hint) <= 40),
  storage_path text not null check (length(storage_path) between 4 and 256),
  device_label text not null default 'Web Browser' check (length(device_label) <= 60),
  uploaded_at timestamptz not null default now(),
  unique (user_id, rom_hash)
);

create index if not exists idx_cloud_rom_vault_user
  on public.cloud_rom_vault (user_id, uploaded_at desc);

alter table public.cloud_rom_vault enable row level security;

drop policy if exists "Users manage only their own private cloud ROMs" on public.cloud_rom_vault;
create policy "Users manage only their own private cloud ROMs"
  on public.cloud_rom_vault for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Private ROM Binary Storage Bucket (128 MB max per cartridge, strictly owner-only)
insert into storage.buckets (id, name, public, file_size_limit)
values ('rom-binaries', 'rom-binaries', false, 134217728)
on conflict (id) do nothing;

drop policy if exists "Users can manage their own private ROM binaries" on storage.objects;
create policy "Users can manage their own private ROM binaries"
  on storage.objects for all
  using (bucket_id = 'rom-binaries' and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'rom-binaries' and auth.uid()::text = (storage.foldername(name))[1]);
