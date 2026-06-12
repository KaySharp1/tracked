-- Migration 010: Super admin RLS policies

-- Agencies: super_admin sees all
DROP POLICY IF EXISTS "super_admin_all_agencies" ON public.agencies;
CREATE POLICY "super_admin_all_agencies" ON public.agencies
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'super_admin')
  );

-- Profiles: own row always visible; super_admin sees all
DROP POLICY IF EXISTS "super_admin_all_profiles" ON public.profiles;
CREATE POLICY "super_admin_all_profiles" ON public.profiles
  FOR ALL USING (
    id = auth.uid() OR
    EXISTS (SELECT 1 FROM public.profiles p2 WHERE p2.id = auth.uid() AND p2.role = 'super_admin')
  );

-- License keys: super_admin can do everything (in addition to existing authenticated read policy)
DROP POLICY IF EXISTS "super_admin_all_licenses" ON public.license_keys;
CREATE POLICY "super_admin_all_licenses" ON public.license_keys
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'super_admin')
  );
