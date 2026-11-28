-- alawiEMU Complete Database Fix: Username Login, Auto-Profiles, Cloud ROM Vault & Cloud Save Vault
-- Run this ENTIRE script once in Supabase Dashboard -> SQL Editor.
-- Safe and idempotent to run multiple times.

-- 1. Confirm any existing unconfirmed accounts so they can log in immediately on all devices
update auth.users
set email_confirmed_at = coalesce(email_confirmed_at, now())
where email_confirmed_at is null;

-- 2. Allow hyphens in usernames (matches app validation: 3-24 chars, letters, numbers, _, -)
do $$
declare c_name text;
begin
  for c_name in
    select conname from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%username%'
  loop
    execute format('alter table public.profiles drop constraint %I', c_name);
  end loop;
end $$;

alter table public.profiles
  add constraint profiles_username_format_check
  check (username is null or (length(username) between 3 and 24 and username ~ '^[a-zA-Z0-9_-]+$'));

-- 3. Automatically create a public.profiles row whenever any user signs up in auth.users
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

-- 4. Backfill missing profiles cleanly (keeps exact username without random suffix unless taken)
do $$
declare
  u record;
  raw_name text;
  raw_user text;
  clean_user text;
begin
  for u in
    select au.id, au.email, au.raw_user_meta_data
    from auth.users au
    left join public.profiles p on p.id = au.id
    where p.id is null
  loop
    raw_name := coalesce(
      nullif(trim(u.raw_user_meta_data->>'display_name'), ''),
      split_part(coalesce(u.email, 'player'), '@', 1),
      'Player'
    );
    raw_user := lower(
      regexp_replace(
        coalesce(nullif(trim(u.raw_user_meta_data->>'username'), ''), raw_name),
        '[^a-zA-Z0-9_-]+',
        '_',
        'g'
      )
    );
    clean_user := left(trim(both '_-' from raw_user), 20);
    if length(clean_user) < 3 then
      clean_user := 'player_' || substr(replace(u.id::text, '-', ''), 1, 6);
    end if;
    if exists (select 1 from public.profiles where lower(username) = lower(clean_user) and id <> u.id) then
      clean_user := left(clean_user, 17) || '_' || substr(replace(u.id::text, '-', ''), 1, 6);
    end if;

    insert into public.profiles (id, username, display_name, updated_at)
    values (u.id, clean_user, left(raw_name, 60), now())
    on conflict (id) do nothing;
  end loop;
end $$;

-- 5. Username / display-name -> email resolver RPC (enables username login on all devices without service key)
create or replace function public.resolve_login_email(p_identifier text)
returns text
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  clean_id text;
  matched_email text;
  match_count integer;
begin
  clean_id := lower(trim(leading '@' from trim(coalesce(p_identifier, ''))));
  if length(clean_id) < 2 then
    return null;
  end if;

  -- Direct email lookup
  if position('@' in clean_id) > 0 then
    select u.email into matched_email
    from auth.users u
    where lower(u.email) = clean_id
    limit 1;
    return matched_email;
  end if;

  -- 1) Exact username match
  select u.email into matched_email
  from public.profiles p
  join auth.users u on u.id = p.id
  where lower(p.username) = clean_id
  limit 1;
  if matched_email is not null then
    return matched_email;
  end if;

  -- 2) Auto-suffixed legacy backfill match (e.g. "alawi_3f9a1b" -> "alawi") if unambiguous
  select count(*) into match_count
  from public.profiles p
  where lower(p.username) like clean_id || '_%';
  if match_count = 1 then
    select u.email into matched_email
    from public.profiles p
    join auth.users u on u.id = p.id
    where lower(p.username) like clean_id || '_%'
    limit 1;
    return matched_email;
  end if;

  -- 3) Exact display_name match if unambiguous
  select count(*) into match_count
  from public.profiles p
  where lower(p.display_name) = clean_id;
  if match_count = 1 then
    select u.email into matched_email
    from public.profiles p
    join auth.users u on u.id = p.id
    where lower(p.display_name) = clean_id
    limit 1;
    return matched_email;
  end if;

  -- 4) Email local-part match if unambiguous
  select count(*) into match_count
  from auth.users u
  where lower(split_part(u.email, '@', 1)) = clean_id;
  if match_count = 1 then
    select u.email into matched_email
    from auth.users u
    where lower(split_part(u.email, '@', 1)) = clean_id
    limit 1;
    return matched_email;
  end if;

  return null;
end;
$$;

grant execute on function public.resolve_login_email(text) to anon, authenticated;

-- 6. Cloud Save Vault table columns & private rom-saves storage bucket
alter table public.save_slots
  add column if not exists slot_label text not null default '',
  add column if not exists storage_path text,
  add column if not exists thumbnail_data_url text;

alter table public.save_slots
  alter column payload_base64 drop not null;

insert into storage.buckets (id, name, public, file_size_limit)
values ('rom-saves', 'rom-saves', false, null)
on conflict (id) do update set public = false, file_size_limit = null;

drop policy if exists "Users can manage their own save files" on storage.objects;
create policy "Users can manage their own save files"
  on storage.objects for all
  to authenticated
  using (bucket_id = 'rom-saves' and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'rom-saves' and auth.uid()::text = (storage.foldername(name))[1]);

-- 7. Private Cloud ROM Vault table + rom-binaries storage bucket + owner-only RLS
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

drop policy if exists "Users manage only their own private cloud ROMs" on public.cloud_rom_vault;
create policy "Users manage only their own private cloud ROMs"
  on public.cloud_rom_vault for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

insert into storage.buckets (id, name, public, file_size_limit)
values ('rom-binaries', 'rom-binaries', false, null)
on conflict (id) do update set public = false, file_size_limit = null;

drop policy if exists "Users can manage their own private ROM binaries" on storage.objects;
create policy "Users can manage their own private ROM binaries"
  on storage.objects for all
  to authenticated
  using (bucket_id = 'rom-binaries' and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'rom-binaries' and auth.uid()::text = (storage.foldername(name))[1]);
