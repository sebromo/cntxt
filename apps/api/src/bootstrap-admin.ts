import { config as loadDotEnv } from "dotenv";
import { resolve } from "node:path";
import { Pool } from "pg";
import { createAuth, isAllowedInstitutionalEmail, LOCAL_AUTH_DEFAULTS } from "./auth";

const currentDirectory = process.cwd();
loadDotEnv({
  path: [
    resolve(currentDirectory, "apps/api/.env"),
    resolve(currentDirectory, ".env"),
    resolve(currentDirectory, "../../.env")
  ]
});

const [rawEmail, ...nameParts] = process.argv.slice(2);
const email = rawEmail?.trim().toLowerCase() ?? "";
const name = nameParts.join(" ").trim();
const password = process.env.AUTH_BOOTSTRAP_PASSWORD ?? "";
const connectionString = process.env.DATABASE_URL;
const authSecret =
  process.env.BETTER_AUTH_SECRET ?? (process.env.NODE_ENV === "development" ? LOCAL_AUTH_DEFAULTS.secret : undefined);

if (!email || !name || !password || !connectionString || !authSecret) {
  throw new Error(
    "Usage: DATABASE_URL=<url> AUTH_BOOTSTRAP_PASSWORD=<secret> npm run admin:bootstrap -w @cntxt/api -- <email> <name>"
  );
}
if (authSecret.length < 32) throw new Error("BETTER_AUTH_SECRET must contain at least 32 characters.");
if (password.length < 12 || password.length > 128) {
  throw new Error("AUTH_BOOTSTRAP_PASSWORD must be between 12 and 128 characters.");
}

const pool = new Pool({ connectionString, application_name: "cntxt-admin-bootstrap" });
try {
  const settingsResult = await pool.query<{
    auth_base_url: string;
    allowed_origins: string[];
    allowed_domains: string[];
  }>(`SELECT auth_base_url, allowed_origins, allowed_domains
      FROM cntxt.installation_auth_settings WHERE singleton = true`);
  const savedSettings = settingsResult.rows[0];
  const allowedDomains =
    savedSettings?.allowed_domains.join(",") ??
    process.env.GOOGLE_ALLOWED_DOMAINS ??
    process.env.GOOGLE_ALLOWED_DOMAIN ??
    "";
  if (name.length > 200 || !isAllowedInstitutionalEmail(email, allowedDomains)) {
    throw new Error("The bootstrap identity must use a configured email domain and a name of at most 200 characters.");
  }
  const auth = createAuth(pool, {
    mode: "password",
    baseURL: savedSettings?.auth_base_url ?? process.env.BETTER_AUTH_URL ?? LOCAL_AUTH_DEFAULTS.baseURL,
    secret: authSecret,
    allowedOrigins:
      savedSettings?.allowed_origins ??
      (process.env.ALLOWED_ORIGIN ?? "http://localhost:5173").split(",").map((value) => value.trim()),
    allowedDomain: allowedDomains,
    allowPasswordSignUp: true
  });
  const lockClient = await pool.connect();
  try {
    await lockClient.query("SELECT pg_advisory_lock(hashtext('cntxt-first-admin-bootstrap'))");
    const admins = await lockClient.query("SELECT 1 FROM cntxt.admin_users LIMIT 1");
    if (admins.rowCount) throw new Error("An administrator already exists; bootstrap is only available once.");

    const context = await auth.$context;
    const existing = await context.internalAdapter.findUserByEmail(email);
    let userId: string;
    if (existing?.user) {
      if (!existing.user.emailVerified) throw new Error("The existing identity is not verified.");
      const accounts = await context.internalAdapter.findAccounts(existing.user.id);
      if (accounts.some((account) => account.providerId === "credential")) {
        await auth.api.signInEmail({ body: { email, password } });
      } else {
        const passwordHash = await context.password.hash(password);
        await context.internalAdapter.linkAccount({
          userId: existing.user.id,
          providerId: "credential",
          accountId: existing.user.id,
          password: passwordHash
        });
      }
      userId = existing.user.id;
    } else {
      const result = await auth.api.signUpEmail({ body: { name, email, password } });
      userId = result.user.id;
      await context.internalAdapter.updateUser(userId, { emailVerified: true });
    }

    await lockClient.query("BEGIN");
    try {
      const currentAdmins = await lockClient.query("SELECT 1 FROM cntxt.admin_users LIMIT 1");
      if (currentAdmins.rowCount) throw new Error("An administrator already exists; bootstrap is only available once.");
      await lockClient.query(
        `
        INSERT INTO cntxt.admin_users (auth_user_id, granted_by)
        VALUES ($1, $1)
      `,
        [userId]
      );
      await lockClient.query(
        `
        INSERT INTO cntxt.academic_admin_audit
          (actor_user_id, action, entity_type, entity_key, field_name, new_value)
        VALUES ($1, 'bootstrap', 'auth_settings', jsonb_build_object('firstAdmin', true), 'administrator', $1)
      `,
        [userId]
      );
      await lockClient.query("COMMIT");
    } catch (error) {
      await lockClient.query("ROLLBACK");
      throw error;
    }
    console.info("Initial CNTXT administrator bootstrapped.");
  } finally {
    await lockClient.query("SELECT pg_advisory_unlock(hashtext('cntxt-first-admin-bootstrap'))").catch(() => undefined);
    lockClient.release();
  }
} finally {
  await pool.end();
}
