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

function CourseGroupsWorkspace({
  course,
  onClose,
  onDirtyChange
}: {
  course: Row;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const courseCode = valueOf(course, "id");
  const [period, setPeriod] = useState("");
  const [groups, setGroups] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [teachers, setTeachers] = useState<Row[]>([]);
  const [teachersLoaded, setTeachersLoaded] = useState(false);
  const [teacherSearch, setTeacherSearch] = useState("");
  const [selected, setSelected] = useState<Row | null>(null);
  const [creating, setCreating] = useState(false);
  const [groupNumber, setGroupNumber] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const [schedule, setSchedule] = useState("");
  const [shift, setShift] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const groupId = creating ? `${courseCode}-${groupNumber.trim()}` : valueOf(selected ?? {}, "id");
  const hasChanges = Boolean(
    creating
      ? groupNumber || teacherId || schedule || shift
      : selected &&
          (groupNumber !== valueOf(selected, "group_number") ||
            teacherId !== valueOf(selected, "teacher_id") ||
            schedule !== valueOf(selected, "schedule") ||
            shift !== valueOf(selected, "shift"))
  );

  useEffect(() => {
    onDirtyChange(hasChanges);
    return () => onDirtyChange(false);
  }, [hasChanges, onDirtyChange]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(
      () => {
        void api
          .adminRecords("teacher", teacherSearch, "", 0)
          .then((result) => {
            if (active) setTeachers(result.records.filter((teacher) => teacher.active !== false));
          })
          .catch((reason: unknown) => {
            if (active) setError(errorMessage(reason));
          })
          .finally(() => {
            if (active) setTeachersLoaded(true);
          });
      },
      teacherSearch ? 250 : 0
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [teacherSearch]);

  const loadGroups = async (nextOffset = 0) => {
    if (!period.trim()) {
      setError("Indica el período académico para consultar los grupos.");
      return;
    }
    setError("");
    try {
      const result = await api.adminRecords("group", courseCode, period.trim(), nextOffset);
      setGroups(result.records);
      setTotal(result.total);
      setOffset(nextOffset);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  const resetForm = () => {
    setSelected(null);
    setCreating(false);
    setGroupNumber("");
    setTeacherId("");
    setSchedule("");
    setShift("");
  };

  const createGroup = () => {
    setSelected(null);
    setCreating(true);
    setGroupNumber("");
    setTeacherId("");
    setSchedule("");
    setShift("");
  };

  const selectGroup = (group: Row) => {
    setSelected(group);
    setCreating(false);
    setGroupNumber(valueOf(group, "group_number"));
    setTeacherId(valueOf(group, "teacher_id"));
    setSchedule(valueOf(group, "schedule"));
    setShift(valueOf(group, "shift"));
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!period.trim() || !groupNumber.trim() || !teacherId) {
      setError("Completa el período, el número de grupo y el docente asignado.");
      return;
    }
    if (creating && groupId.length > 200) {
      setError("El identificador generado para el grupo supera 200 caracteres.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const key = { period_id: period.trim(), group_id: groupId };
      const fields: Record<string, string> = creating
        ? {
            course_code: courseCode,
            group_number: groupNumber.trim(),
            teacher_id: teacherId,
            schedule: schedule.trim(),
            shift: shift.trim()
          }
        : { teacher_id: teacherId, schedule: schedule.trim(), shift: shift.trim() };
      await api.writeAdminRecord("group", key, fields, creating);
      setNotice(creating ? "Grupo creado para esta asignatura." : "Correcciones del grupo guardadas.");
      await loadGroups(offset);
      resetForm();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="admin-section course-groups-workspace" aria-labelledby="course-groups-title">
      <div className="admin-section-title">
        <div>
          <span className="eyebrow">ASIGNATURA {courseCode}</span>
          <h3 id="course-groups-title">Grupos de {valueOf(course, "course_name") || courseCode}</h3>
        </div>
        <button className="button subtle" disabled={busy} onClick={onClose}>
          Volver a asignaturas
        </button>
      </div>
      <p className="admin-muted">
        Los grupos heredan el código de esta asignatura. Selecciona un docente activo registrado, tenga o no cuenta de
        acceso.
      </p>
      <div className="record-toolbar course-group-toolbar">
        <label className="field-label">
          Período académico
          <input
            value={period}
            disabled={busy || creating || Boolean(selected)}
            onChange={(event) => setPeriod(event.target.value)}
          />
        </label>
        <button className="button subtle" disabled={busy || !period.trim()} onClick={() => void loadGroups()}>
          Consultar grupos
        </button>
        <button className="button primary" disabled={busy || !period.trim() || !teachersLoaded} onClick={createGroup}>
          Nuevo grupo
        </button>
      </div>
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="alert success" role="status">
          {notice}
        </div>
      )}
      {!teachersLoaded && (
        <p className="admin-muted" role="status">
          Cargando docentes académicos…
        </p>
      )}
      {teachersLoaded && teachers.length === 0 && (
        <p className="admin-muted" role="alert">
          No hay docentes activos que coincidan con la búsqueda.
        </p>
      )}
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Grupo</th>
              <th scope="col">Docente</th>
              <th scope="col">Horario</th>
              <th scope="col">Jornada</th>
              <th scope="col">Estado</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <tr key={`${valueOf(group, "period")}-${valueOf(group, "id")}`}>
                <td data-label="Grupo">
                  <button className="admin-record-link" disabled={busy} onClick={() => selectGroup(group)}>
                    {valueOf(group, "group_number")} · {valueOf(group, "id")}
                  </button>
                </td>
                <td data-label="Docente">{valueOf(group, "teacher_id") || "Sin docente"}</td>
                <td data-label="Horario">{valueOf(group, "schedule") || "—"}</td>
                <td data-label="Jornada">{valueOf(group, "shift") || "—"}</td>
                <td data-label="Estado">{group.active === false ? "Inactivo" : "Activo"}</td>
              </tr>
            ))}
            {period && groups.length === 0 && (
              <tr>
                <td className="admin-table-empty" colSpan={5}>
                  No hay grupos para esta asignatura y período.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {period && total > 50 && (
        <div className="admin-pagination">
          <button className="button subtle" disabled={!offset || busy} onClick={() => void loadGroups(offset - 50)}>
            Anterior
          </button>
          <span>
            {offset + 1}–{Math.min(offset + groups.length, total)} de {total}
          </span>
          <button
            className="button subtle"
            disabled={offset + groups.length >= total || busy}
            onClick={() => void loadGroups(offset + 50)}
          >
            Siguiente
          </button>
        </div>
      )}
      {(creating || selected) && (
        <form className="admin-record-form group-record-form" onSubmit={(event) => void save(event)}>
          <div className="admin-section-title">
            <h4>{creating ? "Crear grupo" : `Editar grupo ${groupNumber}`}</h4>
            <button type="button" className="button subtle" disabled={busy} onClick={resetForm}>
              Cerrar
            </button>
          </div>
          <div className="record-form-grid">
            <label className="field-label">
              Asignatura
              <input value={`${courseCode} — ${valueOf(course, "course_name")}`} readOnly />
            </label>
            <label className="field-label">
              Período
              <input value={period} readOnly />
            </label>
            <label className="field-label">
              Identificador del grupo
              <input value={groupId} readOnly />
            </label>
            <label className="field-label">
              Número de grupo
              <input
                required
                value={groupNumber}
                disabled={busy || !creating}
                onChange={(event) => setGroupNumber(event.target.value)}
              />
            </label>
            <label className="field-label">
              Buscar docente
              <input
                type="search"
                value={teacherSearch}
                disabled={busy}
                onChange={(event) => setTeacherSearch(event.target.value)}
                placeholder="Nombre o identificación"
              />
            </label>
            <label className="field-label">
              Docente asignado
              <select required value={teacherId} disabled={busy} onChange={(event) => setTeacherId(event.target.value)}>
                <option value="">Selecciona un docente</option>
                {teachers.map((teacher) => (
                  <option key={valueOf(teacher, "id")} value={valueOf(teacher, "id")}>
                    {valueOf(teacher, "last_name")}, {valueOf(teacher, "first_name")} — {valueOf(teacher, "id")}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-label">
              Horario
              <input value={schedule} disabled={busy} onChange={(event) => setSchedule(event.target.value)} />
            </label>
            <label className="field-label">
              Jornada
              <input value={shift} disabled={busy} onChange={(event) => setShift(event.target.value)} />
            </label>
          </div>
          <div className="admin-actions">
            <button className="button primary" type="submit" disabled={busy || !teachers.length}>
              {creating ? "Crear grupo" : "Guardar correcciones"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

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
  const [groupCourse, setGroupCourse] = useState<Row | null>(null);
  const [groupsDirty, setGroupsDirty] = useState(false);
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
    onDirtyChange(hasUnsavedChanges || groupsDirty);
    return () => onDirtyChange(false);
  }, [groupsDirty, hasUnsavedChanges, onDirtyChange]);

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
    setGroupCourse(null);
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
              {Object.entries(entityLabels)
                .filter(([value]) => value !== "group")
                .map(([value, label]) => (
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
                {entity === "course" && <th scope="col">Grupos</th>}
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
                  {entity === "course" && (
                    <td data-label="Grupos">
                      <button className="button subtle" disabled={busy} onClick={() => setGroupCourse(row)}>
                        Administrar grupos
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {rowsLoaded && records.length === 0 && (
                <tr>
                  <td className="admin-table-empty" colSpan={entity === "course" ? 4 : 3}>
                    No hay registros con estos criterios.
                  </td>
                </tr>
              )}
              {!rowsLoaded && (
                <tr>
                  <td
                    className="admin-table-empty"
                    colSpan={entity === "course" ? 4 : 3}
                    role={rowsLoadFailed ? "alert" : "status"}
                  >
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
      {groupCourse && (
        <CourseGroupsWorkspace
          course={groupCourse}
          onClose={() => {
            if (groupsDirty && !window.confirm("Hay cambios en el grupo sin guardar. ¿Descartarlos?")) return;
            setGroupCourse(null);
          }}
          onDirtyChange={setGroupsDirty}
        />
      )}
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
