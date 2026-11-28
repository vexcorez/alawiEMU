-- alawiEMU Platform Database Schema
-- Enforces strict Row Level Security (RLS), foreign keys, indexes, and privacy boundaries.

-- 1. User Profiles, Preferences, Privacy & Companion State
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique check (username is null or (length(username) between 3 and 24 and username ~ '^[a-zA-Z0-9_-]+$')),
  display_name text not null default 'Player' check (length(display_name) between 1 and 60),
  bio text not null default '' check (length(bio) <= 280),
  avatar_color text not null default '#7C9A7A',
  favorite_consoles text[] not null default '{}',
  favorite_games text[] not null default '{}',
  currently_playing_title text,
  currently_playing_system text,
  currently_playing_updated_at timestamptz,
  profile_visibility text not null default 'public' check (profile_visibility in ('public', 'followers', 'private')),
  show_activity boolean not null default true,
  show_currently_playing boolean not null default true,
  show_stats boolean not null default true,
  companion_config jsonb not null default '{"enabled":true,"minimized":false,"hat":"none","variant":"sage","background":"bench","pose":"smile"}'::jsonb,
  performance_preset text not null default 'balanced' check (performance_preset in ('low-end', 'balanced', 'crisp')),
  preferred_shader text not null default 'clean' check (preferred_shader in ('clean', 'lcd', 'crt')),
  auto_sync_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Personal Game Metadata, Ratings, Reviews & Notes (Never stores copyrighted ROM binaries)
create table if not exists public.rom_library (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  rom_hash text not null check (length(rom_hash) between 16 and 128),
  title text not null check (length(title) between 1 and 160),
  custom_title text check (custom_title is null or length(custom_title) <= 160),
  system_id text not null check (system_id in ('gba', 'nds', '3ds', 'psp', 'psx', 'n64', 'snes', 'nes', 'gb', 'gbc', 'md')),
  file_size_bytes bigint not null default 0 check (file_size_bytes >= 0),
  play_time_seconds integer not null default 0 check (play_time_seconds >= 0),
  completion_status text not null default 'backlog' check (completion_status in ('playing', 'completed', 'backlog', 'paused')),
  is_favorite boolean not null default false,
  personal_rating smallint check (personal_rating is null or (personal_rating between 1 and 5)),
  personal_review text not null default '' check (length(personal_review) <= 1000),
  personal_notes text not null default '' check (length(personal_notes) <= 2000),
  custom_artwork_url text,
  shared_publicly boolean not null default false,
  last_played_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, rom_hash)
);

-- 3. Custom User Collections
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

-- 4. Save Slots (SRAM Battery Saves & Named Save States)
create table if not exists public.save_slots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  rom_hash text not null check (length(rom_hash) between 16 and 128),
  rom_title text not null check (length(rom_title) between 1 and 160),
  system_id text not null,
  slot_number integer not null check (slot_number between 0 and 9),
  slot_label text not null default '' check (length(slot_label) <= 80),
  save_type text not null check (save_type in ('sram', 'state', 'autosave')),
  payload_base64 text,
  storage_path text,
  byte_size integer not null check (byte_size >= 0 and byte_size <= 67108864),
  checksum text not null check (length(checksum) between 8 and 128),
  device_label text not null default 'Web Browser',
  thumbnail_data_url text,
  updated_at timestamptz not null default now(),
  unique (user_id, rom_hash, slot_number, save_type)
);

-- 5. Automatic Save Slot Version Backups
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

-- 6. Cheat Codes per ROM
create table if not exists public.cheats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  rom_hash text not null check (length(rom_hash) between 16 and 128),
  system_id text not null,
  name text not null check (length(name) between 1 and 120),
  code_format text not null check (code_format in ('action-replay', 'gameshark', 'cwcheat', 'game-genie')),
  code_value text not null check (length(code_value) between 3 and 2048),
  enabled boolean not null default false,
  created_at timestamptz not null default now()
);

-- 7. Play Sessions (Accurate Time-Series Statistics & Annual Recap)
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

-- 8. Achievements & Personal Milestones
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

-- 9. Social Graph: Following, Activity Feed, Likes & Comments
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

-- Indexes
create index if not exists idx_profiles_username on public.profiles (lower(username));
create index if not exists idx_rom_library_user_played on public.rom_library (user_id, last_played_at desc);
create index if not exists idx_save_slots_user_rom on public.save_slots (user_id, rom_hash, updated_at desc);
create index if not exists idx_save_backups_user_rom on public.save_slot_backups (user_id, rom_hash, backed_up_at desc);
create index if not exists idx_cheats_user_rom on public.cheats (user_id, rom_hash);
create index if not exists idx_game_sessions_user_time on public.game_sessions (user_id, started_at desc);
create index if not exists idx_user_activity_created on public.user_activity (created_at desc);
create index if not exists idx_user_follows_following on public.user_follows (following_id);

-- Enable Row Level Security
alter table public.profiles enable row level security;
alter table public.rom_library enable row level security;
alter table public.user_collections enable row level security;
alter table public.collection_games enable row level security;
alter table public.save_slots enable row level security;
alter table public.save_slot_backups enable row level security;
alter table public.cheats enable row level security;
alter table public.game_sessions enable row level security;
alter table public.user_achievements enable row level security;
alter table public.user_milestones enable row level security;
alter table public.user_follows enable row level security;
alter table public.user_activity enable row level security;
alter table public.activity_likes enable row level security;
alter table public.activity_comments enable row level security;

