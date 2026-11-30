-- ============================================================================
-- alawiEMU — Migration v2: Metadata RLS Fix, Performance Indexes & Social/Co-Op
-- Idempotent SQL Migration — Safe to run multiple times in Supabase SQL Editor.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PROFILES: Onboarding, Rex Companion Config & Soul Link Record
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists companion_config jsonb default '{}'::jsonb,
  add column if not exists onboarding_completed boolean default false,
  add column if not exists rex_name text default 'Rex',
  add column if not exists soul_link_wins integer default 0,
  add column if not exists soul_link_losses integer default 0,
  add column if not exists bio text default '',
  add column if not exists favorite_consoles text[] default '{}',
  add column if not exists updated_at timestamptz default now();

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_authenticated" on public.profiles;
drop policy if exists "profiles_select_public" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_delete_own" on public.profiles;

create policy "profiles_select_public"
  on public.profiles for select
  using (true);

create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

create policy "profiles_delete_own"
  on public.profiles for delete
  to authenticated
  using (auth.uid() = id);

create index if not exists idx_profiles_username_lower
  on public.profiles (lower(username));

-- ----------------------------------------------------------------------------
-- 2. CLOUD_ROM_VAULT: Fix Custom Title / Cover Art / Metadata Persistence & RLS
-- ----------------------------------------------------------------------------
create table if not exists public.cloud_rom_vault (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  rom_hash text not null,
  title text not null,
  custom_title text,
  cover_url text,
  filename text not null default '',
  system_id text not null default 'gba',
  file_size_bytes bigint not null default 0,
  region_hint text default 'Unknown Region',
  storage_path text default '',
  device_label text default 'Web Browser',
  metadata jsonb not null default '{}'::jsonb,
  uploaded_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.cloud_rom_vault
  add column if not exists custom_title text,
  add column if not exists cover_url text,
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

-- Ensure UNIQUE (user_id, rom_hash) exists for deterministic upserts
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.cloud_rom_vault'::regclass
      and contype = 'u'
      and conname = 'cloud_rom_vault_user_id_rom_hash_key'
  ) then
    -- Deduplicate any legacy rows before adding unique constraint
    delete from public.cloud_rom_vault a
    using public.cloud_rom_vault b
    where a.ctid < b.ctid
      and a.user_id = b.user_id
      and a.rom_hash = b.rom_hash;

    alter table public.cloud_rom_vault
      add constraint cloud_rom_vault_user_id_rom_hash_key unique (user_id, rom_hash);
  end if;
end $$;

alter table public.cloud_rom_vault enable row level security;

-- Drop any legacy or conflicting policies
drop policy if exists "cloud_rom_vault_all_own" on public.cloud_rom_vault;
drop policy if exists "cloud_rom_vault_select_own" on public.cloud_rom_vault;
drop policy if exists "cloud_rom_vault_insert_own" on public.cloud_rom_vault;
drop policy if exists "cloud_rom_vault_update_own" on public.cloud_rom_vault;
drop policy if exists "cloud_rom_vault_delete_own" on public.cloud_rom_vault;
drop policy if exists "Users manage own cloud roms" on public.cloud_rom_vault;

create policy "cloud_rom_vault_select_own"
  on public.cloud_rom_vault for select
  to authenticated
  using (auth.uid() = user_id);

create policy "cloud_rom_vault_insert_own"
  on public.cloud_rom_vault for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "cloud_rom_vault_update_own"
  on public.cloud_rom_vault for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "cloud_rom_vault_delete_own"
  on public.cloud_rom_vault for delete
  to authenticated
  using (auth.uid() = user_id);

-- Performance composite indexes
create index if not exists idx_cloud_rom_vault_user_updated
  on public.cloud_rom_vault (user_id, updated_at desc);

create index if not exists idx_cloud_rom_vault_rom_hash
  on public.cloud_rom_vault (rom_hash);

create index if not exists idx_cloud_rom_vault_user_rom_hash
  on public.cloud_rom_vault (user_id, rom_hash);

-- ----------------------------------------------------------------------------
-- 3. SAVE_SLOTS & CHEATS: Explicit RLS + Composite Indexes
-- ----------------------------------------------------------------------------
alter table if exists public.save_slots
  add column if not exists slot_label text default '',
  add column if not exists storage_path text,
  add column if not exists thumbnail_data_url text;

alter table if exists public.save_slots enable row level security;

drop policy if exists "save_slots_all_own" on public.save_slots;
drop policy if exists "save_slots_select_own" on public.save_slots;
drop policy if exists "save_slots_insert_own" on public.save_slots;
drop policy if exists "save_slots_update_own" on public.save_slots;
drop policy if exists "save_slots_delete_own" on public.save_slots;

