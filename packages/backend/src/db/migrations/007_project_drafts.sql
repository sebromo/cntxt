CREATE TABLE cntxt.project_drafts (
  project_id text PRIMARY KEY,
  period_id text NOT NULL,
  enrollment_period_id text NOT NULL,
  group_id text NOT NULL,
  course_code text NOT NULL,
  teacher_id text NOT NULL,
  group_number text NOT NULL,
  status text NOT NULL DEFAULT 'Borrador' CHECK (status = 'Borrador'),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  UNIQUE (period_id, group_id),
  FOREIGN KEY (enrollment_period_id, group_id, course_code, teacher_id, group_number)
    REFERENCES cntxt.academic_groups(period_id, group_id, course_code, teacher_id, group_number)
);

CREATE INDEX project_drafts_teacher_idx
  ON cntxt.project_drafts (period_id, teacher_id, updated_at DESC);
