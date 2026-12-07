export interface AppliedMigration {
  version: number;
  name: string;
  checksum: string;
}

interface MigrationDescriptor {
  version: number;
  name: string;
}

export const validateAppliedMigrationHistory = (
  rows: readonly AppliedMigration[],
  migrations: readonly MigrationDescriptor[]
): Map<number, string> => {
  const applied = new Map<number, string>();
  for (const [index, row] of rows.entries()) {
    if (row.version > (migrations.at(-1)?.version ?? 0)) {
      throw new Error(`Database records unknown applied migration ${row.version}.`);
    }
    const expected = migrations[index];
    if (!expected) {
      throw new Error(`Database records unknown applied migration ${row.version}.`);
    }
    if (row.version !== expected.version) {
      throw new Error(
        `Applied migration history is not contiguous: expected version ${expected.version}, found ${row.version}.`
      );
    }
    if (row.name !== expected.name) {
      throw new Error(`Applied migration ${row.version} has an unexpected name.`);
    }
    applied.set(row.version, row.checksum);
  }
  return applied;
};
