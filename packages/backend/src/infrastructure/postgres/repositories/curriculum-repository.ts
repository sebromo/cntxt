import type { Curriculo } from "@cntxt/shared";
import type { CurriculumQueryPort } from "../../../application/ports/academic-data";
import type { BackendEnv } from "../../../env";
import { withClient } from "../../../db/postgres";
import { curriculumIraKey } from "@cntxt/shared";

export class PostgresCurriculumRepository implements CurriculumQueryPort {
  constructor(private readonly env: BackendEnv) {}

  async curriculum(code: string): Promise<Curriculo | null> {
    return withClient(this.env, async (client) => {
      const curriculum = await client.query<{
        course_code: string;
        curriculum_name: string;
        learning_outcome: string;
      }>(
        `
        SELECT course_code, curriculum_name, learning_outcome
        FROM cntxt.curricula
        WHERE course_code = $1 AND active
      `,
        [code]
      );
      const row = curriculum.rows[0];
      if (!row) return null;
      const [uras, eras, iras] = await Promise.all([
        client.query<{ ura_id: string; description: string }>(
          `
          SELECT ura_id, description
          FROM cntxt.curriculum_uras
          WHERE course_code = $1 AND active
          ORDER BY ordinal
        `,
          [code]
        ),
        client.query<{ ura_id: string; era_id: string; description: string }>(
          `
          SELECT ura_id, era_id, description
          FROM cntxt.curriculum_eras
          WHERE course_code = $1 AND active
          ORDER BY ura_id, ordinal
        `,
          [code]
        ),
        client.query<{ ura_id: string; era_id: string; ira_id: string; ira_indicator: string }>(
          `
          SELECT ura_id, era_id, ira_id, ira_indicator
          FROM cntxt.curriculum_iras
          WHERE course_code = $1 AND active
          ORDER BY ura_id, era_id, ordinal
        `,
          [code]
        )
      ]);
      const curriculumUras = uras.rows.map((ura) => ({
        id: ura.ura_id,
        nombre: ura.description,
        eras: [] as Array<{
          id: string;
          nombre: string;
          iras: Array<{
            id: string;
            codigo: string;
            uraId: string;
            eraId: string;
            uraNombre: string;
            eraNombre: string;
            indicador: string;
          }>;
        }>
      }));
      const uraById = new Map(curriculumUras.map((ura) => [ura.id, ura]));
      for (const era of eras.rows) {
        uraById.get(era.ura_id)?.eras.push({ id: era.era_id, nombre: era.description, iras: [] });
      }
      const eraByKey = new Map(
        curriculumUras.flatMap((ura) =>
          ura.eras.map((era) => [JSON.stringify([ura.id, era.id]), { ura, era }] as const)
        )
      );
      for (const ira of iras.rows) {
        const parents = eraByKey.get(JSON.stringify([ira.ura_id, ira.era_id]));
        if (!parents) continue;
        parents.era.iras.push({
          id: curriculumIraKey(ira.ura_id, ira.era_id, ira.ira_id),
          codigo: ira.ira_id,
          uraId: ira.ura_id,
          eraId: ira.era_id,
          uraNombre: parents.ura.nombre,
          eraNombre: parents.era.nombre,
          indicador: ira.ira_indicator
        });
      }
      return {
        codigoCurso: row.course_code,
        nombre: row.curriculum_name,
        unidadResultadoAprendizaje: row.learning_outcome,
        unidadesDidacticas: [],
        uras: curriculumUras,
        iras: curriculumUras.flatMap((ura) => ura.eras.flatMap((era) => era.iras))
      };
    });
  }
}
