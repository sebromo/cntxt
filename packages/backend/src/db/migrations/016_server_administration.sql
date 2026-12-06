DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT conname INTO constraint_name
  FROM pg_constraint
  WHERE conrelid = 'cntxt.installation_auth_settings'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%cardinality(allowed_domains)%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE cntxt.installation_auth_settings DROP CONSTRAINT %I', constraint_name);
  END IF;
END;
$$;

CREATE TABLE cntxt.server_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  support_contact text NOT NULL DEFAULT '',
  support_email text NOT NULL DEFAULT '',
  institutional_contact text NOT NULL DEFAULT '',
  session_lifetime_minutes integer NOT NULL DEFAULT 10080
    CHECK (session_lifetime_minutes BETWEEN 5 AND 43200),
  session_refresh_minutes integer NOT NULL DEFAULT 1440
    CHECK (session_refresh_minutes BETWEEN 1 AND 43200),
  maintenance_enabled boolean NOT NULL DEFAULT false,
  maintenance_message text NOT NULL DEFAULT 'CNTXT está en mantenimiento. Intenta de nuevo más tarde.',
  settings_version integer NOT NULL DEFAULT 1 CHECK (settings_version > 0),
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (session_refresh_minutes <= session_lifetime_minutes)
);