create policy "save_slots_select_own"
  on public.save_slots for select
  to authenticated
  using (auth.uid() = user_id);

create policy "save_slots_insert_own"
  on public.save_slots for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "save_slots_update_own"
  on public.save_slots for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "save_slots_delete_own"
  on public.save_slots for delete
  to authenticated
  using (auth.uid() = user_id);

create index if not exists idx_save_slots_user_updated
  on public.save_slots (user_id, updated_at desc);

create index if not exists idx_save_slots_user_rom_hash
  on public.save_slots (user_id, rom_hash);

create index if not exists idx_save_slots_rom_hash
  on public.save_slots (rom_hash);

alter table if exists public.cheats enable row level security;

drop policy if exists "cheats_all_own" on public.cheats;
drop policy if exists "cheats_select_own" on public.cheats;
drop policy if exists "cheats_insert_own" on public.cheats;
drop policy if exists "cheats_update_own" on public.cheats;
drop policy if exists "cheats_delete_own" on public.cheats;

create policy "cheats_select_own"
  on public.cheats for select
  to authenticated
  using (auth.uid() = user_id);

create policy "cheats_insert_own"
  on public.cheats for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "cheats_update_own"
  on public.cheats for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "cheats_delete_own"
  on public.cheats for delete
  to authenticated
  using (auth.uid() = user_id);

create index if not exists idx_cheats_user_rom_hash
  on public.cheats (user_id, rom_hash);

-- ----------------------------------------------------------------------------
-- 4. STORAGE BUCKETS & PREFIX POLICIES (rom-binaries & rom-saves)
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('rom-binaries', 'rom-binaries', false, 52428800)
on conflict (id) do update set file_size_limit = greatest(coalesce(storage.buckets.file_size_limit, 0), 52428800);

insert into storage.buckets (id, name, public, file_size_limit)
values ('rom-saves', 'rom-saves', false, 52428800)
on conflict (id) do update set file_size_limit = greatest(coalesce(storage.buckets.file_size_limit, 0), 52428800);

drop policy if exists "rom_binaries_select_own" on storage.objects;
drop policy if exists "rom_binaries_insert_own" on storage.objects;
drop policy if exists "rom_binaries_update_own" on storage.objects;
drop policy if exists "rom_binaries_delete_own" on storage.objects;

create policy "rom_binaries_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'rom-binaries'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "rom_binaries_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'rom-binaries'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "rom_binaries_update_own"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'rom-binaries'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'rom-binaries'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "rom_binaries_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'rom-binaries'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "rom_saves_select_own" on storage.objects;
drop policy if exists "rom_saves_insert_own" on storage.objects;
drop policy if exists "rom_saves_update_own" on storage.objects;
drop policy if exists "rom_saves_delete_own" on storage.objects;

create policy "rom_saves_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'rom-saves'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "rom_saves_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'rom-saves'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "rom_saves_update_own"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'rom-saves'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'rom-saves'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "rom_saves_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'rom-saves'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ----------------------------------------------------------------------------
-- 5. PARTY ROOMS (Lightweight Room Directory; Signaling via Realtime Broadcast)
-- ----------------------------------------------------------------------------
create table if not exists public.party_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  host_id uuid not null references auth.users(id) on delete cascade,
  host_username text not null default 'player',
  title text not null default 'Couch Co-Op Session',
  game_hash text,
  game_title text,
  system_id text,
  allow_crowd_modifiers boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.party_rooms enable row level security;

drop policy if exists "party_rooms_select_authenticated" on public.party_rooms;
drop policy if exists "party_rooms_insert_host" on public.party_rooms;
drop policy if exists "party_rooms_update_host" on public.party_rooms;
drop policy if exists "party_rooms_delete_host" on public.party_rooms;

create policy "party_rooms_select_authenticated"
  on public.party_rooms for select
  to authenticated
  using (true);

create policy "party_rooms_insert_host"
  on public.party_rooms for insert
  to authenticated
  with check (auth.uid() = host_id);

create policy "party_rooms_update_host"
  on public.party_rooms for update
  to authenticated
  using (auth.uid() = host_id)
  with check (auth.uid() = host_id);

create policy "party_rooms_delete_host"
  on public.party_rooms for delete
  to authenticated
  using (auth.uid() = host_id);

create index if not exists idx_party_rooms_code
  on public.party_rooms (code);

create index if not exists idx_party_rooms_active_updated
  on public.party_rooms (is_active, updated_at desc);

