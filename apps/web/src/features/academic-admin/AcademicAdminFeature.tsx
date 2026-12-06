import { useEffect, useState, type FormEvent } from "react";
import { api, type AdminEntity, type AdminImport, type SitePermission } from "../../api";
import { getAcademicAdminTabs, getInitialAcademicAdminTab, type AcademicAdminTab } from "./academic-admin-model";

type Row = Record<string, unknown>;

const entityLabels: Record<AdminEntity, string> = {
  teacher: "Docentes",
  student: "Estudiantes",
  course: "Asignaturas",
  group: "Grupos",
  enrollment: "Matrículas"
};

const importStatusLabels: Record<AdminImport["status"], string> = {
  parsing: "Procesando",
  ready: "Lista para aplicar",
  invalid: "Con errores",
  applied: "Aplicada",
  failed: "Fallida",
  legacy: "Histórica"
};

const recordFields: Record<AdminEntity, { keys: string[]; fields: string[] }> = {
  teacher: { keys: ["teacher_id"], fields: ["first_name", "last_name", "institutional_email"] },
  student: { keys: ["student_id"], fields: ["first_name", "last_name", "institutional_email"] },
  course: { keys: ["course_code"], fields: ["course_name", "course_alias"] },
  group: {
    keys: ["period_id", "group_id"],
    fields: ["course_code", "teacher_id", "group_number", "schedule", "shift"]
  },
  enrollment: { keys: ["period_id", "group_id", "student_id"], fields: ["course_status"] }
};

const labels: Record<string, string> = {
  first_name: "Nombres",
  last_name: "Apellidos",
  institutional_email: "Correo institucional",
  course_name: "Nombre de asignatura",
  course_alias: "Sinónimo de asignatura",
  course_code: "Código de asignatura",
  teacher_id: "Identificación docente",
  group_number: "Grupo",
  schedule: "Horario",
  shift: "Jornada",
  course_status: "Estado de matrícula",
  period_id: "Período",
  group_id: "Identificación del grupo",
  student_id: "Identificación del estudiante"
};

const summaryLabels: Record<string, string> = {
  period: "Período",
  periods: "Períodos",
  sourceRows: "Filas del archivo",
  acceptedRows: "Filas aceptadas",
  rejectedRows: "Filas rechazadas",
  duplicateRows: "Filas duplicadas consolidadas",
  warningCount: "Advertencias",
  validRows: "Filas válidas",
  errorRows: "Filas con errores",
  studentsSeen: "Estudiantes procesados",
  studentsCreated: "Estudiantes creados",
  studentsUpdated: "Estudiantes modificados",
  studentsUnchanged: "Estudiantes sin cambios",
  studentsRejected: "Estudiantes rechazados",
  teachersSeen: "Docentes procesados",
  teachersCreated: "Docentes creados",
  teachersUpdated: "Docentes modificados",
  teachersUnchanged: "Docentes sin cambios",
  teachersRejected: "Docentes rechazados",
  coursesSeen: "Asignaturas procesadas",
  coursesCreated: "Asignaturas creadas",
  coursesUpdated: "Asignaturas modificadas",
  coursesUnchanged: "Asignaturas sin cambios",
  coursesRejected: "Asignaturas rechazadas",
  groupsSeen: "Grupos procesados",
  groupsCreated: "Grupos creados",
  groupsUpdated: "Grupos modificados",
  groupsUnchanged: "Grupos sin cambios",
  groupsRejected: "Grupos rechazados",
  enrollmentsSeen: "Matrículas procesadas",
  newEnrollments: "Matrículas nuevas",
  changedEnrollments: "Matrículas modificadas",
  unchangedEnrollments: "Matrículas sin cambios",
  enrollmentsRejected: "Matrículas rechazadas",
  cancelledEnrollments: "Cancelaciones explícitas",
  newGroups: "Grupos nuevos",
  changedGroups: "Grupos modificados",
  teacherAssignmentConflicts: "Conflictos de docente",
  overrideDiscrepancies: "Correcciones locales distintas del archivo",
  unreportedActiveEnrollments: "Matrículas activas no informadas"
};

const valueOf = (row: Row, key: string): string => String(row[key] ?? "");
const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

