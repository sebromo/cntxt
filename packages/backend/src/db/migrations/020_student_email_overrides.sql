ALTER TABLE cntxt.academic_overrides
  DROP CONSTRAINT academic_overrides_check;

ALTER TABLE cntxt.academic_overrides
  ADD CONSTRAINT academic_overrides_check
  CHECK (
    (entity_type = 'teacher' AND period_id = '' AND related_id = '' AND field_name IN ('first_name', 'last_name', 'institutional_email')) OR
    (entity_type = 'student' AND period_id = '' AND related_id = '' AND field_name IN ('first_name', 'last_name', 'institutional_email')) OR
    (entity_type = 'course' AND period_id = '' AND related_id = '' AND field_name IN ('course_name', 'course_alias')) OR
    (entity_type = 'group' AND period_id <> '' AND related_id = '' AND field_name IN ('teacher_id', 'schedule', 'shift')) OR
    (entity_type = 'enrollment' AND period_id <> '' AND related_id <> '' AND field_name = 'course_status')
  );
