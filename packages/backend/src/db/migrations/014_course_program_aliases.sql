CREATE TABLE cntxt.course_aliases (
  course_code text NOT NULL REFERENCES cntxt.courses(course_code) ON UPDATE CASCADE ON DELETE CASCADE,
  program text NOT NULL DEFAULT '',
  department text NOT NULL DEFAULT '',
  course_alias text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (course_code, program, department, course_alias),
  CHECK (program <> '' OR department <> '' OR course_alias <> '')
);

INSERT INTO cntxt.course_aliases (course_code, course_alias)
SELECT course_code, course_alias
FROM cntxt.courses
WHERE course_alias <> ''
ON CONFLICT DO NOTHING;

CREATE TABLE cntxt.academic_load_course_aliases (
  load_id uuid NOT NULL REFERENCES cntxt.academic_loads(load_id) ON DELETE CASCADE,
  course_code text NOT NULL,
  program text NOT NULL DEFAULT '',
  department text NOT NULL DEFAULT '',
  course_alias text NOT NULL DEFAULT '',
  source_rows integer NOT NULL CHECK (source_rows > 0),
  first_row_number integer NOT NULL CHECK (first_row_number > 1),
  PRIMARY KEY (load_id, course_code, program, department, course_alias),
  CHECK (program <> '' OR department <> '' OR course_alias <> '')
);

CREATE INDEX academic_load_course_aliases_key_idx
  ON cntxt.academic_load_course_aliases (load_id, course_code);
