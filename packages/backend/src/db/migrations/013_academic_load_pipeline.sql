ALTER TABLE cntxt.students
  ADD COLUMN IF NOT EXISTS student_code text NOT NULL DEFAULT '';

CREATE TABLE cntxt.academic_loads (
  load_id uuid PRIMARY KEY,
  file_sha256 text NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by text NOT NULL,
  status text NOT NULL CHECK (status IN ('parsing', 'ready', 'invalid', 'applied', 'failed', 'legacy')),
  period_id text,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  applied_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  source_rows integer NOT NULL DEFAULT 0 CHECK (source_rows >= 0),
  accepted_rows integer NOT NULL DEFAULT 0 CHECK (accepted_rows >= 0),
  rejected_rows integer NOT NULL DEFAULT 0 CHECK (rejected_rows >= 0),
  warning_count integer NOT NULL DEFAULT 0 CHECK (warning_count >= 0),
  preview_fingerprint text,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  failure_reason text,
  progress_phase text NOT NULL DEFAULT 'receiving',
  progress_rows integer NOT NULL DEFAULT 0 CHECK (progress_rows >= 0)
);

CREATE INDEX academic_loads_history_idx
  ON cntxt.academic_loads (uploaded_at DESC, load_id);

INSERT INTO cntxt.academic_loads (
  load_id, file_sha256, uploaded_by, status, period_id, uploaded_at, applied_at,
  expires_at, source_rows, accepted_rows, rejected_rows, preview_fingerprint,
  summary, failure_reason, progress_phase, progress_rows
)
SELECT import_id, file_sha256, uploaded_by, 'legacy', period_id, uploaded_at, applied_at,
  expires_at, source_rows, valid_rows, error_rows, preview_fingerprint,
  summary || jsonb_build_object('legacyStatus', status,
    'legacyNotice', 'Importación histórica; vuelve a cargar el archivo para usar el nuevo proceso.'),
  failure_reason, 'archived', source_rows
FROM cntxt.academic_imports
ON CONFLICT (load_id) DO NOTHING;

CREATE TABLE cntxt.academic_load_students (
  load_id uuid NOT NULL REFERENCES cntxt.academic_loads(load_id) ON DELETE CASCADE,
  student_id text NOT NULL,
  student_code text NOT NULL DEFAULT '',
  student_first_name text NOT NULL DEFAULT '',
  student_last_name text NOT NULL DEFAULT '',
  student_email_institutional text NOT NULL DEFAULT '',
  source_rows integer NOT NULL CHECK (source_rows > 0),
  first_row_number integer NOT NULL CHECK (first_row_number > 1),
  PRIMARY KEY (load_id, student_id)
);

CREATE TABLE cntxt.academic_load_teachers (
  load_id uuid NOT NULL REFERENCES cntxt.academic_loads(load_id) ON DELETE CASCADE,
  teacher_id text NOT NULL,
  teacher_first_name text NOT NULL DEFAULT '',
  teacher_last_name text NOT NULL DEFAULT '',
  teacher_email_institutional text NOT NULL,
  source_rows integer NOT NULL CHECK (source_rows > 0),
  first_row_number integer NOT NULL CHECK (first_row_number > 1),
  PRIMARY KEY (load_id, teacher_id)
);

CREATE TABLE cntxt.academic_load_courses (
  load_id uuid NOT NULL REFERENCES cntxt.academic_loads(load_id) ON DELETE CASCADE,
  course_code text NOT NULL,
  internal_code text NOT NULL DEFAULT '',
  course_name text NOT NULL,
  course_alias text NOT NULL DEFAULT '',
  source_rows integer NOT NULL CHECK (source_rows > 0),
  first_row_number integer NOT NULL CHECK (first_row_number > 1),
  PRIMARY KEY (load_id, course_code)
);

CREATE TABLE cntxt.academic_load_groups (
  load_id uuid NOT NULL REFERENCES cntxt.academic_loads(load_id) ON DELETE CASCADE,
  period_id text NOT NULL,
  group_id text NOT NULL,
  course_code text NOT NULL,
  group_number text NOT NULL,
  teacher_id text,
  teacher_email_institutional_snapshot text NOT NULL DEFAULT '',
  teacher_first_name_snapshot text NOT NULL DEFAULT '',
  teacher_last_name_snapshot text NOT NULL DEFAULT '',
  schedule text NOT NULL DEFAULT '',
  shift text NOT NULL DEFAULT '',
  source_rows integer NOT NULL CHECK (source_rows > 0),
  first_row_number integer NOT NULL CHECK (first_row_number > 1),
  PRIMARY KEY (load_id, period_id, group_id)
);

CREATE TABLE cntxt.academic_load_enrollments (
  load_id uuid NOT NULL REFERENCES cntxt.academic_loads(load_id) ON DELETE CASCADE,
  period_id text NOT NULL,
  group_id text NOT NULL,
  student_id text NOT NULL,
  course_status text NOT NULL CHECK (course_status IN ('matriculada', 'cancelada')),
  source_rows integer NOT NULL CHECK (source_rows > 0),
  first_row_number integer NOT NULL CHECK (first_row_number > 1),
  PRIMARY KEY (load_id, period_id, group_id, student_id)
);

CREATE TABLE cntxt.academic_load_issues (
  load_id uuid NOT NULL REFERENCES cntxt.academic_loads(load_id) ON DELETE CASCADE,
  issue_key text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('error', 'warning')),
  scope text NOT NULL CHECK (scope IN ('file', 'row', 'entity')),
  entity_type text NOT NULL CHECK (entity_type IN ('student', 'teacher', 'course', 'group', 'enrollment', 'file')),
  entity_key jsonb NOT NULL DEFAULT '{}'::jsonb,
  row_number integer,
  affected_rows integer NOT NULL CHECK (affected_rows >= 0),
  code text NOT NULL,
  message text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (load_id, issue_key),
  CHECK (scope <> 'file' OR row_number IS NULL)
);

CREATE INDEX academic_load_issues_page_idx
  ON cntxt.academic_load_issues (load_id, severity, issue_key);

CREATE INDEX academic_load_groups_key_idx
  ON cntxt.academic_load_groups (load_id, period_id, group_id);

CREATE INDEX academic_load_enrollments_key_idx
  ON cntxt.academic_load_enrollments (load_id, period_id, group_id, student_id);
