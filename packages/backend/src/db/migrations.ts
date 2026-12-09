import initialSchema from "./migrations/001_initial.sql";
import teacherEmailDefault from "./migrations/002_teacher_email_default.sql";
import unassignedTeacherGroups from "./migrations/003_unassigned_teacher_groups.sql";
import curriculumHierarchy from "./migrations/004_curriculum_hierarchy.sql";
import explicitEntityColumnNames from "./migrations/005_explicit_entity_column_names.sql";
import institutionalTeacherEmail from "./migrations/006_institutional_teacher_email.sql";
import projectDrafts from "./migrations/007_project_drafts.sql";
import academicImports from "./migrations/008_academic_imports.sql";
import installationAuthSettings from "./migrations/009_installation_auth_settings.sql";
import institutionalStudentEmail from "./migrations/010_institutional_student_email.sql";
import institutionalStudentEmailStaging from "./migrations/011_institutional_student_email_staging.sql";
import academicImportProgress from "./migrations/012_academic_import_progress.sql";
import academicLoadPipeline from "./migrations/013_academic_load_pipeline.sql";
import courseProgramAliases from "./migrations/014_course_program_aliases.sql";
import rolesTeamEvaluation from "./migrations/015_roles_team_evaluation.sql";
import serverAdministration from "./migrations/016_server_administration.sql";
import academicIdentityLinkSource from "./migrations/017_academic_identity_link_source.sql";
import assignableAcademicRoles from "./migrations/018_assignable_academic_roles.sql";
import derivedAcademicRoles from "./migrations/019_derived_academic_roles.sql";
import studentEmailOverrides from "./migrations/020_student_email_overrides.sql";
import accountManagedAcademicRoles from "./migrations/021_account_managed_academic_roles.sql";
import normalizedAccountEmails from "./migrations/022_normalized_account_emails.sql";
import legacyIdentityEmailReport from "./migrations/023_legacy_identity_email_report.sql";
import type { BackendEnv } from "../env";
import { assertPostgres19, withClient } from "./postgres";
import { validateAppliedMigrationHistory, type AppliedMigration } from "./migration-history";

const migrations = [
  { version: 1, name: "initial_cntxt_schema", sql: initialSchema },
  { version: 2, name: "teacher_email_default", sql: teacherEmailDefault },
  { version: 3, name: "unassigned_teacher_groups", sql: unassignedTeacherGroups },
  { version: 4, name: "curriculum_hierarchy", sql: curriculumHierarchy },
  { version: 5, name: "explicit_entity_column_names", sql: explicitEntityColumnNames },
  { version: 6, name: "institutional_teacher_email", sql: institutionalTeacherEmail },
  { version: 7, name: "project_drafts", sql: projectDrafts },
  { version: 8, name: "academic_imports", sql: academicImports },
  { version: 9, name: "installation_auth_settings", sql: installationAuthSettings },
  { version: 10, name: "institutional_student_email", sql: institutionalStudentEmail },
  { version: 11, name: "institutional_student_email_staging", sql: institutionalStudentEmailStaging },
  { version: 12, name: "academic_import_progress", sql: academicImportProgress },
  { version: 13, name: "academic_load_pipeline", sql: academicLoadPipeline },
  { version: 14, name: "course_program_aliases", sql: courseProgramAliases },
  { version: 15, name: "roles_team_evaluation", sql: rolesTeamEvaluation },
  { version: 16, name: "server_administration", sql: serverAdministration },
  { version: 17, name: "academic_identity_link_source", sql: academicIdentityLinkSource },
  { version: 18, name: "assignable_academic_roles", sql: assignableAcademicRoles },
  { version: 19, name: "derived_academic_roles", sql: derivedAcademicRoles },
  { version: 20, name: "student_email_overrides", sql: studentEmailOverrides },
  { version: 21, name: "account_managed_academic_roles", sql: accountManagedAcademicRoles },
  { version: 22, name: "normalized_account_emails", sql: normalizedAccountEmails },
  { version: 23, name: "legacy_identity_email_report", sql: legacyIdentityEmailReport }
] as const;

interface DatabaseInspection {
  database: string;
  databaseCreateAllowed: boolean;
  schemas: Array<{ name: string; objectCount: number; usageAllowed: boolean; createAllowed: boolean }>;
  cntxtObjects: Array<{ name: string; kind: string }>;
  cntxtSchemaExists: boolean;
  migrationLedgerExists: boolean;
}

