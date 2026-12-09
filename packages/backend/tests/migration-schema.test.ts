import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const schemaSql = readFile(new URL("../src/db/migrations/001_initial.sql", import.meta.url), "utf8");
const teacherEmailSql = readFile(
  new URL("../src/db/migrations/002_teacher_email_default.sql", import.meta.url),
  "utf8"
);
const unassignedTeacherSql = readFile(
  new URL("../src/db/migrations/003_unassigned_teacher_groups.sql", import.meta.url),
  "utf8"
);
const curriculumHierarchySql = readFile(
  new URL("../src/db/migrations/004_curriculum_hierarchy.sql", import.meta.url),
  "utf8"
);
const explicitEntityColumnNamesSql = readFile(
  new URL("../src/db/migrations/005_explicit_entity_column_names.sql", import.meta.url),
  "utf8"
);
const institutionalTeacherEmailSql = readFile(
  new URL("../src/db/migrations/006_institutional_teacher_email.sql", import.meta.url),
  "utf8"
);
const projectDraftsSql = readFile(new URL("../src/db/migrations/007_project_drafts.sql", import.meta.url), "utf8");
const academicImportsSql = readFile(new URL("../src/db/migrations/008_academic_imports.sql", import.meta.url), "utf8");
const installationAuthSettingsSql = readFile(
  new URL("../src/db/migrations/009_installation_auth_settings.sql", import.meta.url),
  "utf8"
);
const institutionalStudentEmailSql = readFile(
  new URL("../src/db/migrations/010_institutional_student_email.sql", import.meta.url),
  "utf8"
);
const institutionalStudentEmailStagingSql = readFile(
  new URL("../src/db/migrations/011_institutional_student_email_staging.sql", import.meta.url),
  "utf8"
);
const academicImportProgressSql = readFile(
  new URL("../src/db/migrations/012_academic_import_progress.sql", import.meta.url),
  "utf8"
);
const academicLoadPipelineSql = readFile(
  new URL("../src/db/migrations/013_academic_load_pipeline.sql", import.meta.url),
  "utf8"
);
const courseProgramAliasesSql = readFile(
  new URL("../src/db/migrations/014_course_program_aliases.sql", import.meta.url),
  "utf8"
);
const rolesTeamEvaluationSql = readFile(
  new URL("../src/db/migrations/015_roles_team_evaluation.sql", import.meta.url),
  "utf8"
);
const serverAdministrationSql = readFile(
  new URL("../src/db/migrations/016_server_administration.sql", import.meta.url),
  "utf8"
);
const academicIdentityLinkSourceSql = readFile(
  new URL("../src/db/migrations/017_academic_identity_link_source.sql", import.meta.url),
  "utf8"
);
const derivedAcademicRolesSql = readFile(
  new URL("../src/db/migrations/019_derived_academic_roles.sql", import.meta.url),
  "utf8"
);
const studentEmailOverridesSql = readFile(
  new URL("../src/db/migrations/020_student_email_overrides.sql", import.meta.url),
  "utf8"
);
const accountManagedAcademicRolesSql = readFile(
  new URL("../src/db/migrations/021_account_managed_academic_roles.sql", import.meta.url),
  "utf8"
);
const normalizedAccountEmailsSql = readFile(
  new URL("../src/db/migrations/022_normalized_account_emails.sql", import.meta.url),
  "utf8"
);
const legacyIdentityEmailReportSql = readFile(
  new URL("../src/db/migrations/023_legacy_identity_email_report.sql", import.meta.url),
  "utf8"
);

