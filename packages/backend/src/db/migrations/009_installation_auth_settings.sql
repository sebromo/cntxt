CREATE TABLE cntxt.installation_auth_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  auth_base_url text NOT NULL,
  allowed_origins text[] NOT NULL DEFAULT '{}',
  allowed_domains text[] NOT NULL DEFAULT '{}',
  password_enabled boolean NOT NULL DEFAULT true,
  google_client_id text NOT NULL DEFAULT '',
  google_client_secret_ciphertext text,
  settings_version integer NOT NULL DEFAULT 1 CHECK (settings_version > 0),
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (cardinality(allowed_origins) > 0),
  CHECK (cardinality(allowed_domains) > 0),
  CHECK (
    (google_client_id = '' AND google_client_secret_ciphertext IS NULL) OR
    (google_client_id <> '' AND google_client_secret_ciphertext IS NOT NULL)
  )
);