ALTER TABLE cntxt.site_user_roles
  DROP CONSTRAINT site_user_roles_role_code_check;

ALTER TABLE cntxt.site_user_roles
  ADD CONSTRAINT site_user_roles_role_code_check
  CHECK (role_code IN ('teacher', 'student', 'administrative', 'guest'));
