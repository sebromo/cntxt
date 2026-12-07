import { useEffect, useState } from "react";
import { api } from "../../api";

type Row = Record<string, unknown>;
const valueOf = (row: Row, key: string): string => String(row[key] ?? "");
const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

export function AuditWorkspace({ setError }: { setError: (value: string) => void }) {
  const [result, setResult] = useState<{ total: number; rows: Row[] }>({ total: 0, rows: [] });
  const [offset, setOffset] = useState(0);
  const load = async (nextOffset = 0) => {
    setResult(await api.adminAudit(nextOffset));
    setOffset(nextOffset);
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
          onClick={() => void load().catch((reason: unknown) => setError(errorMessage(reason)))}
        >
          Actualizar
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
            {result.rows.map((row) => (
              <tr key={valueOf(row, "id")}>
                <td>{new Date(valueOf(row, "createdAt")).toLocaleString()}</td>
                <td>{valueOf(row, "actor")}</td>
                <td>{valueOf(row, "action")}</td>
                <td>{valueOf(row, "entity")}</td>
                <td>{JSON.stringify(row.key)}</td>
                <td>
                  {valueOf(row, "field") || ""}{" "}
                  {valueOf(row, "old") && `· ${valueOf(row, "old")} → ${valueOf(row, "new")}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="admin-pagination">
        <button
          className="button subtle"
          disabled={!offset}
          onClick={() => void load(Math.max(0, offset - 50)).catch((reason: unknown) => setError(errorMessage(reason)))}
        >
          Anterior
        </button>
        <span>{result.total} registros</span>
        <button
          className="button subtle"
          disabled={offset + 50 >= result.total}
          onClick={() => void load(offset + 50).catch((reason: unknown) => setError(errorMessage(reason)))}
        >
          Siguiente
        </button>
      </div>
    </section>
  );
}
