-- ============================================================
-- Migration 012 — License System Improvements
-- ============================================================

-- ── 1. License key stored on profiles ────────────────────────────────────────
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS license_key TEXT;
CREATE INDEX IF NOT EXISTS idx_profiles_license_key ON public.profiles(license_key);

-- ── 2. License events audit table ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.license_events (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  key         text        NOT NULL,
  agency_id   uuid        REFERENCES public.agencies(id) ON DELETE SET NULL,
  event_type  text        NOT NULL
                          CHECK (event_type IN ('activated','validated','failed','revoked','expired','limit_reached')),
  details     text,
  ip_address  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_license_events_key    ON public.license_events(key);
CREATE INDEX IF NOT EXISTS idx_license_events_type   ON public.license_events(event_type);
CREATE INDEX IF NOT EXISTS idx_license_events_time   ON public.license_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_license_events_agency ON public.license_events(agency_id);

ALTER TABLE public.license_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "super_admin_all_events" ON public.license_events;
CREATE POLICY "super_admin_all_events" ON public.license_events FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'super_admin')
  );

-- ── 3. Update license_keys defaults ──────────────────────────────────────────
ALTER TABLE public.license_keys ALTER COLUMN max_accounts SET DEFAULT 3;
ALTER TABLE public.license_keys ALTER COLUMN max_users    SET DEFAULT 5;

-- ── 4. Updated validate_license — logs events, skips machine-lock for ∞ keys ─
CREATE OR REPLACE FUNCTION public.validate_license(
  p_key        TEXT,
  p_machine_id TEXT DEFAULT NULL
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
    INSERT INTO license_events (key, event_type, details)
    VALUES (p_key, 'failed', 'Key not found');
    RETURN json_build_object('valid', false, 'reason', 'Key not found');
  END IF;

  IF lic.status = 'revoked' THEN
    INSERT INTO license_events (key, agency_id, event_type, details)
    VALUES (p_key, lic.agency_id, 'failed', 'License revoked');
    RETURN json_build_object('valid', false, 'reason', 'License has been revoked');
  END IF;

  IF lic.status = 'suspended' THEN
    INSERT INTO license_events (key, agency_id, event_type, details)
    VALUES (p_key, lic.agency_id, 'failed', 'License suspended');
    RETURN json_build_object('valid', false, 'reason', 'License has been suspended');
  END IF;

  IF lic.expires_at IS NOT NULL AND lic.expires_at < NOW() THEN
    UPDATE license_keys SET status = 'expired' WHERE id = lic.id;
    INSERT INTO license_events (key, agency_id, event_type, details)
    VALUES (p_key, lic.agency_id, 'expired', 'License expired at ' || lic.expires_at::text);
    RETURN json_build_object('valid', false, 'reason', 'License has expired');
  END IF;

  -- Machine locking: skip entirely for unlimited keys (max_users = -1 or max_accounts = -1)
  IF p_machine_id IS NOT NULL AND lic.max_users <> -1 AND lic.max_accounts <> -1 THEN
    IF lic.machine_id IS NULL THEN
      UPDATE license_keys
      SET machine_id        = p_machine_id,
          activated_at      = COALESCE(lic.activated_at, NOW()),
          last_validated_at = NOW()
      WHERE id = lic.id;
    ELSIF lic.machine_id <> p_machine_id THEN
      INSERT INTO license_events (key, agency_id, event_type, details)
      VALUES (p_key, lic.agency_id, 'failed', 'Machine ID mismatch');
      RETURN json_build_object('valid', false, 'reason', 'Key already in use on another device');
    ELSE
      UPDATE license_keys SET last_validated_at = NOW() WHERE id = lic.id;
    END IF;
  ELSE
    UPDATE license_keys SET last_validated_at = NOW() WHERE id = lic.id;
  END IF;

  INSERT INTO license_events (key, agency_id, event_type, details)
  VALUES (p_key, lic.agency_id, 'validated', 'plan=' || lic.plan);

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

-- ── 5. link_license_to_agency — binds a key to a user's agency post-login ────
CREATE OR REPLACE FUNCTION public.link_license_to_agency(
  p_key     TEXT,
  p_user_id UUID
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lic  RECORD;
  prof RECORD;
BEGIN
  SELECT * INTO lic FROM license_keys WHERE key = p_key AND status = 'active';
  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'reason', 'License not found or inactive');
  END IF;

  SELECT * INTO prof FROM profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'reason', 'Profile not found');
  END IF;

  -- Reject if key is already linked to a different agency
  IF lic.agency_id IS NOT NULL AND prof.agency_id IS NOT NULL
     AND lic.agency_id <> prof.agency_id THEN
    RETURN json_build_object('success', false, 'reason', 'License already linked to another agency');
  END IF;

  -- Link the key to the agency
  UPDATE license_keys
  SET agency_id    = COALESCE(prof.agency_id, lic.agency_id),
      activated_at = COALESCE(lic.activated_at, NOW())
  WHERE key = p_key;

  -- Store key on the user's profile
  UPDATE profiles SET license_key = p_key WHERE id = p_user_id;

  INSERT INTO license_events (key, agency_id, event_type, details)
  VALUES (p_key, COALESCE(prof.agency_id, lic.agency_id), 'activated',
          'Linked to user ' || p_user_id::text);

  RETURN json_build_object('success', true);
