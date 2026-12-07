import { useEffect, useState, type FormEvent } from "react";
import { api, type AdminEntity } from "../../api";

type Row = Record<string, unknown>;

const entityLabels: Record<AdminEntity, string> = {
  teacher: "Docentes",
  student: "Estudiantes",
  course: "Asignaturas",
  group: "Grupos",
  enrollment: "Matrículas"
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

const valueOf = (row: Row, key: string): string => String(row[key] ?? "");
const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

export function AcademicRecordsWorkspace({
  setError,
  setNotice,
  onDirtyChange
}: {
  setError: (value: string) => void;
  setNotice: (value: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [entity, setEntity] = useState<AdminEntity>("teacher");
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("");
  const [records, setRecords] = useState<Row[]>([]);
  const [rowsLoaded, setRowsLoaded] = useState(false);
  const [rowsLoadFailed, setRowsLoadFailed] = useState(false);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Row | null>(null);
  const [key, setKey] = useState<Record<string, string>>({});
  const [newRecordKeyBaseline, setNewRecordKeyBaseline] = useState<Record<string, string>>({});
  const [fields, setFields] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const definition = recordFields[entity];
  const hasUnsavedChanges = Boolean(
    selected
      ? definition.fields.some((field) => fields[field] !== valueOf(selected, field))
      : creating &&
          (Object.values(fields).some((value) => value.length > 0) ||
            definition.keys.some((field) => key[field] !== newRecordKeyBaseline[field]))
  );

  useEffect(() => {
    onDirtyChange(hasUnsavedChanges);
    return () => onDirtyChange(false);
  }, [hasUnsavedChanges, onDirtyChange]);

  const load = async (nextOffset = 0) => {
    setRowsLoaded(false);
    setRowsLoadFailed(false);
    try {
      const result = await api.adminRecords(entity, search, period, nextOffset);
      setRecords(result.records);
      setTotal(result.total);
      setOffset(nextOffset);
      setRowsLoaded(true);
      return result;
    } catch (reason) {
      setRowsLoadFailed(true);
      throw reason;
    }
  };
  useEffect(() => {
    setSelected(null);
    setCreating(false);
    setKey({});
    setFields({});
    void load().catch((reason: unknown) => setError(errorMessage(reason)));
  }, [entity]);

  const confirmDiscard = () =>
    !hasUnsavedChanges ||
    window.confirm("Hay cambios en el formulario académico sin guardar. ¿Continuar y descartarlos?");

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
  const showRecord = (row: Row) => {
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
  const selectRecord = (row: Row) => {
    if (!confirmDiscard()) return;
    showRecord(row);
  };
  const newRecord = () => {
    if (!confirmDiscard()) return;
    setSelected(null);
    setCreating(true);
    const initialKey = Object.fromEntries(definition.keys.map((field) => [field, field === "period_id" ? period : ""]));
    setNewRecordKeyBaseline(initialKey);
    setKey(initialKey);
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
  const title = (row: Row) =>
    `${valueOf(row, "id") || valueOf(row, "group_id")} ${valueOf(row, "first_name")} ${valueOf(row, "last_name")} ${valueOf(row, "course_name")}`.trim();
  const removeOverride = (field: string) =>
    void run(async () => {
      if (
        !window.confirm(
          `¿Retirar la corrección local «${labels[field] ?? field}» de ${selected ? title(selected) : "este registro"}?${hasUnsavedChanges ? " También se descartarán los cambios no guardados del formulario." : ""}`
        )
      ) {
        return;
      }
      await api.removeAdminOverride(entity, key, field);
      setNotice(`Corrección retirada: ${labels[field] ?? field}.`);
      const refreshed = await load(offset);
      if (selected) showRecord(refreshed.records.find((record) => record.id === selected.id) ?? selected);
    });
  const changeEntity = (nextEntity: AdminEntity) => {
    if (nextEntity === entity || !confirmDiscard()) return;
    setEntity(nextEntity);
  };
  const closeForm = () => {
    if (!confirmDiscard()) return;
    setSelected(null);
    setCreating(false);
  };

  return (
    <div className="admin-content">
      <section className="admin-section">
        <div className="record-toolbar">
          <label className="field-label">
            Entidad
            <select
              value={entity}
              disabled={busy}
              onChange={(event) => changeEntity(event.target.value as AdminEntity)}
            >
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
              disabled={busy}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void run(() => load());
              }}
            />
          </label>
          {(entity === "group" || entity === "enrollment") && (
            <label className="field-label">
              Período
              <input value={period} disabled={busy} onChange={(event) => setPeriod(event.target.value)} />
            </label>
          )}
          <button className="button subtle" disabled={busy} onClick={() => void run(() => load())}>
            Buscar
          </button>
          <button className="button primary" disabled={busy} onClick={newRecord}>
            Nuevo registro
          </button>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Registro</th>
                <th scope="col">Datos efectivos</th>
                <th scope="col">Estado</th>
              </tr>
            </thead>
            <tbody>
              {records.map((row, index) => (
                <tr key={`${valueOf(row, "period")}-${valueOf(row, "id")}-${index}`}>
                  <td data-label="Registro">
                    <button className="admin-record-link" disabled={busy} onClick={() => selectRecord(row)}>
                      {title(row) || valueOf(row, "student_id")}
                    </button>
                  </td>
                  <td data-label="Datos efectivos">
                    {Object.entries(row)
                      .filter(([name]) => !["total", "id", "active"].includes(name))
                      .map(([name, value]) => `${labels[name] ?? name}: ${String(value ?? "")}`)
                      .join(" · ")}
                  </td>
                  <td data-label="Estado">{row.active === undefined ? "" : row.active ? "Activo" : "Inactivo"}</td>
                </tr>
              ))}
              {rowsLoaded && records.length === 0 && (
                <tr>
                  <td className="admin-table-empty" colSpan={3}>
                    No hay registros con estos criterios.
                  </td>
                </tr>
              )}
              {!rowsLoaded && (
                <tr>
                  <td className="admin-table-empty" colSpan={3} role={rowsLoadFailed ? "alert" : "status"}>
                    {rowsLoadFailed
                      ? "No se pudieron cargar los registros. Intenta buscar nuevamente."
                      : "Cargando registros…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="admin-pagination">
          <button
            className="button subtle"
            disabled={busy || !offset}
            onClick={() => void run(() => load(Math.max(0, offset - 50)))}
          >
            Anterior
          </button>
          <span>
            {total ? offset + 1 : 0}–{Math.min(offset + records.length, total)} de {total}
          </span>
          <button
            className="button subtle"
            disabled={busy || offset + 50 >= total}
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
            <button type="button" className="button subtle" disabled={busy} onClick={closeForm}>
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
                  disabled={busy}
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
                    disabled={busy}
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
                    disabled={busy}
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
