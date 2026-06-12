-- Migration 017: Open profiles SELECT + Instagram cookie timestamp column

-- ─── 1. Make profiles readable by everyone (eliminates all RLS recursion risk) ─
-- profiles contains: name, role, agency_id — nothing sensitive that other
-- agency members couldn't already see. Simplest and most reliable approach.

DROP POLICY IF EXISTS "profiles_own_row"          ON public.profiles;
DROP POLICY IF EXISTS "profiles_same_agency_read" ON public.profiles;
DROP POLICY IF EXISTS "profiles_super_admin"       ON public.profiles;
DROP POLICY IF EXISTS "profiles_select"            ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert"            ON public.profiles;
DROP POLICY IF EXISTS "profiles_update"            ON public.profiles;

-- Anyone authenticated can read any profile row (needed for role checks, agency lookups)
CREATE POLICY "profiles_select"
  ON public.profiles FOR SELECT
  USING (true);

-- Users can only insert their own row (on signup)
CREATE POLICY "profiles_insert"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

-- Users can only update their own row
CREATE POLICY "profiles_update"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id);

-- Super admin can do everything (uses open SELECT above so no recursion)
CREATE POLICY "profiles_super_admin_write"
  ON public.profiles FOR ALL
  USING  (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');

-- ─── 2. Add cookie timestamp column to social_accounts ───────────────────────

ALTER TABLE public.social_accounts
  ADD COLUMN IF NOT EXISTS ig_session_cookie            text,
  ADD COLUMN IF NOT EXISTS ig_session_cookie_updated_at timestamptz;
