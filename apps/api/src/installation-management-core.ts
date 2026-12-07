import { isAllowedInstitutionalEmail } from "./auth";
import { resolvePublicUrlConfiguration } from "./public-url";
import type { OAuthSettingsView } from "@cntxt/backend/oauth-settings";

export class AdministratorAuthorizationError extends Error {
  constructor() {
    super("The operator must be a verified, active CNTXT administrator.");
    this.name = "AdministratorAuthorizationError";
  }
}

export const isVerifiedAdministratorOperator = (
  identity: { emailVerified: boolean } | null,
  isAdministrator: boolean
): boolean => Boolean(identity?.emailVerified && isAdministrator);

export const runManagementCommand = async (
  command: () => Promise<void>,
  interactive: boolean,
  writeError: (message: string) => void = console.error
): Promise<number> => {
  try {
    await command();
    return 0;
  } catch (error) {
    if (error instanceof AdministratorAuthorizationError) {
      writeError(
        [
          "Administrator authorization failed.",
          "",
          "The operator must be a verified, active CNTXT administrator.",
          "No changes were made."
        ].join("\n")
      );
      return interactive ? 0 : 1;
    }
    writeError(error instanceof Error ? (error.stack ?? error.message) : String(error));
    return 1;
  }
};

export const validateAdministratorEmail = (email: string, allowedDomains: readonly string[]): string => {
  const normalizedEmail = email.trim().toLowerCase();
  if (!isAllowedInstitutionalEmail(normalizedEmail, allowedDomains)) {
    throw new Error("Administrator email must match a configured institutional email domain.");
  }
  return normalizedEmail;
};

export const publicUrlSettingsUpdate = (settings: OAuthSettingsView, value: string) => {
  const publicUrl = resolvePublicUrlConfiguration(value);
  return {
    authBaseURL: publicUrl.publicURL,
    allowedOrigins: [publicUrl.origin],
    allowedDomains: settings.allowedDomains,
    passwordEnabled: settings.passwordEnabled,
    googleClientId: settings.googleClientId,
    googleClientSecret: "",
    clearGoogleClient: false
  };
};
