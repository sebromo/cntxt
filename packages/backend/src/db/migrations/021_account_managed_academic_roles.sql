ALTER TABLE cntxt.site_user_roles
  DROP CONSTRAINT site_user_roles_role_code_check;

ALTER TABLE cntxt.site_user_roles
  ADD CONSTRAINT site_user_roles_role_code_check
  CHECK (role_code IN ('teacher', 'student', 'administrative', 'guest'));

INSERT INTO cntxt.site_user_roles (auth_user_id, role_code, granted_by, created_at)
SELECT audit.entity_key ->> 'authUserId',
  audit.field_name,
  coalesce(nullif(audit.old_value, ''), 'migration:021_account_managed_academic_roles'),
  coalesce(nullif(audit.new_value, '')::timestamptz, audit.created_at)
FROM cntxt.academic_admin_audit audit
JOIN cntxt."user" account ON account.id = audit.entity_key ->> 'authUserId'
WHERE audit.action = 'legacy_academic_role_assignment_archived'
  AND audit.entity_type = 'user'
  AND audit.field_name IN ('teacher', 'student')
ON CONFLICT (auth_user_id, role_code) DO NOTHING;
