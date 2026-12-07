import { Pool } from "pg";
import { assertPostgres19 } from "@cntxt/backend/database";
import { createAccessControlService } from "./maintenance-composition";

const [action, targetUserId, actorUserId] = process.argv.slice(2);
const connectionString = process.env.DATABASE_URL;
if ((action !== "grant" && action !== "revoke") || !targetUserId || !actorUserId || !connectionString) {
  throw new Error(
    "Usage: DATABASE_URL=<url> npm run admin:access -w @cntxt/api -- <grant|revoke> <target-user-id> <operator-user-id>"
  );
}
if (targetUserId.length > 200 || actorUserId.length > 200) {
  throw new Error("Better Auth user IDs must not exceed 200 characters.");
}

const pool = new Pool({ connectionString, application_name: "cntxt-admin-access-provisioning" });
try {
  await assertPostgres19(pool);
  const identities = await pool.query<{ id: string }>(
    `
    SELECT id FROM cntxt."user"
    WHERE id = ANY($1::text[]) AND "emailVerified" = true
  `,
    [[targetUserId, actorUserId]]
  );
  const verifiedIds = new Set(identities.rows.map((row) => row.id));
  if (!verifiedIds.has(targetUserId) || !verifiedIds.has(actorUserId)) {
    throw new Error("Target and operator must be verified Better Auth user IDs.");
  }
  const authorization = createAccessControlService({
    DATABASE_URL: connectionString,
    ALLOWED_ORIGIN: "",
    GOOGLE_ALLOWED_DOMAIN: "",
    PERIODO_MATRICULAS: "",
    PERIODO_OPERATIVO: "",
    PG_POOL: pool
  });
  await authorization.updateUserRole(actorUserId, targetUserId, "administrator", action === "grant");
  console.info(
    `Administrative access ${action === "grant" ? "granted" : "revoked"} for verified user ID ${targetUserId}.`
  );
} finally {
  await pool.end();
}
