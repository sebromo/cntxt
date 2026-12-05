CREATE TABLE cntxt.academic_import_progress (
  import_id uuid PRIMARY KEY REFERENCES cntxt.academic_imports(import_id) ON DELETE CASCADE,
  phase text NOT NULL,
  processed_rows integer NOT NULL DEFAULT 0 CHECK (processed_rows >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);