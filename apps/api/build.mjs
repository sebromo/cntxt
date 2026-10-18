import { rm } from "node:fs/promises";
import { build, context } from "esbuild";

const options = {
  entryPoints: [
    "src/server.ts",
    "src/migrate.ts",
    "src/migrate-auth.ts",
    "src/setup-test-db.ts",
    "src/provision-password-user.ts",
    "src/provision-admin.ts",
    "src/bootstrap-admin.ts"
  ],
  outdir: "dist",
  bundle: true,
  splitting: false,
  sourcemap: true,
  format: "esm",
  platform: "node",
  target: "node22",
  loader: { ".sql": "text" },
  external: ["dotenv", "express", "pg", "pg-copy-streams", "pino", "pino-http", "better-auth", "kysely"]
};

await rm("dist", { recursive: true, force: true });

if (process.argv.includes("--watch")) {
  const buildContext = await context(options);
  await buildContext.watch();
} else {
  await build(options);
}