-- ============================================================
-- Trackify Migration 002 — New columns for social_accounts
-- Run in: Supabase Dashboard → SQL Editor → New query → Run
-- Safe to re-run (uses ADD COLUMN IF NOT EXISTS)
-- ============================================================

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

-- Stored procedure used by lib/migrations.ts for automatic startup migrations
create or replace function public.migrate_social_accounts_v2()
returns void language plpgsql security definer as $$
begin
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
end;
$$;
