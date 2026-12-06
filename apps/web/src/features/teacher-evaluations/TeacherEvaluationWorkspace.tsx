import { useEffect, useState } from "react";
import type { Grupo } from "@cntxt/shared";
import { api, type TeamEvaluation, type TeacherTeamSubmission } from "../../api";

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

const criteria: Array<{
  key: keyof Pick<TeamEvaluation, "alignmentScore" | "contextScore" | "feasibilityScore" | "evidenceScore">;
  label: string;
}> = [
  { key: "alignmentScore", label: "Alineación con resultados de aprendizaje" },
  { key: "contextScore", label: "Pertinencia del contexto" },
  { key: "feasibilityScore", label: "Viabilidad de la propuesta" },
  { key: "evidenceScore", label: "Calidad de las evidencias" }
];

export function TeacherEvaluationWorkspace({ groups }: { groups: Grupo[] }) {
  const [groupId, setGroupId] = useState(groups[0]?.idGrupo ?? "");
  const [teams, setTeams] = useState<TeacherTeamSubmission[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!groups.some((group) => group.idGrupo === groupId)) setGroupId(groups[0]?.idGrupo ?? "");
  }, [groups, groupId]);

  const refresh = async () => {
    if (!groupId) {
      setTeams([]);
      return;
    }
    const result = await api.teacherEvaluations(groupId);
    setTeams(result.teams);
  };

  useEffect(() => {
    void refresh().catch((reason: unknown) => setError(errorText(reason)));
  }, [groupId]);

  const saveEvaluation = async (team: TeacherTeamSubmission, evaluation: TeamEvaluation) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api.saveTeacherEvaluation(groupId, team.teamNumber, team.projectId, evaluation);
      await refresh();
      setNotice(
        evaluation.publish
          ? `Evaluación publicada. Total del equipo: ${result.total?.toFixed(2) ?? "—"} / 5.`
          : "Borrador de evaluación guardado sin publicarlo."
      );
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  if (groups.length === 0) {
    return (
      <section className="portal-card">
        <h2>Evaluar proyectos</h2>
        <p>No tienes grupos docentes asignados.</p>
      </section>
    );
  }

  return (
    <section className="portal-view" aria-labelledby="teacher-evaluation-title">
      <div className="portal-view-heading">
        <span className="eyebrow">EVALUACIÓN DOCENTE</span>
        <h2 id="teacher-evaluation-title">Evaluar proyectos por equipo</h2>
        <p>
          Los cuatro criterios tienen igual ponderación. El total es el promedio sobre 5; los resultados no se muestran
          a estudiantes hasta publicarlos.
        </p>
      </div>
      {notice && (
        <div className="alert success" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      <label className="field-label evaluation-group-select">
        Grupo asignado
        <select value={groupId} onChange={(event) => setGroupId(event.target.value)}>
          {groups.map((group) => (
            <option key={group.idGrupo} value={group.idGrupo}>
              {group.codigoCurso} — {group.nombreCurso}, grupo {group.numeroGrupo}
            </option>
          ))}
        </select>
      </label>
      {teams.map((team) => (
        <EvaluationCard key={`${team.projectId}-${team.teamNumber}`} team={team} busy={busy} onSave={saveEvaluation} />
      ))}
      {!teams.length && (
        <div className="portal-card">
          <p>No hay equipos configurados para evaluar.</p>
        </div>
      )}
    </section>
  );
}

function EvaluationCard({
  team,
  busy,
  onSave
}: {
  team: TeacherTeamSubmission;
  busy: boolean;
  onSave: (team: TeacherTeamSubmission, evaluation: TeamEvaluation) => Promise<void>;
}) {
  const [evaluation, setEvaluation] = useState<TeamEvaluation>(
    team.evaluation ?? {
      alignmentScore: null,
      contextScore: null,
      feasibilityScore: null,
      evidenceScore: null,
      observations: "",
      publish: false
    }
  );

  useEffect(() => {
    setEvaluation(
      team.evaluation ?? {
        alignmentScore: null,
        contextScore: null,
        feasibilityScore: null,
        evidenceScore: null,
        observations: "",
        publish: false
      }
    );
  }, [team]);

  const locked = Boolean(team.evaluation?.publishedAt);
  const scores = criteria.map((criterion) => evaluation[criterion.key]);
  const total = scores.every((score): score is number => score !== null)
    ? (scores.reduce<number>((sum, score) => sum + score, 0) / scores.length).toFixed(2)
    : "—";

  return (
    <article className="portal-card evaluation-card">
      <div className="portal-card-heading">
        <div>
          <span className="eyebrow">{team.projectTitle}</span>
          <h3>
            Equipo {team.teamNumber}: {team.teamTitle}
          </h3>
          <small>{team.memberCount} integrantes vinculados</small>
        </div>
        {locked && <span className="admin-status ready">Publicada</span>}
      </div>
      {team.submission ? (
        <div className="submission-readonly">
          <h4>{team.submission.title || "Entrega sin título"}</h4>
          <p>
            <strong>Resumen</strong>
            <br />
            {team.submission.summary || "Sin resumen."}
          </p>
          <p>
            <strong>Conclusiones</strong>
            <br />
            {team.submission.conclusions || "Sin conclusiones."}
          </p>
        </div>
      ) : (
        <p className="muted">El equipo aún no ha guardado una entrega.</p>
      )}
      <div className="rubric-grid">
        {criteria.map((criterion) => (
          <label className="field-label" key={criterion.key}>
            {criterion.label}
            <select
              value={evaluation[criterion.key] ?? ""}
              disabled={busy || locked || !team.submission}
              onChange={(event) =>
                setEvaluation((current) => ({
                  ...current,
                  [criterion.key]: event.target.value === "" ? null : Number(event.target.value)
                }))
              }
            >
              <option value="">Sin puntaje</option>
              {[0, 1, 2, 3, 4, 5].map((score) => (
                <option key={score} value={score}>
                  {score}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <label className="field-label">
        Observaciones
        <textarea
          rows={4}
          maxLength={3000}
          value={evaluation.observations}
          disabled={busy || locked || !team.submission}
          onChange={(event) => setEvaluation((current) => ({ ...current, observations: event.target.value }))}
        />
      </label>
      <div className="evaluation-total">
        Total: <strong>{total} / 5</strong> <small>(promedio de los cuatro criterios)</small>
      </div>
      {team.evaluation?.publishedAt && (
        <p className="muted">Publicado: {new Date(team.evaluation.publishedAt).toLocaleString()}</p>
      )}
      {!locked && (
        <div className="button-row">
          <button
            className="button subtle"
            disabled={busy || !team.submission}
            onClick={() => void onSave(team, { ...evaluation, publish: false })}
          >
            Guardar borrador
          </button>
          <button
            className="button primary"
            disabled={busy || !team.submission || scores.some((score) => score === null)}
            onClick={() => {
              if (
                window.confirm(
                  "Al publicar, los resultados serán visibles para los estudiantes y la entrega quedará bloqueada. ¿Continuar?"
                )
              ) {
                void onSave(team, { ...evaluation, publish: true });
              }
            }}
          >
            Publicar evaluación
          </button>
        </div>
      )}
    </article>
  );
}
