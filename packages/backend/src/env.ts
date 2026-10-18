import type { Pool } from "pg";

export interface BackendEnv {
  ALLOWED_ORIGIN: string;
  GOOGLE_ALLOWED_DOMAIN: string;
  GOOGLE_ALLOWED_DOMAINS?: string[];
  PERIODO_MATRICULAS: string;
  PERIODO_OPERATIVO: string;
  DATABASE_URL?: string;
  PG_POOL?: Pool;
}
