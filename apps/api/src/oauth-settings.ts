import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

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
