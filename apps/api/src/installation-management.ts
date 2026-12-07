import { config as loadDotEnv } from "dotenv";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { Pool } from "pg";
import { createAuth } from "./auth";
import { AuthRuntime } from "./auth-runtime";
import { loadConfig } from "./config";
import { createAdministrationServices } from "./maintenance-composition";
import { publicUrlSettingsUpdate, validateAdministratorEmail } from "./installation-management-core";
import type { OAuthSettingsView } from "@cntxt/backend/oauth-settings";

loadDotEnv({
  path: [resolve(process.cwd(), "apps/api/.env"), resolve(process.cwd(), ".env"), resolve(process.cwd(), "../../.env")]
});

const prompt = (question: string): Promise<string> =>
  new Promise((resolvePrompt) => {
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    terminal.question(question, (answer) => {
      terminal.close();
      resolvePrompt(answer.trim());
    });
  });

const promptSecret = (question: string): Promise<string> =>
  new Promise((resolvePrompt, reject) => {
    if (!process.stdin.isTTY || !process.stdin.setRawMode) {
      reject(new Error("A terminal is required to enter a secret interactively."));
      return;
    }
    process.stdout.write(question);
    let value = "";
    const onData = (chunk: Buffer): void => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") {
          process.stdin.setRawMode(false);
          process.stdin.off("data", onData);
          reject(new Error("Operation cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          process.stdin.setRawMode(false);
          process.stdin.off("data", onData);
          process.stdin.pause();
          process.stdout.write("\n");
          resolvePrompt(value);
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
          continue;
        }
        if (character >= " " && character !== "\u007f") value += character;
      }
    };
    process.stdin.resume();
    process.stdin.setRawMode(true);
    process.stdin.on("data", onData);
  });

const confirm = async (message: string): Promise<boolean> => {
  if (process.env.CNTXT_CONFIRM === "yes") return true;
  if (process.env.CNTXT_CONFIRM === "no") return false;
  if (!process.stdin.isTTY) throw new Error("Set CNTXT_CONFIRM=yes or CNTXT_CONFIRM=no for non-interactive changes.");
  return (await prompt(`${message} Type yes to confirm: `)) === "yes";
};

const config = loadConfig();
const connectionString = config.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required.");
const pool = new Pool({ connectionString, application_name: "cntxt-installation-management" });
config.env.PG_POOL = pool;
const runtime = new AuthRuntime(pool, config.auth);
const { authorization, oauthSettings } = createAdministrationServices(
  config.env,
  pool,
  runtime,
  config.auth,
  process.env.LEGACY_AUTH_SETTINGS_ENCRYPTION_KEY
);
let auth = createAuth(pool, { ...config.auth, allowPasswordSignUp: true });

const selectOperator = async () => {
  const email = (process.env.CNTXT_OPERATOR_EMAIL ?? (await prompt("Authorized administrator email: ")))
    .trim()
    .toLowerCase();
  const identity = await (await auth.$context).internalAdapter.findUserByEmail(email);
  if (!identity?.user || !identity.user.emailVerified || !(await authorization.isAdministrator(identity.user.id))) {
    throw new Error("The operator must be a verified, active CNTXT administrator.");
  }
  return identity.user;
};

const listAdministrators = async (operatorId: string) => {
  const options = await authorization.siteAccessOptions(operatorId);
  const administrators = options.users.filter((user) => user.roles.includes("administrator"));
  if (administrators.length === 0) {
    console.info("No active administrators were returned.");
    return [];
  }
  for (const admin of administrators) console.info(`${admin.email}\t${admin.name}\t${admin.id}`);
  return administrators;
};

const askPassword = async () => {
  const password = process.env.CNTXT_NEW_ADMIN_PASSWORD ?? (await promptSecret("New administrator password: "));
  if (password.length < 12 || password.length > 128) {
    throw new Error("Administrator passwords must be between 12 and 128 characters.");
  }
  if (!process.env.CNTXT_NEW_ADMIN_PASSWORD) {
    const confirmation = await promptSecret("Confirm new administrator password: ");
    if (confirmation !== password) throw new Error("Passwords do not match.");
  }
  return password;
};

const createAdministrator = async (operatorId: string, settings: OAuthSettingsView) => {
  const email = validateAdministratorEmail(
    process.env.CNTXT_ADMIN_EMAIL ?? (await prompt("New administrator email: ")),
    settings.allowedDomains
  );
  const context = await auth.$context;
  const existing = await context.internalAdapter.findUserByEmail(email);
  let userId: string;

  if (existing?.user) {
    if (!existing.user.emailVerified) {
      throw new Error("This identity is unverified. Complete institutional verification before granting access.");
    }
    userId = existing.user.id;
    console.info(`Using the existing verified identity for ${email}.`);
  } else {
    if (!settings.passwordEnabled) {
      throw new Error(
        "Password login is disabled. Create the identity through the configured institutional provider first."
      );
    }
    const name = process.env.CNTXT_ADMIN_NAME ?? (await prompt("New administrator display name: "));
    if (!name.trim() || name.trim().length > 200) throw new Error("Display name must contain 1–200 characters.");
    const password = await askPassword();
    const created = await auth.api.signUpEmail({ body: { name: name.trim(), email, password } });
    userId = created.user.id;
    await context.internalAdapter.updateUser(userId, { emailVerified: true });
    console.info("A password identity was created and verified by this operator-controlled workflow.");
  }

  if (!(await confirm(`Grant administrator access to ${email}?`))) return;
  await authorization.updateUserRole(operatorId, userId, "administrator", true);
  console.info(`Administrator access granted to ${email}.`);
};

