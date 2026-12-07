import { useId } from "react";
import type { TeamSubmissionDraft } from "./useStudentSubmissions";

export function TeamSubmissionEditor({
  teamNumber,
  draft,
  busy,
  published,
  canSubmit,
  dirty,
  onChange,
  onSave
}: {
  teamNumber: number;
  draft: TeamSubmissionDraft;
  busy: boolean;
  published: boolean;
  canSubmit: boolean;
  dirty: boolean;
  onChange: (draft: TeamSubmissionDraft) => void;
  onSave: () => void;
}) {
  const fieldId = useId();
  const titleId = `${fieldId}-title`;
  const summaryId = `${fieldId}-summary`;
  const conclusionsId = `${fieldId}-conclusions`;
  return (
    <section className="team-submission" aria-label="Entrega del equipo">
      <h4>Entrega del equipo {teamNumber}</h4>
      {dirty && (
        <p className="pending-draft-note" role="status">
          Cambios pendientes de guardar.
        </p>
      )}
      <label className="field-label" htmlFor={titleId}>
        Título
        <input
          id={titleId}
          maxLength={150}
          value={draft.title}
          disabled={busy || published || !canSubmit}
          aria-describedby={`${titleId}-count`}
          onChange={(event) => onChange({ ...draft, title: event.target.value })}
        />
        <small id={`${titleId}-count`}>{draft.title.length}/150</small>
      </label>
      <label className="field-label" htmlFor={summaryId}>
        Resumen
        <textarea
          id={summaryId}
          rows={5}
          maxLength={3000}
          value={draft.summary}
          disabled={busy || published || !canSubmit}
          aria-describedby={`${summaryId}-count`}
          onChange={(event) => onChange({ ...draft, summary: event.target.value })}
        />
        <small id={`${summaryId}-count`}>{draft.summary.length}/3000</small>
      </label>
      <label className="field-label" htmlFor={conclusionsId}>
        Conclusiones
        <textarea
          id={conclusionsId}
          rows={4}
          maxLength={2000}
          value={draft.conclusions}
          disabled={busy || published || !canSubmit}
          aria-describedby={`${conclusionsId}-count`}
          onChange={(event) => onChange({ ...draft, conclusions: event.target.value })}
        />
        <small id={`${conclusionsId}-count`}>{draft.conclusions.length}/2000</small>
      </label>
      {!published && canSubmit && (
        <button className="button primary" type="button" disabled={busy} onClick={onSave}>
          {busy ? "Guardando..." : "Guardar entrega compartida"}
        </button>
      )}
    </section>
  );
}
