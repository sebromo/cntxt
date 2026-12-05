import { normalizeEmailDomains } from "@cntxt/shared";
import type { Pool } from "pg";
import { createAuth, type AuthConfig } from "./auth";

export interface AuthRuntimeSnapshot {
  version: number;
  auth: ReturnType<typeof createAuth>;
  baseURL: string;
  allowedOrigins: string[];
  allowedDomains: string[];
  passwordEnabled: boolean;
  googleEnabled: boolean;
}

export class AuthRuntime {
  private active: AuthRuntimeSnapshot;

  constructor(
    private readonly pool: Pool,
    initialConfig: AuthConfig
  ) {
    this.active = this.createSnapshot(initialConfig, 1);
  }

  snapshot(): AuthRuntimeSnapshot {
    return this.active;
  }

  prepare(config: AuthConfig): AuthRuntimeSnapshot {
    return this.createSnapshot(config, this.active.version + 1);
  }

  activatePrepared(next: AuthRuntimeSnapshot): void {
    if (next.version !== this.active.version + 1) throw new Error("Auth runtime snapshot version is stale.");
    this.active = next;
  }

  activate(config: AuthConfig): AuthRuntimeSnapshot {
    const next = this.prepare(config);
    this.activatePrepared(next);
    return next;
  }

  private createSnapshot(config: AuthConfig, version: number): AuthRuntimeSnapshot {
    const allowedDomains = normalizeEmailDomains(config.allowedDomain);
    const googleEnabled = config.mode === "google" || config.mode === "both";
    const passwordEnabled = config.mode === "password" || config.mode === "both";

    return {
      version,
      auth: createAuth(this.pool, config),
      baseURL: config.baseURL,
      allowedOrigins: [...new Set(config.allowedOrigins)],
      allowedDomains,
      passwordEnabled,
      googleEnabled
    };
  }
}
