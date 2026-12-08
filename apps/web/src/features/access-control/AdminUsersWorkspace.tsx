import { useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  type AdminUserDirectoryEntry,
  type AssignableSiteRole,
  type GuestProjectAccessOptions,
  type SiteRole
} from "../../api";

const pageSize = 50;
const roleOptions: Array<{ code: AssignableSiteRole; label: string }> = [
  { code: "administrative", label: "Gestor" },
  { code: "guest", label: "Invitado" }
];
const roleLabels: Record<SiteRole, string> = {
  administrator: "Administrador",
  teacher: "Docente",
  student: "Estudiante",
  administrative: "Gestor",
  guest: "Invitado"
};
const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

const accountLabel = (person: AdminUserDirectoryEntry): string => {
  if (!person.account) return "Sin cuenta de acceso";
  if (!person.account.emailVerified) return "Pendiente de verificación";
  return person.academicIdentities.length ? "Cuenta de acceso vinculada" : "Cuenta de acceso disponible";
};

const participationLabel = (person: AdminUserDirectoryEntry): string =>
  person.academicRoles.length
    ? person.academicRoles.map((role) => roleLabels[role]).join(" y ")
    : "Sin participación académica registrada";

export function AdminUsersWorkspace({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const [periodId, setPeriodId] = useState("");
  const [accountFilter, setAccountFilter] = useState<"all" | "present" | "absent" | "unverified">("all");
  const [academicFilter, setAcademicFilter] = useState<"all" | "active" | "inactive" | "none">("all");
  const [people, setPeople] = useState<AdminUserDirectoryEntry[]>([]);
  const [periods, setPeriods] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [pendingRoles, setPendingRoles] = useState<AssignableSiteRole[]>([]);
  const [accountNameDraft, setAccountNameDraft] = useState("");
  const [access, setAccess] = useState<GuestProjectAccessOptions | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requestId = useRef(0);

  const selected = people.find((person) => person.id === selectedId) ?? null;
  const selectedAccountId = selected?.account?.id ?? null;
  const changedRoles = useMemo(() => {
    if (!selected?.account) return [];
    return roleOptions
      .map(({ code }) => code)
      .filter((code) => selected.assignedRoles.includes(code) !== pendingRoles.includes(code));
  }, [pendingRoles, selected]);
  const nameChanged = Boolean(selected?.account && selected.account.displayName !== accountNameDraft);

  const load = async (
    nextOffset: number,
    nextQuery = query,
    nextRole = role,
    nextPeriodId = periodId,
    nextAccountFilter = accountFilter,
    nextAcademicFilter = academicFilter
  ) => {
    const request = ++requestId.current;
    setLoaded(false);
    setError("");
    try {
      const result = await api.adminUserDirectory(
        nextQuery,
        nextRole,
        { periodId: nextPeriodId, account: nextAccountFilter, academic: nextAcademicFilter },
        pageSize,
        nextOffset
      );
      if (request !== requestId.current) return;
      setPeople(result.people);
      setPeriods(result.periods);
      setTotal(result.total);
      setOffset(result.offset);
      setSelectedId((current) => (result.people.some((person) => person.id === current) ? current : ""));
      setLoaded(true);
    } catch (reason) {
      if (request !== requestId.current) return;
      setLoaded(true);
      setError(errorText(reason));
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => void load(0), query ? 250 : 0);
    return () => {
      window.clearTimeout(timer);
      requestId.current += 1;
    };
  }, [query, role, periodId, accountFilter, academicFilter]);

  useEffect(() => {
    void api
      .guestProjectOptions()
      .then(setAccess)
      .catch((reason: unknown) => setError(errorText(reason)));
  }, []);

  useEffect(() => {
    onDirtyChange(changedRoles.length > 0 || nameChanged);
    return () => onDirtyChange(false);
  }, [changedRoles.length, nameChanged, onDirtyChange]);

  useEffect(() => {
    setAccountNameDraft(selected?.account?.displayName ?? "");
    setPendingRoles(selected?.assignedRoles ?? []);
  }, [selectedId, selected]);

  const saveChanges = async () => {
    if (!selected?.account || (!nameChanged && changedRoles.length === 0)) return;
    setBusy(true);
    setError("");
    setNotice("");
    let updated = 0;
    try {
      if (nameChanged) {
        await api.updateAdminUserName(selected.account.id, accountNameDraft);
        updated += 1;
      }
      for (const changedRole of changedRoles) {
        await api.updateSiteUserRole(selected.account.id, changedRole, pendingRoles.includes(changedRole));
        updated += 1;
      }
      setNotice("Cambios guardados.");
      await load(offset);
    } catch (reason) {
      setError(updated ? `Se guardaron algunos cambios antes del error. ${errorText(reason)}` : errorText(reason));
      await load(offset);
    } finally {
      setBusy(false);
    }
  };

  const participationsByPeriod = useMemo(() => {
    const grouped = new Map<string, AdminUserDirectoryEntry["participations"]>();
    for (const participation of selected?.participations ?? []) {
      grouped.set(participation.periodId, [...(grouped.get(participation.periodId) ?? []), participation]);
    }
    return [...grouped.entries()];
  }, [selected]);

  return (
    <div className="admin-content">
      <section className="admin-section" aria-labelledby="people-directory-title">
        <div className="admin-section-title">
          <div>
            <h3 id="people-directory-title">Personas</h3>
            <p className="admin-muted">Personas académicas y cuentas con acceso a CNTXT.</p>
          </div>
          <span className="admin-status">{loaded ? `${total.toLocaleString()} personas` : "Cargando…"}</span>
        </div>
        <div className="user-directory-toolbar">
          <label className="field-label">
            Buscar persona
            <input
              type="search"
              value={query}
              placeholder="Nombre, identificación o correo"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label className="field-label">
            Filtrar por función
            <select value={role} onChange={(event) => setRole(event.target.value)}>
              <option value="all">Todas</option>
              <option value="teacher">Docente</option>
              <option value="student">Estudiante</option>
            </select>
          </label>
          <label className="field-label">
            Periodo académico
            <select value={periodId} onChange={(event) => setPeriodId(event.target.value)}>
              <option value="">Todos los periodos</option>
              {periods.map((period) => (
                <option key={period} value={period}>
                  {period}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Cuenta de acceso
            <select
              value={accountFilter}
              onChange={(event) => setAccountFilter(event.target.value as typeof accountFilter)}
            >
              <option value="all">Todos los estados</option>
              <option value="present">Cuenta disponible</option>
              <option value="absent">Sin cuenta</option>
              <option value="unverified">Pendiente de verificación</option>
            </select>
          </label>
          <label className="field-label">
            Estado académico
            <select
              value={academicFilter}
              onChange={(event) => setAcademicFilter(event.target.value as typeof academicFilter)}
            >
              <option value="all">Todos</option>
              <option value="active">Con participación vigente</option>
              <option value="inactive">Sin participación vigente</option>
              <option value="none">Sin registro académico</option>
            </select>
          </label>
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
        <div className="admin-table-wrap user-directory-table">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Persona</th>
                <th scope="col">Identificación</th>
                <th scope="col">Participación académica</th>
                <th scope="col">Cuenta de acceso</th>
                <th scope="col">Estado</th>
              </tr>
            </thead>
            <tbody>
              {people.map((person) => (
                <tr key={person.id} className={selectedId === person.id ? "user-directory-selected" : ""}>
                  <td data-label="Persona">
                    <button className="admin-record-link" onClick={() => setSelectedId(person.id)}>
                      {person.name || "Sin nombre"}
                    </button>
                    <br />
                    <small>
                      {person.academicRoles.map((academicRole) => roleLabels[academicRole]).join(", ") ||
                        person.assignedRoles.map((assignedRole) => roleLabels[assignedRole]).join(", ") ||
                        (person.isAdministrator ? "Administrador" : "Sin participación académica registrada")}
                    </small>
                  </td>
                  <td data-label="Identificación">{person.institutionalIdentifiers.join(", ") || "—"}</td>
                  <td data-label="Participación académica">
                    {person.participations.length
                      ? [...new Set(person.participations.map((item) => item.periodId))].join(", ")
                      : participationLabel(person)}
                  </td>
                  <td data-label="Cuenta de acceso">{accountLabel(person)}</td>
                  <td data-label="Estado">
                    {person.participations.some((item) => item.active)
                      ? "Activa"
                      : person.participations.length
                        ? "Sin participación vigente"
                        : "Sin participación académica"}
                  </td>
                </tr>
              ))}
              {loaded && people.length === 0 && (
                <tr>
                  <td className="admin-table-empty" colSpan={5}>
                    No hay personas para estos criterios.
                  </td>
                </tr>
              )}
              {!loaded && (
                <tr>
                  <td className="admin-table-empty" colSpan={5} role="status">
                    Cargando personas…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="admin-pagination">
          <button
            className="button subtle"
            disabled={!loaded || offset === 0 || busy}
            onClick={() => void load(Math.max(0, offset - pageSize))}
          >
            Anterior
          </button>
          <span>
            {total
              ? `${(offset + 1).toLocaleString()}–${Math.min(offset + people.length, total).toLocaleString()} de ${total.toLocaleString()}`
              : "0 resultados"}
          </span>
          <button
            className="button subtle"
            disabled={!loaded || offset + people.length >= total || busy}
            onClick={() => void load(offset + pageSize)}
          >
            Siguiente
          </button>
        </div>
      </section>

      {selected && (
        <section className="admin-section user-profile" aria-labelledby="person-profile-title">
          <div className="admin-section-title">
            <div>
              <span className="eyebrow">PERFIL DE PERSONA</span>
              <h3 id="person-profile-title">{selected.name || "Sin nombre"}</h3>
            </div>
            <span className="admin-status">{accountLabel(selected)}</span>
          </div>
          <dl className="user-profile-details">
            <div>
              <dt>{selected.academicIdentities.length ? "Nombre institucional" : "Nombre de la cuenta"}</dt>
              <dd>{selected.name || "No registrado"}</dd>
            </div>
            <div>
              <dt>Identificación institucional</dt>
              <dd>{selected.institutionalIdentifiers.join(", ") || "No registrada"}</dd>
            </div>
            <div>
              <dt>Correo institucional</dt>
              <dd>
                {selected.academicIdentities
                  .map((identity) => identity.institutionalEmail)
                  .filter(Boolean)
                  .join(", ") || "No registrado"}
              </dd>
            </div>
            <div>
              <dt>Funciones académicas</dt>
              <dd>
                {selected.academicIdentities.length
                  ? selected.academicIdentities.map((identity) => roleLabels[identity.type]).join(", ")
                  : "Sin participación académica registrada"}
              </dd>
            </div>
            <div>
              <dt>Estado del registro</dt>
              <dd>
                {selected.academicIdentities.length
                  ? selected.academicIdentities
                      .map((identity) => `${roleLabels[identity.type]}: ${identity.active ? "activa" : "inactiva"}`)
                      .join(" · ")
                  : "Sin registro académico"}
              </dd>
            </div>
          </dl>

          <section aria-labelledby="person-participation-title">
            <h4 id="person-participation-title">Participación académica</h4>
            {participationsByPeriod.length ? (
              participationsByPeriod.map(([periodId, participations]) => (
                <div className="person-period" key={periodId}>
                  <h5>{periodId}</h5>
                  <ul>
                    {participations.map((participation) => (
                      <li key={`${participation.role}:${participation.periodId}:${participation.groupId}`}>
                        <strong>{roleLabels[participation.role]}</strong>
                        {" — "}
                        {participation.courseName || participation.courseCode}
                        {" — Grupo "}
                        {participation.groupNumber}
                        {!participation.active && <span className="admin-muted"> · sin vigencia</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            ) : (
              <p className="admin-muted">Sin participación académica registrada.</p>
            )}
          </section>

          <section className="person-account" aria-labelledby="person-account-title">
            <h4 id="person-account-title">Cuenta de acceso</h4>
            {selected.account ? (
              <dl className="user-profile-details">
                <div>
                  <dt>Correo de acceso</dt>
                  <dd>{selected.account.email}</dd>
                </div>
                <div>
                  <dt>Verificación</dt>
                  <dd>{selected.account.emailVerified ? "Correo verificado" : "Pendiente de verificación"}</dd>
                </div>
                <div>
                  <dt>Nombre de cuenta</dt>
                  <dd>
                    <label className="field-label user-name-field">
                      Nombre para mostrar al iniciar sesión
                      <input
                        value={accountNameDraft}
                        disabled={busy}
                        onChange={(event) => setAccountNameDraft(event.target.value)}
                      />
                    </label>
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="admin-muted">
                Sin cuenta de acceso. La participación académica no requiere iniciar sesión.
              </p>
            )}
          </section>

          {selected.account && (
            <section aria-labelledby="person-access-title">
              <h4 id="person-access-title">Acceso administrativo</h4>
              {selected.isAdministrator && <p className="admin-muted">Administrador — provisión controlada.</p>}
              <fieldset className="user-role-editor" disabled={busy || !selected.account.emailVerified}>
                <legend>Roles asignables</legend>
                <div className="user-role-options">
                  {roleOptions.map(({ code, label }) => (
                    <label key={code} className="user-role-option">
                      <input
                        type="checkbox"
                        checked={pendingRoles.includes(code)}
                        onChange={(event) =>
                          setPendingRoles((current) =>
                            event.target.checked
                              ? [...new Set([...current, code])]
                              : current.filter((item) => item !== code)
                          )
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {!selected.account.emailVerified && (
                <p className="admin-muted">Los roles Gestor e Invitado requieren una cuenta verificada.</p>
              )}
              <div className="admin-actions">
                <button
                  className="button primary"
                  disabled={
                    busy ||
                    (!nameChanged && changedRoles.length === 0) ||
                    !accountNameDraft.trim() ||
                    !selected.account.emailVerified
                  }
                  onClick={() => void saveChanges()}
                >
                  {busy ? "Guardando…" : "Guardar cambios"}
                </button>
                <button
                  className="button subtle"
                  disabled={busy || (!nameChanged && changedRoles.length === 0)}
                  onClick={() => {
                    setAccountNameDraft(selected.account?.displayName ?? "");
                    setPendingRoles(selected.assignedRoles);
                  }}
                >
                  Descartar
                </button>
              </div>
              <p className="admin-muted">
                Los permisos de Docente y Estudiante se derivan de sus identidades y participaciones académicas.
              </p>
            </section>
          )}

          {selectedAccountId && selected?.assignedRoles.includes("guest") && access?.projects.length ? (
            <section className="user-project-access" aria-labelledby="guest-project-access-title">
              <h4 id="guest-project-access-title">Proyectos autorizados para este invitado</h4>
              {access.projects.map((project) => {
                const checked = project.guestUserIds.includes(selectedAccountId);
                return (
                  <label key={project.id} className="user-role-option">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy}
                      onChange={async (event) => {
                        if (!selectedAccountId) return;
                        setBusy(true);
                        setError("");
                        try {
                          await api.updateGuestProjectAccess(selectedAccountId, project.id, event.target.checked);
                          setAccess((current) =>
                            current
                              ? {
                                  ...current,
                                  projects: current.projects.map((item) =>
                                    item.id !== project.id
                                      ? item
                                      : {
                                          ...item,
                                          guestUserIds: event.target.checked
                                            ? [...item.guestUserIds, selectedAccountId]
                                            : item.guestUserIds.filter((id) => id !== selectedAccountId)
                                        }
                                  )
                                }
                              : current
                          );
                          setNotice("Acceso al proyecto actualizado.");
                        } catch (reason) {
                          setError(errorText(reason));
                        } finally {
                          setBusy(false);
                        }
                      }}
                    />
                    <span>
                      {project.title} — {project.course}, grupo {project.group}
                    </span>
                  </label>
                );
              })}
            </section>
          ) : null}
        </section>
      )}
    </div>
  );
}
