-- Migration 014: Allow unauthenticated reads on license_keys for validation RPC
-- The validate_license() function is SECURITY DEFINER so it already bypasses RLS,
-- but adding this policy as a safety net ensures direct selects also work.

CREATE POLICY "allow license validation" ON public.license_keys
  FOR SELECT USING (true);