export function AcademicAdminFeature({
  onClose,
  isSiteAdmin = false,
  permissions = []
}: {
  onClose?: () => void;
  isSiteAdmin?: boolean;
  permissions?: SitePermission[];
}) {
  const tabs = getAcademicAdminTabs(isSiteAdmin, permissions);
  const [tab, setTab] = useState<AcademicAdminTab>(() => getInitialAcademicAdminTab(isSiteAdmin, permissions));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!tabs.includes(tab)) setTab(tabs[0] ?? "imports");
  }, [tab, tabs]);

  return (
    <section className="admin-panel" aria-labelledby="academic-admin-title">
      <div className="admin-heading">
        <div>
          <span className="eyebrow">CNTXT / ADMINISTRACIÓN</span>
          <h2 id="academic-admin-title">Datos académicos</h2>
        </div>
        {onClose && (
          <button className="button subtle" onClick={onClose}>
            Volver a proyectos
          </button>
        )}
      </div>
      {tabs.length > 1 && (
        <nav className="admin-tabs" aria-label="Administración académica">
          {tabs.map((item) => (
            <button
              key={item}
              className={tab === item ? "active" : ""}
              onClick={() => {
                setTab(item);
                setError("");
                setNotice("");
              }}
            >
              {item === "imports" ? "Importaciones" : "Registros"}
            </button>
          ))}
        </nav>
      )}
      {notice && (
        <div className="alert success" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {tab === "imports" && tabs.includes("imports") && <ImportWorkspace setError={setError} setNotice={setNotice} />}
      {tab === "records" && tabs.includes("records") && <RecordWorkspace setError={setError} setNotice={setNotice} />}
      {tabs.length === 0 && <p className="admin-muted">No tienes permisos para administrar datos académicos.</p>}
    </section>
  );
}

function ImportWorkspace({
  setError,
  setNotice
}: {
  setError: (value: string) => void;
  setNotice: (value: string) => void;
}) {
  const [history, setHistory] = useState<AdminImport[]>([]);
  const [selected, setSelected] = useState<AdminImport | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [rowKind, setRowKind] = useState<"errors" | "warnings" | "discrepancies">("errors");
  const [rowOffset, setRowOffset] = useState(0);
  const [rowTotal, setRowTotal] = useState(0);
  const [busy, setBusy] = useState(false);

  const loadHistory = async () => setHistory(await api.adminImports());
  const loadRows = async (batch: AdminImport, kind = rowKind, offset = 0) => {
    const result = await api.adminImportRows(batch.importId, kind, offset);
    setRows(result.rows);
    setRowTotal(result.total);
    setRowKind(kind);
    setRowOffset(offset);
  };
  useEffect(() => {
    void (async () => {
      const batches = await api.adminImports();
      setHistory(batches);
      const pending = batches.find((batch) => batch.status === "ready");
      if (!pending) return;
      setSelected(pending);
      const kind =
        pending.errorRows > 0 ? "errors" : Number(pending.summary.warningCount ?? 0) > 0 ? "warnings" : "discrepancies";
      const result = await api.adminImportRows(pending.importId, kind);
      setRows(result.rows);
      setRowTotal(result.total);
      setRowKind(kind);
    })().catch((reason: unknown) => setError(errorMessage(reason)));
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
        setRowOffset(0);
        setRowTotal(0);
      }
      setNotice("Importación eliminada del historial. Los datos académicos aplicados no se modificaron.");
    });

  const selectBatch = (batch: AdminImport) => {
    setSelected(batch);
    setRows([]);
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
            <input type="file" accept=".csv,text/csv" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </label>
          <button className="button primary" disabled={busy || !file} onClick={() => void upload()}>
            {busy ? "Procesando..." : "Validar archivo"}
          </button>
        </div>
        <small className="admin-muted">
          La carga se valida y prepara para revisión; no modifica datos hasta confirmar.
        </small>
      </section>
      <div className="admin-two-column">
        <section className="admin-section">
          <div className="admin-section-title">
            <h3>Historial de importaciones</h3>
            <button
              className="button subtle"
              onClick={() => void loadHistory().catch((reason: unknown) => setError(errorMessage(reason)))}
            >
              Actualizar
            </button>
          </div>
          <div className="admin-list">
            {history.map((batch) => (
              <div className="admin-import-row" key={batch.importId}>
                <button
                  className={`admin-list-row ${selected?.importId === batch.importId ? "selected" : ""}`}
                  onClick={() => selectBatch(batch)}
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
                  onClick={() => deleteBatch(batch)}
                >
                  Eliminar
                </button>
              </div>
            ))}
          </div>
        </section>
        <section className="admin-section">
          <div className="admin-section-title">
            <h3>Vista previa</h3>
            {selected && (
              <span className={`admin-status ${selected.status}`}>{importStatusLabels[selected.status]}</span>
            )}
          </div>
          {!selected ? (
            <p className="admin-muted">Selecciona una importación para revisar sus resultados.</p>
          ) : (
            <>
              <p className="admin-id">{selected.importId}</p>
              {selected.status === "legacy" && (
                <div className="alert">
                  {String(
                    selected.summary.legacyNotice ??
                      "Carga histórica conservada; vuelve a cargar el CSV para generar una vista previa con el proceso actual."
                  )}
                </div>
              )}
              {selected.status === "parsing" && (
                <p className="admin-muted" role="status">
                  Procesando en el servidor · {selected.progressRows} filas · fase:{" "}
                  {selected.progressPhase ?? "staging"}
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
                    <button className="button subtle" disabled={busy} onClick={() => void refreshPreview()}>
                      Actualizar vista previa
                    </button>
                    <button className="button primary" disabled={busy} onClick={() => void apply()}>
                      Confirmar aplicación
                    </button>
                  </>
                )}
                <button
                  className="button subtle"
                  disabled={busy}
                  onClick={() => void run(async () => loadRows(selected, "errors"))}
                >
                  Ver incidencias ({selected.errorRows} filas rechazadas)
                </button>
                <button
                  className="button subtle"
                  disabled={busy || Number(selected.summary.warningCount ?? 0) === 0}
                  onClick={() => void run(async () => loadRows(selected, "warnings"))}
                >
                  Ver advertencias ({Number(selected.summary.warningCount ?? 0)})
                </button>
                <button
                  className="button subtle"
                  disabled={busy}
                  onClick={() => void run(async () => loadRows(selected, "discrepancies"))}
                >
                  Ver diferencias locales
                </button>
              </div>
              {rows.length > 0 && (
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
                          <th>Fila / alcance</th>
                          <th>Detalle</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row, index) => (
                          <tr key={`${String(row.rowNumber)}-${index}`}>
                            <td>
                              {row.rowNumber === null
                                ? `${String(row.scope)} / ${String(row.entityType)}`
                                : `Fila ${String(row.rowNumber)} / ${String(row.entityType)}`}
                              {rowKind !== "discrepancies" && Number(row.affectedRows) > 1
                                ? ` · ${String(row.affectedRows)} filas`
                                : ""}
                            </td>
                            <td>
                              {rowKind !== "discrepancies"
                                ? String(
                                    (row.issues as Array<{ message?: string }> | undefined)?.[0]?.message ??
                                      row.code ??
                                      ""
                                  )
                                : `${String(row.entityType)} / ${String(row.entityId)} / ${String(row.field)}: ${String(row.sourceValue)} → ${String(row.effectiveValue)}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="admin-pagination">
                    <button
                      className="button subtle"
                      disabled={rowOffset === 0}
                      onClick={() => void run(async () => loadRows(selected, rowKind, Math.max(0, rowOffset - 50)))}
                    >
                      Anterior
                    </button>
                    <span>
                      {rowOffset + 1}–{Math.min(rowOffset + rows.length, rowTotal)} de {rowTotal}
                    </span>
                    <button
                      className="button subtle"
                      disabled={rowOffset + 50 >= rowTotal}
                      onClick={() => void run(async () => loadRows(selected, rowKind, rowOffset + 50))}
                    >
                      Siguiente
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function RecordWorkspace({
  setError,
  setNotice
}: {
  setError: (value: string) => void;
  setNotice: (value: string) => void;
}) {
  const [entity, setEntity] = useState<AdminEntity>("teacher");
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("");
  const [records, setRecords] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Row | null>(null);
  const [key, setKey] = useState<Record<string, string>>({});
  const [fields, setFields] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const definition = recordFields[entity];

  const load = async (nextOffset = 0) => {
    const result = await api.adminRecords(entity, search, period, nextOffset);
    setRecords(result.records);
    setTotal(result.total);
    setOffset(nextOffset);
    return result;
  };
  useEffect(() => {
    setSelected(null);
    setCreating(false);
    setKey({});
    setFields({});
    void load().catch((reason: unknown) => setError(errorMessage(reason)));
  }, [entity]);

  const run = async (operation: () => Promise<unknown>) => {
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
  const selectRecord = (row: Row) => {
    setSelected(row);
    setCreating(false);
    const values: Record<string, string> = {};
    if (entity === "teacher") values.teacher_id = valueOf(row, "id");
    if (entity === "student") values.student_id = valueOf(row, "id");
    if (entity === "course") values.course_code = valueOf(row, "id");
    if (entity === "group") {
      values.period_id = valueOf(row, "period");
      values.group_id = valueOf(row, "id");
    }
    if (entity === "enrollment") {
      values.period_id = valueOf(row, "period");
      values.group_id = valueOf(row, "group_id");
      values.student_id = valueOf(row, "student_id");
    }
    setKey(values);
    setFields(Object.fromEntries(definition.fields.map((field) => [field, valueOf(row, field)])));
  };
  const newRecord = () => {
    setSelected(null);
    setCreating(true);
    setKey(Object.fromEntries(definition.keys.map((field) => [field, field === "period_id" ? period : ""])));
    setFields(Object.fromEntries(definition.fields.map((field) => [field, ""])));
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api.writeAdminRecord(entity, key, fields, creating);
      setNotice(creating ? "Registro creado." : "Correcciones locales guardadas.");
      await load(offset);
      setCreating(false);
      setSelected(null);
    });
  };
  const removeOverride = (field: string) =>
    void run(async () => {
      await api.removeAdminOverride(entity, key, field);
      setNotice(`Corrección retirada: ${labels[field] ?? field}.`);
      const refreshed = await load(offset);
      if (selected) selectRecord(refreshed.records.find((record) => record.id === selected.id) ?? selected);
    });
  const title = (row: Row) =>
    `${valueOf(row, "id") || valueOf(row, "group_id")} ${valueOf(row, "first_name")} ${valueOf(row, "last_name")} ${valueOf(row, "course_name")}`.trim();

  return (
    <div className="admin-content">
      <section className="admin-section">
        <div className="record-toolbar">
          <label className="field-label">
            Entidad
            <select value={entity} onChange={(event) => setEntity(event.target.value as AdminEntity)}>
              {Object.entries(entityLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Buscar
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void run(() => load());
              }}
            />
          </label>
          {(entity === "group" || entity === "enrollment") && (
            <label className="field-label">
              Período
              <input value={period} onChange={(event) => setPeriod(event.target.value)} />
            </label>
          )}
          <button className="button subtle" disabled={busy} onClick={() => void run(() => load())}>
            Buscar
          </button>
          <button className="button primary" onClick={newRecord}>
            Nuevo registro
          </button>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Registro</th>
                <th>Datos efectivos</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {records.map((row, index) => (
                <tr key={`${valueOf(row, "period")}-${valueOf(row, "id")}-${index}`}>
                  <td>
                    <button className="admin-record-link" onClick={() => selectRecord(row)}>
                      {title(row) || valueOf(row, "student_id")}
                    </button>
                  </td>
                  <td>
                    {Object.entries(row)
                      .filter(([name]) => !["total", "id", "active"].includes(name))
                      .map(([name, value]) => `${labels[name] ?? name}: ${String(value ?? "")}`)
                      .join(" · ")}
                  </td>
                  <td>{row.active === undefined ? "" : row.active ? "Activo" : "Inactivo"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="admin-pagination">
          <button
            className="button subtle"
            disabled={!offset}
            onClick={() => void run(() => load(Math.max(0, offset - 50)))}
          >
            Anterior
          </button>
          <span>
            {total ? offset + 1 : 0}–{Math.min(offset + records.length, total)} de {total}
          </span>
          <button
            className="button subtle"
            disabled={offset + 50 >= total}
            onClick={() => void run(() => load(offset + 50))}
          >
            Siguiente
          </button>
        </div>
      </section>
      {(selected || creating) && (
        <form className="admin-section admin-record-form" onSubmit={save}>
          <div className="admin-section-title">
            <h3>
              {creating ? `Crear ${entityLabels[entity].toLowerCase().slice(0, -1)}` : "Editar correcciones locales"}
            </h3>
            <button
              type="button"
              className="button subtle"
              onClick={() => {
                setSelected(null);
                setCreating(false);
              }}
            >
              Cerrar
            </button>
          </div>
          <div className="record-form-grid">
            {definition.keys.map((field) => (
              <label className="field-label" key={field}>
                {labels[field] ?? field}
                <input
                  required
                  value={key[field] ?? ""}
                  readOnly={!creating}
                  onChange={(event) => setKey({ ...key, [field]: event.target.value })}
                />
              </label>
            ))}
            {definition.fields.map((field) => (
              <label className="field-label" key={field}>
                {labels[field] ?? field}
                {field === "course_status" ? (
                  <select
                    required
                    value={fields[field] ?? ""}
                    onChange={(event) => setFields({ ...fields, [field]: event.target.value })}
                  >
                    <option value="">Seleccionar</option>
                    <option value="matriculada">matriculada</option>
                    <option value="cancelada">cancelada</option>
                  </select>
                ) : (
                  <input
                    required={creating}
                    value={fields[field] ?? ""}
                    onChange={(event) => setFields({ ...fields, [field]: event.target.value })}
                  />
                )}
              </label>
            ))}
          </div>
          <div className="admin-actions">
            <button className="button primary" disabled={busy} type="submit">
              {creating ? "Crear registro" : "Guardar correcciones"}
            </button>
            {!creating &&
              definition.fields.map((field) => (
                <button
                  key={field}
                  className="button subtle"
                  type="button"
                  disabled={busy}
                  onClick={() => removeOverride(field)}
                >
                  Retirar corrección: {labels[field] ?? field}
                </button>
              ))}
          </div>
        </form>
      )}
    </div>
  );
}
