import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiClientError, api, type StudentTeamOption } from "../../api";
import { PublishedEvaluationCard } from "../results";
import { TeamSubmissionEditor } from "../student-submissions";
import type { StudentSubmissionsState } from "../student-submissions";

const categoryLabels: Record<ApiClientError["category"], string> = {
  authentication: "Tu sesión requiere atención",
  authorization: "No tienes permiso para esta operación",
  validation: "Revisa los datos de la solicitud",
  server: "El servidor no pudo completar la operación",
  network: "No se pudo conectar",
  request: "No fue posible completar la solicitud"
};

const errorText = (error: unknown): string =>
  error instanceof ApiClientError
    ? `${categoryLabels[error.category]}. ${error.message}`
    : error instanceof Error
      ? error.message
      : "No fue posible completar la operación.";

export function StudentTeamWorkspace({
  canChoose,
  canSubmit,
  submissions
}: {
  canChoose: boolean;
  canSubmit: boolean;
  submissions: StudentSubmissionsState;
}) {
  const [teams, setTeams] = useState<StudentTeamOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busyRef = useRef(false);

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const [availableTeams] = await Promise.all([api.studentTeams(signal), submissions.refresh(signal)]);
      if (signal?.aborted) return;
      setTeams(availableTeams);
    },
    [submissions.refresh]
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void refresh(controller.signal)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(errorText(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [canSubmit, refresh]);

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
    if (busyRef.current) return;
    busyRef.current = true;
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
      busyRef.current = false;
      setBusy(false);
    }
  };

  const saveSubmission = async (projectId: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await submissions.save(projectId);
      setNotice("Entrega del equipo guardada.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  if (loading && !teams.length) {
    return (
      <section className="portal-view" aria-labelledby="student-work-title" aria-busy="true">
        <h2 id="student-work-title">Equipos y entrega final</h2>
        <p role="status">Cargando equipos y entregas...</p>
      </section>
    );
  }

  if (!teams.length && !error) {
    return (
      <section className="portal-card">
        <h2>Trabajo por equipos</h2>
        <p>No hay proyectos disponibles para tu matrícula actual.</p>
      </section>
    );
  }

  return (
    <section className="portal-view" aria-labelledby="student-work-title" aria-busy={busy || loading}>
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
      {submissions.hasUnsavedChanges && (
        <div className="alert pending-drafts" role="status" aria-live="polite">
          Hay cambios sin guardar en {submissions.pendingCount}{" "}
          {submissions.pendingCount === 1 ? "proyecto" : "proyectos"}. Se mantienen al cambiar de equipo o sección;
          guárdalos antes de recargar o cerrar sesión.
        </div>
      )}
      {projects.map((options) => {
        const first = options[0];
        if (!first) return null;
        const currentSelection =
          options.find((option) => option.selectedTeamNumber !== null)?.selectedTeamNumber ?? null;
        const saved = submissions.submissions.find((item) => item.projectId === first.projectId);
        const published =
          (saved?.evaluation !== null && saved?.evaluation !== undefined) ||
          options.some((option) => option.teamNumber === currentSelection && option.published);
        const draft = submissions.drafts[first.projectId] ?? { title: "", summary: "", conclusions: "" };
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
              <>
                <TeamSubmissionEditor
                  teamNumber={currentSelection}
                  draft={draft}
                  busy={busy}
                  published={published}
                  canSubmit={canSubmit}
                  dirty={submissions.isDirty(first.projectId)}
                  onChange={(nextDraft) => submissions.updateDraft(first.projectId, nextDraft)}
                  onSave={() => void saveSubmission(first.projectId)}
                />
                {saved?.evaluation && <PublishedEvaluationCard result={saved} />}
              </>
            )}
          </article>
        );
      })}
    </section>
  );
}
