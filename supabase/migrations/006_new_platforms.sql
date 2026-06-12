-- ============================================================
-- Migration 006 — New platforms + bio link fields
-- Idempotent — safe to re-run
-- ============================================================

-- Drop old platform check if it exists
ALTER TABLE public.social_accounts DROP CONSTRAINT IF EXISTS social_accounts_platform_check;
ALTER TABLE public.social_accounts DROP CONSTRAINT IF EXISTS social_accounts_platform_check1;

-- Add all supported platforms
ALTER TABLE public.social_accounts ADD CONSTRAINT social_accounts_platform_check
  CHECK (platform IN ('instagram','tiktok','reddit','twitter','threads','youtube','snapchat','onlyfans','fansly'));

-- Bio link URL (GetMySocials, linkin.bio, beacons.ai, etc.)
ALTER TABLE public.social_accounts ADD COLUMN IF NOT EXISTS bio_link_url text;

-- Subscribers count (for OnlyFans / Fansly / YouTube)
ALTER TABLE public.social_accounts ADD COLUMN IF NOT EXISTS subscribers_count bigint;

-- Channel/profile URL for YouTube
ALTER TABLE public.social_accounts ADD COLUMN IF NOT EXISTS channel_url text;
