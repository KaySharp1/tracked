-- ============================================================
-- Migration 005 — Account Notes / Activity Log
-- Idempotent — safe to re-run
-- ============================================================

create table if not exists public.account_notes (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.account_notes add column if not exists account_id uuid references public.social_accounts(id) on delete cascade;
alter table public.account_notes add column if not exists author_id  uuid references public.profiles(id) on delete set null;
alter table public.account_notes add column if not exists note       text not null default '';

create index if not exists account_notes_account_id_idx on public.account_notes(account_id);
create index if not exists account_notes_created_at_idx on public.account_notes(created_at desc);

alter table public.account_notes enable row level security;

do $$ declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename = 'account_notes'
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "agency members select account_notes"
  on public.account_notes for select
  using (account_id in (select id from public.social_accounts where agency_id = public.get_my_agency_id()));

create policy "agency members insert account_notes"
  on public.account_notes for insert
  with check (account_id in (select id from public.social_accounts where agency_id = public.get_my_agency_id()));

create policy "agency members delete account_notes"
  on public.account_notes for delete
  using (account_id in (select id from public.social_accounts where agency_id = public.get_my_agency_id()));
