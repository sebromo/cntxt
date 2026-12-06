import { useEffect, useState } from "react";
import { api, type GuestProjectSummary } from "../../api";

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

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
