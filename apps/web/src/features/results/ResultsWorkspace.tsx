import { useEffect, useState } from "react";
import { api, type StudentTeamSubmission } from "../../api";
import { PublishedEvaluationCard } from "./PublishedEvaluationCard";

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

export function ResultsWorkspace() {
  const [results, setResults] = useState<StudentTeamSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void api
      .results(controller.signal)
      .then(setResults)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(errorText(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [loadAttempt]);

  return (
    <section className="portal-view" aria-labelledby="results-title" aria-busy={loading}>
      <div className="portal-view-heading">
        <span className="eyebrow">RESULTADOS</span>
        <h2 id="results-title">Resultados publicados</h2>
        <p>Las calificaciones se muestran únicamente después de la publicación explícita del docente.</p>
      </div>
      {error && (
        <div className="alert error" role="alert">
          <p>{error}</p>
          <button
            className="button subtle"
            type="button"
            disabled={loading}
            onClick={() => setLoadAttempt((attempt) => attempt + 1)}
          >
            Reintentar
          </button>
        </div>
      )}
      {loading && (
        <p role="status" aria-live="polite">
          Cargando resultados publicados...
        </p>
      )}
      {!loading && !results.length && !error && (
        <div className="portal-card">
          <p>No hay resultados publicados disponibles.</p>
        </div>
      )}
      {!loading &&
        results.map((result) => (
          <PublishedEvaluationCard key={`${result.projectId}-${result.teamNumber}`} result={result} />
        ))}
    </section>
  );
}
