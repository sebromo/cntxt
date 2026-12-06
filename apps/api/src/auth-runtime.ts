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
  sessionLifetimeSeconds: number;
  sessionRefreshSeconds: number;
}

export class AuthRuntime {
  private active: AuthRuntimeSnapshot;
  private sessionOptions = { lifetimeSeconds: 60 * 60 * 24 * 7, refreshSeconds: 60 * 60 * 24 };
  private activeConfig: AuthConfig;
  private readonly configBySnapshot = new WeakMap<AuthRuntimeSnapshot, AuthConfig>();

  constructor(
    private readonly pool: Pool,
    initialConfig: AuthConfig
  ) {
    this.activeConfig = {
      ...initialConfig,
      sessionLifetimeSeconds: this.sessionOptions.lifetimeSeconds,
      sessionRefreshSeconds: this.sessionOptions.refreshSeconds
    };
    this.active = this.createSnapshot(this.activeConfig, 1);
  }

  snapshot(): AuthRuntimeSnapshot {
    return this.active;
  }

  prepare(config: AuthConfig): AuthRuntimeSnapshot {
    return this.createSnapshot(
      {
        ...config,
        sessionLifetimeSeconds: this.sessionOptions.lifetimeSeconds,
        sessionRefreshSeconds: this.sessionOptions.refreshSeconds
      },
      this.active.version + 1
    );
  }

  activatePrepared(next: AuthRuntimeSnapshot): void {
    if (next.version !== this.active.version + 1) throw new Error("Auth runtime snapshot version is stale.");
    this.active = next;
    const config = this.configBySnapshot.get(next);
    if (!config) throw new Error("Auth runtime configuration snapshot is missing.");
    this.activeConfig = config;
  }

  activate(config: AuthConfig): AuthRuntimeSnapshot {
    const next = this.prepare(config);
    this.activatePrepared(next);
    return next;
  }

  updateSessionOptions(lifetimeSeconds: number, refreshSeconds: number): AuthRuntimeSnapshot {
    this.sessionOptions = { lifetimeSeconds, refreshSeconds };
    const config = {
      ...this.activeConfig,
      sessionLifetimeSeconds: lifetimeSeconds,
      sessionRefreshSeconds: refreshSeconds
    };
    const next = this.createSnapshot(config, this.active.version + 1);
    this.active = next;
    this.activeConfig = config;
    return next;
  }

  private createSnapshot(config: AuthConfig, version: number): AuthRuntimeSnapshot {
    const allowedDomains = normalizeEmailDomains(config.allowedDomain);
    const googleEnabled = config.mode === "google" || config.mode === "both";
    const passwordEnabled = config.mode === "password" || config.mode === "both";

    const snapshot: AuthRuntimeSnapshot = {
      version,
      auth: createAuth(this.pool, config),
      baseURL: config.baseURL,
      allowedOrigins: [...new Set(config.allowedOrigins)],
      allowedDomains,
      passwordEnabled,
      googleEnabled,
      sessionLifetimeSeconds: config.sessionLifetimeSeconds ?? this.sessionOptions.lifetimeSeconds,
      sessionRefreshSeconds: config.sessionRefreshSeconds ?? this.sessionOptions.refreshSeconds
    };
    this.configBySnapshot.set(snapshot, config);
    return snapshot;
  }
}
