import { fetchApi as fetchBackendApi, type BackendEnv } from "@cntxt/backend";
import type { AuthUser } from "@cntxt/shared";
import type { Env } from "./env";

const backendEnvironment = (env: Env): BackendEnv => ({
  ...env,
  DATABASE_URL: env.DATABASE_URL ?? env.HYPERDRIVE?.connectionString
});

export const fetchApi = (request: Request, env: Env, trustedUser?: AuthUser | null): Promise<Response> =>
  fetchBackendApi(request, backendEnvironment(env), trustedUser);

export default { fetch: fetchApi };
