-- alawiEMU Migration: Automatic Profile Creation Trigger + Cross-Device Save Vault Upgrade
-- Run this entire script once in your Supabase Dashboard -> SQL Editor.
-- Safe and idempotent to re-run at any time.

-- 1. Allow hyphens in usernames (matches app validation: 3-24 chars, letters, numbers, underscores, hyphens)
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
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

-- 2. Automatically create a public.profiles row whenever ANY user signs up in auth.users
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

-- 3. Backfill public.profiles for any existing auth.users missing a profile row
insert into public.profiles (id, username, display_name, updated_at)
select
  u.id,
  left(
    regexp_replace(
      lower(coalesce(nullif(trim(u.raw_user_meta_data->>'username'), ''), split_part(coalesce(u.email, 'player'), '@', 1))),
      '[^a-zA-Z0-9_-]+',
      '_',
      'g'
    ),
    17
  ) || '_' || substr(replace(u.id::text, '-', ''), 1, 6),
  left(
    coalesce(nullif(trim(u.raw_user_meta_data->>'display_name'), ''), split_part(coalesce(u.email, 'player'), '@', 1), 'Player'),
    60
  ),
  now()
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;

-- 4. Ensure save_slots has all required columns for named slots, thumbnails, and large binary storage paths
alter table public.save_slots
  add column if not exists slot_label text not null default '',
  add column if not exists storage_path text,
  add column if not exists thumbnail_data_url text;

alter table public.save_slots
  alter column payload_base64 drop not null;

-- 5. Ensure private rom-saves storage bucket & owner-only RLS policies exist (supports up to 64 MB save states)
insert into storage.buckets (id, name, public, file_size_limit)
values ('rom-saves', 'rom-saves', false, 67108864)
on conflict (id) do update set
  public = false,
  file_size_limit = 67108864;

drop policy if exists "Users can manage their own save files" on storage.objects;
create policy "Users can manage their own save files"
  on storage.objects for all
  using (bucket_id = 'rom-saves' and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'rom-saves' and auth.uid()::text = (storage.foldername(name))[1]);
