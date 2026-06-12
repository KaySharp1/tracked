-- Migration 015: Fix infinite recursion in profiles RLS
--
-- Root cause: policies on profiles (and other tables) used
--   EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'super_admin')
-- When Postgres evaluates that subquery it triggers profiles RLS again → infinite loop.
--
-- Fix: two SECURITY DEFINER functions that read profiles WITHOUT triggering RLS,
-- then all policies use those functions instead of direct subqueries.

-- ─── 1. Helper functions (bypass RLS via SECURITY DEFINER) ───────────────────

CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS TEXT
LANGUAGE SQL
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.get_my_agency_id()
RETURNS UUID
LANGUAGE SQL
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT agency_id FROM public.profiles WHERE id = auth.uid();
$$;

-- ─── 2. Rebuild profiles policies (no self-referencing subqueries) ────────────

-- Drop every known policy on profiles
DROP POLICY IF EXISTS "super_admin_all_profiles"                          ON public.profiles;
DROP POLICY IF EXISTS "Users can view own profile"                        ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile"                      ON public.profiles;
DROP POLICY IF EXISTS "Users can view profiles in same agency"            ON public.profiles;
DROP POLICY IF EXISTS "Agency members can view profiles"                  ON public.profiles;
DROP POLICY IF EXISTS "profiles_own_row"                                  ON public.profiles;
DROP POLICY IF EXISTS "profiles_super_admin"                              ON public.profiles;
DROP POLICY IF EXISTS "Allow users to read own profile"                   ON public.profiles;
DROP POLICY IF EXISTS "Allow users to update own profile"                 ON public.profiles;
DROP POLICY IF EXISTS "Agency members can read profiles"                  ON public.profiles;

-- Own row: read/write your own profile (auth.uid() only — no subquery)
CREATE POLICY "profiles_own_row"
  ON public.profiles FOR ALL
  USING  (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Same-agency members can read each other (uses SECURITY DEFINER function)
CREATE POLICY "profiles_same_agency_read"
  ON public.profiles FOR SELECT
  USING (agency_id = public.get_my_agency_id());

-- Super admin full access (uses SECURITY DEFINER function — no recursion)
CREATE POLICY "profiles_super_admin"
  ON public.profiles FOR ALL
  USING  (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');

-- ─── 3. Rebuild agencies policies ────────────────────────────────────────────

DROP POLICY IF EXISTS "super_admin_all_agencies"                          ON public.agencies;
DROP POLICY IF EXISTS "Agency owner can manage agency"                    ON public.agencies;
DROP POLICY IF EXISTS "Agency members can read agency"                    ON public.agencies;
DROP POLICY IF EXISTS "Users can view their agency"                       ON public.agencies;

CREATE POLICY "agencies_member_read"
  ON public.agencies FOR SELECT
  USING (id = public.get_my_agency_id());

CREATE POLICY "agencies_owner_write"
  ON public.agencies FOR ALL
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY "agencies_super_admin"
  ON public.agencies FOR ALL
  USING  (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');

-- ─── 4. Rebuild license_keys policies ────────────────────────────────────────

DROP POLICY IF EXISTS "super_admin_all_licenses"                          ON public.license_keys;
DROP POLICY IF EXISTS "allow license validation"                          ON public.license_keys;
DROP POLICY IF EXISTS "Allow license validation"                          ON public.license_keys;

-- Anyone can read a key row (needed for validate_license RPC)
CREATE POLICY "license_keys_public_read"
  ON public.license_keys FOR SELECT
  USING (true);

-- Only super_admin can insert/update/delete
CREATE POLICY "license_keys_super_admin_write"
  ON public.license_keys FOR ALL
  USING  (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');

-- ─── 5. Rebuild license_events policies ──────────────────────────────────────

DROP POLICY IF EXISTS "super_admin_all_license_events"                    ON public.license_events;
DROP POLICY IF EXISTS "Allow inserting license events"                    ON public.license_events;

-- Validation RPCs insert events — allow authenticated + anon inserts
CREATE POLICY "license_events_insert"
  ON public.license_events FOR INSERT
  WITH CHECK (true);

-- Only super_admin can read
CREATE POLICY "license_events_super_admin_read"
  ON public.license_events FOR SELECT
  USING (public.get_user_role() = 'super_admin');

-- ─── 6. Fix social_accounts policies (they also referenced profiles) ─────────

DROP POLICY IF EXISTS "Agency members can manage social accounts"         ON public.social_accounts;
DROP POLICY IF EXISTS "agency members can manage social accounts"         ON public.social_accounts;
DROP POLICY IF EXISTS "Users can manage their agency accounts"            ON public.social_accounts;

CREATE POLICY "social_accounts_agency_members"
  ON public.social_accounts FOR ALL
  USING  (agency_id = public.get_my_agency_id())
  WITH CHECK (agency_id = public.get_my_agency_id());

CREATE POLICY "social_accounts_super_admin"
  ON public.social_accounts FOR ALL
  USING  (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');

-- ─── 7. Fix content_vault policy ─────────────────────────────────────────────

DROP POLICY IF EXISTS "agency members can manage content vault"           ON public.content_vault;

CREATE POLICY "content_vault_agency_members"
  ON public.content_vault FOR ALL
  USING  (agency_id = public.get_my_agency_id())
  WITH CHECK (agency_id = public.get_my_agency_id());

CREATE POLICY "content_vault_super_admin"
  ON public.content_vault FOR ALL
  USING  (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');