const updateAdministrator = async (operatorId: string, settings: OAuthSettingsView) => {
  const admins = await listAdministrators(operatorId);
  const email = (process.env.CNTXT_TARGET_EMAIL ?? (await prompt("Administrator email to update: ")))
    .trim()
    .toLowerCase();
  const target = admins.find((admin) => admin.email.toLowerCase() === email);
  if (!target) throw new Error("Select an active administrator from the list above.");
  const name = (process.env.CNTXT_ADMIN_NAME ?? (await prompt(`Display name [${target.name}]: `))) || target.name;
  const nextEmailInput = (process.env.CNTXT_ADMIN_EMAIL ?? (await prompt(`Email [${target.email}]: `))) || target.email;
  const nextEmail = validateAdministratorEmail(nextEmailInput, settings.allowedDomains);
  if (!name.trim() || name.trim().length > 200) throw new Error("Display name must contain 1–200 characters.");
  console.info(`Proposed identity: ${target.email} → ${nextEmail}; display name: ${name.trim()}`);
  if (!(await confirm("Save this administrator identity change? The operator confirms the new email is verified."))) {
    return;
  }
  await (
    await auth.$context
  ).internalAdapter.updateUser(target.id, {
    email: nextEmail,
    emailVerified: true,
    name: name.trim()
  });
  try {
    await authorization.recordAdministratorIdentityChange(
      operatorId,
      target.id,
      { email: target.email, name: target.name },
      { email: nextEmail, name: name.trim() }
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown error";
    throw new Error(`The identity was updated, but its audit record failed: ${detail}`, { cause: error });
  }
  console.info("Administrator identity updated through Better Auth.");
};

const deactivateAdministrator = async (operatorId: string) => {
  const admins = await listAdministrators(operatorId);
  const email = (process.env.CNTXT_TARGET_EMAIL ?? (await prompt("Administrator email to deactivate: ")))
    .trim()
    .toLowerCase();
  const target = admins.find((admin) => admin.email.toLowerCase() === email);
  if (!target) throw new Error("Select an active administrator from the list above.");
  if (!(await confirm(`Remove administrator privileges from ${target.email}? The account itself will remain.`))) return;
  await authorization.updateUserRole(operatorId, target.id, "administrator", false);
  console.info(`Administrator privileges removed from ${target.email}.`);
};

const configurePublicUrl = async (operatorId: string) => {
  const current = await oauthSettings.read(operatorId);
  const proposed = publicUrlSettingsUpdate(
    current,
    process.env.CNTXT_PUBLIC_URL ?? (await prompt("New canonical public URL: "))
  );
  console.info(`Current public URL: ${current.authBaseURL}`);
  console.info(`New public URL: ${proposed.authBaseURL}`);
  console.info(`Browser origin: ${proposed.allowedOrigins[0]}`);
  console.info(`Google callback URL: ${new URL("/api/auth/callback/google", proposed.authBaseURL).toString()}`);
  console.info(`Allowed email domains remain unchanged: ${current.allowedDomains.join(", ")}`);
  console.info("Existing OAuth credentials and login methods will be preserved.");
  console.info("Update the authorized origin and callback URL in your OAuth provider if Google sign-in is enabled.");
  if (!(await confirm("Apply this configuration?"))) return;
  await oauthSettings.update(operatorId, proposed);
  console.info("Public URL saved. Restart the API to activate the updated authentication origins.");
};

const run = async () => {
  const command = process.argv[2];
  if (command !== "admins" && command !== "configuration") {
    throw new Error("Usage: installation-management.js <admins|configuration>");
  }
  if (!process.stdin.isTTY) {
    if (!process.env.CNTXT_OPERATOR_EMAIL) throw new Error("Set CNTXT_OPERATOR_EMAIL for non-interactive management.");
    if (!process.env.CNTXT_CONFIRM)
      throw new Error("Set CNTXT_CONFIRM=yes or CNTXT_CONFIRM=no for non-interactive management.");
    if (command === "configuration" && !process.env.CNTXT_PUBLIC_URL) {
      throw new Error("Set CNTXT_PUBLIC_URL for non-interactive configuration changes.");
    }
    if (command === "admins" && !process.env.CNTXT_ADMIN_ACTION) {
      throw new Error("Set CNTXT_ADMIN_ACTION for non-interactive administrator management.");
    }
  }
  const operator = await selectOperator();
  const settings = await oauthSettings.read(operator.id);
  auth = createAuth(pool, {
    ...config.auth,
    mode: "password",
    baseURL: settings.authBaseURL,
    allowedOrigins: settings.allowedOrigins,
    allowedDomain: settings.allowedDomains.join(","),
    allowPasswordSignUp: true
  });

  if (command === "configuration") {
    await configurePublicUrl(operator.id);
    return;
  }
  console.info("Administrator management (only the site administrator role is currently supported).");
  console.info(
    "  1. List administrators\n  2. Create or grant administrator access\n  3. Update administrator identity\n  4. Deactivate administrator"
  );
  const action = process.env.CNTXT_ADMIN_ACTION ?? (await prompt("Select an operation: "));
  switch (action) {
    case "1":
      await listAdministrators(operator.id);
      break;
    case "2":
      await createAdministrator(operator.id, settings);
      break;
    case "3":
      await updateAdministrator(operator.id, settings);
      break;
    case "4":
      await deactivateAdministrator(operator.id);
      break;
    default:
      throw new Error("Choose an operation from 1 to 4.");
  }
};

try {
  await run();
} finally {
  await pool.end();
}
