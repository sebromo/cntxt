CREATE TABLE cntxt.site_user_roles (
  auth_user_id text NOT NULL,
  role_code text NOT NULL CHECK (role_code IN ('administrative', 'guest')),
  granted_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (auth_user_id, role_code)
);

CREATE TABLE cntxt.site_role_permissions (
  role_code text NOT NULL CHECK (role_code IN ('teacher', 'student', 'administrative', 'guest')),
  permission_code text NOT NULL CHECK (permission_code IN (
    'academic.import',
    'academic.manage',
    'project.register',
    'project.evaluate',
    'results.view_assigned',
    'results.view_own',
    'results.view_all',
    'team.submit',
    'team.choose',
    'guest.summary'
  )),
  PRIMARY KEY (role_code, permission_code)
);

INSERT INTO cntxt.site_role_permissions (role_code, permission_code) VALUES
  ('teacher', 'project.register'),
  ('teacher', 'project.evaluate'),
  ('teacher', 'results.view_assigned'),
  ('student', 'team.submit'),
  ('student', 'team.choose'),
  ('student', 'results.view_own'),
  ('administrative', 'academic.import'),
  ('administrative', 'academic.manage'),
  ('administrative', 'results.view_all'),
  ('guest', 'guest.summary');

CREATE TABLE cntxt.student_auth_links (
  auth_user_id text PRIMARY KEY,
  student_id text NOT NULL UNIQUE REFERENCES cntxt.students(student_id),
  linked_by text NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cntxt.project_team_memberships (
  project_id text NOT NULL,
  team_number integer NOT NULL,
  student_id text NOT NULL REFERENCES cntxt.students(student_id),
  selected_by text NOT NULL,
  selected_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, student_id),
  FOREIGN KEY (project_id, team_number)
    REFERENCES cntxt.project_teams(project_id, team_number) ON DELETE CASCADE
);

CREATE INDEX project_team_memberships_team_idx
  ON cntxt.project_team_memberships (project_id, team_number);

CREATE TABLE cntxt.team_submissions (
  project_id text NOT NULL,
  team_number integer NOT NULL,
  title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 150),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 3000),
  conclusions text NOT NULL DEFAULT '' CHECK (char_length(conclusions) <= 2000),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, team_number),
  FOREIGN KEY (project_id, team_number)
    REFERENCES cntxt.project_teams(project_id, team_number) ON DELETE CASCADE
);

CREATE TABLE cntxt.team_evaluations (
  project_id text NOT NULL,
  team_number integer NOT NULL,
  alignment_score smallint CHECK (alignment_score BETWEEN 0 AND 5),
  context_score smallint CHECK (context_score BETWEEN 0 AND 5),
  feasibility_score smallint CHECK (feasibility_score BETWEEN 0 AND 5),
  evidence_score smallint CHECK (evidence_score BETWEEN 0 AND 5),
  observations text NOT NULL DEFAULT '' CHECK (char_length(observations) <= 3000),
  evaluated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  published_by text,
  PRIMARY KEY (project_id, team_number),
  FOREIGN KEY (project_id, team_number)
    REFERENCES cntxt.project_teams(project_id, team_number) ON DELETE CASCADE,
  CHECK (
    (published_at IS NULL AND published_by IS NULL) OR
    (published_at IS NOT NULL AND published_by IS NOT NULL
      AND alignment_score IS NOT NULL
      AND context_score IS NOT NULL
      AND feasibility_score IS NOT NULL
      AND evidence_score IS NOT NULL)
  )
);

CREATE TABLE cntxt.guest_project_access (
  auth_user_id text NOT NULL,
  project_id text NOT NULL REFERENCES cntxt.classroom_projects(project_id) ON DELETE CASCADE,
  granted_by text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (auth_user_id, project_id)
);

CREATE INDEX guest_project_access_project_idx
  ON cntxt.guest_project_access (project_id, auth_user_id);