describe("initial CNTXT PostgreSQL migration", () => {
  it("creates the relational entities in the isolated schema", async () => {
    const sql = await schemaSql;
    for (const table of [
      "periods",
      "teachers",
      "courses",
      "academic_groups",
      "students",
      "enrollments",
      "curricula",
      "curriculum_iras",
      "catalog_items",
      "classroom_projects",
      "project_iras",
      "project_catalog_items",
      "project_teams",
      "team_contexts",
      "team_integrations",
      "team_members"
    ]) {
      expect(sql).toContain(`CREATE TABLE cntxt.${table}`);
    }
  });

  it("preserves academic identifiers as text and constrains relationships", async () => {
    const sql = await schemaSql;
    expect(sql).toContain("student_id text PRIMARY KEY");
    expect(sql).toContain("course_code text PRIMARY KEY");
    expect(sql).toContain("group_number text NOT NULL");
    expect(sql).toContain("REFERENCES cntxt.enrollments(period_id, group_id, student_id)");
    expect(sql).toContain(
      "REFERENCES cntxt.academic_groups(period_id, group_id, course_code, teacher_id, group_number)"
    );
    expect(sql).toContain("CHECK (team_number BETWEEN 1 AND 999)");
    expect(sql).toContain("version integer NOT NULL DEFAULT 1 CHECK (version > 0)");
    expect(sql).not.toMatch(/\b(DROP DATABASE|DROP SCHEMA|TRUNCATE)\b/i);
  });

  it("defaults missing teacher emails to an empty string", async () => {
    expect(await teacherEmailSql).toContain("ALTER COLUMN email SET DEFAULT ''");
  });

  it("allows groups to retain enrollments before a teacher identity is assigned", async () => {
    const sql = await unassignedTeacherSql;
    expect(sql).toContain("ALTER COLUMN teacher_id DROP NOT NULL");
    expect(sql).toContain("teacher_email_snapshot text NOT NULL DEFAULT ''");
    expect(sql).toContain("teacher_first_name_snapshot text NOT NULL DEFAULT ''");
  });

  it("models URA, ERA and IRA identity as a hierarchy", async () => {
    const sql = await curriculumHierarchySql;
    expect(sql).toContain("CREATE TABLE cntxt.curriculum_uras");
    expect(sql).toContain("CREATE TABLE cntxt.curriculum_eras");
    expect(sql).toContain("PRIMARY KEY (course_code, ura_id, era_id, ira_id)");
    expect(sql).toContain("REFERENCES cntxt.curriculum_eras(course_code, ura_id, era_id)");
    expect(sql).toContain("REFERENCES cntxt.curriculum_iras(course_code, ura_id, era_id, ira_id)");
    expect(sql).not.toMatch(/\b(DROP DATABASE|DROP SCHEMA|TRUNCATE)\b/i);
  });

  it("renames generic entity names to explicit columns without changing stored identifiers", async () => {
    const sql = await explicitEntityColumnNamesSql;
    for (const rename of [
      "cntxt.teachers\n  RENAME COLUMN email TO teacher_email",
      "cntxt.teachers\n  RENAME COLUMN first_name TO teacher_first_name",
      "cntxt.teachers\n  RENAME COLUMN last_name TO teacher_last_name",
      "cntxt.students\n  RENAME COLUMN first_name TO student_first_name",
      "cntxt.students\n  RENAME COLUMN last_name TO student_last_name",
      "cntxt.courses\n  RENAME COLUMN name TO course_name",
      "cntxt.courses\n  RENAME COLUMN alias TO course_alias",
      "cntxt.curricula\n  RENAME COLUMN name TO curriculum_name",
      "cntxt.catalog_items\n  RENAME COLUMN name TO catalog_item_name",
      "cntxt.classroom_projects\n  RENAME COLUMN title TO project_title",
      "cntxt.classroom_projects\n  RENAME COLUMN statement TO project_statement",
      "cntxt.project_teams\n  RENAME COLUMN title TO team_title",
      "cntxt.curriculum_iras\n  RENAME COLUMN indicator TO ira_indicator",
      "cntxt.project_iras\n  RENAME COLUMN indicator_snapshot TO ira_indicator_snapshot"
    ]) {
      expect(sql).toContain(rename);
    }
    expect(sql).toContain("teachers_email_lower_idx\n  RENAME TO teachers_teacher_email_lower_idx");
    expect(sql).toContain("courses_name_prefix_idx\n  RENAME TO courses_course_name_prefix_idx");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
  });

  it("restricts teacher email storage to the institutional source", async () => {
    const sql = await institutionalTeacherEmailSql;
    expect(sql).toContain("RENAME COLUMN teacher_email TO teacher_email_institutional");
    expect(sql).toContain("RENAME COLUMN teacher_email_snapshot TO teacher_email_institutional_snapshot");
    expect(sql).toContain("ALTER TABLE cntxt.classroom_projects");
    expect(sql).not.toContain("UPDATE cntxt.classroom_projects");
    expect(sql).toContain("SET teacher_email_institutional = ''");
    expect(sql).toContain("SET teacher_email_institutional_snapshot = ''");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
  });

  it("stores incomplete project drafts separately from submitted projects", async () => {
    const sql = await projectDraftsSql;
    expect(sql).toContain("CREATE TABLE cntxt.project_drafts");
    expect(sql).toContain("status text NOT NULL DEFAULT 'Borrador'");
    expect(sql).toContain("payload jsonb NOT NULL");
    expect(sql).toContain("UNIQUE (period_id, group_id)");
    expect(sql).toContain("REFERENCES cntxt.academic_groups");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
  });

  it("adds import staging, explicit administration and local correction records additively", async () => {
    const sql = await academicImportsSql;
    for (const table of [
      "admin_users",
      "teacher_auth_links",
      "academic_overrides",
      "academic_imports",
      "academic_import_rows",
      "academic_admin_audit"
    ]) {
      expect(sql).toContain(`CREATE TABLE cntxt.${table}`);
    }
    expect(sql).toContain("UNIQUE (provider_issuer, provider_subject)");
    expect(sql).toContain("REFERENCES cntxt.academic_imports(import_id) ON DELETE CASCADE");
    expect(sql).toContain("row_errors jsonb NOT NULL");
    expect(sql).toContain("CHECK (entity_type IN ('teacher', 'student', 'course', 'group', 'enrollment'))");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
  });

  it("stores multiple course aliases per program without replacing prior aliases", async () => {
    const sql = await courseProgramAliasesSql;
    expect(sql).toContain("CREATE TABLE cntxt.course_aliases");
    expect(sql).toContain("PRIMARY KEY (course_code, program, department, course_alias)");
    expect(sql).toContain("CREATE TABLE cntxt.academic_load_course_aliases");
    expect(sql).toContain("ON CONFLICT DO NOTHING");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
  });

  it("adds role permissions, student team work, evaluation and guest access additively", async () => {
    const sql = await rolesTeamEvaluationSql;
    for (const table of [
      "site_user_roles",
      "site_role_permissions",
      "student_auth_links",
      "project_team_memberships",
      "team_submissions",
      "team_evaluations",
      "guest_project_access"
    ]) {
      expect(sql).toContain(`CREATE TABLE cntxt.${table}`);
    }
    expect(sql).toContain("char_length(title) <= 150");
    expect(sql).toContain("char_length(summary) <= 3000");
    expect(sql).toContain("char_length(conclusions) <= 2000");
    expect(sql).toContain("alignment_score BETWEEN 0 AND 5");
    expect(sql).toContain("published_at IS NOT NULL AND published_by IS NOT NULL");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
  });

  it("archives prior manual academic-role assignments before restricting assignable roles", async () => {
    const sql = await derivedAcademicRolesSql;
    const archivePosition = sql.indexOf("INSERT INTO cntxt.academic_admin_audit");
    const deletePosition = sql.indexOf("DELETE FROM cntxt.site_user_roles");
    const constraintPosition = sql.indexOf("ADD CONSTRAINT site_user_roles_role_code_check");

    expect(archivePosition).toBeGreaterThanOrEqual(0);
    expect(deletePosition).toBeGreaterThan(archivePosition);
    expect(constraintPosition).toBeGreaterThan(deletePosition);
    expect(sql).toContain("'legacy_academic_role_assignment_archived'");
    expect(sql).toContain("role_code IN ('teacher', 'student')");
    expect(sql).toContain("CHECK (role_code IN ('administrative', 'guest'))");
    expect(sql).not.toContain("DROP TABLE");
  });

  it("restores only explicitly archived teacher and student role assignments", async () => {
    const sql = await accountManagedAcademicRolesSql;

    expect(sql).toContain("CHECK (role_code IN ('teacher', 'student', 'administrative', 'guest'))");
    expect(sql).toContain("legacy_academic_role_assignment_archived");
    expect(sql).toContain('JOIN cntxt."user" account');
    expect(sql).toContain("audit.field_name IN ('teacher', 'student')");
    expect(sql).toContain("audit.old_value");
    expect(sql).toContain("ON CONFLICT (auth_user_id, role_code) DO NOTHING");
    expect(sql).not.toMatch(/teacher_auth_links|student_auth_links/);
    expect(sql).not.toMatch(/\b(DROP TABLE|TRUNCATE)\b/i);
  });

  it("preflights normalized account-email uniqueness without merging accounts", async () => {
    const sql = await normalizedAccountEmailsSql;

    expect(sql).toContain("GROUP BY lower(btrim(email))");
    expect(sql).toContain("HAVING count(*) > 1");
    expect(sql).toContain("RAISE EXCEPTION");
    expect(sql).toContain("CREATE UNIQUE INDEX cntxt_user_normalized_email_unique_idx");
    expect(sql).not.toMatch(/\b(UPDATE|DELETE FROM|DROP TABLE|TRUNCATE)\b/i);
  });

  it("records legacy link mismatches and ambiguous academic email matches", async () => {
    const sql = await legacyIdentityEmailReportSql;

    expect(sql).toContain("'legacy_identity_email_match_report'");
    expect(sql).toContain("'academic_email_match_ambiguous'");
    expect(sql).toContain("count(DISTINCT teacher.teacher_id) > 1");
    expect(sql).toContain("count(DISTINCT student.student_id) > 1");
    expect(sql).toContain("Legacy identity link retained for compatibility");
    expect(sql).not.toMatch(/\b(DROP TABLE|TRUNCATE)\b/i);
  });

  it("allows audited student institutional-email overrides for identity correction", async () => {
    const sql = await studentEmailOverridesSql;

    expect(sql).toContain("DROP CONSTRAINT academic_overrides_check");
    expect(sql).toContain(
      "(entity_type = 'student' AND period_id = '' AND related_id = '' AND field_name IN ('first_name', 'last_name', 'institutional_email'))"
    );
    expect(sql).toContain("ADD CONSTRAINT academic_overrides_check");
  });

  it("stores one installation auth configuration with an encrypted Google secret", async () => {
    const sql = await installationAuthSettingsSql;
    expect(sql).toContain("CREATE TABLE cntxt.installation_auth_settings");
    expect(sql).toContain("singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton)");
    expect(sql).toContain("allowed_domains text[] NOT NULL");
    expect(sql).toContain("CHECK (cardinality(allowed_origins) > 0)");
    expect(sql).toContain("CHECK (cardinality(allowed_domains) > 0)");
    expect(sql).toContain("google_client_secret_ciphertext text");
    expect(sql).toContain("google_client_id <> '' AND google_client_secret_ciphertext IS NOT NULL");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
  });

  it("adds versioned server settings while preserving legacy auth settings", async () => {
    const sql = await serverAdministrationSql;
    expect(sql).toContain("ALTER TABLE cntxt.installation_auth_settings DROP CONSTRAINT");
    expect(sql).toContain("cardinality(allowed_domains)");
    expect(sql).toContain("CREATE TABLE cntxt.server_settings");
    expect(sql).toContain("session_lifetime_minutes");
    expect(sql).toContain("maintenance_enabled");
    expect(sql).not.toMatch(/\b(TRUNCATE|DELETE FROM)\b/i);
  });

  it("tracks automatic and administrator-managed academic identity links without changing existing links", async () => {
    const sql = await academicIdentityLinkSourceSql;
    expect(sql).toContain("ALTER TABLE cntxt.teacher_auth_links");
    expect(sql).toContain("ALTER TABLE cntxt.student_auth_links");
    expect(sql).toContain("link_source text NOT NULL DEFAULT 'manual'");
    expect(sql).toContain("link_source IN ('manual', 'automatic')");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE|DELETE)\b/i);
  });

  it("adds institutional student email without changing existing identifiers", async () => {
    const sql = await institutionalStudentEmailSql;
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS student_email_institutional text NOT NULL DEFAULT ''");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
  });

  it("adds institutional student email to import staging", async () => {
    const sql = await institutionalStudentEmailStagingSql;
    expect(sql).toContain("ALTER TABLE cntxt.academic_import_rows");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS student_email_institutional text");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
  });

  it("tracks import processing progress independently from staged rows", async () => {
    const sql = await academicImportProgressSql;
    expect(sql).toContain("CREATE TABLE cntxt.academic_import_progress");
    expect(sql).toContain("REFERENCES cntxt.academic_imports(import_id) ON DELETE CASCADE");
    expect(sql).toContain("processed_rows integer NOT NULL DEFAULT 0 CHECK (processed_rows >= 0)");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
  });

  it("adds normalized academic-load staging and preserves legacy history without personal data", async () => {
    const sql = await academicLoadPipelineSql;
    for (const table of [
      "academic_loads",
      "academic_load_students",
      "academic_load_teachers",
      "academic_load_courses",
      "academic_load_groups",
      "academic_load_enrollments",
      "academic_load_issues"
    ]) {
      expect(sql).toContain(`CREATE TABLE cntxt.${table}`);
    }
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS student_code text NOT NULL DEFAULT ''");
    expect(sql).toContain("FROM cntxt.academic_imports");
    expect(sql).toContain("ON CONFLICT (load_id) DO NOTHING");
    expect(sql).toContain("PRIMARY KEY (load_id, period_id, group_id, student_id)");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
    expect(sql).not.toMatch(/personal_email|phone|address|telefono|celular|direccion/i);
  });
});
