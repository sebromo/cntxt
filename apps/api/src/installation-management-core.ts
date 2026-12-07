import { isAllowedInstitutionalEmail } from "./auth";
import { resolvePublicUrlConfiguration } from "./public-url";
import type { OAuthSettingsView } from "@cntxt/backend/oauth-settings";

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
