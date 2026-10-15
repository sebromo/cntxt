ALTER TABLE cntxt.teachers
  RENAME COLUMN email TO teacher_email;
ALTER TABLE cntxt.teachers
  RENAME COLUMN first_name TO teacher_first_name;
ALTER TABLE cntxt.teachers
  RENAME COLUMN last_name TO teacher_last_name;
ALTER INDEX cntxt.teachers_email_lower_idx
  RENAME TO teachers_teacher_email_lower_idx;

ALTER TABLE cntxt.students
  RENAME COLUMN first_name TO student_first_name;
ALTER TABLE cntxt.students
  RENAME COLUMN last_name TO student_last_name;

ALTER TABLE cntxt.courses
  RENAME COLUMN name TO course_name;
ALTER TABLE cntxt.courses
  RENAME COLUMN alias TO course_alias;
ALTER INDEX cntxt.courses_name_prefix_idx
  RENAME TO courses_course_name_prefix_idx;

ALTER TABLE cntxt.curricula
  RENAME COLUMN name TO curriculum_name;

ALTER TABLE cntxt.catalog_items
  RENAME COLUMN name TO catalog_item_name;

ALTER TABLE cntxt.classroom_projects
  RENAME COLUMN title TO project_title;
ALTER TABLE cntxt.classroom_projects
  RENAME COLUMN statement TO project_statement;

ALTER TABLE cntxt.project_teams
  RENAME COLUMN title TO team_title;

ALTER TABLE cntxt.curriculum_iras
  RENAME COLUMN indicator TO ira_indicator;
ALTER TABLE cntxt.project_iras
  RENAME COLUMN indicator_snapshot TO ira_indicator_snapshot;
