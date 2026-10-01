import { importPKCS8, SignJWT } from "jose";
import type { Env } from "../env";
import { HttpError } from "../errors";

export type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { arrayValue: { values: FirestoreValue[] } }
  | { mapValue: { fields: Record<string, FirestoreValue> } };

export type FirestoreFields = Record<string, FirestoreValue>;

interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface TokenCacheEntry {
  token: string;
  expiresAt: number;
}

const tokenCache = new Map<string, TokenCacheEntry>();

export const fromFirestore = (value: FirestoreValue | undefined): unknown => {
  if (!value) return null;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("nullValue" in value) return null;
  if ("timestampValue" in value) return value.timestampValue;
  if ("arrayValue" in value) return value.arrayValue.values.map(fromFirestore);
  if ("mapValue" in value) return Object.fromEntries(
    Object.entries(value.mapValue.fields).map(([key, child]) => [key, fromFirestore(child)])
  );
  return null;
};

export const toFirestore = (value: unknown): FirestoreValue => {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toFirestore) } };
  if (typeof value === "object") {
    return {
      mapValue: {
        fields: Object.fromEntries(Object.entries(value).map(([key, child]) => [key, toFirestore(child)]))
      }
    };
  }
  throw new TypeError(`Unsupported Firestore value: ${typeof value}`);
};

export class FirestoreClient {
  private readonly baseUrl: string;
  private readonly serviceAccount: ServiceAccount;

  constructor(env: Env) {
    if (!env.GOOGLE_SERVICE_ACCOUNT_JSON) {
      throw new HttpError(503, "FIRESTORE_NOT_CONFIGURED", "Firestore no está configurado en el Worker.");
    }
    try {
      this.serviceAccount = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON) as ServiceAccount;
    } catch {
      throw new HttpError(503, "FIRESTORE_CONFIG_INVALID", "La configuración de Firestore no es válida.");
    }
    this.baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(env.GCP_PROJECT_ID)}/databases/${encodeURIComponent(env.FIRESTORE_DATABASE)}/documents`;
  }

  public async accessTokenFor(scope = "https://www.googleapis.com/auth/datastore"): Promise<string> {
    const cacheKey = `${this.serviceAccount.client_email}:${scope}`;
    const cached = tokenCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
    const now = Math.floor(Date.now() / 1000);
    const key = await importPKCS8(this.serviceAccount.private_key.replace(/\\n/g, "\n"), "RS256");
    const assertion = await new SignJWT({ scope })
      .setProtectedHeader({ alg: "RS256", typ: "JWT" })
      .setIssuer(this.serviceAccount.client_email)
      .setAudience(this.serviceAccount.token_uri ?? "https://oauth2.googleapis.com/token")
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(key);
    const response = await fetch(this.serviceAccount.token_uri ?? "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(assertion)}`
    });
    if (!response.ok) throw new HttpError(502, "GOOGLE_AUTH_FAILED", "No fue posible autenticar el Worker ante Google.");
    const body = await response.json() as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new HttpError(502, "GOOGLE_AUTH_FAILED", "Google no devolvió un token de acceso.");
    tokenCache.set(cacheKey, {
      token: body.access_token,
      expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000
    });
    return body.access_token;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const token = await this.accessTokenFor();
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        ...(init?.headers ?? {})
      }
    });
    const text = await response.text();
    const body = text ? JSON.parse(text) as T & { error?: { message?: string } } : null;
    if (!response.ok) {
      const status = response.status === 404 ? 404 : 502;
      throw new HttpError(status, response.status === 404 ? "NOT_FOUND" : "FIRESTORE_ERROR", body?.error?.message ?? "Firestore rechazó la operación.");
    }
    return body as T;
  }

  async getDocument(path: string): Promise<{ name: string; fields?: FirestoreFields } | null> {
    try {
      return await this.request<{ name: string; fields?: FirestoreFields }>(`/${path}`);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return null;
      throw error;
    }
  }

  async patchDocument(path: string, fields: FirestoreFields): Promise<void> {
    await this.request(`/${path}`, { method: "PATCH", body: JSON.stringify({ fields }) });
  }

  async runQuery(parentPath: string, structuredQuery: Record<string, unknown>): Promise<Array<{ name: string; fields?: FirestoreFields }>> {
    const token = await this.accessTokenFor();
    const parentDocumentPath = parentPath.split("/documents/")[1];
    const queryUrl = parentDocumentPath ? `${this.baseUrl}/${parentDocumentPath}:runQuery` : `${this.baseUrl}:runQuery`;
    const response = await fetch(queryUrl, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ parent: parentPath, structuredQuery })
    });
    const body = await response.json() as Array<{ document?: { name: string; fields?: FirestoreFields }; error?: { message?: string } }>;
    if (!response.ok) {
      throw new HttpError(502, "FIRESTORE_QUERY_FAILED", "No fue posible consultar Firestore.");
    }
    const documents = body.flatMap((row) => row.document ? [row.document] : []);
    return documents;
  }
}
