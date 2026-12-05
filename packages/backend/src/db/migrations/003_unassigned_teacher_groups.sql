ALTER TABLE cntxt.academic_groups
  ALTER COLUMN teacher_id DROP NOT NULL;

ALTER TABLE cntxt.academic_groups
  ADD COLUMN teacher_email_snapshot text NOT NULL DEFAULT '',
  ADD COLUMN teacher_first_name_snapshot text NOT NULL DEFAULT '',
  ADD COLUMN teacher_last_name_snapshot text NOT NULL DEFAULT '';
