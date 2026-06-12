-- ============================================================
-- Migration 018 — Multi-device license support
-- ============================================================

-- ── 1. license_devices table ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.license_devices (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  key         text        NOT NULL REFERENCES public.license_keys(key) ON DELETE CASCADE,
  device_id   text        NOT NULL,
  device_name text,                        -- "Chrome on Windows", "Safari on Mac"
  ip_address  text,
  first_seen  timestamptz NOT NULL DEFAULT now(),
  last_seen   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (key, device_id)
);

CREATE INDEX IF NOT EXISTS idx_ld_key       ON public.license_devices(key);
CREATE INDEX IF NOT EXISTS idx_ld_device_id ON public.license_devices(device_id);
CREATE INDEX IF NOT EXISTS idx_ld_last_seen ON public.license_devices(last_seen DESC);

ALTER TABLE public.license_devices ENABLE ROW LEVEL SECURITY;

-- Super admins can manage all device records
DROP POLICY IF EXISTS "super_admin_all_devices" ON public.license_devices;
CREATE POLICY "super_admin_all_devices" ON public.license_devices FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'super_admin'));

-- Agency owners can see devices for their own license
DROP POLICY IF EXISTS "agency_read_own_devices" ON public.license_devices;
CREATE POLICY "agency_read_own_devices" ON public.license_devices FOR SELECT
  TO authenticated
  USING (
    key IN (
      SELECT license_key FROM public.profiles WHERE id = auth.uid()
    )
  );

-- ── 2. Add max_devices column to license_keys ─────────────────────────────────
ALTER TABLE public.license_keys ADD COLUMN IF NOT EXISTS max_devices INT NOT NULL DEFAULT 3;

-- Update plan defaults
UPDATE public.license_keys SET max_devices = CASE plan
  WHEN 'trial'      THEN 2
  WHEN 'starter'    THEN 3
  WHEN 'pro'        THEN 5
  WHEN 'enterprise' THEN 999
  ELSE 3
END WHERE max_devices = 3;

-- ── 3. Updated validate_license — multi-device support ───────────────────────
CREATE OR REPLACE FUNCTION public.validate_license(
  p_key        TEXT,
  p_machine_id TEXT DEFAULT NULL,
  p_device_name TEXT DEFAULT NULL
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lic          RECORD;
  device_count INT;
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

  -- Multi-device tracking
  IF p_machine_id IS NOT NULL THEN
    -- Check if this device is already registered
    IF EXISTS (SELECT 1 FROM license_devices WHERE key = p_key AND device_id = p_machine_id) THEN
      -- Known device — update last_seen
      UPDATE license_devices
      SET last_seen   = NOW(),
          device_name = COALESCE(p_device_name, device_name)
      WHERE key = p_key AND device_id = p_machine_id;
    ELSE
      -- New device — check limit (skip for enterprise/unlimited)
      IF lic.max_devices > 0 AND lic.max_devices <> 999 THEN
        SELECT COUNT(*) INTO device_count FROM license_devices WHERE key = p_key;
        IF device_count >= lic.max_devices THEN
          INSERT INTO license_events (key, agency_id, event_type, details)
          VALUES (p_key, lic.agency_id, 'limit_reached', 'Device limit reached (' || lic.max_devices || ')');
          RETURN json_build_object(
            'valid',  false,
            'reason', 'Device limit reached (' || lic.max_devices || ' devices). Remove a device first.',
            'max_devices', lic.max_devices
          );
        END IF;
      END IF;

      INSERT INTO license_devices (key, device_id, device_name)
      VALUES (p_key, p_machine_id, p_device_name)
      ON CONFLICT (key, device_id) DO UPDATE
        SET last_seen = NOW(), device_name = EXCLUDED.device_name;
    END IF;

    -- Also update legacy machine_id on license_keys for compatibility
    UPDATE license_keys SET machine_id = p_machine_id, last_validated_at = NOW() WHERE id = lic.id;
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
    'max_devices',  lic.max_devices,
    'agency_id',    lic.agency_id,
    'reason',       NULL
  );
END;
$$;

-- ── 4. admin_revoke_device — lets admins remove a specific device ─────────────
CREATE OR REPLACE FUNCTION public.admin_revoke_device(
  p_key       TEXT,
  p_device_id TEXT
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM license_devices WHERE key = p_key AND device_id = p_device_id;
  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'reason', 'Device not found');
  END IF;
  INSERT INTO license_events (key, event_type, details)
  VALUES (p_key, 'revoked', 'Device removed: ' || p_device_id);
  RETURN json_build_object('success', true);
END;
$$;

-- ── 5. Update admin_generate_license to set max_devices ──────────────────────
CREATE OR REPLACE FUNCTION public.admin_generate_license(
  p_plan         TEXT,
  p_max_users    INT         DEFAULT NULL,
  p_max_accounts INT         DEFAULT NULL,
  p_max_devices  INT         DEFAULT NULL,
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
  v_max_devices  INT;
  v_expires_at   TIMESTAMPTZ;
BEGIN
  CASE p_plan
    WHEN 'trial' THEN
      v_max_users    := COALESCE(p_max_users, 5);
      v_max_accounts := COALESCE(p_max_accounts, 3);
      v_max_devices  := COALESCE(p_max_devices, 2);
      v_expires_at   := COALESCE(p_expires_at, NOW() + INTERVAL '14 days');
    WHEN 'starter' THEN
      v_max_users    := COALESCE(p_max_users, 10);
      v_max_accounts := COALESCE(p_max_accounts, 10);
      v_max_devices  := COALESCE(p_max_devices, 3);
      v_expires_at   := COALESCE(p_expires_at, NOW() + INTERVAL '30 days');
    WHEN 'pro' THEN
      v_max_users    := COALESCE(p_max_users, 25);
      v_max_accounts := COALESCE(p_max_accounts, 25);
      v_max_devices  := COALESCE(p_max_devices, 5);
      v_expires_at   := COALESCE(p_expires_at, NOW() + INTERVAL '90 days');
    WHEN 'enterprise' THEN
      v_max_users    := COALESCE(p_max_users, 999);
      v_max_accounts := COALESCE(p_max_accounts, 999);
      v_max_devices  := COALESCE(p_max_devices, 999);
      v_expires_at   := p_expires_at;
    ELSE
      v_max_users    := COALESCE(p_max_users, 5);
      v_max_accounts := COALESCE(p_max_accounts, 3);
      v_max_devices  := COALESCE(p_max_devices, 3);
      v_expires_at   := p_expires_at;
  END CASE;

  new_key := '';
  FOR s IN 1..4 LOOP
    segment := '';
    FOR i IN 1..4 LOOP
      segment := segment || substr(chars, floor(random() * length(chars) + 1)::int, 1);
    END LOOP;
    IF s > 1 THEN new_key := new_key || '-'; END IF;
    new_key := new_key || segment;
  END LOOP;

  INSERT INTO license_keys (key, plan, max_users, max_accounts, max_devices, expires_at, notes, created_by)
  VALUES (new_key, p_plan, v_max_users, v_max_accounts, v_max_devices, v_expires_at, p_notes, 'admin');

  RETURN new_key;
EXCEPTION WHEN unique_violation THEN
  RETURN public.admin_generate_license(p_plan, p_max_users, p_max_accounts, p_max_devices, p_expires_at, p_notes);
END;
$$;
