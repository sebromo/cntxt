import { Client } from "pg";

const connectionString = process.argv[2];
if (!connectionString) throw new Error("A dedicated test database URL is required.");

const lockName = "cntxt-academic-import-processing";
const client = new Client({ connectionString, application_name: "cntxt-e2e-import-quiescence" });
let acquired = false;

try {
  await client.connect();
  const result =
    ((await client.query) < { acquired: boolean }) >
    ("SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired", [lockName]);
  acquired = result.rows[0]?.acquired === true;
  if (!acquired) {
    process.stdout.write("BUSY\n");
    process.exitCode = 1;
  } else {
    process.stdout.write("LOCKED\n");
    await new Promise((resolve) => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
    });
  }
} finally {
  try {
    if (acquired) {
      await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [lockName]);
    }
  } finally {
    await client.end();
  }
}
