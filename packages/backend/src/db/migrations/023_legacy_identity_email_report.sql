WITH linked_identities AS (
  SELECT 'teacher'::text AS entity_type, link.auth_user_id, link.teacher_id AS academic_id, link.link_source,
    lower(btrim(account.email)) AS account_email,
    lower(btrim(coalesce(email_override.override_value, teacher.teacher_email_institutional))) AS academic_email
  FROM cntxt.teacher_auth_links link
  JOIN cntxt."user" account ON account.id = link.auth_user_id
  JOIN cntxt.teachers teacher ON teacher.teacher_id = link.teacher_id
  LEFT JOIN cntxt.academic_overrides email_override
    ON email_override.entity_type = 'teacher' AND email_override.entity_id = teacher.teacher_id
      AND email_override.field_name = 'institutional_email'
  UNION ALL
  SELECT 'student', link.auth_user_id, link.student_id, link.link_source,
    lower(btrim(account.email)),
    lower(btrim(coalesce(email_override.override_value, student.student_email_institutional)))
  FROM cntxt.student_auth_links link
  JOIN cntxt."user" account ON account.id = link.auth_user_id
  JOIN cntxt.students student ON student.student_id = link.student_id
  LEFT JOIN cntxt.academic_overrides email_override
    ON email_override.entity_type = 'student' AND email_override.entity_id = student.student_id
      AND email_override.field_name = 'institutional_email'
)
INSERT INTO cntxt.academic_admin_audit
  (actor_user_id, action, entity_type, entity_key, field_name, old_value, new_value)
SELECT 'migration:023_legacy_identity_email_report',
  'legacy_identity_email_match_report',
  linked.entity_type,
  jsonb_build_object(
    'authUserId', linked.auth_user_id,
    'academicId', linked.academic_id,
    'linkSource', linked.link_source
  ),
  'email_match_status',
  CASE
    WHEN linked.account_email = '' OR linked.academic_email = '' THEN 'missing_email'
    WHEN linked.account_email = linked.academic_email THEN 'matched'
    ELSE 'mismatch'
  END,
  'Legacy identity link retained for compatibility; no roles were inferred.'
FROM linked_identities linked
WHERE NOT EXISTS (
  SELECT 1
  FROM cntxt.academic_admin_audit existing
  WHERE existing.action = 'legacy_identity_email_match_report'
    AND existing.entity_type = linked.entity_type
    AND existing.entity_key = jsonb_build_object(
      'authUserId', linked.auth_user_id,
      'academicId', linked.academic_id,
      'linkSource', linked.link_source
    )
);

WITH duplicate_academic_emails AS (
  SELECT 'teacher'::text AS entity_type,
    lower(btrim(coalesce(email_override.override_value, teacher.teacher_email_institutional))) AS normalized_email,
    array_agg(DISTINCT teacher.teacher_id ORDER BY teacher.teacher_id) AS academic_ids
  FROM cntxt.teachers teacher
  LEFT JOIN cntxt.academic_overrides email_override
    ON email_override.entity_type = 'teacher' AND email_override.entity_id = teacher.teacher_id
      AND email_override.field_name = 'institutional_email'
  WHERE nullif(btrim(coalesce(email_override.override_value, teacher.teacher_email_institutional)), '') IS NOT NULL
  GROUP BY lower(btrim(coalesce(email_override.override_value, teacher.teacher_email_institutional)))
  HAVING count(DISTINCT teacher.teacher_id) > 1
  UNION ALL
  SELECT 'student',
    lower(btrim(coalesce(email_override.override_value, student.student_email_institutional))),
    array_agg(DISTINCT student.student_id ORDER BY student.student_id)
  FROM cntxt.students student
  LEFT JOIN cntxt.academic_overrides email_override
    ON email_override.entity_type = 'student' AND email_override.entity_id = student.student_id
      AND email_override.field_name = 'institutional_email'
  WHERE nullif(btrim(coalesce(email_override.override_value, student.student_email_institutional)), '') IS NOT NULL
  GROUP BY lower(btrim(coalesce(email_override.override_value, student.student_email_institutional)))
  HAVING count(DISTINCT student.student_id) > 1
)
INSERT INTO cntxt.academic_admin_audit
  (actor_user_id, action, entity_type, entity_key, field_name, old_value, new_value)
SELECT 'migration:023_legacy_identity_email_report',
  'academic_email_match_ambiguous',
  duplicates.entity_type,
  jsonb_build_object('normalizedEmail', duplicates.normalized_email, 'academicIds', duplicates.academic_ids),
  'duplicate_academic_email',
  cardinality(duplicates.academic_ids)::text,
  'Direct email-based academic access must remain disabled until source records are corrected.'
FROM duplicate_academic_emails duplicates
WHERE NOT EXISTS (
  SELECT 1
  FROM cntxt.academic_admin_audit existing
  WHERE existing.action = 'academic_email_match_ambiguous'
    AND existing.entity_type = duplicates.entity_type
    AND existing.entity_key = jsonb_build_object(
      'normalizedEmail', duplicates.normalized_email,
      'academicIds', duplicates.academic_ids
    )
);
