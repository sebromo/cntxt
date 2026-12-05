ALTER TABLE cntxt.teachers
  RENAME COLUMN teacher_email TO teacher_email_institutional;
ALTER INDEX cntxt.teachers_teacher_email_lower_idx
  RENAME TO teachers_teacher_email_institutional_lower_idx;

ALTER TABLE cntxt.academic_groups
  RENAME COLUMN teacher_email_snapshot TO teacher_email_institutional_snapshot;

ALTER TABLE cntxt.classroom_projects
  RENAME COLUMN teacher_email_snapshot TO teacher_email_institutional_snapshot;

UPDATE cntxt.teachers
SET teacher_email_institutional = '';

UPDATE cntxt.academic_groups
SET teacher_email_institutional_snapshot = '';
