import { useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  type AdminUserDirectoryEntry,
  type ConfigurableSiteRole,
  type SiteAccessOptions,
  type SiteRole
} from "../../api";

const pageSize = 50;

const roleOptions: Array<{ code: ConfigurableSiteRole; label: string }> = [
  { code: "teacher", label: "Docente" },
  { code: "student", label: "Estudiante" },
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

const accessLabel = (user: AdminUserDirectoryEntry): string => {
  if (!user.authUserId) return "Sin cuenta de acceso";
  if (user.emailVerified === true) return "Correo institucional verificado";
  return "Correo pendiente de verificación";
};

export function AdminUsersWorkspace({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const [users, setUsers] = useState<AdminUserDirectoryEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [pendingRoles, setPendingRoles] = useState<ConfigurableSiteRole[]>([]);
  const [nameDraft, setNameDraft] = useState("");
  const [linkSearch, setLinkSearch] = useState("");
  const [linkCandidates, setLinkCandidates] = useState<AdminUserDirectoryEntry[]>([]);
  const [linkUserId, setLinkUserId] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const [access, setAccess] = useState<SiteAccessOptions | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requestId = useRef(0);

  const selected = users.find((user) => user.id === selectedId) ?? null;
  const selectedAuthUserId = selected?.authUserId ?? null;
  const changedRoles = useMemo(() => {
    if (!selected?.authUserId) return [];
    return roleOptions
      .map(({ code }) => code)
      .filter((code) => selected.assignedRoles.includes(code) !== pendingRoles.includes(code));
  }, [pendingRoles, selected]);
  const profileChanged = Boolean(selected?.authUserId && selected.name !== nameDraft);

  const load = async (nextOffset: number, nextQuery = query, nextRole = role) => {
    const request = ++requestId.current;
    setLoaded(false);
    setError("");
    try {
      const result = await api.adminUserDirectory(nextQuery, nextRole, pageSize, nextOffset);
      if (request !== requestId.current) return;
      setUsers(result.users);
      setTotal(result.total);
      setOffset(result.offset);
      setSelectedId((current) => (result.users.some((user) => user.id === current) ? current : ""));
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
  }, [query, role]);

  useEffect(() => {
    void api
      .siteAccessOptions()
      .then(setAccess)
      .catch((reason: unknown) => setError(errorText(reason)));
  }, []);

  useEffect(() => {
    onDirtyChange(changedRoles.length > 0 || profileChanged);
    return () => onDirtyChange(false);
  }, [changedRoles.length, onDirtyChange, profileChanged]);

  useEffect(() => {
    if (!selected) {
      setPendingRoles([]);
      setNameDraft("");
      setLinkSearch("");
      setLinkCandidates([]);
      setLinkUserId("");
      return;
    }
    setNameDraft(selected.name);
    setPendingRoles(
      selected.assignedRoles.filter((item): item is ConfigurableSiteRole =>
        roleOptions.some((option) => option.code === item)
      )
    );
  }, [selectedId, selected]);

  useEffect(() => {
    if (selected?.source !== "student" || linkSearch.trim().length < 2) {
      setLinkCandidates([]);
      setLinkUserId("");
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void api
        .adminUserDirectory(linkSearch.trim(), "all", 25, 0)
        .then((result) => {
          if (!active) return;
          const accounts = result.users.filter(
            (user) => user.source === "account" && user.emailVerified === true && user.authUserId !== null
          );
          setLinkCandidates(accounts);
          setLinkUserId(accounts[0]?.authUserId ?? "");
        })
        .catch((reason: unknown) => {
          if (active) setError(errorText(reason));
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [linkSearch, selected]);

  const saveChanges = async () => {
    if (!selected?.authUserId || (!profileChanged && changedRoles.length === 0)) return;
    setBusy(true);
    setError("");
    setNotice("");
    let profileUpdated = false;
    let rolesUpdated = 0;
    try {
      if (profileChanged) {
        await api.updateAdminUserName(selected.authUserId, nameDraft);
        profileUpdated = true;
      }
      for (const changedRole of changedRoles) {
        await api.updateSiteUserRole(selected.authUserId, changedRole, pendingRoles.includes(changedRole));
        rolesUpdated += 1;
      }
      setNotice("Perfil y roles actualizados.");
      await load(offset);
    } catch (reason) {
      setError(
        profileUpdated || rolesUpdated
          ? `Se guardaron algunos cambios antes del error. ${errorText(reason)}`
          : errorText(reason)
      );
      await load(offset);
    } finally {
      setBusy(false);
    }
  };

  const toggleRole = (nextRole: ConfigurableSiteRole, checked: boolean) => {
    setPendingRoles((current) =>
      checked ? [...new Set([...current, nextRole])] : current.filter((item) => item !== nextRole)
    );
  };

  const linkStudent = async () => {
    if (selected?.source !== "student" || !selected.academicId || !linkUserId) return;
    const user = linkCandidates.find((candidate) => candidate.authUserId === linkUserId);
    if (!user || !window.confirm(`¿Vincular ${selected.name} con la cuenta institucional ${user.email}?`)) return;
    setLinkBusy(true);
    setError("");
    setNotice("");
    try {
      await api.linkStudent(selected.academicId, linkUserId);
      setNotice("Identidad estudiantil vinculada.");
      await load(offset);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setLinkBusy(false);
    }
  };

  const unlinkStudent = async () => {
    if (selected?.academicEntity !== "student" || !selected.academicId) return;
    if (!window.confirm(`¿Retirar el vínculo estudiantil de ${selected.name}?`)) return;
    setLinkBusy(true);
    setError("");
    setNotice("");
    try {
      await api.unlinkStudent(selected.academicId);
      setNotice("Vínculo estudiantil retirado.");
      await load(offset);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setLinkBusy(false);
    }
  };

  return (
    <div className="admin-content">
      <section className="admin-section" aria-labelledby="users-directory-title">
        <div className="admin-section-title">
          <div>
            <h3 id="users-directory-title">Usuarios</h3>
            <p className="admin-muted">Busca por nombre, apellido, correo o identificador académico.</p>
            <p className="admin-muted">Los registros académicos sin cuenta también aparecen aquí.</p>
          </div>
          <span className="admin-status">{loaded ? `${total.toLocaleString()} resultados` : "Cargando…"}</span>
        </div>
        <div className="user-directory-toolbar">
          <label className="field-label">
            Buscar usuario
            <input
              type="search"
              value={query}
              placeholder="Nombre, apellido, correo o identificación"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label className="field-label">
            Filtrar por rol
            <select value={role} onChange={(event) => setRole(event.target.value)}>
              <option value="all">Todos los roles</option>
              {Object.entries(roleLabels).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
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
                <th scope="col">Usuario / identidad académica</th>
                <th scope="col">Rol</th>
                <th scope="col">Acceso</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className={selectedId === user.id ? "user-directory-selected" : ""}>
                  <td data-label="Usuario">
                    <button className="admin-record-link" onClick={() => setSelectedId(user.id)}>
                      {user.name || "Sin nombre"}
                    </button>
                    <br />
                    <small>{user.email || user.academicId || "Sin correo institucional"}</small>
                  </td>
                  <td data-label="Rol">{user.roles.map((item) => roleLabels[item]).join(", ") || "Sin rol"}</td>
                  <td data-label="Acceso">{accessLabel(user)}</td>
                </tr>
              ))}
              {loaded && users.length === 0 && (
                <tr>
                  <td className="admin-table-empty" colSpan={3}>
                    No hay resultados para estos criterios.
                  </td>
                </tr>
              )}
              {!loaded && (
                <tr>
                  <td className="admin-table-empty" colSpan={3} role="status">
                    Cargando usuarios…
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
              ? `${(offset + 1).toLocaleString()}–${Math.min(offset + users.length, total).toLocaleString()} de ${total.toLocaleString()}`
              : "0 resultados"}
          </span>
          <button
            className="button subtle"
            disabled={!loaded || offset + users.length >= total || busy}
            onClick={() => void load(offset + pageSize)}
          >
            Siguiente
          </button>
        </div>
      </section>

      {selected && (
        <section className="admin-section user-profile" aria-labelledby="user-profile-title">
          <div className="admin-section-title">
            <div>
              <span className="eyebrow">
                {selected.source === "account" ? "PERFIL DE USUARIO" : "IDENTIDAD ACADÉMICA"}
              </span>
              <h3 id="user-profile-title">{selected.name || "Sin nombre"}</h3>
            </div>
            <span className="admin-status">{accessLabel(selected)}</span>
          </div>
          <dl className="user-profile-details">
            <div>
              <dt>Correo</dt>
              <dd>{selected.email || "No registrado"}</dd>
            </div>
            <div>
              <dt>Identificador académico</dt>
              <dd>{selected.academicId ?? "—"}</dd>
            </div>
            <div>
              <dt>Tipo de registro</dt>
              <dd>
                {selected.source === "account"
                  ? "Usuario con cuenta Better Auth"
                  : selected.source === "teacher"
                    ? "Docente"
                    : "Estudiante"}
              </dd>
            </div>
            <div>
              <dt>Identidad académica</dt>
              <dd>
                {selected.academicEntity
                  ? `${selected.academicEntity === "teacher" ? "Docente" : "Estudiante"} vinculada`
                  : selected.source === "teacher"
                    ? "Docente sin cuenta vinculada"
                    : selected.source === "student"
                      ? "Estudiante sin cuenta vinculada"
                      : "Sin vínculo académico"}
              </dd>
            </div>
          </dl>
          {selected.authUserId ? (
            <>
              <label className="field-label user-name-field">
                Nombre para mostrar
                <input value={nameDraft} disabled={busy} onChange={(event) => setNameDraft(event.target.value)} />
              </label>
              <p className="admin-muted">
                El correo se gestiona mediante la autenticación institucional y no se modifica desde este perfil.
              </p>
              <fieldset className="user-role-editor" disabled={busy || selected.emailVerified !== true}>
                <legend>Roles asignados</legend>
                <div className="user-role-options">
                  {roleOptions.map(({ code, label }) => {
                    const inherited = selected.roles.includes(code) && !selected.assignedRoles.includes(code);
                    return (
                      <label key={code} className="user-role-option">
                        <input
                          type="checkbox"
                          checked={pendingRoles.includes(code) || inherited}
                          disabled={inherited}
                          onChange={(event) => toggleRole(code, event.target.checked)}
                        />
                        <span>
                          {label}
                          {inherited && <small> · derivado de identidad académica</small>}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              {selected.emailVerified !== true && (
                <p className="admin-muted">
                  Los roles se pueden asignar cuando Better Auth haya verificado el correo institucional.
                </p>
              )}
              <div className="admin-actions">
                <button
                  className="button primary"
                  disabled={busy || (!profileChanged && changedRoles.length === 0) || !nameDraft.trim()}
                  onClick={() => void saveChanges()}
                >
                  {busy ? "Guardando…" : "Guardar cambios"}
                </button>
                <button
                  className="button subtle"
                  disabled={busy || (!profileChanged && changedRoles.length === 0)}
                  onClick={() => {
                    setNameDraft(selected.name);
                    setPendingRoles(
                      selected.assignedRoles.filter((item): item is ConfigurableSiteRole =>
                        roleOptions.some((option) => option.code === item)
                      )
                    );
                  }}
                >
                  Descartar
                </button>
              </div>
            </>
          ) : (
            <>
              {selected.source === "teacher" ? (
                <p className="admin-muted">
                  El vínculo docente se resuelve automáticamente cuando el correo institucional verificado coincide; no
                  requiere asignación manual.
                </p>
              ) : (
                <div className="student-link-editor">
                  <p className="admin-muted">
                    Busca una cuenta Better Auth verificada para vincular con este registro.
                  </p>
                  <label className="field-label">
                    Buscar cuenta institucional
                    <input
                      type="search"
                      value={linkSearch}
                      disabled={linkBusy}
                      onChange={(event) => setLinkSearch(event.target.value)}
                    />
                  </label>
                  <label className="field-label">
                    Cuenta institucional verificada
                    <select
                      value={linkUserId}
                      disabled={linkBusy || linkCandidates.length === 0}
                      onChange={(event) => setLinkUserId(event.target.value)}
                    >
                      <option value="">Selecciona una cuenta</option>
                      {linkCandidates.map((candidate) => (
                        <option key={candidate.authUserId} value={candidate.authUserId ?? ""}>
                          {candidate.name} — {candidate.email}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="button primary"
                    disabled={linkBusy || !linkUserId}
                    onClick={() => void linkStudent()}
                  >
                    {linkBusy ? "Vinculando…" : "Vincular estudiante"}
                  </button>
                </div>
              )}
            </>
          )}
          {selected.authUserId && selected.academicEntity === "student" && (
            <button className="button subtle" disabled={linkBusy} onClick={() => void unlinkStudent()}>
              Retirar vínculo estudiantil
            </button>
          )}
          {selectedAuthUserId && selected.roles.includes("guest") && access?.projects.length ? (
            <div className="user-project-access">
              <h4>Proyectos visibles para este invitado</h4>
              {access.projects.map((project) => {
                const checked = project.guestUserIds.includes(selectedAuthUserId);
                return (
                  <label key={project.id} className="user-role-option">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy}
                      onChange={async (event) => {
                        setBusy(true);
                        setError("");
                        try {
                          await api.updateGuestProjectAccess(selectedAuthUserId, project.id, event.target.checked);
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
                                            ? [...item.guestUserIds, selectedAuthUserId]
                                            : item.guestUserIds.filter((id) => id !== selectedAuthUserId)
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
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
