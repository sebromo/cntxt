import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { isEmailInAllowedDomains, type AuthUser } from "@cntxt/shared";
import type { BackendEnv } from "../env";
import { HttpError } from "../errors";

const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

interface GoogleClaims extends JWTPayload {
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

export const authenticateRequest = async (request: Request, env: BackendEnv): Promise<AuthUser> => {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    throw new HttpError(401, "AUTH_REQUIRED", "Se requiere un token de identidad.");
  }
  if (!env.GOOGLE_CLIENT_ID) {
    throw new HttpError(503, "AUTH_NOT_CONFIGURED", "La autenticación Google no está configurada.");
  }

  const token = authorization.slice("Bearer ".length).trim();
  let claims: GoogleClaims;
  try {
    const verified = await jwtVerify<GoogleClaims>(token, jwks, {
      audience: env.GOOGLE_CLIENT_ID,
      issuer: GOOGLE_ISSUERS
    });
    claims = verified.payload;
  } catch {
    throw new HttpError(401, "INVALID_ID_TOKEN", "El token de identidad no es válido o expiró.");
  }

  const email = String(claims.email ?? "").trim().toLowerCase();
  if (!email || claims.email_verified !== true) {
    throw new HttpError(403, "EMAIL_NOT_VERIFIED", "La cuenta Google no tiene un correo verificado.");
  }
  if (!isEmailInAllowedDomains(email, env.GOOGLE_ALLOWED_DOMAINS ?? env.GOOGLE_ALLOWED_DOMAIN)) {
    throw new HttpError(403, "DOMAIN_NOT_ALLOWED", "La cuenta no pertenece al dominio institucional autorizado.");
  }

  return {
    email,
    subject: String(claims.sub ?? ""),
    ...(claims.name ? { name: claims.name } : {}),
    ...(claims.picture ? { picture: claims.picture } : {})
  };
};
