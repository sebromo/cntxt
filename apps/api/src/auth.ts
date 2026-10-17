import { betterAuth, type BetterAuthOptions } from "better-auth";
import { PostgresDialect } from "kysely";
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
}

export const isAllowedGoogleIdentity = (
  identity: { email?: string | null; emailVerified?: boolean },
  allowedDomain: string
): boolean => identity.emailVerified === true && isAllowedInstitutionalEmail(identity.email, allowedDomain);

export const isAllowedInstitutionalEmail = (
  email: string | null | undefined,
  allowedDomain: string
): boolean => {
  if (!email) return false;
  const at = email.lastIndexOf("@");
  if (at < 1) return false;
  return email.slice(at + 1).toLowerCase() === allowedDomain.trim().replace(/^@/, "").toLowerCase();
};

export const createAuth = (
  pool: Pool,
  config: AuthConfig,
  plugins: BetterAuthOptions["plugins"] = []
) => {
  const secureCookies = new URL(config.baseURL).protocol === "https:";
  const trustedOrigins = [...new Set([new URL(config.baseURL).origin, ...config.allowedOrigins])];
  const googleEnabled = config.mode === "google" || config.mode === "both";
  const passwordEnabled = config.mode === "password" || config.mode === "both";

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
        const allowedEmail = isAllowedInstitutionalEmail(user.email, config.allowedDomain);
        const verifiedGoogleEmail = source.oauth?.providerId !== "google" || isAllowedGoogleIdentity(user, config.allowedDomain);
        if (!allowedEmail || !verifiedGoogleEmail) {
          return {
            error: "email_not_allowed",
            errorDescription: "Usa una cuenta institucional verificada."
          };
        }
      }
    },
    ...(googleEnabled ? {
      socialProviders: {
        google: {
          clientId: config.googleClientId!,
          clientSecret: config.googleClientSecret!,
          hd: config.allowedDomain,
          prompt: "select_account",
          requireEmailVerification: true,
          disableIdTokenSignIn: true,
          disableImplicitSignUp: true
        }
      },
    } : {}),
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24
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
