INSERT INTO cntxt.academic_admin_audit
  (actor_user_id, action, entity_type, entity_key, field_name, old_value, new_value, created_at)
SELECT
  'migration:019_derived_academic_roles',
  'legacy_academic_role_assignment_archived',
  'user',
  jsonb_build_object('authUserId', auth_user_id),
  role_code,
  granted_by,
  created_at::text,
  created_at
FROM cntxt.site_user_roles
WHERE role_code IN ('teacher', 'student');

DELETE FROM cntxt.site_user_roles
WHERE role_code IN ('teacher', 'student');

ALTER TABLE cntxt.site_user_roles
  DROP CONSTRAINT site_user_roles_role_code_check;

ALTER TABLE cntxt.site_user_roles
  ADD CONSTRAINT site_user_roles_role_code_check
  CHECK (role_code IN ('administrative', 'guest'));
