import { betterAuth, type BetterAuthOptions } from "better-auth";
import { PostgresDialect } from "kysely";
import { isEmailInAllowedDomains, normalizeEmailDomains } from "@cntxt/shared";
import type { Pool } from "pg";

export const LOCAL_AUTH_DEFAULTS = {
  baseURL: "http://localhost:3000",
  secret: "cntxt-local-development-secret-change-before-deploy-2026"
} as const;

export interface AuthConfig {
  mode: "google" | "password" | "both";
  baseURL: string;
  secret: string;
  googleClientId?: string;
  googleClientSecret?: string;
  allowedOrigins: string[];
  allowedDomain: string;
  allowPasswordSignUp?: boolean;
  sessionLifetimeSeconds?: number;
  sessionRefreshSeconds?: number;
}

export const isAllowedGoogleIdentity = (
  identity: { email?: string | null; emailVerified?: boolean },
  allowedDomain: string | readonly string[]
): boolean => identity.emailVerified === true && isAllowedInstitutionalEmail(identity.email, allowedDomain);

export const isAllowedInstitutionalEmail = (
  email: string | null | undefined,
  allowedDomain: string | readonly string[]
): boolean => isEmailInAllowedDomains(email, allowedDomain);

export const googleHostedDomainHint = (allowedDomains: readonly string[]): string | undefined => {
  if (allowedDomains.length !== 1) return undefined;
  const [domain] = allowedDomains;
  return domain && !["gmail.com", "googlemail.com"].includes(domain) ? domain : undefined;
};

export const createAuth = (pool: Pool, config: AuthConfig, plugins: BetterAuthOptions["plugins"] = []) => {
  const secureCookies = new URL(config.baseURL).protocol === "https:";
  const trustedOrigins = [...new Set([new URL(config.baseURL).origin, ...config.allowedOrigins])];
  const googleEnabled = config.mode === "google" || config.mode === "both";
  const passwordEnabled = config.mode === "password" || config.mode === "both";
  const allowedDomains = normalizeEmailDomains(config.allowedDomain);
  const googleHostedDomain = googleHostedDomainHint(allowedDomains);

  return betterAuth({
    baseURL: config.baseURL,
    secret: config.secret,
    trustedOrigins,
    plugins,
    database: {
      dialect: new PostgresDialect({ pool }),
      type: "postgres",
      schemaName: "cntxt"
    },
    emailAndPassword: {
      enabled: passwordEnabled,
      disableSignUp: !config.allowPasswordSignUp,
      autoSignIn: false
    },
    account: {
      accountLinking: { enabled: true, trustedProviders: ["google"] }
    },
    user: {
      validateUserInfo: ({ user, source }) => {
        const allowedEmail = isAllowedInstitutionalEmail(user.email, allowedDomains);
        const verifiedGoogleEmail =
          source.oauth?.providerId !== "google" || isAllowedGoogleIdentity(user, allowedDomains);
        if (!allowedEmail || !verifiedGoogleEmail) {
          return {
            error: "email_not_allowed",
            errorDescription: "Usa una cuenta institucional verificada."
          };
        }
      }
    },
    ...(googleEnabled
      ? {
          socialProviders: {
            google: {
              clientId: config.googleClientId!,
              clientSecret: config.googleClientSecret!,
              hd: googleHostedDomain,
              prompt: "select_account",
              requireEmailVerification: true,
              disableIdTokenSignIn: true
            }
          }
        }
      : {}),
    session: {
      expiresIn: config.sessionLifetimeSeconds ?? 60 * 60 * 24 * 7,
      updateAge: config.sessionRefreshSeconds ?? 60 * 60 * 24
    },
    advanced: {
      useSecureCookies: secureCookies,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: secureCookies
      }
    }
  });
};