const inspectWithClient = async (client: import("pg").Client): Promise<DatabaseInspection> => {
  const result = await client.query<{
    database: string;
    database_create_allowed: boolean;
    schemas: Array<{ name: string; objectCount: number; usageAllowed: boolean; createAllowed: boolean }>;
    cntxt_objects: Array<{ name: string; kind: string }>;
    cntxt_schema_exists: boolean;
    migration_ledger_exists: boolean;
  }>(`
    SELECT
      current_database() AS database,
      has_database_privilege(current_database(), 'CREATE') AS database_create_allowed,
      COALESCE((
        SELECT json_agg(json_build_object(
          'name', n.nspname,
          'objectCount', counts.object_count,
          'usageAllowed', has_schema_privilege(n.oid, 'USAGE'),
          'createAllowed', has_schema_privilege(n.oid, 'CREATE')
        ) ORDER BY n.nspname)
        FROM pg_namespace n
        LEFT JOIN LATERAL (
          SELECT count(*)::integer AS object_count
          FROM pg_class c
          WHERE c.relnamespace = n.oid
        ) counts ON true
        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
          AND n.nspname NOT LIKE 'pg_toast%'
          AND n.nspname NOT LIKE 'pg_temp%'
      ), '[]'::json) AS schemas,
      COALESCE((
        SELECT json_agg(json_build_object('name', objects.name, 'kind', objects.kind) ORDER BY objects.name)
        FROM (
          SELECT c.relname AS name, c.relkind::text AS kind
          FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'cntxt'
            AND NOT (
              (c.relkind IN ('r', 'p') AND c.relname IN ('user', 'session', 'account', 'verification'))
              OR (
                c.relkind = 'i' AND EXISTS (
                  SELECT 1
                  FROM pg_index auth_index
                  JOIN pg_class auth_table ON auth_table.oid = auth_index.indrelid
                  WHERE auth_index.indexrelid = c.oid
                    AND auth_table.relnamespace = n.oid
                    AND auth_table.relname IN ('user', 'session', 'account', 'verification')
                )
              )
            )
          UNION ALL
          SELECT p.proname, 'function'
          FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'cntxt'
          UNION ALL
          SELECT t.typname, 'type'
          FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname = 'cntxt'
            AND NOT EXISTS (
              SELECT 1 FROM pg_class auth_table
              WHERE auth_table.relnamespace = n.oid
                AND auth_table.relname IN ('user', 'session', 'account', 'verification')
                AND (auth_table.reltype = t.oid OR auth_table.reltype = t.typelem)
            )
        ) objects
      ), '[]'::json) AS cntxt_objects,
      EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cntxt') AS cntxt_schema_exists,
      to_regclass('cntxt.schema_migrations') IS NOT NULL AS migration_ledger_exists
  `);
  const row = result.rows[0];
  if (!row) throw new Error("Could not inspect the PostgreSQL database.");
  return {
    database: row.database,
    databaseCreateAllowed: row.database_create_allowed,
    schemas: row.schemas,
    cntxtObjects: row.cntxt_objects,
    cntxtSchemaExists: row.cntxt_schema_exists,
    migrationLedgerExists: row.migration_ledger_exists
  };
};

export const applyMigrations = async (env: BackendEnv): Promise<number[]> =>
  withClient(env, async (client) => {
    await assertPostgres19(client);
    await client.query("SELECT pg_advisory_lock(hashtext('cntxt-schema-migrations'))");
    try {
      const state = await inspectWithClient(client);
      if (state.cntxtSchemaExists && !state.migrationLedgerExists && state.cntxtObjects.length > 0) {
        throw new Error("The cntxt schema already contains untracked objects; migrations were not applied.");
      }
      if (!state.cntxtSchemaExists && !state.databaseCreateAllowed) {
        throw new Error(
          "CNTXT_MIGRATION_PERMISSION_REQUIRED: the database account must be able to create schema cntxt in this database, typically by owning the database."
        );
      }
      const cntxtSchema = state.schemas.find((schema) => schema.name === "cntxt");
      if (state.cntxtSchemaExists && (!cntxtSchema?.usageAllowed || !cntxtSchema.createAllowed)) {
        throw new Error(
          "CNTXT_MIGRATION_PERMISSION_REQUIRED: the database account needs USAGE and CREATE on schema cntxt."
        );
      }

      await client.query("CREATE SCHEMA IF NOT EXISTS cntxt");
      await client.query(`
        CREATE TABLE IF NOT EXISTS cntxt.schema_migrations (
          version integer PRIMARY KEY,
          name text NOT NULL,
          checksum text NOT NULL,
          applied_at timestamptz NOT NULL DEFAULT now()
        )
      `);

      const appliedResult = await client.query<AppliedMigration>(
        "SELECT version, name, checksum FROM cntxt.schema_migrations ORDER BY version"
      );
      const applied = validateAppliedMigrationHistory(appliedResult.rows, migrations);
      const newlyApplied: number[] = [];

      for (const migration of migrations) {
        const checksum = await sha256(migration.sql);
        const previousChecksum = applied.get(migration.version);
        if (previousChecksum !== undefined) {
          if (previousChecksum !== checksum) {
            throw new Error(`Applied migration ${migration.version} has a different checksum.`);
          }
          continue;
        }

        await client.query("BEGIN");
        try {
          await client.query(migration.sql);
          await client.query("INSERT INTO cntxt.schema_migrations (version, name, checksum) VALUES ($1, $2, $3)", [
            migration.version,
            migration.name,
            checksum
          ]);
          await client.query("COMMIT");
          newlyApplied.push(migration.version);
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        }
      }
      return newlyApplied;
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext('cntxt-schema-migrations'))");
    }
  });

const sha256 = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
};
