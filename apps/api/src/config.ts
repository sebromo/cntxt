import { config as loadDotEnv } from "dotenv";
import { resolve } from "node:path";
import type { BackendEnv } from "@cntxt/backend";
import { normalizeEmailDomains } from "@cntxt/shared";
import { LOCAL_AUTH_DEFAULTS, type AuthConfig } from "./auth";
import { loadOrCreateAuthSecret } from "./auth-secret";
import { initialPublicUrlConfiguration } from "./public-url";

const currentDirectory = process.cwd();
loadDotEnv({
  path: [
    resolve(currentDirectory, "apps/api/.env"),
    resolve(currentDirectory, ".env"),
    resolve(currentDirectory, "../../.env")
  ]
});

const required = (name: string): string => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
};

export interface ApiConfig {
  env: BackendEnv;
  host: string;
  port: number;
  logLevel: string;
  jsonBodyLimit: string;
  auth: AuthConfig;
}

export const loadConfig = (): ApiConfig => {
  const requestedAuthMode = process.env.AUTH_MODE ?? (process.env.NODE_ENV === "production" ? "both" : "password");
  if (requestedAuthMode !== "google" && requestedAuthMode !== "password" && requestedAuthMode !== "both") {
    throw new Error("AUTH_MODE must be 'google', 'password', or 'both'.");
  }
  const requestedGoogleEnabled = requestedAuthMode === "google" || requestedAuthMode === "both";
  const configuredClientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const configuredClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  const environmentGoogleConfigured = Boolean(configuredClientId && configuredClientSecret);
  const authMode = requestedGoogleEnabled && !environmentGoogleConfigured ? "password" : requestedAuthMode;
  const googleEnabled = authMode === "google" || authMode === "both";

  const port = Number(process.env.PORT ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const databaseUrl = required("DATABASE_URL");
  const publicUrl = initialPublicUrlConfiguration();
  const allowedDomains = normalizeEmailDomains(
    process.env.GOOGLE_ALLOWED_DOMAINS ?? process.env.GOOGLE_ALLOWED_DOMAIN ?? ""
  );
  const env: BackendEnv = {
    DATABASE_URL: databaseUrl,
    ALLOWED_ORIGIN: process.env.PUBLIC_URL ? publicUrl.origin : (process.env.ALLOWED_ORIGIN ?? publicUrl.origin),
    GOOGLE_ALLOWED_DOMAIN: allowedDomains.join(","),
    GOOGLE_ALLOWED_DOMAINS: allowedDomains,
    PERIODO_MATRICULAS: process.env.PERIODO_MATRICULAS ?? "20262",
    PERIODO_OPERATIVO: process.env.PERIODO_OPERATIVO ?? "20262"
  };
  const allowedOrigins = (process.env.PUBLIC_URL ? publicUrl.origin : (process.env.ALLOWED_ORIGIN ?? publicUrl.origin))
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const googleClientId = googleEnabled ? configuredClientId : undefined;
  const googleClientSecret = googleEnabled ? configuredClientSecret : undefined;
  const authSecret = loadOrCreateAuthSecret();
  const authBaseURL = process.env.PUBLIC_URL?.trim()
    ? publicUrl.publicURL
    : process.env.BETTER_AUTH_URL?.trim() || LOCAL_AUTH_DEFAULTS.baseURL;
  return {
    env,
    host: process.env.HOST ?? "0.0.0.0",
    port,
    logLevel: process.env.LOG_LEVEL ?? "info",
    jsonBodyLimit: process.env.JSON_BODY_LIMIT ?? "1mb",
    auth: {
      mode: authMode,
      baseURL: authBaseURL,
      secret: authSecret,
      googleClientId,
      googleClientSecret,
      allowedOrigins,
      allowedDomain: allowedDomains.join(","),
      allowPasswordSignUp: false
    }
  };
};