-- ----------------------------------------------------------------------------
-- 6. SOUL LINKS (Pokemon Soul Link / Nuzlocke Route Sync)
-- ----------------------------------------------------------------------------
create table if not exists public.soul_links (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique,
  host_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid references auth.users(id) on delete set null,
  rom_title text not null default 'Pokemon Soul Link',
  encounters jsonb not null default '[]'::jsonb,
  status text not null default 'active' check (status in ('active', 'completed', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.soul_links enable row level security;

drop policy if exists "soul_links_select_participants" on public.soul_links;
drop policy if exists "soul_links_insert_host" on public.soul_links;
drop policy if exists "soul_links_update_participants" on public.soul_links;
drop policy if exists "soul_links_delete_host" on public.soul_links;

create policy "soul_links_select_participants"
  on public.soul_links for select
  to authenticated
  using (true);

create policy "soul_links_insert_host"
  on public.soul_links for insert
  to authenticated
  with check (auth.uid() = host_id);

create policy "soul_links_update_participants"
  on public.soul_links for update
  to authenticated
  using (auth.uid() = host_id or auth.uid() = partner_id or partner_id is null)
  with check (auth.uid() = host_id or auth.uid() = partner_id);

create policy "soul_links_delete_host"
  on public.soul_links for delete
  to authenticated
  using (auth.uid() = host_id);

create index if not exists idx_soul_links_room_code
  on public.soul_links (room_code);

-- ----------------------------------------------------------------------------
-- 7. SOCIAL COMMUNITY FEED: Activity Posts, Checkpoints, Cheats, Comments, Likes
-- ----------------------------------------------------------------------------
create table if not exists public.activity_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null default 'player',
  display_name text not null default 'Player',
  post_type text not null default 'milestone'
    check (post_type in ('checkpoint', 'cheat_code', 'soul_link_recap', 'shared_game', 'milestone')),
  title text not null,
  body text not null default '',
  rom_hash text,
  system_id text,
  payload jsonb not null default '{}'::jsonb,
  visibility text not null default 'public' check (visibility in ('public', 'followers', 'private')),
  created_at timestamptz not null default now()
);

alter table public.activity_posts enable row level security;

drop policy if exists "activity_posts_select_visible" on public.activity_posts;
drop policy if exists "activity_posts_insert_own" on public.activity_posts;
drop policy if exists "activity_posts_update_own" on public.activity_posts;
drop policy if exists "activity_posts_delete_own" on public.activity_posts;

create policy "activity_posts_select_visible"
  on public.activity_posts for select
  using (visibility = 'public' or auth.uid() = user_id);

create policy "activity_posts_insert_own"
  on public.activity_posts for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "activity_posts_update_own"
  on public.activity_posts for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "activity_posts_delete_own"
  on public.activity_posts for delete
  to authenticated
  using (auth.uid() = user_id);

create index if not exists idx_activity_posts_created_desc
  on public.activity_posts (created_at desc);

create index if not exists idx_activity_posts_rom_hash
  on public.activity_posts (rom_hash);

create table if not exists public.activity_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.activity_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null default 'player',
  display_name text not null default 'Player',
  body text not null,
  created_at timestamptz not null default now()
);

alter table public.activity_comments enable row level security;

drop policy if exists "activity_comments_select_all" on public.activity_comments;
drop policy if exists "activity_comments_insert_own" on public.activity_comments;
drop policy if exists "activity_comments_delete_own" on public.activity_comments;

create policy "activity_comments_select_all"
  on public.activity_comments for select
  using (true);

create policy "activity_comments_insert_own"
  on public.activity_comments for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "activity_comments_delete_own"
  on public.activity_comments for delete
  to authenticated
  using (auth.uid() = user_id);

create index if not exists idx_activity_comments_post_created
  on public.activity_comments (post_id, created_at asc);

create table if not exists public.activity_likes (
  post_id uuid not null references public.activity_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.activity_likes enable row level security;

drop policy if exists "activity_likes_select_all" on public.activity_likes;
drop policy if exists "activity_likes_insert_own" on public.activity_likes;
drop policy if exists "activity_likes_delete_own" on public.activity_likes;

create policy "activity_likes_select_all"
  on public.activity_likes for select
  using (true);

create policy "activity_likes_insert_own"
  on public.activity_likes for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "activity_likes_delete_own"
  on public.activity_likes for delete
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  following_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

alter table public.follows enable row level security;

drop policy if exists "follows_select_all" on public.follows;
drop policy if exists "follows_insert_own" on public.follows;
drop policy if exists "follows_delete_own" on public.follows;

create policy "follows_select_all"
  on public.follows for select
  using (true);

create policy "follows_insert_own"
  on public.follows for insert
  to authenticated
  with check (auth.uid() = follower_id);

create policy "follows_delete_own"
  on public.follows for delete
  to authenticated
  using (auth.uid() = follower_id);

-- Notify PostgREST schema cache to reload immediately
notify pgrst, 'reload schema';
