import { useEffect, useMemo, useState } from "react";
import type { Grupo } from "@cntxt/shared";
import {
  api,
  type GuestProjectSummary,
  type StudentTeamOption,
  type StudentTeamSubmission,
  type TeamEvaluation,
  type TeacherTeamSubmission
} from "./api";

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

export function StudentWorkspace({ canChoose, canSubmit }: { canChoose: boolean; canSubmit: boolean }) {
  const [teams, setTeams] = useState<StudentTeamOption[]>([]);
  const [submissions, setSubmissions] = useState<StudentTeamSubmission[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { title: string; summary: string; conclusions: string }>>({});

  const refresh = async () => {
    const [availableTeams, savedSubmissions] = await Promise.all([
      api.studentTeams(),
      canSubmit ? api.studentSubmissions() : Promise.resolve([])
    ]);
    setTeams(availableTeams);
    setSubmissions(savedSubmissions);
    setDrafts(
      Object.fromEntries(
        savedSubmissions.map((item) => [item.projectId, item.submission ?? { title: "", summary: "", conclusions: "" }])
      )
    );
  };

  useEffect(() => {
    void refresh().catch((reason: unknown) => setError(errorText(reason)));
  }, [canSubmit]);

  const projects = useMemo(() => {
    const grouped = new Map<string, StudentTeamOption[]>();
    for (const team of teams) {
      const current = grouped.get(team.projectId) ?? [];
      current.push(team);
      grouped.set(team.projectId, current);
    }
    return [...grouped.values()];
  }, [teams]);

  const changeTeam = async (projectId: string, teamNumber: number) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.selectStudentTeam(projectId, teamNumber);
      await refresh();
      setNotice("El equipo quedó seleccionado. Todos sus integrantes compartirán la misma entrega.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const save = async (projectId: string) => {
    const draft = drafts[projectId];
    if (!draft) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.saveStudentSubmission(projectId, draft);
      await refresh();
      setNotice("Entrega del equipo guardada.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  if (!teams.length && !error) {
    return (
      <section className="portal-card">
        <h2>Trabajo por equipos</h2>
        <p>No hay proyectos disponibles para tu matrícula actual.</p>
      </section>
    );
  }

  return (
    <section className="portal-view" aria-labelledby="student-work-title">
      <div className="portal-view-heading">
        <span className="eyebrow">ESPACIO ESTUDIANTIL</span>
        <h2 id="student-work-title">Equipos y entrega final</h2>
        <p>
          Selecciona un equipo disponible. La entrega es compartida y cualquier integrante puede editarla hasta que se
          publique la evaluación.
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
      {projects.map((options) => {
        const first = options[0];
        if (!first) return null;
        const currentSelection =
          options.find((option) => option.selectedTeamNumber !== null)?.selectedTeamNumber ?? null;
        const saved = submissions.find((item) => item.projectId === first.projectId);
        const published =
          (saved?.evaluation !== null && saved?.evaluation !== undefined) ||
          options.some((option) => option.teamNumber === currentSelection && option.published);
        const draft = drafts[first.projectId] ?? { title: "", summary: "", conclusions: "" };
        return (
          <article className="portal-card team-project-card" key={first.projectId}>
            <div className="portal-card-heading">
              <div>
                <span className="eyebrow">
                  {first.course} · GRUPO {first.groupNumber}
                </span>
                <h3>{first.projectTitle}</h3>
                <p>{first.projectStatement}</p>
              </div>
              {published && <span className="admin-status ready">Evaluación publicada</span>}
            </div>
            <fieldset className="team-choice" disabled={busy || published || !canChoose}>
              <legend>Elige tu equipo</legend>
              {options.map((option) => (
                <label className="team-choice-option" key={option.teamNumber}>
                  <input
                    type="radio"
                    name={`team-${option.projectId}`}
                    checked={currentSelection === option.teamNumber}
                    disabled={option.published}
                    onChange={() => void changeTeam(option.projectId, option.teamNumber)}
                  />
                  <span>
                    <strong>
                      Equipo {option.teamNumber}: {option.teamTitle}
                    </strong>
                  </span>
                  {option.published && <small>Evaluación publicada</small>}
                </label>
              ))}
            </fieldset>
            {currentSelection === null ? (
              <p className="muted">Selecciona un equipo para acceder a la entrega compartida.</p>
            ) : (
              <section className="team-submission" aria-label="Entrega del equipo">
                <h4>Entrega del equipo {currentSelection}</h4>
                <label className="field-label">
                  Título
                  <input
                    maxLength={150}
                    value={draft.title}
                    disabled={busy || published}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [first.projectId]: { ...draft, title: event.target.value }
                      }))
                    }
                  />
                  <small>{draft.title.length}/150</small>
                </label>
                <label className="field-label">
                  Resumen
                  <textarea
                    rows={5}
                    maxLength={3000}
                    value={draft.summary}
                    disabled={busy || published}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [first.projectId]: { ...draft, summary: event.target.value }
                      }))
                    }
                  />
                  <small>{draft.summary.length}/3000</small>
                </label>
                <label className="field-label">
                  Conclusiones
                  <textarea
                    rows={4}
                    maxLength={2000}
                    value={draft.conclusions}
                    disabled={busy || published}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [first.projectId]: { ...draft, conclusions: event.target.value }
                      }))
                    }
                  />
                  <small>{draft.conclusions.length}/2000</small>
                </label>
                {!published && canSubmit && (
                  <button className="button primary" disabled={busy} onClick={() => void save(first.projectId)}>
                    {busy ? "Guardando..." : "Guardar entrega compartida"}
                  </button>
                )}
                {saved?.evaluation && <PublishedEvaluation result={saved} />}
              </section>
            )}
          </article>
        );
      })}
    </section>
  );
}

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

