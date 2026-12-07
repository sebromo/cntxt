import { AccessControlService } from "@cntxt/backend/access-control";
import { PostgresAccessControlRepository } from "@cntxt/backend/composition";
import { OAuthSettingsService } from "@cntxt/backend/oauth-settings";
import type { BackendEnv } from "@cntxt/backend";
import type { Pool } from "pg";
import { PostgresOAuthSettingsRepository } from "./infrastructure/postgres/oauth-settings-repository";
import type { AuthConfig } from "./auth";
import { AuthRuntime } from "./auth-runtime";

export const createAccessControlService = (env: BackendEnv): AccessControlService =>
  new AccessControlService(new PostgresAccessControlRepository(env));

export const createAdministrationServices = (
  env: BackendEnv,
  pool: Pool,
  runtime: AuthRuntime,
  auth: AuthConfig,
  legacyEncryptionKey?: string
) => {
  const authorization = createAccessControlService(env);
  const oauthSettings = new OAuthSettingsService(
    new PostgresOAuthSettingsRepository(pool, runtime, auth, legacyEncryptionKey),
    authorization
  );
  return { authorization, oauthSettings };
};
