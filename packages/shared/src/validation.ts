export const normalizeEmailDomains = (domains: string | readonly string[]): string[] => {
  const values = typeof domains === "string" ? domains.split(",") : [...domains];
  return [...new Set(values.map((domain) => domain.trim().replace(/^@/, "").toLowerCase()).filter(Boolean))];
};

export const isEmailInAllowedDomains = (
  email: string | null | undefined,
  domains: string | readonly string[]
): boolean => {
  if (!email) return false;
  const at = email.lastIndexOf("@");
  if (at < 1) return false;
  return normalizeEmailDomains(domains).includes(email.slice(at + 1).toLowerCase());
};
