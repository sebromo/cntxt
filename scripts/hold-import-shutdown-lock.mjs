import { Client } from "pg";

const connectionString = process.argv[2];

const lockName = "cntxt-academic-import-processing";

const waitForShutdown = () =>
  new Promise((resolve) => {
    const finish = () => {
      process.off("SIGINT", finish);
      process.off("SIGTERM", finish);
      resolve();
    };
    process.once("SIGINT", finish);
    process.once("SIGTERM", finish);
  });

const main = async () => {
  if (!connectionString) throw new Error("A dedicated test database URL is required.");

  const client = new Client({ connectionString, application_name: "cntxt-e2e-import-quiescence" });
  let acquired = false;
  await client.connect();
  try {
    const result = await client.query(
      "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired",
      [lockName]
    );
    acquired = result.rows[0]?.acquired === true;
    if (!acquired) {
      process.stdout.write("BUSY\n");
      process.exitCode = 1;
      return;
    }

    const shutdown = waitForShutdown();
    process.stdout.write("LOCKED\n");
    await shutdown;
  } finally {
    if (acquired) {
      const result = await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0)) AS released", [lockName]);
      if (result.rows[0]?.released !== true) {
        throw new Error("The academic-import shutdown lock was not held by this PostgreSQL session.");
      }
    }
    await client.end();
  }
};

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
