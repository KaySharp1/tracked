-- ============================================================
-- Trackify Schema — idempotent, safe to re-run at any time
-- Run in: Supabase Dashboard → SQL Editor → New query → Run
-- ============================================================

-- ── 1. Tables ────────────────────────────────────────────────
-- We use CREATE TABLE IF NOT EXISTS with just the PK, then
-- ALTER TABLE ADD COLUMN IF NOT EXISTS for every other column.
-- This handles the case where tables already exist from a
-- previous run or from Supabase's own scaffolding.

-- agencies
create table if not exists public.agencies (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.agencies add column if not exists name      text not null default '';
alter table public.agencies add column if not exists slug      text;
alter table public.agencies add column if not exists owner_id  uuid references auth.users(id) on delete cascade;

-- profiles  (depends on agencies)
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists agency_id  uuid references public.agencies(id) on delete set null;
alter table public.profiles add column if not exists full_name  text;
alter table public.profiles add column if not exists email      text;
alter table public.profiles add column if not exists role       text not null default 'chatter';
alter table public.profiles add column if not exists online     boolean not null default false;
alter table public.profiles add column if not exists last_seen  timestamptz default now();

-- social_accounts  (depends on profiles)
create table if not exists public.social_accounts (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.social_accounts add column if not exists agency_id   uuid references public.agencies(id) on delete cascade;
alter table public.social_accounts add column if not exists platform    text not null default 'instagram';
alter table public.social_accounts add column if not exists handle      text not null default '';
alter table public.social_accounts add column if not exists status      text not null default 'active';
alter table public.social_accounts add column if not exists followers   text not null default '0';
alter table public.social_accounts add column if not exists growth_24h  text not null default '0';
alter table public.social_accounts add column if not exists growth_7d   text not null default '0';
alter table public.social_accounts add column if not exists posts_24h   integer not null default 0;
alter table public.social_accounts add column if not exists assigned_to             uuid references public.profiles(id) on delete set null;
-- New columns (migration 002)
alter table public.social_accounts add column if not exists total_views            bigint  default 0;
alter table public.social_accounts add column if not exists weekly_views           bigint  default 0;
alter table public.social_accounts add column if not exists most_viewed_post_url   text;
alter table public.social_accounts add column if not exists most_viewed_post_title text;
alter table public.social_accounts add column if not exists most_viewed_post_views bigint  default 0;
alter table public.social_accounts add column if not exists app_used               text;
alter table public.social_accounts add column if not exists content_type           text;
alter table public.social_accounts add column if not exists onlyfans_url           text;
alter table public.social_accounts add column if not exists fansly_url             text;
alter table public.social_accounts add column if not exists linktree_url           text;
alter table public.social_accounts add column if not exists likes_total            bigint  default 0;

-- shifts  (depends on profiles + social_accounts)
create table if not exists public.shifts (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.shifts add column if not exists agency_id   uuid references public.agencies(id) on delete cascade;
alter table public.shifts add column if not exists employee_id uuid references public.profiles(id) on delete set null;
alter table public.shifts add column if not exists account_id  uuid references public.social_accounts(id) on delete set null;
alter table public.shifts add column if not exists started_at  timestamptz not null default now();
alter table public.shifts add column if not exists ended_at    timestamptz;
alter table public.shifts add column if not exists status      text not null default 'active';

-- posts  (depends on profiles + social_accounts)
create table if not exists public.posts (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.posts add column if not exists agency_id  uuid references public.agencies(id) on delete cascade;
alter table public.posts add column if not exists account_id uuid references public.social_accounts(id) on delete set null;
alter table public.posts add column if not exists platform   text;
alter table public.posts add column if not exists type       text;
alter table public.posts add column if not exists notes      text;
alter table public.posts add column if not exists revenue    numeric(10,2) not null default 0;
alter table public.posts add column if not exists logged_by  uuid references public.profiles(id) on delete set null;

-- ── 2. Indexes ───────────────────────────────────────────────

create index if not exists profiles_agency_id_idx        on public.profiles(agency_id);
create index if not exists social_accounts_agency_id_idx on public.social_accounts(agency_id);
create index if not exists shifts_agency_id_idx          on public.shifts(agency_id);
create index if not exists shifts_status_idx             on public.shifts(status);
create index if not exists posts_agency_id_idx           on public.posts(agency_id);
create index if not exists posts_created_at_idx          on public.posts(created_at desc);

-- ── 3. Helper function ───────────────────────────────────────
-- Returns the current user's agency_id without a self-referential
-- subquery inside RLS policies (avoids infinite recursion on profiles).

create or replace function public.get_my_agency_id()
returns uuid
language sql
security definer
stable
set search_path = public
as $$
  select agency_id from public.profiles where id = auth.uid();
$$;

-- ── 4. Trigger: auto-create profile on new auth user ─────────

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, agency_id, role)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data->>'full_name',
      split_part(new.email, '@', 1)
    ),
    nullif(new.raw_user_meta_data->>'agency_id', '')::uuid,
    coalesce(new.raw_user_meta_data->>'role', 'chatter')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── 5. Row Level Security ─────────────────────────────────────

alter table public.agencies        enable row level security;
alter table public.profiles        enable row level security;
alter table public.social_accounts enable row level security;
alter table public.shifts          enable row level security;
alter table public.posts           enable row level security;

-- Drop old policies before recreating (makes this script re-runnable)
do $$ declare r record;
begin
  for r in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and tablename in ('agencies','profiles','social_accounts','shifts','posts')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- agencies
create policy "select own agency"
  on public.agencies for select
  using (id = public.get_my_agency_id());

create policy "insert own agency"
  on public.agencies for insert
  with check (owner_id = auth.uid());

create policy "owner can update agency"
  on public.agencies for update
  using (owner_id = auth.uid());

-- profiles
create policy "select agency profiles"
  on public.profiles for select
  using (id = auth.uid() or agency_id = public.get_my_agency_id());

create policy "insert own profile"
  on public.profiles for insert
  with check (id = auth.uid());

create policy "update own profile"
  on public.profiles for update
  using (id = auth.uid());

-- social_accounts
create policy "agency members select accounts"
  on public.social_accounts for select
  using (agency_id = public.get_my_agency_id());

create policy "agency members insert accounts"
  on public.social_accounts for insert
  with check (agency_id = public.get_my_agency_id());

create policy "agency members update accounts"
  on public.social_accounts for update
  using (agency_id = public.get_my_agency_id());

create policy "agency members delete accounts"
  on public.social_accounts for delete
  using (agency_id = public.get_my_agency_id());

-- shifts
create policy "agency members select shifts"
  on public.shifts for select
  using (agency_id = public.get_my_agency_id());

create policy "agency members insert shifts"
  on public.shifts for insert
  with check (agency_id = public.get_my_agency_id());

create policy "agency members update shifts"
  on public.shifts for update
  using (agency_id = public.get_my_agency_id());

-- posts
create policy "agency members select posts"
  on public.posts for select
  using (agency_id = public.get_my_agency_id());

create policy "agency members insert posts"
  on public.posts for insert
  with check (agency_id = public.get_my_agency_id());

create policy "agency members delete posts"
  on public.posts for delete
  using (agency_id = public.get_my_agency_id());

-- ── 6. follower_snapshots ─────────────────────────────────────────────────────

create table if not exists public.follower_snapshots (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.follower_snapshots add column if not exists account_id uuid references public.social_accounts(id) on delete cascade;
alter table public.follower_snapshots add column if not exists followers  bigint not null default 0;
alter table public.follower_snapshots add column if not exists following  bigint not null default 0;
alter table public.follower_snapshots add column if not exists posts      bigint not null default 0;
alter table public.follower_snapshots add column if not exists bio        text;
alter table public.follower_snapshots add column if not exists bio_link   text;

create index if not exists snapshots_account_id_idx on public.follower_snapshots(account_id);
create index if not exists snapshots_created_at_idx on public.follower_snapshots(created_at desc);

alter table public.follower_snapshots enable row level security;

do $$ declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename = 'follower_snapshots'
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "agency members select snapshots"
  on public.follower_snapshots for select
  using (account_id in (select id from public.social_accounts where agency_id = public.get_my_agency_id()));

create policy "agency members insert snapshots"
  on public.follower_snapshots for insert
  with check (account_id in (select id from public.social_accounts where agency_id = public.get_my_agency_id()));

create policy "agency members delete snapshots"
  on public.follower_snapshots for delete
  using (account_id in (select id from public.social_accounts where agency_id = public.get_my_agency_id()));

-- ── 7. oauth_tokens ───────────────────────────────────────────────────────────

create table if not exists public.oauth_tokens (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now()
);
alter table public.oauth_tokens add column if not exists account_id     uuid references public.social_accounts(id) on delete cascade;
alter table public.oauth_tokens add column if not exists platform       text not null default '';
alter table public.oauth_tokens add column if not exists access_token   text not null default '';
alter table public.oauth_tokens add column if not exists refresh_token  text;
alter table public.oauth_tokens add column if not exists expires_at     timestamptz;
alter table public.oauth_tokens add column if not exists scopes         text[];
alter table public.oauth_tokens add column if not exists raw_user_id    text;
alter table public.oauth_tokens add column if not exists updated_at     timestamptz default now();

create unique index if not exists oauth_tokens_account_platform_idx on public.oauth_tokens(account_id, platform);
create index if not exists oauth_tokens_platform_idx on public.oauth_tokens(platform);

alter table public.oauth_tokens enable row level security;

do $$ declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename = 'oauth_tokens'
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "agency members select oauth_tokens"
  on public.oauth_tokens for select
  using (account_id in (select id from public.social_accounts where agency_id = public.get_my_agency_id()));

create policy "agency members insert oauth_tokens"
  on public.oauth_tokens for insert
  with check (account_id in (select id from public.social_accounts where agency_id = public.get_my_agency_id()));

create policy "agency members update oauth_tokens"
  on public.oauth_tokens for update
  using (account_id in (select id from public.social_accounts where agency_id = public.get_my_agency_id()));

create policy "agency members delete oauth_tokens"
  on public.oauth_tokens for delete
  using (account_id in (select id from public.social_accounts where agency_id = public.get_my_agency_id()));