-- Profiles RLS (Respects profile_visibility)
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
create policy "Users can insert own profile"
  on public.profiles for insert with check (auth.uid() = id);
create policy "Users can update own profile"
  on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

-- Private Owner-Only Policies (Saves, Backups, Cheats, Sessions)
create policy "Users manage own save slots"
  on public.save_slots for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own save backups"
  on public.save_slot_backups for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own cheats"
  on public.cheats for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own sessions"
  on public.game_sessions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ROM Library Metadata (Owner + publicly shared metadata cards only)
create policy "Users view own or publicly shared game metadata"
  on public.rom_library for select
  using (auth.uid() = user_id or shared_publicly = true);
create policy "Users modify own rom metadata"
  on public.rom_library for insert with check (auth.uid() = user_id);
create policy "Users update own rom metadata"
  on public.rom_library for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users delete own rom metadata"
  on public.rom_library for delete using (auth.uid() = user_id);

-- Collections
create policy "Users view own or public collections"
  on public.user_collections for select using (auth.uid() = user_id or is_public = true);
create policy "Users manage own collections"
  on public.user_collections for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own collection games"
  on public.collection_games for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Achievements & Milestones
create policy "Achievements visible per profile privacy"
  on public.user_achievements for select using (
    auth.uid() = user_id
    or exists (select 1 from public.profiles p where p.id = user_achievements.user_id and p.profile_visibility = 'public')
  );
create policy "Users insert own achievements"
  on public.user_achievements for insert with check (auth.uid() = user_id);

create policy "Milestones visible per profile privacy"
  on public.user_milestones for select using (
    auth.uid() = user_id
    or exists (select 1 from public.profiles p where p.id = user_milestones.user_id and p.profile_visibility = 'public')
  );
create policy "Users insert own milestones"
  on public.user_milestones for insert with check (auth.uid() = user_id);

-- Social Graph & Activity Feed
create policy "Follows readable by authenticated users"
  on public.user_follows for select using (true);
create policy "Users manage own follows"
  on public.user_follows for insert with check (auth.uid() = follower_id);
create policy "Users remove own follows"
  on public.user_follows for delete using (auth.uid() = follower_id);

create policy "Activities respect visibility"
  on public.user_activity for select using (
    auth.uid() = user_id
    or visibility = 'public'
    or (
      visibility = 'followers'
      and exists (select 1 from public.user_follows f where f.follower_id = auth.uid() and f.following_id = user_activity.user_id)
    )
  );
create policy "Users insert own activities"
  on public.user_activity for insert with check (auth.uid() = user_id);
create policy "Users delete own activities"
  on public.user_activity for delete using (auth.uid() = user_id);

create policy "Likes readable"
  on public.activity_likes for select using (true);
create policy "Users toggle own likes"
  on public.activity_likes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Comments readable"
  on public.activity_comments for select using (true);
create policy "Users write own comments"
  on public.activity_comments for insert with check (auth.uid() = user_id);
create policy "Users delete own comments"
  on public.activity_comments for delete using (auth.uid() = user_id);

-- Private Save Storage Bucket
insert into storage.buckets (id, name, public, file_size_limit)
values ('rom-saves', 'rom-saves', false, 67108864)
on conflict (id) do nothing;

create policy "Users can manage their own save files"
  on storage.objects for all
  using (bucket_id = 'rom-saves' and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'rom-saves' and auth.uid()::text = (storage.foldername(name))[1]);

-- 10. Private Cloud ROM Vault (Strictly Owner-Only, Never Shared Publicly)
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

create index if not exists idx_cloud_rom_vault_user on public.cloud_rom_vault (user_id, uploaded_at desc);

alter table public.cloud_rom_vault enable row level security;

create policy "Users manage only their own private cloud ROMs"
  on public.cloud_rom_vault for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Private ROM Binary Storage Bucket (128 MB max per cartridge, strictly owner-only)
insert into storage.buckets (id, name, public, file_size_limit)
values ('rom-binaries', 'rom-binaries', false, 134217728)
on conflict (id) do nothing;

create policy "Users can manage their own private ROM binaries"
  on storage.objects for all
  using (bucket_id = 'rom-binaries' and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'rom-binaries' and auth.uid()::text = (storage.foldername(name))[1]);

-- 11. Automatic Profile Provisioning Trigger on auth.users Signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  raw_name text;
  raw_user text;
  clean_user text;
begin
  raw_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
    split_part(coalesce(new.email, 'player'), '@', 1),
    'Player'
  );
  raw_user := lower(
    regexp_replace(
      coalesce(nullif(trim(new.raw_user_meta_data->>'username'), ''), raw_name),
      '[^a-zA-Z0-9_-]+',
      '_',
      'g'
    )
  );
  clean_user := left(trim(both '_-' from raw_user), 20);

  if length(clean_user) < 3 then
    clean_user := 'player_' || substr(replace(new.id::text, '-', ''), 1, 6);
  end if;

  if exists (select 1 from public.profiles where lower(username) = lower(clean_user) and id <> new.id) then
    clean_user := left(clean_user, 17) || '_' || substr(replace(new.id::text, '-', ''), 1, 6);
  end if;

  insert into public.profiles (id, username, display_name, updated_at)
  values (new.id, clean_user, left(raw_name, 60), now())
  on conflict (id) do update set
    display_name = coalesce(nullif(public.profiles.display_name, ''), excluded.display_name),
    username = coalesce(public.profiles.username, excluded.username),
    updated_at = now();

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

