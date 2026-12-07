export interface PublicUrlConfiguration {
  publicURL: string;
  origin: string;
}

export const resolvePublicUrlConfiguration = (value: string): PublicUrlConfiguration => {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("PUBLIC_URL must be an absolute HTTP or HTTPS URL.");
  }

  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !["", "/"].includes(url.pathname)
  ) {
    throw new Error("PUBLIC_URL must be an HTTPS origin; HTTP is allowed only on loopback.");
  }

  return { publicURL: url.origin, origin: url.origin };
};

export const initialPublicUrlConfiguration = (): PublicUrlConfiguration => {
  const publicURL = process.env.PUBLIC_URL?.trim();
  if (publicURL) return resolvePublicUrlConfiguration(publicURL);

  const legacyBaseURL = process.env.BETTER_AUTH_URL?.trim();
  const legacyOrigins =
    process.env.ALLOWED_ORIGIN?.split(",")
      .map((value) => value.trim())
      .filter(Boolean) ?? [];
  if (legacyBaseURL) {
    const config = resolvePublicUrlConfiguration(legacyBaseURL);
    return { publicURL: config.publicURL, origin: legacyOrigins[0] ?? config.origin };
  }
  return { publicURL: "http://localhost:5173", origin: "http://localhost:5173" };
};
