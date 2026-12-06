import { describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import { assertPostgres19 } from "../../src/db/postgres";

const poolForVersion = (serverVersionNum: string, serverVersion: string): Pool =>
  ({
    query: vi.fn().mockResolvedValue({
      rows: [{ server_version_num: serverVersionNum, server_version: serverVersion }]
    })
  }) as unknown as Pool;

describe("assertPostgres19", () => {
  it("accepts PostgreSQL 19 patch releases", async () => {
    await expect(assertPostgres19(poolForVersion("190004", "19.4"))).resolves.toBeUndefined();
  });

  it.each([
    ["180012", "18.12"],
    ["200000", "20.0"],
    ["invalid", "unknown"]
  ])("rejects server version %s (%s)", async (serverVersionNum, serverVersion) => {
    await expect(assertPostgres19(poolForVersion(serverVersionNum, serverVersion))).rejects.toThrow(
      `CNTXT requires PostgreSQL 19.x; the connected server reports ${serverVersion}.`
    );
  });
});
