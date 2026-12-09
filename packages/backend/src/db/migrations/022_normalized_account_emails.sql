DO $migration$
DECLARE
  duplicate_email_groups bigint;
BEGIN
  SELECT count(*) INTO duplicate_email_groups
  FROM (
    SELECT lower(btrim(email))
    FROM cntxt."user"
    GROUP BY lower(btrim(email))
    HAVING count(*) > 1
  ) duplicate_emails;

  IF duplicate_email_groups > 0 THEN
    RAISE EXCEPTION
      'Cannot enforce normalized account-email uniqueness: % duplicate normalized email groups exist. Resolve them without merging accounts, then retry.',
      duplicate_email_groups;
  END IF;
END
$migration$;

CREATE UNIQUE INDEX cntxt_user_normalized_email_unique_idx
  ON cntxt."user" (lower(btrim(email)));

CREATE INDEX teachers_normalized_institutional_email_idx
  ON cntxt.teachers (lower(btrim(teacher_email_institutional)))
  WHERE teacher_email_institutional <> '';

CREATE INDEX students_normalized_institutional_email_idx
  ON cntxt.students (lower(btrim(student_email_institutional)))
  WHERE student_email_institutional <> '';

CREATE INDEX teacher_email_override_normalized_idx
  ON cntxt.academic_overrides (lower(btrim(override_value)))
  WHERE entity_type = 'teacher' AND field_name = 'institutional_email' AND override_value <> '';

CREATE INDEX student_email_override_normalized_idx
  ON cntxt.academic_overrides (lower(btrim(override_value)))
  WHERE entity_type = 'student' AND field_name = 'institutional_email' AND override_value <> '';
