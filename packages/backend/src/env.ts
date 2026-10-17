import type { Pool } from "pg";

export interface BackendEnv {
  ALLOWED_ORIGIN: string;
  GOOGLE_ALLOWED_DOMAIN: string;
  GOOGLE_ALLOWED_DOMAINS?: string[];
  GOOGLE_CLIENT_ID: string;
  GOOGLE_SERVICE_ACCOUNT_JSON: string;
  PERIODO_MATRICULAS: string;
  PERIODO_OPERATIVO: string;
  ENVIRONMENT: string;
  GOOGLE_SHEETS_INFO_ID: string;
  GOOGLE_SHEETS_ENROLLMENTS_ID: string;
  GOOGLE_SHEETS_ENROLLMENTS_TAB: string;
  GOOGLE_SHEETS_CURRICULUM_IDS: string;
  DATABASE_URL?: string;
  PG_POOL?: Pool;
  DATABASE_MIGRATION_TOKEN?: string;
}
