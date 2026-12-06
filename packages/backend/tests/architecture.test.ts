import { readdir, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const webFeaturesDirectory = join(repositoryRoot, "apps/web/src/features");
const sourceFiles = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? sourceFiles(path) : /\.(?:ts|tsx)$/.test(entry.name) ? [path] : [];
    })
  );
  return nested.flat();
};

const sourceText = async (directory: string) =>
  Promise.all(
    (await sourceFiles(directory)).map(async (path) => ({
      path: relative(repositoryRoot, path),
      content: await readFile(path, "utf8")
    }))
  );
const importSpecifiers = (content: string): string[] =>
  [...content.matchAll(/(?:from\s+|import\s*\(\s*)["']([^"']+)["']/g)].map((match) => match[1] ?? "");
const isWithinDirectory = (directory: string, candidate: string): boolean => {
  const path = relative(directory, candidate);
  return path === "" || (!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`));
};

describe("architecture boundaries", () => {
  it("keeps the Fetch router and compatibility bridge out of the application", async () => {
    const sources = [
      ...(await sourceText(join(repositoryRoot, "packages/backend/src"))),
      ...(await sourceText(join(repositoryRoot, "apps/api/src")))
    ];
    expect(
      sources.filter(({ content }) => /\bfetchApi\b|Express-to-Fetch|Fetch compatibility router/.test(content))
    ).toEqual([]);
    expect(sources.filter(({ content }) => /\bCntxtRepository\b/.test(content))).toEqual([]);
  });

  it("prevents removed mixed-responsibility modules from being recreated", async () => {
    const sources = [
      ...(await sourceText(join(repositoryRoot, "packages/backend/src"))),
      ...(await sourceText(join(repositoryRoot, "apps/api/src")))
    ];
    const removedModules = new Set([
      "packages/backend/src/access-control.ts",
      "packages/backend/src/academic-loads/plan.ts",
      "packages/backend/src/academic-loads/service.ts",
      "packages/backend/src/team-evaluation.ts",
      "packages/backend/src/infrastructure/postgres/repositories/cntxt.ts",
      "apps/api/src/server-settings-store.ts",
      "apps/api/src/oauth-settings-store.ts",
      "apps/api/src/academic-csv.ts"
    ]);
    expect(sources.filter(({ path }) => removedModules.has(path))).toEqual([]);

    const app = sources.find(({ path }) => path === "apps/api/src/app.ts");
    expect(app).toBeDefined();
    expect(app?.content).not.toMatch(/from\s+["'](?:pg|.*infrastructure\/|.*repositories\/)/);
  });

  it("keeps SQL and PostgreSQL dependencies out of domain and application modules", async () => {
    const modules = ["domain", "application"].map((layer) => join(repositoryRoot, "packages/backend/src", layer));
    const sources = (await Promise.all(modules.map(sourceText))).flat();
    const sql = /\b(?:select|insert\s+into|update\s+\w+\s+set|delete\s+from|create\s+table)\b/i;
    const postgresImport = /from\s+["'](?:pg|pg-copy-streams|.*infrastructure\/postgres)/;
    expect(sources.filter(({ content }) => sql.test(content) || postgresImport.test(content))).toEqual([]);
  });

  it("enforces dependency direction between domain, application, and infrastructure", async () => {
    const domain = await sourceText(join(repositoryRoot, "packages/backend/src/domain"));
    const application = await sourceText(join(repositoryRoot, "packages/backend/src/application"));
    const infrastructure = await sourceText(join(repositoryRoot, "packages/backend/src/infrastructure"));
    const domainImports = /(?:^|\/)(?:application|infrastructure|apps|web)(?:\/|$)/;
    const applicationImports = /(?:^|\/)(?:infrastructure|apps\/api|apps\/web)(?:\/|$)/;
    const infrastructureImports = /(?:^|\/)(?:apps\/api\/src\/http|apps\/web)(?:\/|$)/;

    expect(
      domain.flatMap(({ path, content }) =>
        importSpecifiers(content)
          .filter((specifier) => domainImports.test(specifier))
          .map((specifier) => ({ path, specifier }))
      )
    ).toEqual([]);
    expect(
      application.flatMap(({ path, content }) =>
        importSpecifiers(content)
          .filter((specifier) => applicationImports.test(specifier))
          .map((specifier) => ({ path, specifier }))
      )
    ).toEqual([]);
    expect(
      infrastructure.flatMap(({ path, content }) =>
        importSpecifiers(content)
          .filter((specifier) => infrastructureImports.test(specifier))
          .map((specifier) => ({ path, specifier }))
      )
    ).toEqual([]);
  });

  it("keeps PostgreSQL access out of Express controllers and backend implementations out of the web app", async () => {
    const routes = await sourceText(join(repositoryRoot, "apps/api/src/http/routes"));
    const web = await sourceText(join(repositoryRoot, "apps/web/src"));
    expect(
      routes.filter(({ content }) =>
        /from\s+["']pg["']|infrastructure\/postgres|repositories\/[a-z-]+-repository|(?:SELECT|INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM)\b/i.test(
          content
        )
      )
    ).toEqual([]);
    expect(web.filter(({ content }) => /@cntxt\/backend|packages\/backend/.test(content))).toEqual([]);
  });

  it("keeps frontend feature dependencies behind public entry points", async () => {
    const sources = await sourceText(join(repositoryRoot, "apps/web/src"));
    const violations = sources.flatMap(({ path, content }) => {
      const sourcePath = resolve(repositoryRoot, path);
      const sourceRelative = relative(webFeaturesDirectory, sourcePath);
      const sourceFeature = isWithinDirectory(webFeaturesDirectory, sourcePath) ? sourceRelative.split(sep)[0] : null;

      return importSpecifiers(content).flatMap((specifier) => {
        if (!specifier.startsWith(".")) return [];
        const targetPath = resolve(dirname(sourcePath), specifier);
        if (!isWithinDirectory(webFeaturesDirectory, targetPath)) return [];
        const targetRelative = relative(webFeaturesDirectory, targetPath);
        const targetFeature = targetRelative.split(sep)[0];
        if (!targetFeature || targetFeature === sourceFeature) return [];

        const featureRoot = resolve(webFeaturesDirectory, targetFeature);
        return targetPath === featureRoot || targetPath === resolve(featureRoot, "index") ? [] : [{ path, specifier }];
      });
    });

    expect(violations).toEqual([]);
  });

  it("constructs PostgreSQL adapters only in the API composition root", async () => {
    const sources = await sourceText(join(repositoryRoot, "apps/api/src"));
    const adapterConstruction =
      /from\s+["'][^"']*infrastructure\/postgres(?:\/|["'])|new\s+Postgres[A-Za-z]+Repository/;

    expect(
      sources.filter(({ path, content }) => path !== "apps/api/src/server.ts" && adapterConstruction.test(content))
    ).toEqual([]);
  });

  it("centralizes complete Express construction and registers routers without optional-service guards", async () => {
    const sources = await sourceText(join(repositoryRoot, "apps/api/src"));
    const app = sources.find(({ path }) => path === "apps/api/src/app.ts");
    const appConstructionSites = sources.flatMap(({ path, content }) =>
      [...content.matchAll(/\bcreateApp\s*\(/g)].map(() => path)
    );
    expect(app).toBeDefined();
    expect(appConstructionSites).toEqual(["apps/api/src/server.ts"]);
    expect(app?.content).toMatch(/export interface AppDependencies\b/);
    expect(app?.content).toMatch(/export const createApp\s*=\s*\(\s*dependencies:\s*AppDependencies\s*\)/);
    expect(app?.content).not.toMatch(
      /\bif\s*\([^)]*\b(?:oauthSettings|branding|accessControl|projects|academicAdministration|academicData|academicImports|academicCsvReader|teamEvaluation|serverAdministration|databaseHealth)\b/
    );

    const registeredRouters = [
      ...((app?.content ?? "").matchAll(/app\.use\(\s*(create[A-Z]\w*Router)\s*\(/g) ?? [])
    ].map((match) => match[1]);
    expect(registeredRouters).toEqual([
      "createOAuthSettingsRouter",
      "createBrandingRouter",
      "createAccessControlRouter",
      "createProjectRouter",
      "createAcademicAdminRouter",
      "createAcademicDataRouter",
      "createAcademicImportsRouter",
      "createTeamEvaluationRouter",
      "createServerAdministrationRouter"
    ]);
    expect(app?.content).toMatch(/app\.get\(\s*["']\/health["']/);
  });
});
