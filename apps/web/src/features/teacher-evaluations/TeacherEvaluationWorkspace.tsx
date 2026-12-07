import { useCallback, useEffect, useRef, useState } from "react";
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

export function TeacherEvaluationWorkspace({
  groups,
  onDirtyChange
}: {
  groups: Grupo[];
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [groupId, setGroupId] = useState(groups[0]?.idGrupo ?? "");
  const [teams, setTeams] = useState<TeacherTeamSubmission[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const dirtyTeamIds = useRef(new Set<string>());

  const reportTeamDirty = useCallback(
    (teamId: string, dirty: boolean) => {
      const next = new Set(dirtyTeamIds.current);
      if (dirty) next.add(teamId);
      else next.delete(teamId);
      dirtyTeamIds.current = next;
      onDirtyChange(next.size > 0);
    },
    [onDirtyChange]
  );

  useEffect(() => {
    if (!groups.some((group) => group.idGrupo === groupId)) setGroupId(groups[0]?.idGrupo ?? "");
  }, [groups, groupId]);

  const refresh = async (signal?: AbortSignal) => {
    if (!groupId) {
      setTeams([]);
      return;
    }
    const result = await api.teacherEvaluations(groupId, signal);
    if (signal?.aborted) return;
    setTeams(result.teams);
  };

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setTeams([]);
    void refresh(controller.signal)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(errorText(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [groupId, loadAttempt]);

  const saveEvaluation = async (team: TeacherTeamSubmission, evaluation: TeamEvaluation) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api.saveTeacherEvaluation(groupId, team.teamNumber, team.projectId, evaluation);
      reportTeamDirty(`${team.projectId}-${team.teamNumber}`, false);
      setNotice(
        evaluation.publish
          ? `Evaluación publicada. Total del equipo: ${result.total?.toFixed(2) ?? "—"} / 5.`
          : "Borrador de evaluación guardado sin publicarlo."
      );
      try {
        await refresh();
      } catch (reason) {
        setError(`La evaluación se guardó, pero no fue posible actualizar la lista. ${errorText(reason)}`);
      }
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const changeGroup = (nextGroupId: string) => {
    if (
      dirtyTeamIds.current.size > 0 &&
      !window.confirm("Hay cambios en la evaluación sin guardar. ¿Cambiar de grupo y descartarlos?")
    ) {
      return;
    }
    if (dirtyTeamIds.current.size > 0) {
      for (const teamId of dirtyTeamIds.current) reportTeamDirty(teamId, false);
    }
    setGroupId(nextGroupId);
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
    <section className="portal-view" aria-labelledby="teacher-evaluation-title" aria-busy={busy || loading}>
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
      <label className="field-label evaluation-group-select">
        Grupo asignado
        <select value={groupId} disabled={loading || busy} onChange={(event) => changeGroup(event.target.value)}>
          {groups.map((group) => (
            <option key={group.idGrupo} value={group.idGrupo}>
              {group.codigoCurso} — {group.nombreCurso}, grupo {group.numeroGrupo}
            </option>
          ))}
        </select>
      </label>
      {loading && (
        <p role="status" aria-live="polite">
          Cargando evaluaciones del grupo...
        </p>
      )}
      {error && (
        <div className="alert error" role="alert">
          <p>{error}</p>
          <button
            className="button subtle"
            type="button"
            disabled={loading || busy}
            onClick={() => setLoadAttempt((attempt) => attempt + 1)}
          >
            Reintentar
          </button>
        </div>
      )}
      {teams.map((team) => (
        <EvaluationCard
          key={`${team.projectId}-${team.teamNumber}`}
          teamId={`${team.projectId}-${team.teamNumber}`}
          team={team}
          busy={busy}
          onSave={saveEvaluation}
          onDirtyChange={reportTeamDirty}
        />
      ))}
      {!loading && !error && !teams.length && (
        <div className="portal-card">
          <p>No hay equipos configurados para evaluar.</p>
        </div>
      )}
    </section>
  );
}

function EvaluationCard({
  team,
  teamId,
  busy,
  onSave,
  onDirtyChange
}: {
  team: TeacherTeamSubmission;
  teamId: string;
  busy: boolean;
  onSave: (team: TeacherTeamSubmission, evaluation: TeamEvaluation) => Promise<void>;
  onDirtyChange: (teamId: string, dirty: boolean) => void;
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
    onDirtyChange(teamId, false);
  }, [team, onDirtyChange, teamId]);

  useEffect(() => () => onDirtyChange(teamId, false), [onDirtyChange, teamId]);

  const updateEvaluation = (next: TeamEvaluation) => {
    setEvaluation(next);
    onDirtyChange(teamId, hasEvaluationChanges(next, team.evaluation));
  };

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
                updateEvaluation({
                  ...evaluation,
                  [criterion.key]: event.target.value === "" ? null : Number(event.target.value)
                })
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
          onChange={(event) => updateEvaluation({ ...evaluation, observations: event.target.value })}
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

function hasEvaluationChanges(current: TeamEvaluation, saved: TeamEvaluation | null | undefined): boolean {
  const baseline = saved ?? {
    alignmentScore: null,
    contextScore: null,
    feasibilityScore: null,
    evidenceScore: null,
    observations: "",
    publish: false
  };
  return criteria.some(({ key }) => current[key] !== baseline[key]) || current.observations !== baseline.observations;
}
