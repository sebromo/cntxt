import { normalizeEmailDomains } from "@cntxt/shared";

export interface NormalizedOAuthSettings {
  authBaseURL: string;
  allowedOrigins: string[];
  allowedDomains: string[];
  passwordEnabled: boolean;
  googleClientId: string;
}

export interface OAuthSettingsUpdate {
  settings: NormalizedOAuthSettings;
  googleClientSecret: string;
  clearGoogleClient: boolean;
}

export interface OAuthSettingsView extends NormalizedOAuthSettings {
  googleConfigured: boolean;
  redirectUri: string;
  settingsVersion: number;
  updatedAt: string;
}

export class OAuthSettingsPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OAuthSettingsPolicyError";
  }
}

const recordOf = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new OAuthSettingsPolicyError("La configuración OAuth debe ser un objeto.");
  }
  return value as Record<string, unknown>;
};

const parseSecureUrl = (value: unknown, label: string): URL => {
  if (typeof value !== "string" || !value.trim()) throw new OAuthSettingsPolicyError(`${label} es obligatorio.`);
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new OAuthSettingsPolicyError(`${label} no es una URL válida.`);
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
    throw new OAuthSettingsPolicyError(`${label} debe usar HTTPS; HTTP solo se permite en loopback y sin ruta.`);
  }
  return url;
};

export const normalizeOAuthSettings = (input: unknown): NormalizedOAuthSettings => {
  const value = recordOf(input);
  const authBaseURL = parseSecureUrl(value.authBaseURL, "La URL de autenticación").origin;
  if (!Array.isArray(value.allowedOrigins) || value.allowedOrigins.length === 0 || value.allowedOrigins.length > 20) {
    throw new OAuthSettingsPolicyError("Indica entre 1 y 20 orígenes web permitidos.");
  }
  const allowedOrigins = [
    ...new Set(value.allowedOrigins.map((origin) => parseSecureUrl(origin, "El origen web").origin))
  ];
  if (
    !Array.isArray(value.allowedDomains) ||
    value.allowedDomains.length > 20 ||
    value.allowedDomains.some((domain) => typeof domain !== "string")
  ) {
    throw new OAuthSettingsPolicyError("Indica hasta 20 dominios permitidos.");
  }
  const allowedDomains = normalizeEmailDomains(value.allowedDomains as string[]);
  const validDomain = (domain: string): boolean =>
    domain.length <= 253 &&
    domain.split(".").length >= 2 &&
    domain.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
  if (allowedDomains.some((domain) => !validDomain(domain))) {
    throw new OAuthSettingsPolicyError("Uno o más dominios permitidos no tienen un formato válido.");
  }
  if (typeof value.passwordEnabled !== "boolean") {
    throw new OAuthSettingsPolicyError("Indica si el acceso con contraseña estará habilitado.");
  }
  const googleClientId = typeof value.googleClientId === "string" ? value.googleClientId.trim() : "";
  if (googleClientId.length > 512) {
    throw new OAuthSettingsPolicyError("El Client ID de Google supera el límite permitido.");
  }
  if (googleClientId && allowedDomains.length === 0) {
    throw new OAuthSettingsPolicyError("Configura al menos un dominio permitido antes de habilitar Google.");
  }
  if (!value.passwordEnabled && !googleClientId) {
    throw new OAuthSettingsPolicyError("Debe habilitarse al menos un método de acceso.");
  }
  return { authBaseURL, allowedOrigins, allowedDomains, passwordEnabled: value.passwordEnabled, googleClientId };
};

export const validateOAuthSettingsUpdate = (input: unknown): OAuthSettingsUpdate => {
  const body = recordOf(input);
  const settings = normalizeOAuthSettings(body);
  if (settings.allowedDomains.length === 0) {
    throw new OAuthSettingsPolicyError("Mantén al menos un dominio permitido para conservar el acceso seguro.");
  }
  if (body.clearGoogleClient !== undefined && typeof body.clearGoogleClient !== "boolean") {
    throw new OAuthSettingsPolicyError("La opción para eliminar la configuración Google no es válida.");
  }
  if (body.googleClientSecret !== undefined && typeof body.googleClientSecret !== "string") {
    throw new OAuthSettingsPolicyError("El secreto de Google debe ser texto.");
  }
  const googleClientSecret = typeof body.googleClientSecret === "string" ? body.googleClientSecret.trim() : "";
  if (googleClientSecret.length > 4096) {
    throw new OAuthSettingsPolicyError("El secreto de Google supera el límite permitido.");
  }
  const clearGoogleClient = body.clearGoogleClient === true;
  if (clearGoogleClient && googleClientSecret) {
    throw new OAuthSettingsPolicyError("No puedes eliminar y reemplazar Google en la misma operación.");
  }
  return { settings, googleClientSecret, clearGoogleClient };
};
