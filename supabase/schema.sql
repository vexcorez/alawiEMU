-- alawiEMU Production Schema Guard (Idempotent)
-- Safe to run in the Supabase SQL Editor on an existing project.
-- Adds optional multiplayer/Soul-Link tables (party_rooms, soul_links) and ensures constraints/indexes match production code.

-- 1. Profiles compatibility guards
alter table if exists public.profiles
  alter column favorite_consoles set default '{}'::text[],
  alter column favorite_games set default '{}'::text[],
  alter column companion_config set default '{"enabled":true,"minimized":true,"name":"Rex","hat":"none","heldItem":"handheld","variant":"sage","background":"bench","pose":"smile"}'::jsonb;

-- 2. Cloud ROM Vault unique constraint guard for upsert(onConflict: 'user_id,rom_hash')
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'cloud_rom_vault'
  ) and not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'cloud_rom_vault' and indexdef ilike '%(user_id, rom_hash)%'
  ) then
    create unique index if not exists cloud_rom_vault_user_rom_uidx on public.cloud_rom_vault (user_id, rom_hash);
  end if;
end $$;

-- 3. Save Slots unique constraint guard for upsert(onConflict: 'user_id,rom_hash,slot_number,save_type')
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'save_slots'
  ) then
    alter table public.save_slots
      add column if not exists slot_label text,
      add column if not exists storage_path text,
      add column if not exists thumbnail_data_url text;
    create unique index if not exists save_slots_user_slot_uidx
      on public.save_slots (user_id, rom_hash, slot_number, save_type);
  end if;
end $$;

-- 4. Party Rooms (Couch Co-op directory)
create table if not exists public.party_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  host_id uuid not null references auth.users(id) on delete cascade,
  host_username text not null,
  title text not null default 'Couch Co-Op Room',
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
create policy "party_rooms_select_authenticated"
  on public.party_rooms for select
  to authenticated, anon
  using (is_active = true or auth.uid() = host_id);

drop policy if exists "party_rooms_insert_own" on public.party_rooms;
create policy "party_rooms_insert_own"
  on public.party_rooms for insert
  to authenticated
  with check (auth.uid() = host_id);

drop policy if exists "party_rooms_update_own" on public.party_rooms;
create policy "party_rooms_update_own"
  on public.party_rooms for update
  to authenticated
  using (auth.uid() = host_id)
  with check (auth.uid() = host_id);

drop policy if exists "party_rooms_delete_own" on public.party_rooms;
create policy "party_rooms_delete_own"
  on public.party_rooms for delete
  to authenticated
  using (auth.uid() = host_id);

-- 5. Soul Links (Shared Pokemon encounter tracker)
create table if not exists public.soul_links (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique,
  host_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid references auth.users(id) on delete set null,
  rom_title text not null default 'Pokemon Soul Link',
  encounters jsonb not null default '[]'::jsonb,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.soul_links enable row level security;

drop policy if exists "soul_links_select_participants" on public.soul_links;
create policy "soul_links_select_participants"
  on public.soul_links for select
  to authenticated
  using (true);

drop policy if exists "soul_links_insert_host" on public.soul_links;
create policy "soul_links_insert_host"
  on public.soul_links for insert
  to authenticated
  with check (auth.uid() = host_id);

drop policy if exists "soul_links_update_participants" on public.soul_links;
create policy "soul_links_update_participants"
  on public.soul_links for update
  to authenticated
  using (auth.uid() = host_id or auth.uid() = partner_id)
  with check (auth.uid() = host_id or auth.uid() = partner_id);
