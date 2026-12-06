import { isAllowedInstitutionalEmail } from "./auth";

export const resolveBootstrapEmailDomain = (email: string, configuredDomains: readonly string[]): string => {
  const allowedDomains = configuredDomains
    .map((domain) => domain.trim().replace(/^@/, "").toLowerCase())
    .filter(Boolean);
  if (allowedDomains.length > 0) {
    if (!isAllowedInstitutionalEmail(email, allowedDomains)) {
      throw new Error("The bootstrap identity must use a configured email domain.");
    }
    return allowedDomains.join(",");
  }
  const match = /^[^@\s]+@([^@\s]+)$/.exec(email);
  const domain = match?.[1]?.toLowerCase();
  if (!domain || !isAllowedInstitutionalEmail(email, domain)) {
    throw new Error("The bootstrap identity must use a valid email address.");
  }
  return domain;
};
