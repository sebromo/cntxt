import type { StudentTeamSubmission, TeamEvaluation } from "../../api";

const criteria: Array<{
  key: keyof Pick<TeamEvaluation, "alignmentScore" | "contextScore" | "feasibilityScore" | "evidenceScore">;
  label: string;
}> = [
  { key: "alignmentScore", label: "Alineación con resultados de aprendizaje" },
  { key: "contextScore", label: "Pertinencia del contexto" },
  { key: "feasibilityScore", label: "Viabilidad de la propuesta" },
  { key: "evidenceScore", label: "Calidad de las evidencias" }
];

export function PublishedEvaluationCard({ result }: { result: StudentTeamSubmission }) {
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
