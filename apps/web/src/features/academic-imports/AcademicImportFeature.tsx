import { useEffect, useState } from "react";
import { api, type AdminImport } from "../../api";
import { AcademicImportHistory } from "./AcademicImportHistory";
import { AcademicImportPreview } from "./AcademicImportPreview";
import type { RowKind } from "./academic-import-model";

type Row = Record<string, unknown>;

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

export function AcademicImportFeature({
  setError,
  setNotice,
  onDirtyChange
}: {
  setError: (value: string) => void;
  setNotice: (value: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [history, setHistory] = useState<AdminImport[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyLoadFailed, setHistoryLoadFailed] = useState(false);
  const [selected, setSelected] = useState<AdminImport | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [rowsLoaded, setRowsLoaded] = useState(false);
  const [rowKind, setRowKind] = useState<RowKind>("errors");
  const [rowOffset, setRowOffset] = useState(0);
  const [rowTotal, setRowTotal] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    onDirtyChange(file !== null);
    return () => onDirtyChange(false);
  }, [file, onDirtyChange]);

  const loadHistory = async () => {
    try {
      setHistory(await api.adminImports());
      setHistoryLoaded(true);
      setHistoryLoadFailed(false);
    } catch (reason) {
      setHistoryLoaded(true);
      setHistoryLoadFailed(true);
      throw reason;
    }
  };
  const loadRows = async (batch: AdminImport, kind = rowKind, offset = 0) => {
    setRowsLoaded(false);
    const result = await api.adminImportRows(batch.importId, kind, offset);
    setRows(result.rows);
    setRowTotal(result.total);
    setRowKind(kind);
    setRowOffset(offset);
    setRowsLoaded(true);
  };

  useEffect(() => {
    void (async () => {
      const batches = await api.adminImports();
      setHistory(batches);
      setHistoryLoaded(true);
      setHistoryLoadFailed(false);
      const pending = batches.find((batch) => batch.status === "ready");
      if (!pending) return;
      setSelected(pending);
      const kind =
        pending.errorRows > 0 ? "errors" : Number(pending.summary.warningCount ?? 0) > 0 ? "warnings" : "discrepancies";
      const result = await api.adminImportRows(pending.importId, kind);
      setRows(result.rows);
      setRowTotal(result.total);
      setRowKind(kind);
      setRowsLoaded(true);
    })().catch((reason: unknown) => {
      setHistoryLoaded(true);
      setHistoryLoadFailed(true);
      setError(errorMessage(reason));
    });
  }, []);

  useEffect(() => {
    const importId = selected?.importId;
    if (!importId || selected.status !== "parsing") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async (): Promise<void> => {
      try {
        const batch = await api.adminImport(importId);
        if (!active) return;
        setSelected(batch);
        if (batch.status !== "parsing") {
          await loadHistory();
          await loadRows(
            batch,
            batch.errorRows > 0 ? "errors" : Number(batch.summary.warningCount ?? 0) > 0 ? "warnings" : "discrepancies"
          );
          setNotice(
            batch.status === "ready"
              ? "Archivo validado. Revisa la vista previa antes de confirmar."
              : "El procesamiento terminó con errores; consulta las filas señaladas."
          );
          return;
        }
      } catch (reason) {
        if (active) setError(errorMessage(reason));
      }
      if (active) timer = setTimeout(() => void poll(), 1000);
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selected?.importId, selected?.status]);

  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const deleteBatch = (batch: AdminImport) =>
    run(async () => {
      if (
        !window.confirm(
          "¿Eliminar esta importación del historial? Se borrarán su vista previa y filas temporales. Los datos académicos ya aplicados no cambiarán."
        )
      )
        return;
      await api.deleteAcademicImport(batch.importId);
      setHistory((current) => current.filter((item) => item.importId !== batch.importId));
      if (selected?.importId === batch.importId) {
        setSelected(null);
        setRows([]);
        setRowsLoaded(false);
        setRowOffset(0);
        setRowTotal(0);
      }
      setNotice("Importación eliminada del historial. Los datos académicos aplicados no se modificaron.");
    });

  const selectBatch = (batch: AdminImport) => {
    setSelected(batch);
    setRows([]);
    setRowsLoaded(false);
    setRowOffset(0);
    setRowTotal(0);
    if (batch.errorRows > 0) {
      void loadRows(batch, "errors").catch((reason: unknown) => setError(errorMessage(reason)));
    } else if (Number(batch.summary.warningCount ?? 0) > 0) {
      void loadRows(batch, "warnings").catch((reason: unknown) => setError(errorMessage(reason)));
    }
  };

  const upload = () =>
    run(async () => {
      if (!file) throw new Error("Selecciona un archivo CSV.");
      if (file.size > 25 * 1024 * 1024)
        throw new Error("El archivo supera el límite de 25 MiB. Selecciona un CSV más pequeño.");
      const accepted = await api.uploadAcademicImport(file);
      const batch = await api.adminImport(accepted.importId);
      setSelected(batch);
      setFile(null);
      setNotice("Archivo recibido; el servidor lo está procesando.");
      await loadHistory();
    });

  const refreshPreview = () =>
    selected &&
    run(async () => {
      const batch = await api.refreshAcademicPreview(selected.importId);
      setSelected(batch);
      await loadHistory();
      await loadRows(batch, "discrepancies");
      setNotice("Vista previa actualizada con el estado actual de PostgreSQL.");
    });

  const apply = () =>
    selected &&
    run(async () => {
      if (!window.confirm("¿Confirmas aplicar esta importación a los datos académicos?")) return;
      const result = await api.applyAcademicImport(selected.importId);
      setSelected(result.import);
      await loadHistory();
      setNotice(
        `Importación aplicada. Filas escritas: ${Object.values(result.written).reduce((sum, count) => sum + count, 0)}.`
      );
    });

  return (
    <div className="admin-content">
      <section className="admin-section">
        <h3>Cargar archivo institucional</h3>
        <div className="admin-upload-row">
          <label className="field-label">
            Archivo CSV
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <button className="button primary" disabled={busy || !file} onClick={() => void upload()}>
            {busy ? "Procesando..." : "Validar archivo"}
          </button>
        </div>
        <small className="admin-muted">
          La carga se valida y prepara para revisión; no modifica datos hasta confirmar.{" "}
          <a href="/academic-import-example.csv" download="academic-import-example.csv">
            Descargar archivo de ejemplo
          </a>
        </small>
      </section>
      <div className="admin-two-column">
        <AcademicImportHistory
          history={history}
          loaded={historyLoaded}
          loadFailed={historyLoadFailed}
          selectedImportId={selected?.importId ?? null}
          busy={busy}
          onRefresh={() => void loadHistory().catch((reason: unknown) => setError(errorMessage(reason)))}
          onSelect={selectBatch}
          onDelete={(batch) => void deleteBatch(batch)}
        />
        <AcademicImportPreview
          selected={selected}
          rows={rows}
          rowsLoaded={rowsLoaded}
          rowKind={rowKind}
          rowOffset={rowOffset}
          rowTotal={rowTotal}
          busy={busy}
          onRefresh={() => void refreshPreview()}
          onApply={() => void apply()}
          onLoadRows={(batch, kind, offset) => void run(async () => loadRows(batch, kind, offset))}
        />
      </div>
    </div>
  );
}
