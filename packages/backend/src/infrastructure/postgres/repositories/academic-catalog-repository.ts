import type { Catalogos } from "@cntxt/shared";
import type { AcademicCatalogQueryPort } from "../../../application/ports/academic-data";
import type { BackendEnv } from "../../../env";
import { withClient } from "../../../db/postgres";
import { catalogsWithClient } from "./project-repository-helpers";

export class PostgresAcademicCatalogRepository implements AcademicCatalogQueryPort {
  constructor(private readonly env: BackendEnv) {}

  catalogs(): Promise<Catalogos> {
    return withClient(this.env, catalogsWithClient);
  }
}