export function ResultsWorkspace() {
  const [results, setResults] = useState<StudentTeamSubmission[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    void api
      .results()
      .then(setResults)
      .catch((reason: unknown) => setError(errorText(reason)));
  }, []);

  return (
    <section className="portal-view" aria-labelledby="results-title">
      <div className="portal-view-heading">
        <span className="eyebrow">RESULTADOS</span>
        <h2 id="results-title">Resultados publicados</h2>
        <p>Las calificaciones se muestran únicamente después de la publicación explícita del docente.</p>
      </div>
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {!results.length && !error && (
        <div className="portal-card">
          <p>No hay resultados publicados disponibles.</p>
        </div>
      )}
      {results.map((result) => (
        <PublishedEvaluation key={`${result.projectId}-${result.teamNumber}`} result={result} />
      ))}
    </section>
  );
}

function PublishedEvaluation({ result }: { result: StudentTeamSubmission }) {
  const evaluation = result.evaluation;
  if (!evaluation) return null;
  return (
    <article className="portal-card published-result">
      <span className="eyebrow">
        {result.course} · GRUPO {result.groupNumber}
      </span>
      <h3>
        {result.projectTitle} — Equipo {result.teamNumber}: {result.teamTitle}
      </h3>
      <div className="result-score">
        Total <strong>{evaluation.total.toFixed(2)} / 5</strong>
      </div>
      <dl className="result-criteria">
        {criteria.map((criterion) => (
          <div key={criterion.key}>
            <dt>{criterion.label}</dt>
            <dd>{evaluation[criterion.key]} / 5</dd>
          </div>
        ))}
      </dl>
      <p>
        <strong>Observaciones</strong>
        <br />
        {evaluation.observations || "Sin observaciones."}
      </p>
      <small>Publicado: {new Date(evaluation.publishedAt).toLocaleString()}</small>
    </article>
  );
}

export function GuestWorkspace() {
  const [projects, setProjects] = useState<GuestProjectSummary[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    void api
      .guestProjects()
      .then(setProjects)
      .catch((reason: unknown) => setError(errorText(reason)));
  }, []);

  return (
    <section className="portal-view" aria-labelledby="guest-projects-title">
      <div className="portal-view-heading">
        <span className="eyebrow">ACCESO DE INVITADO</span>
        <h2 id="guest-projects-title">Resúmenes públicos asignados</h2>
        <p>Este espacio no muestra nombres de estudiantes, entregas ni resultados de evaluación.</p>
      </div>
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {projects.map((project) => (
        <article className="portal-card" key={project.projectId}>
          <h3>{project.title}</h3>
          <p>{project.summary}</p>
          {project.teams.length > 0 && (
            <div>
              <strong>Equipos</strong>
              <ul>
                {project.teams.map((team) => (
                  <li key={team}>{team}</li>
                ))}
              </ul>
            </div>
          )}
        </article>
      ))}
      {!projects.length && !error && (
        <div className="portal-card">
          <p>No tienes resúmenes asignados.</p>
        </div>
      )}
    </section>
  );
}
