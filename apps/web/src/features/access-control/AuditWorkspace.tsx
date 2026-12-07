import { useEffect, useState } from "react";
import { api } from "../../api";

type Row = Record<string, unknown>;
const valueOf = (row: Row, key: string): string => String(row[key] ?? "");
const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

export function AuditWorkspace({ setError }: { setError: (value: string) => void }) {
  const [result, setResult] = useState<{ total: number; rows: Row[] }>({ total: 0, rows: [] });
  const [offset, setOffset] = useState(0);
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const load = async (nextOffset = 0) => {
    setLoadStatus("loading");
    try {
      setResult(await api.adminAudit(nextOffset));
      setOffset(nextOffset);
      setLoadStatus("ready");
    } catch (reason) {
      setLoadStatus("error");
      throw reason;
    }
  };
  useEffect(() => {
    void load().catch((reason: unknown) => setError(errorMessage(reason)));
  }, []);
  return (
    <section className="admin-section admin-content">
      <div className="admin-section-title">
        <h3>Historial de cambios</h3>
        <button
          className="button subtle"
          disabled={loadStatus === "loading"}
          onClick={() => void load().catch((reason: unknown) => setError(errorMessage(reason)))}
        >
          {loadStatus === "loading" ? "Cargando…" : "Actualizar"}
        </button>
      </div>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Fecha</th>
              <th scope="col">Actor</th>
              <th scope="col">Acción</th>
              <th scope="col">Entidad</th>
              <th scope="col">Clave</th>
              <th scope="col">Detalle</th>
            </tr>
          </thead>
          <tbody>
            {loadStatus === "ready" &&
              result.rows.map((row) => (
                <tr key={valueOf(row, "id")}>
                  <td data-label="Fecha">{new Date(valueOf(row, "createdAt")).toLocaleString()}</td>
                  <td data-label="Actor">{valueOf(row, "actor")}</td>
                  <td data-label="Acción">{valueOf(row, "action")}</td>
                  <td data-label="Entidad">{valueOf(row, "entity")}</td>
                  <td data-label="Clave">{JSON.stringify(row.key)}</td>
                  <td data-label="Detalle">
                    {valueOf(row, "field") || ""}{" "}
                    {valueOf(row, "old") && `· ${valueOf(row, "old")} → ${valueOf(row, "new")}`}
                  </td>
                </tr>
              ))}
            {loadStatus === "ready" && result.rows.length === 0 && (
              <tr>
                <td className="admin-table-empty" colSpan={6}>
                  No hay cambios registrados.
                </td>
              </tr>
            )}
            {loadStatus === "loading" && (
              <tr>
                <td className="admin-table-empty" colSpan={6} role="status">
                  Cargando historial…
                </td>
              </tr>
            )}
            {loadStatus === "error" && (
              <tr>
                <td className="admin-table-empty" colSpan={6} role="alert">
                  No se pudo cargar el historial. Selecciona Actualizar para reintentar.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="admin-pagination">
        <button
          className="button subtle"
          disabled={loadStatus !== "ready" || !offset}
          onClick={() => void load(Math.max(0, offset - 50)).catch((reason: unknown) => setError(errorMessage(reason)))}
        >
          Anterior
        </button>
        <span>{result.total} registros</span>
        <button
          className="button subtle"
          disabled={loadStatus !== "ready" || offset + 50 >= result.total}
          onClick={() => void load(offset + 50).catch((reason: unknown) => setError(errorMessage(reason)))}
        >
          Siguiente
        </button>
      </div>
    </section>
  );
}
