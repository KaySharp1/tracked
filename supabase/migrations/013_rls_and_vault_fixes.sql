-- Migration 013: Super-admin RLS bypass + content_vault INSERT fix

-- ─── 1. Super-admin bypass policies ─────────────────────────────────────────
-- These let a super_admin read/write every row in key tables.
-- The subquery approach works without a custom SQL function and survives RLS.

-- agencies
DROP POLICY IF EXISTS super_admin_all_agencies ON public.agencies;
CREATE POLICY super_admin_all_agencies ON public.agencies
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'super_admin')
  );

-- profiles
DROP POLICY IF EXISTS super_admin_all_profiles ON public.profiles;
CREATE POLICY super_admin_all_profiles ON public.profiles
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'super_admin')
  );

-- license_keys
DROP POLICY IF EXISTS super_admin_all_licenses ON public.license_keys;
CREATE POLICY super_admin_all_licenses ON public.license_keys
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'super_admin')
  );

-- license_events
DROP POLICY IF EXISTS super_admin_all_license_events ON public.license_events;
CREATE POLICY super_admin_all_license_events ON public.license_events
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'super_admin')
  );

-- ─── 2. Fix content_vault RLS: add WITH CHECK so INSERT works ───────────────
DROP POLICY IF EXISTS "agency members can manage content vault" ON public.content_vault;

CREATE POLICY "agency members can manage content vault"
  ON public.content_vault FOR ALL
  USING (
    agency_id IN (SELECT agency_id FROM public.profiles WHERE id = auth.uid())
  )
  WITH CHECK (
    agency_id IN (SELECT agency_id FROM public.profiles WHERE id = auth.uid())
  );