END;
$$;

-- ── 6. Updated admin_generate_license with plan-based defaults ───────────────
CREATE OR REPLACE FUNCTION public.admin_generate_license(
  p_plan         TEXT,
  p_max_users    INT         DEFAULT NULL,
  p_max_accounts INT         DEFAULT NULL,
  p_expires_at   TIMESTAMPTZ DEFAULT NULL,
  p_notes        TEXT        DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_key        TEXT;
  chars          TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  segment        TEXT;
  i              INT;
  s              INT;
  v_max_users    INT;
  v_max_accounts INT;
  v_expires_at   TIMESTAMPTZ;
BEGIN
  -- Plan-based defaults
  CASE p_plan
    WHEN 'trial'      THEN
      v_max_users    := COALESCE(p_max_users,    5);
      v_max_accounts := COALESCE(p_max_accounts, 3);
      v_expires_at   := COALESCE(p_expires_at,   NOW() + INTERVAL '14 days');
    WHEN 'starter'    THEN
      v_max_users    := COALESCE(p_max_users,    10);
      v_max_accounts := COALESCE(p_max_accounts, 10);
      v_expires_at   := COALESCE(p_expires_at,   NOW() + INTERVAL '30 days');
    WHEN 'pro'        THEN
      v_max_users    := COALESCE(p_max_users,    25);
      v_max_accounts := COALESCE(p_max_accounts, 25);
      v_expires_at   := COALESCE(p_expires_at,   NOW() + INTERVAL '90 days');
    WHEN 'enterprise' THEN
      v_max_users    := COALESCE(p_max_users,    999);
      v_max_accounts := COALESCE(p_max_accounts, 999);
      v_expires_at   := p_expires_at;  -- NULL = lifetime
    ELSE
      v_max_users    := COALESCE(p_max_users,    5);
      v_max_accounts := COALESCE(p_max_accounts, 3);
      v_expires_at   := p_expires_at;
  END CASE;

  -- Generate key: XXXX-XXXX-XXXX-XXXX (unambiguous chars only)
  new_key := '';
  FOR s IN 1..4 LOOP
    segment := '';
    FOR i IN 1..4 LOOP
      segment := segment || substr(chars, floor(random() * length(chars) + 1)::int, 1);
    END LOOP;
    IF s > 1 THEN new_key := new_key || '-'; END IF;
    new_key := new_key || segment;
  END LOOP;

  INSERT INTO license_keys (key, plan, max_users, max_accounts, expires_at, notes, created_by)
  VALUES (new_key, p_plan, v_max_users, v_max_accounts, v_expires_at, p_notes, 'admin');

  RETURN new_key;
EXCEPTION WHEN unique_violation THEN
  RETURN public.admin_generate_license(p_plan, p_max_users, p_max_accounts, p_expires_at, p_notes);
END;
$$;
