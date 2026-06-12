-- Migration 016: Nuclear RLS fix
-- Dynamically drops EVERY policy on affected tables (no guessing names),
-- then rebuilds with SECURITY DEFINER functions to prevent recursion.

-- ─── STEP 1: Drop ALL policies on affected tables (by scanning pg_policies) ──

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
    AND tablename IN (
      'profiles','agencies','social_accounts',
      'license_keys','license_events','content_vault',
      'models','shifts','posts','revenue','employees'
    )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
    RAISE NOTICE 'Dropped policy % on %', r.policyname, r.tablename;
  END LOOP;
END $$;

-- ─── STEP 2: Create SECURITY DEFINER helper functions ─────────────────────────
-- These read from profiles WITHOUT triggering RLS, breaking the recursion loop.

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

-- ─── STEP 3: profiles ─────────────────────────────────────────────────────────

-- Own row access (auth.uid() only — zero subqueries, zero recursion)
CREATE POLICY "profiles_own_row"
  ON public.profiles FOR ALL
  USING  (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Same-agency members can read each other
CREATE POLICY "profiles_same_agency_read"
  ON public.profiles FOR SELECT
  USING (agency_id = public.get_my_agency_id());

-- Super admin sees everything
CREATE POLICY "profiles_super_admin"
  ON public.profiles FOR ALL
  USING  (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');

-- ─── STEP 4: agencies ─────────────────────────────────────────────────────────

CREATE POLICY "agencies_member_read"
  ON public.agencies FOR SELECT
  USING (id = public.get_my_agency_id());

CREATE POLICY "agencies_owner_write"
  ON public.agencies FOR ALL
  USING  (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY "agencies_super_admin"
  ON public.agencies FOR ALL
  USING  (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');

-- ─── STEP 5: social_accounts ─────────────────────────────────────────────────

CREATE POLICY "social_accounts_agency"
  ON public.social_accounts FOR ALL
  USING  (agency_id = public.get_my_agency_id())
  WITH CHECK (agency_id = public.get_my_agency_id());

CREATE POLICY "social_accounts_super_admin"
  ON public.social_accounts FOR ALL
  USING  (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');

-- ─── STEP 6: license_keys ────────────────────────────────────────────────────

-- Public read so validate_license RPC works for unauthenticated users
CREATE POLICY "license_keys_public_read"
  ON public.license_keys FOR SELECT
  USING (true);

CREATE POLICY "license_keys_super_admin_write"
  ON public.license_keys FOR ALL
  USING  (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');

-- ─── STEP 7: license_events ──────────────────────────────────────────────────

-- Validation RPCs insert events — allow anyone to insert
CREATE POLICY "license_events_insert"
  ON public.license_events FOR INSERT
  WITH CHECK (true);

CREATE POLICY "license_events_super_admin_read"
  ON public.license_events FOR SELECT
  USING (public.get_user_role() = 'super_admin');

-- ─── STEP 8: content_vault ───────────────────────────────────────────────────

CREATE POLICY "content_vault_agency"
  ON public.content_vault FOR ALL
  USING  (agency_id = public.get_my_agency_id())
  WITH CHECK (agency_id = public.get_my_agency_id());

CREATE POLICY "content_vault_super_admin"
  ON public.content_vault FOR ALL
  USING  (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');

-- ─── STEP 9: Other common tables (models, shifts, posts, revenue) ─────────────

DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['models','shifts','posts','revenue','employees'] LOOP
    -- Only create if the table exists
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL
         USING  (agency_id = public.get_my_agency_id())
         WITH CHECK (agency_id = public.get_my_agency_id())',
        tbl || '_agency', tbl
      );
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL
         USING  (public.get_user_role() = ''super_admin'')
         WITH CHECK (public.get_user_role() = ''super_admin'')',
        tbl || '_super_admin', tbl
      );
      RAISE NOTICE 'Rebuilt policies for %', tbl;
    END IF;
  END LOOP;
END $$;

-- ─── STEP 10: Verify — list all rebuilt policies ──────────────────────────────

SELECT tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;
