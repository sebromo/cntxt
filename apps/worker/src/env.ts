import type { BackendEnv } from "@cntxt/backend";

export interface Env extends BackendEnv {
  HYPERDRIVE?: { connectionString: string };
}
