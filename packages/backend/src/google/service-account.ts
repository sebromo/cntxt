import { importPKCS8, SignJWT } from "jose";
import type { BackendEnv } from "../env";
import { HttpError } from "../errors";

interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface TokenEntry {
  token: string;
  expiresAt: number;
}

const tokenCache = new Map<string, TokenEntry>();

export const googleAccessToken = async (env: BackendEnv, scope: string): Promise<string> => {
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    throw new HttpError(503, "SHEETS_NOT_CONFIGURED", "La integración de Google Sheets no está configurada.");
  }
  let account: ServiceAccount;
  try {
    account = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON) as ServiceAccount;
  } catch {
    throw new HttpError(503, "GOOGLE_CREDENTIALS_INVALID", "La configuración de Google Sheets no es válida.");
  }
  if (!account.client_email || !account.private_key) {
    throw new HttpError(503, "GOOGLE_CREDENTIALS_INVALID", "La configuración de Google Sheets no es válida.");
  }

  const cacheKey = `${account.client_email}:${scope}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  const tokenUri = account.token_uri ?? "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const key = await importPKCS8(account.private_key.replace(/\\n/g, "\n"), "RS256");
  const assertion = await new SignJWT({ scope })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.client_email)
    .setAudience(tokenUri)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const response = await fetch(tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  if (!response.ok) throw new HttpError(502, "GOOGLE_AUTH_FAILED", "No fue posible autenticar la sincronización con Google.");
  const body = await response.json() as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new HttpError(502, "GOOGLE_AUTH_FAILED", "Google no devolvió un token de acceso.");
  tokenCache.set(cacheKey, {
    token: body.access_token,
    expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000
  });
  return body.access_token;
};
