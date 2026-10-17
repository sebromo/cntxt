import { config as loadDotEnv } from "dotenv";
import { resolve } from "node:path";
import { Pool } from "pg";
import { createAuth, isAllowedInstitutionalEmail, LOCAL_AUTH_DEFAULTS } from "./auth";

const currentDirectory = process.cwd();
loadDotEnv({ path: [
  resolve(currentDirectory, "apps/api/.env"),
  resolve(currentDirectory, ".env"),
  resolve(currentDirectory, "../../.env")
] });

const email = process.argv[2]?.trim().toLowerCase();
const name = process.argv.slice(3).join(" ").trim();
const password = process.env.AUTH_PROVISION_PASSWORD;
const authSecret = process.env.BETTER_AUTH_SECRET
  ?? (process.env.NODE_ENV === "development" ? LOCAL_AUTH_DEFAULTS.secret : undefined);
const allowedDomain = process.env.GOOGLE_ALLOWED_DOMAIN ?? "pascualbravo.edu.co";
if (!email || !name || !password || !authSecret) {
  throw new Error("Usage: AUTH_PROVISION_PASSWORD=<secret> npm run auth:provision -w @cntxt/api -- <email> <name>");
}
if (authSecret.length < 32) {
  throw new Error("BETTER_AUTH_SECRET must contain at least 32 characters.");
}
if (!isAllowedInstitutionalEmail(email, allowedDomain)) {
  throw new Error(`Account email must use the configured institutional domain (${allowedDomain}).`);
}
if (password.length < 12 || password.length > 128) {
  throw new Error("AUTH_PROVISION_PASSWORD must be between 12 and 128 characters.");
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required.");
const pool = new Pool({ connectionString, application_name: "cntxt-account-provisioning" });
const auth = createAuth(pool, {
  mode: "password",
  baseURL: process.env.BETTER_AUTH_URL ?? LOCAL_AUTH_DEFAULTS.baseURL,
  secret: authSecret,
  allowedOrigins: (process.env.ALLOWED_ORIGIN ?? "http://localhost:5173").split(",").map((value) => value.trim()),
  allowedDomain,
  allowPasswordSignUp: true
});

try {
  const teacher = await pool.query(
    `SELECT 1 FROM cntxt.teachers
     WHERE lower(teacher_email_institutional) = lower($1) AND active`,
    [email]
  );
  if (!teacher.rowCount) {
    throw new Error("No active CNTXT teacher has this institutional email; provision the teacher assignment first.");
  }
  const context = await auth.$context;
  const existing = await context.internalAdapter.findUserByEmail(email);
  if (existing?.user) {
    if (!existing.user.emailVerified) {
      throw new Error("Existing identity is not verified; refusing to add password access.");
    }
    const accounts = await context.internalAdapter.findAccounts(existing.user.id);
    if (accounts.some((account) => account.providerId === "credential")) {
      throw new Error("This identity already has password access; refusing to replace its password.");
    }
    const passwordHash = await context.password.hash(password);
    await context.internalAdapter.linkAccount({
      userId: existing.user.id,
      providerId: "credential",
      accountId: existing.user.id,
      password: passwordHash
    });
  } else {
    const result = await auth.api.signUpEmail({
      body: { name, email, password }
    });
    await context.internalAdapter.updateUser(result.user.id, { emailVerified: true });
  }
  console.info("Institutional credential login provisioned.");
} finally {
  await pool.end();
}