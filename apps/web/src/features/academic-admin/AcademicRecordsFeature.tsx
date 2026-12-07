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
                <th scope="col">Registro</th>
                <th scope="col">Datos efectivos</th>
                <th scope="col">Estado</th>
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
