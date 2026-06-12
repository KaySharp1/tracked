-- Migration 009: Instagram session cookie column
ALTER TABLE public.social_accounts
  ADD COLUMN IF NOT EXISTS ig_session_cookie text;
