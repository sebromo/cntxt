import type { AdminImport } from "../../api";
import { importStatusLabels, summaryLabels, type RowKind } from "./academic-import-model";

type Row = Record<string, unknown>;

const legacyNotice = (summary: AdminImport["summary"]): string | undefined => {
  if (!("legacyNotice" in summary)) return undefined;
  return typeof summary.legacyNotice === "string" ? summary.legacyNotice : undefined;
};

export function AcademicImportPreview({
  selected,
  rows,
  rowsLoaded,
  rowKind,
  rowOffset,
  rowTotal,
  busy,
  onRefresh,
  onApply,
  onLoadRows
}: {
  selected: AdminImport | null;
  rows: Row[];
  rowsLoaded: boolean;
  rowKind: RowKind;
  rowOffset: number;
  rowTotal: number;
  busy: boolean;
  onRefresh: () => void;
  onApply: () => void;
  onLoadRows: (batch: AdminImport, kind: RowKind, offset?: number) => void;
}) {
  return (
    <section className="admin-section">
      <div className="admin-section-title">
        <h3>Vista previa</h3>
        {selected && <span className={`admin-status ${selected.status}`}>{importStatusLabels[selected.status]}</span>}
      </div>
      {!selected ? (
        <p className="admin-muted">Selecciona una importación para revisar sus resultados.</p>
      ) : (
        <>
          <p className="admin-id">{selected.importId}</p>
          {selected.status === "legacy" && (
            <div className="alert">
              {String(
                legacyNotice(selected.summary) ??
                  "Carga histórica conservada; vuelve a cargar el CSV para generar una vista previa con el proceso actual."
              )}
            </div>
          )}
          {selected.status === "parsing" && (
            <p className="admin-muted" role="status">
              Procesando en el servidor · {selected.progressRows} filas · fase: {selected.progressPhase ?? "staging"}
            </p>
          )}
          {selected.failureReason && <div className="alert error">{selected.failureReason}</div>}
          <dl className="summary-grid">
            {Object.entries(selected.summary).map(([key, value]) => (
              <div key={key}>
                <dt>{summaryLabels[key] ?? key}</dt>
                <dd>{Array.isArray(value) ? value.map(String).join(", ") : String(value ?? "")}</dd>
              </div>
            ))}
          </dl>
          {selected.status === "ready" && (
            <div className="alert">
              Esta carga todavía no modificó los registros. Confirma la aplicación para guardar los datos
              {selected.errorRows > 0 ? "; solo se aplicarán las filas aceptadas." : "."}
            </div>
          )}
          <div className="admin-actions">
            {selected.status === "ready" && (
              <>
                <button className="button subtle" disabled={busy} onClick={onRefresh}>
                  Actualizar vista previa
                </button>
                <button className="button primary" disabled={busy} onClick={onApply}>
                  Confirmar aplicación
                </button>
              </>
            )}
            <button className="button subtle" disabled={busy} onClick={() => onLoadRows(selected, "errors")}>
              Ver incidencias ({selected.errorRows} filas rechazadas)
            </button>
            <button
              className="button subtle"
              disabled={busy || Number(selected.summary.warningCount ?? 0) === 0}
              onClick={() => onLoadRows(selected, "warnings")}
            >
              Ver advertencias ({Number(selected.summary.warningCount ?? 0)})
            </button>
            <button className="button subtle" disabled={busy} onClick={() => onLoadRows(selected, "discrepancies")}>
              Ver diferencias locales
            </button>
          </div>
          {rowsLoaded && (
            <>
              <div className="admin-row-heading">
                <h4>
                  {rowKind === "errors"
                    ? "Incidencias agrupadas"
                    : rowKind === "warnings"
                      ? "Advertencias"
                      : "Diferencias de correcciones locales"}
                </h4>
                <span>
                  {rowTotal} {rowKind === "discrepancies" ? "diferencias" : "incidencias"}
                </span>
              </div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th scope="col">Fila / alcance</th>
                      <th scope="col">Detalle</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={`${String(row.rowNumber)}-${index}`}>
                        <td data-label="Fila / alcance">
                          {row.rowNumber === null
                            ? `${String(row.scope)} / ${String(row.entityType)}`
                            : `Fila ${String(row.rowNumber)} / ${String(row.entityType)}`}
                          {rowKind !== "discrepancies" && Number(row.affectedRows) > 1
                            ? ` · ${String(row.affectedRows)} filas`
                            : ""}
                        </td>
                        <td data-label="Detalle">
                          {rowKind !== "discrepancies"
                            ? String(
                                (row.issues as Array<{ message?: string }> | undefined)?.[0]?.message ?? row.code ?? ""
                              )
                            : `${String(row.entityType)} / ${String(row.entityId)} / ${String(row.field)}: ${String(row.sourceValue)} → ${String(row.effectiveValue)}`}
                        </td>
                      </tr>
                    ))}
                    {rows.length === 0 && (
                      <tr>
                        <td className="admin-table-empty" colSpan={2}>
                          No hay incidencias ni diferencias para mostrar en esta categoría.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="admin-pagination">
                <button
                  className="button subtle"
                  disabled={busy || rowOffset === 0}
                  onClick={() => onLoadRows(selected, rowKind, Math.max(0, rowOffset - 50))}
                >
                  Anterior
                </button>
                <span>
                  {rowOffset + 1}–{Math.min(rowOffset + rows.length, rowTotal)} de {rowTotal}
                </span>
                <button
                  className="button subtle"
                  disabled={busy || rowOffset + 50 >= rowTotal}
                  onClick={() => onLoadRows(selected, rowKind, rowOffset + 50)}
                >
                  Siguiente
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
