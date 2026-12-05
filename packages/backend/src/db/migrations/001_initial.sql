CREATE TABLE cntxt.periods (
  period_id text PRIMARY KEY,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cntxt.teachers (
  teacher_id text PRIMARY KEY,
  email text NOT NULL,
  first_name text NOT NULL DEFAULT '',
  last_name text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX teachers_email_lower_idx ON cntxt.teachers (lower(email));

CREATE TABLE cntxt.courses (
  course_code text PRIMARY KEY,
  internal_code text NOT NULL DEFAULT '',
  name text NOT NULL DEFAULT '',
  alias text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cntxt.academic_groups (
  period_id text NOT NULL REFERENCES cntxt.periods(period_id),
  group_id text NOT NULL,
  course_code text NOT NULL REFERENCES cntxt.courses(course_code),
  teacher_id text NOT NULL REFERENCES cntxt.teachers(teacher_id),
  group_number text NOT NULL,
  schedule text NOT NULL DEFAULT '',
  shift text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (period_id, group_id),
  UNIQUE (period_id, group_id, course_code, teacher_id, group_number)
);

CREATE INDEX academic_groups_teacher_idx
  ON cntxt.academic_groups (period_id, teacher_id, active);
CREATE INDEX academic_groups_course_idx
  ON cntxt.academic_groups (period_id, course_code, group_number);
CREATE INDEX courses_name_prefix_idx ON cntxt.courses (upper(name) text_pattern_ops);

CREATE TABLE cntxt.students (
  student_id text PRIMARY KEY,
  first_name text NOT NULL DEFAULT '',
  last_name text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cntxt.enrollments (
  period_id text NOT NULL,
  group_id text NOT NULL,
  student_id text NOT NULL REFERENCES cntxt.students(student_id),
  course_status text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (period_id, group_id, student_id),
  FOREIGN KEY (period_id, group_id)
    REFERENCES cntxt.academic_groups(period_id, group_id)
);

CREATE INDEX enrollments_student_idx
  ON cntxt.enrollments (period_id, student_id);

CREATE TABLE cntxt.curricula (
  course_code text PRIMARY KEY REFERENCES cntxt.courses(course_code),
  name text NOT NULL DEFAULT '',
  learning_outcome text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cntxt.curriculum_iras (
  course_code text NOT NULL REFERENCES cntxt.curricula(course_code),
  ira_id text NOT NULL,
  indicator text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (course_code, ira_id)
);

CREATE TABLE cntxt.catalog_items (
  category text NOT NULL CHECK (category IN (
    'product_evidence',
    'performance_evidence',
    'sample_modality',
    'research_line',
    'agenda',
    'project_context'
  )),
  item_id text NOT NULL,
  name text NOT NULL,
  group_inv text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (category, item_id)
);

CREATE TABLE cntxt.classroom_projects (
  project_id text PRIMARY KEY,
  period_id text NOT NULL,
  enrollment_period_id text NOT NULL,
  group_id text NOT NULL,
  course_code text NOT NULL,
  teacher_id text NOT NULL,
  group_number text NOT NULL,
  teacher_first_name_snapshot text NOT NULL DEFAULT '',
  teacher_last_name_snapshot text NOT NULL DEFAULT '',
  teacher_email_snapshot text NOT NULL,
  course_name_snapshot text NOT NULL DEFAULT '',
  program_snapshot text,
  data_authorized boolean NOT NULL CHECK (data_authorized),
  data_authorized_at timestamptz NOT NULL,
  title text NOT NULL,
  statement text NOT NULL,
  status text NOT NULL DEFAULT 'Enviado',
  sample_modality_category text NOT NULL DEFAULT 'sample_modality'
    CHECK (sample_modality_category = 'sample_modality'),
  sample_modality_id text NOT NULL,
  sample_modality_detail text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  UNIQUE (period_id, group_id),
  UNIQUE (project_id, course_code),
  UNIQUE (project_id, enrollment_period_id, group_id),
  FOREIGN KEY (enrollment_period_id, group_id, course_code, teacher_id, group_number)
    REFERENCES cntxt.academic_groups(period_id, group_id, course_code, teacher_id, group_number),
  FOREIGN KEY (teacher_id) REFERENCES cntxt.teachers(teacher_id),
  FOREIGN KEY (course_code) REFERENCES cntxt.courses(course_code),
  FOREIGN KEY (sample_modality_category, sample_modality_id)
    REFERENCES cntxt.catalog_items(category, item_id)
);

CREATE INDEX classroom_projects_teacher_idx
  ON cntxt.classroom_projects (period_id, teacher_id);

CREATE TABLE cntxt.project_iras (
  project_id text NOT NULL,
  course_code text NOT NULL,
  ira_id text NOT NULL,
  curriculum_ira_id text,
  indicator_snapshot text NOT NULL DEFAULT '',
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  PRIMARY KEY (project_id, ira_id),
  UNIQUE (project_id, ordinal),
  FOREIGN KEY (project_id, course_code)
    REFERENCES cntxt.classroom_projects(project_id, course_code) ON DELETE CASCADE,
  FOREIGN KEY (course_code, curriculum_ira_id)
    REFERENCES cntxt.curriculum_iras(course_code, ira_id)
);

CREATE TABLE cntxt.project_catalog_items (
  project_id text NOT NULL REFERENCES cntxt.classroom_projects(project_id) ON DELETE CASCADE,
  category text NOT NULL,
  item_id text NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  PRIMARY KEY (project_id, category, item_id),
  UNIQUE (project_id, category, ordinal),
  FOREIGN KEY (category, item_id)
    REFERENCES cntxt.catalog_items(category, item_id)
);

CREATE TABLE cntxt.project_teams (
  project_id text NOT NULL REFERENCES cntxt.classroom_projects(project_id) ON DELETE CASCADE,
  team_number integer NOT NULL CHECK (team_number BETWEEN 1 AND 999),
  title text NOT NULL,
  project_type text NOT NULL CHECK (project_type IN ('PA', 'PIA')),
  PRIMARY KEY (project_id, team_number)
);

CREATE TABLE cntxt.team_contexts (
  project_id text NOT NULL,
  team_number integer NOT NULL,
  category text NOT NULL DEFAULT 'project_context' CHECK (category = 'project_context'),
  context_id text NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  PRIMARY KEY (project_id, team_number, context_id),
  UNIQUE (project_id, team_number, ordinal),
  FOREIGN KEY (project_id, team_number)
    REFERENCES cntxt.project_teams(project_id, team_number) ON DELETE CASCADE,
  FOREIGN KEY (category, context_id)
    REFERENCES cntxt.catalog_items(category, item_id)
);

CREATE TABLE cntxt.team_integrations (
  project_id text NOT NULL,
  team_number integer NOT NULL,
  integration_period_id text NOT NULL,
  integration_group_id text NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  course_name_snapshot text NOT NULL DEFAULT '',
  teacher_first_name_snapshot text NOT NULL DEFAULT '',
  teacher_last_name_snapshot text NOT NULL DEFAULT '',
  PRIMARY KEY (project_id, team_number, integration_period_id, integration_group_id),
  UNIQUE (project_id, team_number, ordinal),
  FOREIGN KEY (project_id, team_number)
    REFERENCES cntxt.project_teams(project_id, team_number) ON DELETE CASCADE,
  FOREIGN KEY (integration_period_id, integration_group_id)
    REFERENCES cntxt.academic_groups(period_id, group_id)
);

CREATE TABLE cntxt.team_members (
  project_id text NOT NULL,
  period_id text NOT NULL,
  group_id text NOT NULL,
  team_number integer NOT NULL,
  student_id text NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  PRIMARY KEY (project_id, student_id),
  UNIQUE (project_id, team_number, ordinal),
  FOREIGN KEY (project_id, period_id, group_id)
    REFERENCES cntxt.classroom_projects(project_id, enrollment_period_id, group_id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, team_number)
    REFERENCES cntxt.project_teams(project_id, team_number) ON DELETE CASCADE,
  FOREIGN KEY (period_id, group_id, student_id)
    REFERENCES cntxt.enrollments(period_id, group_id, student_id)
);

CREATE INDEX team_members_enrollment_idx
  ON cntxt.team_members (period_id, group_id, student_id);
