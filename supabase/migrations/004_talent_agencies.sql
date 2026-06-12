-- ============================================================
-- Migration 004 — Talent Agencies
-- Idempotent — safe to re-run
-- ============================================================

-- ── talent_agencies ──────────────────────────────────────────
create table if not exists public.talent_agencies (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.talent_agencies add column if not exists agency_id uuid references public.agencies(id) on delete cascade;
alter table public.talent_agencies add column if not exists name      text not null default '';

create index if not exists talent_agencies_agency_id_idx on public.talent_agencies(agency_id);

-- Link models → talent_agencies (optional)
alter table public.models add column if not exists talent_agency_id uuid references public.talent_agencies(id) on delete set null;
create index if not exists models_talent_agency_id_idx on public.models(talent_agency_id);

-- ── RLS ──────────────────────────────────────────────────────
alter table public.talent_agencies enable row level security;

do $$ declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename = 'talent_agencies'
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "agency members select talent_agencies"
  on public.talent_agencies for select
  using (agency_id = public.get_my_agency_id());

create policy "agency members insert talent_agencies"
  on public.talent_agencies for insert
  with check (agency_id = public.get_my_agency_id());

create policy "agency members update talent_agencies"
  on public.talent_agencies for update
  using (agency_id = public.get_my_agency_id());

create policy "agency members delete talent_agencies"
  on public.talent_agencies for delete
  using (agency_id = public.get_my_agency_id());
