-- ============================================================
-- Migration 003 — Models, Revenue, Leaderboard
-- Idempotent — safe to re-run
-- ============================================================

-- ── models ───────────────────────────────────────────────────
create table if not exists public.models (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.models add column if not exists agency_id         uuid references public.agencies(id) on delete cascade;
alter table public.models add column if not exists name              text not null default '';
alter table public.models add column if not exists photo_url         text;
alter table public.models add column if not exists onlyfans_url      text;
alter table public.models add column if not exists fansly_url        text;
alter table public.models add column if not exists split_percentage  numeric(5,2) default 70;
alter table public.models add column if not exists agency_percentage numeric(5,2) default 30;
alter table public.models add column if not exists status            text default 'active';
alter table public.models add column if not exists notes             text;

create index if not exists models_agency_id_idx on public.models(agency_id);

-- Link social_accounts → models
alter table public.social_accounts add column if not exists model_id uuid references public.models(id) on delete set null;
create index if not exists social_accounts_model_id_idx on public.social_accounts(model_id);

-- ── revenue ──────────────────────────────────────────────────
create table if not exists public.revenue (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.revenue add column if not exists agency_id    uuid references public.agencies(id) on delete cascade;
alter table public.revenue add column if not exists model_id     uuid references public.models(id) on delete cascade;
alter table public.revenue add column if not exists platform     text not null default '';
alter table public.revenue add column if not exists gross_amount numeric(10,2) not null default 0;
alter table public.revenue add column if not exists model_cut    numeric(10,2);
alter table public.revenue add column if not exists agency_cut   numeric(10,2);
alter table public.revenue add column if not exists period_start date;
alter table public.revenue add column if not exists period_end   date;
alter table public.revenue add column if not exists notes        text;
alter table public.revenue add column if not exists logged_by    uuid references public.profiles(id) on delete set null;

create index if not exists revenue_agency_id_idx  on public.revenue(agency_id);
create index if not exists revenue_model_id_idx   on public.revenue(model_id);
create index if not exists revenue_created_at_idx on public.revenue(created_at desc);

-- ── revenue_chatter_attribution ──────────────────────────────
create table if not exists public.revenue_chatter_attribution (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.revenue_chatter_attribution add column if not exists revenue_id              uuid references public.revenue(id) on delete cascade;
alter table public.revenue_chatter_attribution add column if not exists chatter_id              uuid references public.profiles(id) on delete cascade;
alter table public.revenue_chatter_attribution add column if not exists contribution_percentage numeric(5,2);

create index if not exists rca_revenue_id_idx  on public.revenue_chatter_attribution(revenue_id);
create index if not exists rca_chatter_id_idx  on public.revenue_chatter_attribution(chatter_id);

-- ── RLS ──────────────────────────────────────────────────────
alter table public.models                      enable row level security;
alter table public.revenue                     enable row level security;
alter table public.revenue_chatter_attribution enable row level security;

-- Drop existing policies before recreating
do $$ declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('models','revenue','revenue_chatter_attribution')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- models
create policy "agency members select models"
  on public.models for select
  using (agency_id = public.get_my_agency_id());

create policy "agency members insert models"
  on public.models for insert
  with check (agency_id = public.get_my_agency_id());

create policy "agency members update models"
  on public.models for update
  using (agency_id = public.get_my_agency_id());

create policy "agency members delete models"
  on public.models for delete
  using (agency_id = public.get_my_agency_id());

-- revenue
create policy "agency members select revenue"
  on public.revenue for select
  using (agency_id = public.get_my_agency_id());

create policy "agency members insert revenue"
  on public.revenue for insert
  with check (agency_id = public.get_my_agency_id());

create policy "agency members update revenue"
  on public.revenue for update
  using (agency_id = public.get_my_agency_id());

create policy "agency members delete revenue"
  on public.revenue for delete
  using (agency_id = public.get_my_agency_id());

-- revenue_chatter_attribution (scoped via revenue join)
create policy "agency members select rca"
  on public.revenue_chatter_attribution for select
  using (revenue_id in (select id from public.revenue where agency_id = public.get_my_agency_id()));

create policy "agency members insert rca"
  on public.revenue_chatter_attribution for insert
  with check (revenue_id in (select id from public.revenue where agency_id = public.get_my_agency_id()));

create policy "agency members delete rca"
  on public.revenue_chatter_attribution for delete
  using (revenue_id in (select id from public.revenue where agency_id = public.get_my_agency_id()));
