-- ============================================================
-- Migration 008 — License Key System
-- ============================================================

-- ── Table ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.license_keys (
  id               uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  key              text         UNIQUE NOT NULL,
  agency_id        uuid         REFERENCES public.agencies(id) ON DELETE SET NULL,
  plan             text         NOT NULL DEFAULT 'trial',
  status           text         NOT NULL DEFAULT 'active'
                                CHECK (status IN ('active','revoked','expired','suspended')),
  max_users        integer      NOT NULL DEFAULT 3,
  max_accounts     integer      NOT NULL DEFAULT 3,
  expires_at       timestamptz,
  activated_at     timestamptz,
  last_validated_at timestamptz,
  machine_id       text,
  notes            text,
  created_at       timestamptz  NOT NULL DEFAULT now(),
  created_by       text         NOT NULL DEFAULT 'system'
);

CREATE INDEX IF NOT EXISTS license_keys_key_idx       ON public.license_keys(key);
CREATE INDEX IF NOT EXISTS license_keys_agency_id_idx ON public.license_keys(agency_id);
CREATE INDEX IF NOT EXISTS license_keys_status_idx    ON public.license_keys(status);

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.license_keys ENABLE ROW LEVEL SECURITY;

-- Drop any pre-existing policies
DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT policyname FROM pg_policies
           WHERE schemaname = 'public' AND tablename = 'license_keys'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.license_keys', r.policyname);
  END LOOP;
END $$;

-- All authenticated users can read license_keys (needed for validation).
-- The validate_license() function controls what is returned.
CREATE POLICY "authenticated users can read license_keys"
  ON public.license_keys FOR SELECT
  TO authenticated
  USING (true);

-- ── Function: validate_license ────────────────────────────────────────────────
-- Called by the client via supabase.rpc('validate_license', {...})
-- Handles machine locking and updates last_validated_at in one round-trip.
CREATE OR REPLACE FUNCTION public.validate_license(
  p_key         TEXT,
  p_machine_id  TEXT DEFAULT NULL
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lic RECORD;
BEGIN
  SELECT * INTO lic FROM license_keys WHERE key = p_key;

  IF NOT FOUND THEN
    RETURN json_build_object('valid', false, 'reason', 'Key not found');
  END IF;

  IF lic.status = 'revoked' THEN
    RETURN json_build_object('valid', false, 'reason', 'License has been revoked');
  END IF;

  IF lic.status = 'suspended' THEN
    RETURN json_build_object('valid', false, 'reason', 'License has been suspended');
  END IF;

  IF lic.expires_at IS NOT NULL AND lic.expires_at < NOW() THEN
    UPDATE license_keys SET status = 'expired' WHERE id = lic.id;
    RETURN json_build_object('valid', false, 'reason', 'License has expired');
  END IF;

  -- Machine locking
  IF p_machine_id IS NOT NULL THEN
    IF lic.machine_id IS NULL THEN
      UPDATE license_keys
      SET machine_id        = p_machine_id,
          activated_at      = COALESCE(lic.activated_at, NOW()),
          last_validated_at = NOW()
      WHERE id = lic.id;
    ELSIF lic.machine_id <> p_machine_id THEN
      RETURN json_build_object('valid', false, 'reason', 'Key already in use on another device');
    ELSE
      UPDATE license_keys SET last_validated_at = NOW() WHERE id = lic.id;
    END IF;
  END IF;

  RETURN json_build_object(
    'valid',        true,
    'plan',         lic.plan,
    'expires_at',   lic.expires_at,
    'max_users',    lic.max_users,
    'max_accounts', lic.max_accounts,
    'agency_id',    lic.agency_id,
    'reason',       NULL
  );
END;
$$;

-- ── Function: create_trial_license ────────────────────────────────────────────
-- Called after agency signup to auto-generate a 14-day trial key.
CREATE OR REPLACE FUNCTION public.create_trial_license(
  p_agency_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_key TEXT;
  chars   TEXT := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  segment TEXT;
  i       INT;
  s       INT;
BEGIN
  new_key := 'OFMP';
  FOR s IN 1..4 LOOP
    segment := '';
    FOR i IN 1..4 LOOP
      segment := segment || substr(chars, floor(random() * length(chars) + 1)::int, 1);
    END LOOP;
    new_key := new_key || '-' || segment;
  END LOOP;

  INSERT INTO license_keys (key, agency_id, plan, status, max_users, max_accounts, expires_at, created_by)
  VALUES (new_key, p_agency_id, 'trial', 'active', 3, 3, NOW() + INTERVAL '14 days', 'system');

  RETURN new_key;
EXCEPTION WHEN unique_violation THEN
  RETURN public.create_trial_license(p_agency_id);
END;
$$;

-- ── Function: admin_generate_license ─────────────────────────────────────────
-- Used by the super-admin panel to generate new keys.
CREATE OR REPLACE FUNCTION public.admin_generate_license(
  p_plan         TEXT,
  p_max_users    INT,
  p_max_accounts INT,
  p_expires_at   TIMESTAMPTZ DEFAULT NULL,
  p_notes        TEXT        DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_key TEXT;
  chars   TEXT := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  segment TEXT;
  i       INT;
  s       INT;
BEGIN
  new_key := 'OFMP';
  FOR s IN 1..4 LOOP
    segment := '';
    FOR i IN 1..4 LOOP
      segment := segment || substr(chars, floor(random() * length(chars) + 1)::int, 1);
    END LOOP;
    new_key := new_key || '-' || segment;
  END LOOP;

  INSERT INTO license_keys (key, plan, max_users, max_accounts, expires_at, notes, created_by)
  VALUES (new_key, p_plan, p_max_users, p_max_accounts, p_expires_at, p_notes, 'admin');

  RETURN new_key;
EXCEPTION WHEN unique_violation THEN
  RETURN public.admin_generate_license(p_plan, p_max_users, p_max_accounts, p_expires_at, p_notes);
END;
$$;

-- ── Add super_admin role support to profiles ──────────────────────────────────
-- Add super_admin as valid role if the check constraint exists
DO $$ BEGIN
  ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
  ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check
    CHECK (role IN ('owner','manager','chatter','super_admin'));
EXCEPTION WHEN others THEN NULL; END $$;
