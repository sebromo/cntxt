import { useEffect, useState } from "react";
import { api, type StudentTeamSubmission } from "../../api";
import { PublishedEvaluationCard } from "./PublishedEvaluationCard";

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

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
        <PublishedEvaluationCard key={`${result.projectId}-${result.teamNumber}`} result={result} />
      ))}
    </section>
  );
}
