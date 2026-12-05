export type DedicatedDatabasePurpose = "test";

export const isLoopbackPostgresUrl = (value: string | undefined): boolean => {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return false;
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
  } catch {
    return false;
  }
};

const databaseIdentity = (value: string): string => {
  const url = new URL(value);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("A dedicated PostgreSQL database URL is required.");
  }
  return `${url.hostname.toLowerCase()}:${url.port || "5432"}/${decodeURIComponent(url.pathname.slice(1))}`;
};

export const assertSameDatabaseDifferentRoles = (migrationUrl: string, runtimeUrl: string): void => {
  if (databaseIdentity(migrationUrl) !== databaseIdentity(runtimeUrl)) {
    throw new Error("The test migration and runtime URLs must target the same isolated database.");
  }
  const migrationUser = decodeURIComponent(new URL(migrationUrl).username);
  const runtimeUser = decodeURIComponent(new URL(runtimeUrl).username);
  if (!migrationUser || !runtimeUser || migrationUser === runtimeUser) {
    throw new Error("The test migration and runtime URLs must use different PostgreSQL roles.");
  }
};

export const assertDedicatedDatabaseUrl = (
  value: string,
  purpose: DedicatedDatabasePurpose,
  otherDatabaseUrls: Array<string | undefined> = []
): void => {
  const name = decodeURIComponent(new URL(value).pathname.slice(1));
  const namePattern = /(?:^|[_-])(?:test|testing)(?:[_-]|$)/i;
  if (!namePattern.test(name)) {
    throw new Error(`The ${purpose} database name must include a dedicated ${purpose} suffix.`);
  }

  const target = databaseIdentity(value);
  if (otherDatabaseUrls.some((other) => other && databaseIdentity(other) === target)) {
    throw new Error(`The ${purpose} database must be separate from every application database.`);
  }
};
