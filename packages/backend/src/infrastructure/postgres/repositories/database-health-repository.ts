import type { BackendEnv } from "../../../env";
import { withClient } from "../../../db/postgres";
import type { DatabaseHealthPort } from "../../../application/ports/database-health";

export class PostgresDatabaseHealthRepository implements DatabaseHealthPort {
  constructor(private readonly env: BackendEnv) {}

  async ping(): Promise<void> {
    await withClient(this.env, async (client) => {
      await client.query("SELECT 1");
    });
  }
}
