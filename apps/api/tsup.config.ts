import { defineConfig } from "tsup";

export default defineConfig({
  entry: [
    "src/server.ts",
    "src/migrate.ts",
    "src/migrate-auth.ts",
    "src/setup-test-db.ts",
    "src/provision-password-user.ts",
    "src/provision-admin.ts",
    "src/bootstrap-admin.ts"
  ],
  format: ["esm"],
  platform: "node",
  target: "node26",
  bundle: true,
  splitting: false,
  sourcemap: true,
  clean: true,
  loader: { ".sql": "text" },
  noExternal: ["@cntxt/shared", "@cntxt/backend"],
  external: ["dotenv", "express", "pg", "pg-copy-streams", "pino", "pino-http", "better-auth", "kysely"]
});
