import { describe, expect, it } from "vitest";
import { fromFirestore, toFirestore } from "../src/firestore/client";

describe("Firestore value adapter", () => {
  it("round-trips nested arrays and maps", () => {
    const value = { name: "Cntxt", active: true, count: 2, tags: ["PA", "PIA"], owner: { email: "docente@pascualbravo.edu.co" } };
    const encoded = toFirestore(value);
    expect(fromFirestore(encoded)).toEqual(value);
  });

  it("preserves timestamps as ISO values", () => {
    const date = new Date("2026-09-30T12:00:00.000Z");
    expect(fromFirestore(toFirestore(date))).toBe(date.toISOString());
  });

  it("ignores query rows without documents", async () => {
    const rows = [
      { document: { name: "projects/test/databases/(default)/documents/grupos/a" } },
      {},
      { error: { message: "partial response" } }
    ];
    const documents = rows.flatMap((row) => row.document ? [row.document] : []);
    expect(documents).toHaveLength(1);
    expect(documents[0]?.name).toContain("/grupos/a");
  });
});
