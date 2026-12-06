import {
  closeSync,
  chmodSync,
  existsSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";
import { LOCAL_AUTH_DEFAULTS } from "./auth";

const validateSecret = (secret: string): string => {
  if (secret.length < 32) throw new Error("BETTER_AUTH_SECRET must contain at least 32 characters.");
  return secret;
};

const readSecretFile = (filePath: string): string | undefined => {
  if (!existsSync(filePath)) return undefined;
  const metadata = lstatSync(filePath);
  if (!metadata.isFile()) throw new Error("The Better Auth secret path must be a regular file.");
  chmodSync(filePath, 0o600);
  const persistedSecret = readFileSync(filePath, "utf8").trim();
  try {
    return validateSecret(persistedSecret);
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`The persisted Better Auth secret at "${filePath}" is invalid: ${error.message}`, {
        cause: error
      });
    }
    throw error;
  }
};

const persistSecretAtomically = (filePath: string, secret: string): string => {
  const directory = dirname(filePath);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
  const temporaryPath = `${filePath}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
  const descriptor = openSync(temporaryPath, "wx", 0o600);
  try {
    writeFileSync(descriptor, `${validateSecret(secret)}\n`, "utf8");
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  let linked = false;
  try {
    linkSync(temporaryPath, filePath);
    linked = true;
  } catch (error) {
    if (!existsSync(filePath)) throw error;
  } finally {
    unlinkSync(temporaryPath);
  }
  if (linked) {
    const directoryDescriptor = openSync(directory, "r");
    try {
      fsyncSync(directoryDescriptor);
    } finally {
      closeSync(directoryDescriptor);
    }
  }
  return readSecretFile(filePath) ?? validateSecret(secret);
};

export const loadOrCreateAuthSecret = (): string => {
  const secretPath = process.env.CNTXT_AUTH_SECRET_FILE;
  const persistedSecret = secretPath ? readSecretFile(secretPath) : undefined;
  if (persistedSecret) return persistedSecret;

  const configuredValue = process.env.BETTER_AUTH_SECRET?.trim();
  const configuredSecret = configuredValue ? validateSecret(configuredValue) : undefined;
  if (secretPath) {
    return persistSecretAtomically(secretPath, configuredSecret || randomBytes(32).toString("hex"));
  }
  if (configuredSecret) return validateSecret(configuredSecret);
  if (process.env.NODE_ENV === "development") return LOCAL_AUTH_DEFAULTS.secret;
  throw new Error("BETTER_AUTH_SECRET is required when persistent secret storage is not configured.");
};
