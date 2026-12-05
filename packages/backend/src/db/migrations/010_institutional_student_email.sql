ALTER TABLE cntxt.students
  ADD COLUMN IF NOT EXISTS student_email_institutional text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS students_institutional_email_lower_idx
  ON cntxt.students (lower(student_email_institutional))
  WHERE student_email_institutional <> '';
