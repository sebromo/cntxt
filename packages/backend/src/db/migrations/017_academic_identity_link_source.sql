ALTER TABLE cntxt.teacher_auth_links
  ADD COLUMN link_source text NOT NULL DEFAULT 'manual'
  CHECK (link_source IN ('manual', 'automatic'));

ALTER TABLE cntxt.student_auth_links
  ADD COLUMN link_source text NOT NULL DEFAULT 'manual'
  CHECK (link_source IN ('manual', 'automatic'));
