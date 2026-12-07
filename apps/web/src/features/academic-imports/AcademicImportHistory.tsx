import type { AdminImport } from "../../api";
import { importStatusLabels } from "./academic-import-model";

export function AcademicImportHistory({
  history,
  loaded,
  loadFailed,
  selectedImportId,
  busy,
  onRefresh,
  onSelect,
  onDelete
}: {
  history: AdminImport[];
  loaded: boolean;
  loadFailed: boolean;
  selectedImportId: string | null;
  busy: boolean;
  onRefresh: () => void;
  onSelect: (batch: AdminImport) => void;
  onDelete: (batch: AdminImport) => void;
}) {
  return (
    <section className="admin-section">
      <div className="admin-section-title">
        <h3>Historial de importaciones</h3>
        <button className="button subtle" disabled={busy} onClick={onRefresh}>
          Actualizar
        </button>
      </div>
      <div className="admin-list">
        {history.map((batch) => (
          <div className="admin-import-row" key={batch.importId}>
            <button
              className={`admin-list-row ${selectedImportId === batch.importId ? "selected" : ""}`}
              disabled={busy}
              onClick={() => onSelect(batch)}
            >
              <strong>
                {batch.period ??
                  (Array.isArray(batch.summary.periods) && batch.summary.periods.length > 1
                    ? "Múltiples períodos"
                    : "Sin período")}
              </strong>
              <span>
                {batch.status === "parsing"
                  ? `${importStatusLabels[batch.status]} · ${batch.progressRows} filas`
                  : `${importStatusLabels[batch.status]} · ${batch.sourceRows} filas · ${batch.errorRows} rechazadas`}
              </span>
              <small>{new Date(batch.uploadedAt).toLocaleString()}</small>
            </button>
            <button
              className="button subtle admin-import-delete"
              aria-label={`Eliminar importación ${batch.period ?? "sin período"}`}
              title="Eliminar importación del historial"
              disabled={busy}
              onClick={() => onDelete(batch)}
            >
              Eliminar
            </button>
          </div>
        ))}
        {history.length === 0 && (
          <p className="admin-muted" role={loadFailed ? "alert" : "status"}>
            {loadFailed
              ? "No fue posible cargar el historial de importaciones."
              : loaded
                ? "No hay importaciones registradas."
                : "Cargando historial de importaciones…"}
          </p>
        )}
      </div>
    </section>
  );
}
