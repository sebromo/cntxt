import { describe, expect, it } from "vitest";
import { validateAppliedMigrationHistory } from "../src/db/migration-history";

const knownMigrations = [
  { version: 1, name: "initial_cntxt_schema" },
  { version: 2, name: "teacher_email_default" },
  { version: 3, name: "unassigned_teacher_groups" }
];

describe("applied migration history", () => {
  it("accepts a contiguous history with the expected migration name", () => {
    expect(
      validateAppliedMigrationHistory(
        [
          { version: 1, name: "initial_cntxt_schema", checksum: "first" },
          { version: 2, name: "teacher_email_default", checksum: "second" }
        ],
        knownMigrations
      )
    ).toEqual(
      new Map([
        [1, "first"],
        [2, "second"]
      ])
    );
  });

  it("rejects a missing migration version instead of applying migrations out of order", () => {
    expect(() =>
      validateAppliedMigrationHistory(
        [
          { version: 1, name: "initial_cntxt_schema", checksum: "first" },
          { version: 3, name: "unassigned_teacher_groups", checksum: "third" }
        ],
        knownMigrations
      )
    ).toThrow("Applied migration history is not contiguous: expected version 2, found 3.");
  });

  it("rejects unknown migration versions and changed migration names", () => {
    expect(() =>
      validateAppliedMigrationHistory([{ version: 17, name: "future_migration", checksum: "future" }], knownMigrations)
    ).toThrow("Database records unknown applied migration 17.");
    expect(() =>
      validateAppliedMigrationHistory([{ version: 1, name: "renamed_migration", checksum: "first" }], knownMigrations)
    ).toThrow("Applied migration 1 has an unexpected name.");
  });
});
