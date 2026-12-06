import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { normalizeEmailDomains } from "@cntxt/shared";

export interface NormalizedOAuthSettings {
  authBaseURL: string;
  allowedOrigins: string[];
  allowedDomains: string[];
  passwordEnabled: boolean;
  googleClientId: string;
}

export class OAuthSettingsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OAuthSettingsValidationError";
  }
}

const recordOf = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new OAuthSettingsValidationError("La configuración OAuth debe ser un objeto.");
  }
  return value as Record<string, unknown>;
};

const parseSecureUrl = (value: unknown, label: string): URL => {
  if (typeof value !== "string" || !value.trim()) throw new OAuthSettingsValidationError(`${label} es obligatorio.`);
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new OAuthSettingsValidationError(`${label} no es una URL válida.`);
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
    throw new OAuthSettingsValidationError(`${label} debe usar HTTPS; HTTP solo se permite en loopback y sin ruta.`);
  }
  return url;
};

export const normalizeOAuthSettings = (input: unknown): NormalizedOAuthSettings => {
  const value = recordOf(input);
  const authBaseURL = parseSecureUrl(value.authBaseURL, "La URL de autenticación").origin;
  if (!Array.isArray(value.allowedOrigins) || value.allowedOrigins.length === 0 || value.allowedOrigins.length > 20) {
    throw new OAuthSettingsValidationError("Indica entre 1 y 20 orígenes web permitidos.");
  }
  const allowedOrigins = [
    ...new Set(value.allowedOrigins.map((origin) => parseSecureUrl(origin, "El origen web").origin))
  ];
  if (
    !Array.isArray(value.allowedDomains) ||
    value.allowedDomains.length > 20 ||
    value.allowedDomains.some((domain) => typeof domain !== "string")
  ) {
    throw new OAuthSettingsValidationError("Indica hasta 20 dominios permitidos.");
  }
  const allowedDomains = normalizeEmailDomains(value.allowedDomains as string[]);
  const validDomain = (domain: string): boolean =>
    domain.length <= 253 &&
    domain.split(".").length >= 2 &&
    domain.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
  if (allowedDomains.some((domain) => !validDomain(domain))) {
    throw new OAuthSettingsValidationError("Uno o más dominios permitidos no tienen un formato válido.");
  }
  if (typeof value.passwordEnabled !== "boolean")
    throw new OAuthSettingsValidationError("Indica si el acceso con contraseña estará habilitado.");
  const googleClientId = typeof value.googleClientId === "string" ? value.googleClientId.trim() : "";
  if (googleClientId.length > 512)
    throw new OAuthSettingsValidationError("El Client ID de Google supera el límite permitido.");
  if (googleClientId && allowedDomains.length === 0)
    throw new OAuthSettingsValidationError("Configura al menos un dominio permitido antes de habilitar Google.");
  if (!value.passwordEnabled && !googleClientId)
    throw new OAuthSettingsValidationError("Debe habilitarse al menos un método de acceso.");
  return { authBaseURL, allowedOrigins, allowedDomains, passwordEnabled: value.passwordEnabled, googleClientId };
};

const legacyEncryptionKey = (keyHex: string): Buffer => {
  if (!/^[0-9a-f]{64}$/i.test(keyHex))
    throw new Error("The legacy OAuth encryption key must contain 32 bytes in hexadecimal.");
  return Buffer.from(keyHex, "hex");
};

const deriveOAuthEncryptionKey = (authSecret: string): Buffer => {
  if (!authSecret) throw new Error("BETTER_AUTH_SECRET is required to encrypt OAuth settings.");
  return Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(authSecret, "utf8"),
      Buffer.from("cntxt-installation-auth-settings", "utf8"),
      Buffer.from("google-client-secret/aes-256-gcm/v2", "utf8"),
      32
    )
  );
};

export const encryptOAuthSecret = (secret: string, authSecret: string): string => {
  if (!secret) throw new Error("El secreto de Google no puede estar vacío.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveOAuthEncryptionKey(authSecret), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [
    "v2",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url")
  ].join(".");
};

export const decryptOAuthSecret = (encoded: string, authSecret: string, legacyKey?: string): string => {
  const [version, ivValue, tagValue, ciphertextValue, extra] = encoded.split(".");
  if ((version !== "v1" && version !== "v2") || !ivValue || !tagValue || !ciphertextValue || extra !== undefined) {
    throw new Error("El secreto de Google cifrado tiene un formato no válido.");
  }
  const key =
    version === "v1"
      ? legacyKey
        ? legacyEncryptionKey(legacyKey)
        : (() => {
            throw new Error("Legacy OAuth ciphertext requires LEGACY_AUTH_SETTINGS_ENCRYPTION_KEY.");
          })()
      : deriveOAuthEncryptionKey(authSecret);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivValue, "base64url"));
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertextValue, "base64url")), decipher.final()]).toString("utf8");
};
