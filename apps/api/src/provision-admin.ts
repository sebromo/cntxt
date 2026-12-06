import { Pool } from "pg";
import { assertPostgres19 } from "@cntxt/backend/db/postgres";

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
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const identities = await client.query<{ id: string }>(
      `
      SELECT id FROM cntxt."user"
      WHERE id = ANY($1::text[]) AND "emailVerified" = true
      FOR SHARE
    `,
      [[targetUserId, actorUserId]]
    );
    const verifiedIds = new Set(identities.rows.map((row) => row.id));
    if (!verifiedIds.has(targetUserId) || !verifiedIds.has(actorUserId)) {
      throw new Error("Target and operator must be verified Better Auth user IDs.");
    }
    if (action === "grant") {
      await client.query(
        `
        INSERT INTO cntxt.admin_users (auth_user_id, granted_by)
        VALUES ($1, $2)
        ON CONFLICT (auth_user_id) DO UPDATE SET granted_by = EXCLUDED.granted_by
      `,
        [targetUserId, actorUserId]
      );
    } else {
      await client.query("DELETE FROM cntxt.admin_users WHERE auth_user_id = $1", [targetUserId]);
    }
    await client.query("COMMIT");
    console.info(
      `Administrative access ${action === "grant" ? "granted" : "revoked"} for verified user ID ${targetUserId}.`
    );
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
