import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import ts from "@typescript/typescript6";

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

interface SourceDependency {
  path: string;
  specifier: string;
  importedNames: string[];
  kind: "import" | "re-export" | "dynamic-import" | "require" | "import-type";
}

interface ParsedSource {
  path: string;
  content: string;
}

const syntaxDependencies = ({ path, content }: ParsedSource): SourceDependency[] => {
  const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
  const dependencies: SourceDependency[] = [];
  const record = (
    specifier: ts.Expression | undefined,
    importedNames: string[],
    kind: SourceDependency["kind"]
  ): void => {
    if (specifier && ts.isStringLiteralLike(specifier)) {
      dependencies.push({ path, specifier: specifier.text, importedNames, kind });
    }
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const names = clause
        ? [
            ...(clause.name ? ["default"] : []),
            ...(clause.namedBindings
              ? ts.isNamespaceImport(clause.namedBindings)
                ? ["*"]
                : clause.namedBindings.elements.map((element) => element.propertyName?.text ?? element.name.text)
              : [])
          ]
        : [];
      record(node.moduleSpecifier, names, "import");
    } else if (ts.isExportDeclaration(node)) {
      const names =
        node.exportClause && ts.isNamedExports(node.exportClause)
          ? node.exportClause.elements.map((element) => element.propertyName?.text ?? element.name.text)
          : node.exportClause
            ? []
            : ["*"];
      record(node.moduleSpecifier, names, "re-export");
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      record(node.argument.literal, [], "import-type");
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        record(node.arguments[0], [], "dynamic-import");
      } else if (ts.isIdentifier(node.expression) && node.expression.text === "require") {
        record(node.arguments[0], [], "require");
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(source);
  return dependencies;
};

const constructorNames = ({ path, content }: ParsedSource): string[] => {
  const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) names.push(node.expression.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
};

const resolvedDependencyTarget = (
  sourcePath: string,
  specifier: string,
  packageExports: Record<string, { import: string }>
): string | null => {
  if (specifier === "@cntxt/backend" || specifier.startsWith("@cntxt/backend/")) {
    const subpath = specifier === "@cntxt/backend" ? "." : `.${specifier.slice("@cntxt/backend".length)}`;
    const exportTarget = packageExports[subpath]?.import;
    return exportTarget ? `packages/backend/${exportTarget.slice(2)}` : null;
  }
  if (!specifier.startsWith(".")) return null;

  const sourceAbsolute = resolve(repositoryRoot, sourcePath);
  const base = resolve(dirname(sourceAbsolute), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mts`,
    `${base}.cts`,
    base.replace(/\.js$/, ".ts"),
    base.replace(/\.jsx$/, ".tsx"),
    join(base, "index.ts"),
    join(base, "index.tsx")
  ];
  const target =
    candidates.find((candidate) => existsSync(candidate)) ?? (/\.[cm]?tsx?$/.test(base) ? base : `${base}.ts`);
  return relative(repositoryRoot, target);
};

const infrastructureFeature = (path: string): string | null => {
  const fileName = path.split("/").pop();
  const features: Record<string, string> = {
    "project-repository-helpers.ts": "shared",
    "academic-identity-reconciliation.ts": "shared",
    "active-import-lease.ts": "academic-imports",
    "academic-admin-repository.ts": "academic-administration",
    "academic-catalog-repository.ts": "academic-data",
    "academic-group-repository.ts": "academic-data",
    "academic-import-repository.ts": "academic-imports",
    "access-control-repository.ts": "access-control",
    "curriculum-repository.ts": "academic-data",
    "database-health-repository.ts": "server-administration",
    "integration-course-repository.ts": "academic-data",
    "project-repository.ts": "projects",
    "server-settings-repository.ts": "server-administration",
    "team-evaluation-repository.ts": "team-evaluation"
  };
  return fileName ? (features[fileName] ?? null) : null;
};

const backendFeature = (path: string): string | null => {
  const normalizeFeature = (feature: string): string =>
    feature === "academic-admin" ? "academic-administration" : feature;
  const domainFeature = path.match(/^packages\/backend\/src\/domain\/([^/]+)\//)?.[1];
  if (domainFeature) return normalizeFeature(domainFeature);
  const applicationFeature = path.match(/^packages\/backend\/src\/application\/([^/]+)\//)?.[1];
  if (applicationFeature) {
    return ["ports", "errors"].includes(applicationFeature) ? "shared" : normalizeFeature(applicationFeature);
  }
  const infrastructureOwner = path.startsWith("packages/backend/src/infrastructure/")
    ? infrastructureFeature(path)
    : null;
  return infrastructureOwner ? normalizeFeature(infrastructureOwner) : null;
};

const sourceBoundaryViolations = (
  sources: ParsedSource[],
  packageExports: Record<string, { import: string }>
): string[] => {
  const violations: string[] = [];
  const compositionRoots = new Set(["apps/api/src/server.ts", "apps/api/src/maintenance-composition.ts"]);
  const publicDomainPolicyExports = new Map<string, Set<string>>();
  for (const source of sources.filter(({ path }) => path.startsWith("packages/backend/src/public/"))) {
    const entryName = source.path.match(/^packages\/backend\/src\/public\/([a-z-]+)\.ts$/)?.[1];
    if (!entryName) continue;
    for (const dependency of syntaxDependencies(source)) {
      if (dependency.kind !== "re-export") continue;
      const target = resolvedDependencyTarget(source.path, dependency.specifier, packageExports);
      if (!target?.startsWith("packages/backend/src/domain/")) continue;
      const policyNames = dependency.importedNames.filter(
        (name) => name === "*" || /^(?:validate|normalize|is[A-Z])|(?:PolicyError|ValidationError)$/.test(name)
      );
      if (policyNames.length > 0) publicDomainPolicyExports.set(`@cntxt/backend/${entryName}`, new Set(policyNames));
    }
  }

  for (const source of sources) {
    const isDomain = source.path.startsWith("packages/backend/src/domain/");
    const isApplication = source.path.startsWith("packages/backend/src/application/");
    const isInfrastructure = source.path.startsWith("packages/backend/src/infrastructure/");
    const isRoute = source.path.startsWith("apps/api/src/http/routes/");
    const isApiSource = source.path.startsWith("apps/api/src/");
    const sourceInfrastructureFeature = isInfrastructure ? infrastructureFeature(source.path) : null;
    if (isInfrastructure && !sourceInfrastructureFeature) {
      violations.push(`${source.path}: infrastructure feature ownership is not declared`);
    }

    for (const { specifier, importedNames, kind } of syntaxDependencies(source)) {
      const target = resolvedDependencyTarget(source.path, specifier, packageExports);
      if ((specifier === "@cntxt/backend" || specifier.startsWith("@cntxt/backend/")) && !target) {
        violations.push(`${source.path}: unapproved backend subpath ${specifier}`);
        continue;
      }
      const targetPath = target ?? "";
      const targetIsInfrastructure = targetPath.startsWith("packages/backend/src/infrastructure/");
      const targetIsDomain = targetPath.startsWith("packages/backend/src/domain/");
      const targetIsApi = targetPath.startsWith("apps/api/src/");
      const targetInfrastructureFeature = targetIsInfrastructure ? infrastructureFeature(targetPath) : null;

      if (isDomain && /\/(?:application|infrastructure)\//.test(targetPath)) {
        violations.push(`${source.path}: domain depends on ${specifier}`);
      }
      if (isDomain && specifier.startsWith("@cntxt/backend")) {
        violations.push(`${source.path}: domain depends on backend public implementation ${specifier}`);
      }
      if (
        isApplication &&
        (targetIsInfrastructure || targetPath.startsWith("apps/api/") || targetPath.startsWith("apps/web/"))
      ) {
        violations.push(`${source.path}: application depends on ${specifier}`);
      }
      if (
        isApplication &&
        (specifier === "@cntxt/backend" ||
          specifier === "@cntxt/backend/composition" ||
          specifier === "@cntxt/backend/database")
      ) {
        violations.push(`${source.path}: application imports infrastructure or migration capabilities ${specifier}`);
      }
      if (isApplication && specifier === "express") {
        violations.push(`${source.path}: application imports Express`);
      }
      if (isInfrastructure && targetIsApi)
        violations.push(`${source.path}: infrastructure depends on API ${specifier}`);
      if (
        sourceInfrastructureFeature &&
        targetInfrastructureFeature &&
        sourceInfrastructureFeature !== "shared" &&
        targetInfrastructureFeature !== "shared" &&
        sourceInfrastructureFeature !== targetInfrastructureFeature
      ) {
        violations.push(`${source.path}: infrastructure bypasses feature boundary to ${specifier}`);
      }
      if (isRoute && (specifier === "pg" || specifier === "pg-copy-streams" || targetIsInfrastructure)) {
        violations.push(`${source.path}: route depends on PostgreSQL infrastructure ${specifier}`);
      }
      if (isRoute && specifier === "@cntxt/backend/composition") {
        violations.push(`${source.path}: route imports the composition entry point`);
      }
      if (isRoute && targetIsDomain)
        violations.push(`${source.path}: route depends on domain implementation ${specifier}`);
      const domainPolicyExports = publicDomainPolicyExports.get(specifier);
      if (
        isRoute &&
        domainPolicyExports &&
        (kind === "dynamic-import" ||
          kind === "require" ||
          importedNames.includes("*") ||
          importedNames.some((name) => domainPolicyExports.has(name) || domainPolicyExports.has("*")))
      ) {
        violations.push(`${source.path}: route imports domain policy through ${specifier}`);
      }

      const sourceApplicationFeature = source.path.match(/^packages\/backend\/src\/application\/([^/]+)\//)?.[1];
      const targetDomainFeature = targetPath.match(/^packages\/backend\/src\/domain\/([^/]+)\//)?.[1];
      const sharesServerAdministrationDomain =
        targetDomainFeature === "server-administration" &&
        (sourceApplicationFeature === "branding" || sourceApplicationFeature === "oauth-settings");
      const sourceBackendFeature = backendFeature(source.path);
      const targetBackendFeature = backendFeature(targetPath);
      const isCompositionRoot = compositionRoots.has(source.path);
      if (
        sourceBackendFeature &&
        targetBackendFeature &&
        sourceBackendFeature !== "shared" &&
        targetBackendFeature !== "shared" &&
        sourceBackendFeature !== targetBackendFeature &&
        !sharesServerAdministrationDomain &&
        targetPath.startsWith("packages/backend/src/") &&
        !targetPath.startsWith("packages/backend/src/public/")
      ) {
        violations.push(
          `${source.path}: ${sourceBackendFeature} module imports private ${targetBackendFeature} implementation ${specifier}`
        );
      }
      if (
        isApiSource &&
        targetPath.startsWith("packages/backend/src/") &&
        !targetPath.startsWith("packages/backend/src/public/") &&
        targetPath !== "packages/backend/src/index.ts"
      ) {
        violations.push(`${source.path}: API imports a private backend implementation ${specifier}`);
      }
      if (isApiSource && !isRoute && !isCompositionRoot && /@cntxt\/backend\/composition/.test(specifier)) {
        violations.push(`${source.path}: composition entry point is restricted to API composition roots`);
      }
      if (isApiSource && !isCompositionRoot && targetPath.startsWith("packages/backend/src/infrastructure/")) {
        violations.push(`${source.path}: constructs or imports a backend adapter outside an API composition root`);
      }
      if (isApiSource && !isCompositionRoot && targetPath.startsWith("apps/api/src/infrastructure/postgres/")) {
        violations.push(`${source.path}: imports a PostgreSQL adapter outside an API composition root`);
      }
    }

    if (
      isApiSource &&
      !compositionRoots.has(source.path) &&
      constructorNames(source).some((name) => /^Postgres[A-Za-z]+(?:Repository|Lease)$/.test(name))
    ) {
      violations.push(`${source.path}: constructs a PostgreSQL adapter outside an API composition root`);
    }
  }
  return violations;
};

const sourceImportCycles = (sources: ParsedSource[], packageExports: Record<string, { import: string }>): string[] => {
  const paths = new Set(sources.map(({ path }) => path));
  const dependencies = new Map(
    sources.map((source) => [
      source.path,
      syntaxDependencies(source)
        .map(({ specifier }) => resolvedDependencyTarget(source.path, specifier, packageExports))
        .filter((target): target is string => target !== null && paths.has(target))
    ])
  );
  const visited = new Set<string>();
  const active = new Map<string, number>();
  const stack: string[] = [];
  const cycles = new Set<string>();

  const visit = (path: string): void => {
    visited.add(path);
    active.set(path, stack.length);
    stack.push(path);
    for (const target of dependencies.get(path) ?? []) {
      if (active.has(target)) {
        cycles.add([...stack.slice(active.get(target)), target].join(" -> "));
      } else if (!visited.has(target)) {
        visit(target);
      }
    }
    stack.pop();
    active.delete(path);
  };

  for (const path of paths) {
    if (!visited.has(path)) visit(path);
  }
  return [...cycles].sort();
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

  it("constructs PostgreSQL adapters only in API composition roots", async () => {
    const sources = await sourceText(join(repositoryRoot, "apps/api/src"));
    const adapterConstruction =
      /from\s+["'][^"']*infrastructure\/postgres(?:\/|["'])|new\s+Postgres[A-Za-z]+Repository/;
    const compositionRoots = new Set(["apps/api/src/server.ts", "apps/api/src/maintenance-composition.ts"]);

    expect(
      sources.filter(({ path, content }) => !compositionRoots.has(path) && adapterConstruction.test(content))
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

  it("publishes only deliberate backend feature and infrastructure entry points", async () => {
    const manifest = JSON.parse(await readFile(join(repositoryRoot, "packages/backend/package.json"), "utf8")) as {
      exports: Record<string, { import: string; types: string }>;
    };
    expect(manifest.exports["./*"]).toBeUndefined();
    expect(manifest.exports["."]?.import).toBe("./src/index.ts");
    for (const [subpath, entry] of Object.entries(manifest.exports)) {
      if (subpath === ".") continue;
      expect(subpath).toMatch(
        /^\.\/(?:access-control|academic-administration|academic-data|academic-imports|branding|composition|database|oauth-settings|projects|server-administration|shared|team-evaluation)$/
      );
      expect(entry.import).toMatch(/^\.\/src\/public\/[a-z-]+\.ts$/);
      expect(entry.types).toBe(entry.import);
    }

    const rootExports = await readFile(join(repositoryRoot, "packages/backend/src/index.ts"), "utf8");
    expect(rootExports).toMatch(/export type \{ BackendEnv \}/);
    expect(rootExports).toMatch(/export \{ applyMigrations \}/);
    expect(rootExports).not.toMatch(/export \*|infrastructure|application|domain/);
  });

  it("parses imports, re-exports, dynamic imports, and require calls with the TypeScript AST", () => {
    const parsed = syntaxDependencies({
      path: "fixture.ts",
      content: [
        'import { value } from "./static";',
        'export { value } from "./re-export";',
        'const dynamic = import("./dynamic");',
        'const required = require("./required");'
      ].join("\n")
    });
    expect(parsed.map(({ specifier }) => specifier)).toEqual(["./static", "./re-export", "./dynamic", "./required"]);
  });

  it("enforces source dependency boundaries using parsed module references", async () => {
    const backendDirectory = join(repositoryRoot, "packages/backend/src");
    const apiDirectory = join(repositoryRoot, "apps/api/src");
    const sources = [...(await sourceText(backendDirectory)), ...(await sourceText(apiDirectory))];
    const manifest = JSON.parse(await readFile(join(repositoryRoot, "packages/backend/package.json"), "utf8")) as {
      exports: Record<string, { import: string }>;
    };
    expect(sourceBoundaryViolations(sources, manifest.exports)).toEqual([]);
  });

  it("keeps backend and API source imports acyclic", async () => {
    const sources = [
      ...(await sourceText(join(repositoryRoot, "packages/backend/src"))),
      ...(await sourceText(join(repositoryRoot, "apps/api/src")))
    ];
    const manifest = JSON.parse(await readFile(join(repositoryRoot, "packages/backend/package.json"), "utf8")) as {
      exports: Record<string, { import: string }>;
    };
    expect(sourceImportCycles(sources, manifest.exports)).toEqual([]);
  });

  it("detects source import cycles in checker fixtures", () => {
    const sources: ParsedSource[] = [
      {
        path: "packages/backend/src/application/sample/first.ts",
        content: 'import { second } from "./second";'
      },
      {
        path: "packages/backend/src/application/sample/second.ts",
        content: 'import { first } from "./first";'
      }
    ];
    expect(sourceImportCycles(sources, {})).toEqual([
      "packages/backend/src/application/sample/first.ts -> packages/backend/src/application/sample/second.ts -> packages/backend/src/application/sample/first.ts"
    ]);
  });

  it("rejects each required dependency-boundary violation in checker fixtures", () => {
    const manifestExports = {
      ".": { import: "./src/index.ts" },
      "./composition": { import: "./src/public/composition.ts" },
      "./branding": { import: "./src/public/branding.ts" },
      "./oauth-settings": { import: "./src/public/oauth-settings.ts" },
      "./projects": { import: "./src/public/projects.ts" }
    };
    const fixtures: ParsedSource[] = [
      {
        path: "packages/backend/src/domain/sample/policy.ts",
        content: 'import { useCase } from "../../application/sample/use-case";'
      },
      {
        path: "packages/backend/src/application/sample/use-case.ts",
        content: 'import { adapter } from "../../infrastructure/postgres/adapter";'
      },
      {
        path: "packages/backend/src/application/sample/use-case.ts",
        content: 'import express from "express";'
      },
      {
        path: "apps/api/src/http/routes/sample.ts",
        content: 'import { Repository } from "@cntxt/backend/composition";'
      },
      {
        path: "apps/api/src/http/routes/sample.ts",
        content:
          'import { BrandingPolicyError } from "../../../../../packages/backend/src/domain/server-administration/branding-policy";'
      },
      {
        path: "packages/backend/src/application/projects/project-service.ts",
        content: 'import { BrandingService } from "../branding/branding-service";'
      },
      {
        path: "packages/backend/src/domain/projects/project-policy.ts",
        content: 'import { ProjectService } from "@cntxt/backend/projects";'
      },
      {
        path: "packages/backend/src/application/projects/project-service.ts",
        content: 'import { PostgresProjectRepository } from "@cntxt/backend/composition";'
      },
      {
        path: "packages/backend/src/application/projects/project-service.ts",
        content: 'import { policy } from "../../domain/access-control/policy";'
      },
      {
        path: "packages/backend/src/infrastructure/postgres/repositories/project-repository.ts",
        content: 'import { PostgresAcademicImportRepository } from "./academic-import-repository";'
      },
      {
        path: "apps/api/src/http/routes/sample.ts",
        content:
          'import { ProjectService } from "../../../../packages/backend/src/application/projects/project-service";'
      },
      {
        path: "packages/backend/src/public/oauth-settings.ts",
        content: 'export { normalizeOAuthSettings } from "../domain/server-administration/oauth-settings-policy";'
      },
      {
        path: "apps/api/src/http/routes/sample.ts",
        content: 'import { normalizeOAuthSettings } from "@cntxt/backend/oauth-settings";'
      },
      {
        path: "apps/api/src/server.ts",
        content: 'import { internal } from "@cntxt/backend/infrastructure/private";'
      },
      {
        path: "apps/api/src/http/routes/sample.ts",
        content: "new PostgresProjectRepository();"
      }
    ];
    const violations = sourceBoundaryViolations(fixtures, manifestExports);
    expect(violations).toHaveLength(15);
    expect(violations.join("\n")).toContain("domain depends");
    expect(violations.join("\n")).toContain("application depends");
    expect(violations.join("\n")).toContain("application imports Express");
    expect(violations.join("\n")).toContain("route imports the composition entry point");
    expect(violations.join("\n")).toContain("route depends on domain implementation");
    expect(violations.join("\n")).toContain("module imports private");
    expect(violations.join("\n")).toContain("domain depends on backend public implementation");
    expect(violations.join("\n")).toContain("application imports infrastructure or migration capabilities");
    expect(violations.join("\n")).toContain("infrastructure bypasses feature boundary");
    expect(violations.join("\n")).toContain("API imports a private backend implementation");
    expect(violations.join("\n")).toContain("route imports domain policy through");
    expect(violations.join("\n")).toContain("unapproved backend subpath");
    expect(violations.join("\n")).toContain("constructs a PostgreSQL adapter outside an API composition root");
  });
});
