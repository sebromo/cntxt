CREATE TABLE cntxt.admin_users (
  auth_user_id text PRIMARY KEY,
  granted_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cntxt.teacher_auth_links (
  teacher_id text PRIMARY KEY REFERENCES cntxt.teachers(teacher_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  auth_user_id text NOT NULL UNIQUE,
  provider_issuer text NOT NULL,
  provider_subject text NOT NULL,
  linked_by text NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_issuer, provider_subject)
);

CREATE TABLE cntxt.academic_overrides (
  entity_type text NOT NULL CHECK (entity_type IN ('teacher', 'student', 'course', 'group', 'enrollment')),
  period_id text NOT NULL DEFAULT '',
  entity_id text NOT NULL,
  related_id text NOT NULL DEFAULT '',
  field_name text NOT NULL,
  override_value text NOT NULL,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_type, period_id, entity_id, related_id, field_name),
  CHECK (
    (entity_type = 'teacher' AND period_id = '' AND related_id = '' AND field_name IN ('first_name', 'last_name', 'institutional_email')) OR
    (entity_type = 'student' AND period_id = '' AND related_id = '' AND field_name IN ('first_name', 'last_name')) OR
    (entity_type = 'course' AND period_id = '' AND related_id = '' AND field_name IN ('course_name', 'course_alias')) OR
    (entity_type = 'group' AND period_id <> '' AND related_id = '' AND field_name IN ('teacher_id', 'schedule', 'shift')) OR
    (entity_type = 'enrollment' AND period_id <> '' AND related_id <> '' AND field_name = 'course_status')
  )
);

CREATE TABLE cntxt.academic_imports (
  import_id uuid PRIMARY KEY,
  period_id text,
  file_sha256 text NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  status text NOT NULL CHECK (status IN ('parsing', 'ready', 'invalid', 'applied', 'failed')),
  uploaded_by text NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  applied_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  source_rows integer NOT NULL DEFAULT 0 CHECK (source_rows >= 0),
  valid_rows integer NOT NULL DEFAULT 0 CHECK (valid_rows >= 0),
  error_rows integer NOT NULL DEFAULT 0 CHECK (error_rows >= 0),
  preview_fingerprint text,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  failure_reason text
);

CREATE INDEX academic_imports_history_idx
  ON cntxt.academic_imports (uploaded_at DESC, import_id);

CREATE TABLE cntxt.academic_import_rows (
  import_id uuid NOT NULL REFERENCES cntxt.academic_imports(import_id) ON DELETE CASCADE,
  row_number integer NOT NULL CHECK (row_number > 1),
  period_id text,
  student_id text,
  student_first_name text,
  student_last_name text,
  internal_code text,
  course_code text,
  course_name text,
  course_alias text,
  group_id text,
  group_number text,
  shift text,
  schedule text,
  course_status text,
  teacher_id text,
  teacher_first_name text,
  teacher_last_name text,
  teacher_email_institutional text,
  row_errors jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(row_errors) = 'array'),
  PRIMARY KEY (import_id, row_number)
);

CREATE INDEX academic_import_rows_errors_idx
  ON cntxt.academic_import_rows (import_id, row_number)
  WHERE row_errors <> '[]'::jsonb;

CREATE TABLE cntxt.academic_admin_audit (
  audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_key jsonb NOT NULL DEFAULT '{}'::jsonb,
  field_name text,
  old_value text,
  new_value text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX academic_admin_audit_history_idx
  ON cntxt.academic_admin_audit (created_at DESC, audit_id DESC);
