import type { TeamSubmissionDraft } from "./useStudentSubmissions";

export function TeamSubmissionEditor({
  teamNumber,
  draft,
  busy,
  published,
  canSubmit,
  onChange,
  onSave
}: {
  teamNumber: number;
  draft: TeamSubmissionDraft;
  busy: boolean;
  published: boolean;
  canSubmit: boolean;
  onChange: (draft: TeamSubmissionDraft) => void;
  onSave: () => void;
}) {
  return (
    <section className="team-submission" aria-label="Entrega del equipo">
      <h4>Entrega del equipo {teamNumber}</h4>
      <label className="field-label">
        Título
        <input
          maxLength={150}
          value={draft.title}
          disabled={busy || published}
          onChange={(event) => onChange({ ...draft, title: event.target.value })}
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
          onChange={(event) => onChange({ ...draft, summary: event.target.value })}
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
          onChange={(event) => onChange({ ...draft, conclusions: event.target.value })}
        />
        <small>{draft.conclusions.length}/2000</small>
      </label>
      {!published && canSubmit && (
        <button className="button primary" disabled={busy} onClick={onSave}>
          {busy ? "Guardando..." : "Guardar entrega compartida"}
        </button>
      )}
    </section>
  );
}
