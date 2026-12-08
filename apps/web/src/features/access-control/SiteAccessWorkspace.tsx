import { useEffect, useState } from "react";
import type { TeacherLinksResponse } from "@cntxt/shared";
import {
  api,
  type ConfigurableSiteRole,
  type SiteAccessOptions,
  type SitePermission,
  type SiteRoleSettings
} from "../../api";

type TeacherRecord = TeacherLinksResponse["teachers"][number];
type TeacherField = "auth_user_id" | "first_name" | "institutional_email" | "id" | "last_name";

const valueOfTeacher = (teacher: TeacherRecord, key: TeacherField): string => String(teacher[key] ?? "");

const permissionLabels: Record<SitePermission, string> = {
  "academic.import": "Importar archivos académicos",
  "academic.manage": "Consultar y corregir registros académicos",
  "project.register": "Registrar proyectos",
  "project.evaluate": "Evaluar proyectos asignados",
  "results.view_assigned": "Consultar resultados de grupos asignados",
  "results.view_own": "Consultar resultados propios",
  "results.view_all": "Consultar resultados de todos los grupos",
  "team.submit": "Editar la entrega del equipo",
  "team.choose": "Seleccionar o cambiar de equipo",
  "guest.summary": "Consultar resúmenes públicos asignados"
};

const roleOptions: Array<{ code: ConfigurableSiteRole; label: string }> = [
  { code: "teacher", label: "Docente" },
  { code: "student", label: "Estudiante" },
  { code: "administrative", label: "Gestor" },
  { code: "guest", label: "Invitado" }
];

const roleLabels: Record<string, string> = {
  administrator: "Administrador",
  administrative: "Gestor",
  teacher: "Docente",
  student: "Estudiante",
  guest: "Invitado"
};

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

export function RolePermissionsWorkspace({
  onDirtyChange,
  view = "all"
}: {
  onDirtyChange: (dirty: boolean) => void;
  view?: "all" | "roles" | "identity";
}) {
  const [roles, setRoles] = useState<SiteRoleSettings[]>([]);
  const [savedRoles, setSavedRoles] = useState<SiteRoleSettings[]>([]);
  const [access, setAccess] = useState<SiteAccessOptions | null>(null);
  const [teacherLinks, setTeacherLinks] = useState<TeacherLinksResponse | null>(null);
  const [accessLoaded, setAccessLoaded] = useState(false);
  const [teacherLinksLoaded, setTeacherLinksLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [roleUserId, setRoleUserId] = useState("");
  const [roleCode, setRoleCode] = useState<ConfigurableSiteRole>("administrative");
  const [guestUserId, setGuestUserId] = useState("");
  const [studentUserId, setStudentUserId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [accountSearch, setAccountSearch] = useState("");
  const [teacherSearch, setTeacherSearch] = useState("");

  const refresh = async () => {
    const [roleSettings, accessOptions] = await Promise.all([
      api.siteRoleSettings(),
      view === "roles" ? Promise.resolve(null) : api.siteAccessOptions()
    ]);
    setRoles(roleSettings.roles);
    setSavedRoles(roleSettings.roles);
    if (accessOptions) setAccess(accessOptions);
    setAccessLoaded(true);
  };

  useEffect(() => {
    void refresh().catch((reason: unknown) => {
      setAccessLoaded(true);
      setError(errorText(reason));
    });
  }, [view]);

  const refreshTeacherLinks = async () => {
    const result = await api.teacherLinks();
    setTeacherLinks(result);
    setTeacherLinksLoaded(true);
  };

  useEffect(() => {
    if (view === "roles") {
      setTeacherLinksLoaded(true);
      return;
    }
    void refreshTeacherLinks().catch((reason: unknown) => {
      setTeacherLinksLoaded(true);
      setError(errorText(reason));
    });
  }, [view]);

  const changedRoles = roles.filter((role) => {
    const saved = savedRoles.find((item) => item.code === role.code);
    return (
      !saved ||
      role.permissions.length !== saved.permissions.length ||
      role.permissions.some((permission) => !saved.permissions.includes(permission))
    );
  });
  const hasUnsavedChanges = Boolean(roleUserId || studentUserId || studentId) || changedRoles.length > 0;

  useEffect(() => {
    onDirtyChange(hasUnsavedChanges);
    return () => onDirtyChange(false);
  }, [hasUnsavedChanges, onDirtyChange]);

  const refreshAccess = async () => setAccess(await api.siteAccessOptions());

  const saveRolePermissions = async () => {
    if (changedRoles.length === 0) return;
    setBusy(true);
    setError("");
    setNotice("");
    let savedCount = 0;
    let currentRole: SiteRoleSettings | undefined;
    try {
      for (const role of changedRoles) {
        currentRole = role;
        await api.updateSiteRolePermissions(role.code, role.permissions);
        setSavedRoles((current) => current.map((item) => (item.code === role.code ? role : item)));
        savedCount += 1;
      }
      setNotice(`Permisos guardados para ${savedCount} ${savedCount === 1 ? "rol" : "roles"}.`);
    } catch (reason) {
      const failedRole = currentRole ? ` de ${currentRole.label.toLocaleLowerCase()}` : "";
      setError(`No se pudieron guardar los permisos${failedRole}: ${errorText(reason)}`);
      if (savedCount > 0) {
        setNotice(
          `Se guardaron los permisos de ${savedCount} ${savedCount === 1 ? "rol" : "roles"}; los cambios restantes siguen pendientes.`
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const saveUserRole = async (userId: string, role: ConfigurableSiteRole, assign: boolean) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.updateSiteUserRole(userId, role, assign);
      await refreshAccess();
      if (assign) setRoleUserId("");
      setNotice(assign ? "Rol asignado." : "Rol retirado.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const linkStudent = async () => {
    if (!studentUserId || !studentId) return;
    const user = access?.users.find((item) => item.id === studentUserId);
    const student = access?.students.find((item) => item.id === studentId);
    if (
      user &&
      student &&
      !window.confirm(
        `¿Vincular la cuenta ${user.name} (${user.email}) con el registro estudiantil ${student.lastName}, ${student.firstName} (${student.id})?`
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.linkStudent(studentId, studentUserId);
      setStudentUserId("");
      setStudentId("");
      await refreshAccess();
      setNotice("Cuenta vinculada manualmente con el registro estudiantil.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const unlinkStudent = async (id: string, name: string) => {
    if (!window.confirm(`¿Retirar el vínculo de acceso de ${name} (${id})?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.unlinkStudent(id);
      await refreshAccess();
      setNotice("Vínculo estudiantil retirado.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const toggleGuestProject = async (userId: string, projectId: string, assigned: boolean) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.updateGuestProjectAccess(userId, projectId, assigned);
      await refreshAccess();
      setNotice("Asignación de proyecto actualizada.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const togglePermission = (role: SiteRoleSettings, permission: SitePermission) => {
    setRoles((current) =>
      current.map((item) =>
        item.code !== role.code
          ? item
          : {
              ...item,
              permissions: item.permissions.includes(permission)
                ? item.permissions.filter((value) => value !== permission)
                : [...item.permissions, permission]
            }
      )
    );
  };

  const unlinkedUsers =
    access?.users.filter((user) => !user.roles.includes("student") && !user.roles.includes("administrator")) ?? [];
  const unlinkedStudents = access?.students.filter((student) => student.authUserId === null) ?? [];
  const guests = access?.users.filter((user) => user.roles.includes("guest")) ?? [];
  const linkedStudents = access?.students.filter((student) => student.authUserId) ?? [];
  const normalizedAccountSearch = accountSearch.trim().toLocaleLowerCase();
  const filteredAccounts =
    access?.users.filter((user) => {
      const rolesText = user.roles.map((role) => roleLabels[role] ?? role).join(" ");
      return `${user.name} ${user.email} ${rolesText}`.toLocaleLowerCase().includes(normalizedAccountSearch);
    }) ?? [];
  const normalizedTeacherSearch = teacherSearch.trim().toLocaleLowerCase();
  const filteredTeachers =
    teacherLinks?.teachers.filter((teacher) => {
      const userId = valueOfTeacher(teacher, "auth_user_id");
      const linkedAccount = access?.users.find((user) => user.id === userId);
      const status = userId ? "vinculada" : "pendiente";
      return `${valueOfTeacher(teacher, "first_name")} ${valueOfTeacher(teacher, "last_name")} ${valueOfTeacher(teacher, "id")} ${valueOfTeacher(teacher, "institutional_email")} ${linkedAccount?.email ?? ""} ${status}`
        .toLocaleLowerCase()
        .includes(normalizedTeacherSearch);
    }) ?? [];
  const linkedTeacherCount =
    teacherLinks?.teachers.filter((teacher) => Boolean(valueOfTeacher(teacher, "auth_user_id"))).length ?? 0;

  return (
    <div className="admin-content">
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
      {view !== "identity" && (
        <section className="admin-section" aria-labelledby="role-permissions-heading">
          <div className="admin-section-title">
            <h3 id="role-permissions-heading">Permisos por rol</h3>
            <span className="admin-status ready">Configuración del sitio</span>
          </div>
          <p>
            Configura los permisos por rol y guarda todos los cambios juntos. El administrador conserva el control
            total.
          </p>
          <div className="role-permission-list">
            {roles.map((role) => (
              <article className="role-permission-row" key={role.code}>
                <div className="role-permission-summary">
                  <h4>{role.label}</h4>
                  <small>
                    {role.permissions.length} de {role.available.length} activos
                  </small>
                </div>
                <div className="role-permission-options">
                  {role.available.map((permission) => (
                    <label className="role-permission-compact-option" key={permission}>
                      <input
                        type="checkbox"
                        checked={role.permissions.includes(permission)}
                        disabled={busy}
                        onChange={() => togglePermission(role, permission)}
                      />
                      <span>{permissionLabels[permission]}</span>
                    </label>
                  ))}
                </div>
              </article>
            ))}
            {roles.length === 0 && (
              <p className="admin-muted" role={accessLoaded ? "alert" : "status"}>
                {accessLoaded ? "No fue posible cargar los permisos por rol." : "Cargando permisos…"}
              </p>
            )}
          </div>
          <div className="role-permission-toolbar">
            <span className={changedRoles.length > 0 ? "admin-status role-permission-pending" : "admin-status"}>
              {changedRoles.length > 0
                ? `${changedRoles.length} ${changedRoles.length === 1 ? "rol pendiente" : "roles pendientes"}`
                : "Sin cambios pendientes"}
            </span>
            <button
              className="button primary"
              disabled={busy || changedRoles.length === 0}
              onClick={() => void saveRolePermissions()}
            >
              {busy ? "Guardando…" : "Guardar cambios"}
            </button>
          </div>
        </section>
      )}

      {view === "all" && (
        <section className="admin-section" aria-labelledby="account-roles-heading">
          <div className="admin-section-title">
            <h3 id="account-roles-heading">Roles de usuarios</h3>
            <span className="admin-status">
              {access ? `${access.users.length} cuentas` : accessLoaded ? "No disponible" : "Cargando…"}
            </span>
          </div>
          <p>
            Docentes y estudiantes se reconocen automáticamente cuando su correo institucional verificado coincide de
            forma única con una identidad académica importada. Aquí puedes consultar y asignar cualquier rol excepto
            administrador.
          </p>
          <div className="record-form-grid">
            <label className="field-label">
              Usuario
              <select value={roleUserId} disabled={busy} onChange={(event) => setRoleUserId(event.target.value)}>
                <option value="">Selecciona una cuenta</option>
                {access?.users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name} — {user.email}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-label">
              Rol asignable
              <select
                value={roleCode}
                disabled={busy}
                onChange={(event) => {
                  const selectedRole = roleOptions.find((option) => option.code === event.target.value);
                  if (selectedRole) setRoleCode(selectedRole.code);
                }}
              >
                {roleOptions.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="button-row">
              <button
                className="button primary"
                disabled={busy || !roleUserId}
                onClick={() => {
                  const user = access?.users.find((item) => item.id === roleUserId);
                  const role = roleOptions.find((item) => item.code === roleCode);
                  if (
                    user &&
                    role &&
                    window.confirm(`¿Asignar el rol ${role.label.toLocaleLowerCase()} a ${user.name} (${user.email})?`)
                  ) {
                    void saveUserRole(roleUserId, roleCode, true);
                  }
                }}
              >
                Asignar rol
              </button>
            </div>
          </div>
          <label className="field-label">
            Buscar cuenta por nombre, correo o rol
            <input
              type="search"
              value={accountSearch}
              onChange={(event) => setAccountSearch(event.target.value)}
              placeholder="Nombre, correo o rol"
            />
          </label>
          <p className="admin-muted" aria-live="polite">
            {access ? `${filteredAccounts.length} de ${access.users.length} cuentas` : ""}
          </p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Cuenta</th>
                  <th scope="col">Roles</th>
                  <th scope="col">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredAccounts.map((user) => (
                  <tr key={user.id}>
                    <td data-label="Cuenta">
                      {user.name}
                      <br />
                      <small>{user.email}</small>
                    </td>
                    <td data-label="Roles">
                      {user.roles.map((role) => roleLabels[role] ?? role).join(", ") || "Sin rol"}
                    </td>
                    <td data-label="Acciones">
                      <div className="button-row compact">
                        {roleOptions
                          .filter((option) => user.roles.includes(option.code))
                          .map((option) => (
                            <button
                              className="button subtle"
                              disabled={busy}
                              key={option.code}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `¿Retirar el rol ${option.label.toLocaleLowerCase()} de ${user.name} (${user.email})?`
                                  )
                                ) {
                                  void saveUserRole(user.id, option.code, false);
                                }
                              }}
                            >
                              Retirar {option.label.toLocaleLowerCase()}
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                ))}
                {access && access.users.length === 0 && (
                  <tr>
                    <td className="admin-table-empty" colSpan={3}>
                      No hay usuarios.
                    </td>
                  </tr>
                )}
                {access && access.users.length > 0 && filteredAccounts.length === 0 && (
                  <tr>
                    <td className="admin-table-empty" colSpan={3}>
                      Ninguna cuenta coincide con la búsqueda.
                    </td>
                  </tr>
                )}
                {!accessLoaded && (
                  <tr>
                    <td className="admin-table-empty" colSpan={3} role="status">
                      Cargando usuarios…
                    </td>
                  </tr>
                )}
                {accessLoaded && !access && (
                  <tr>
                    <td className="admin-table-empty" colSpan={3} role="alert">
                      No se pudieron cargar los usuarios.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {view !== "roles" && (
        <>
          <section className="admin-section" aria-labelledby="teacher-identities-heading">
            <div className="admin-section-title">
              <h3 id="teacher-identities-heading">Identidad académica docente</h3>
              <span className="admin-status">
                {teacherLinks
                  ? `${linkedTeacherCount} vinculadas · ${teacherLinks.teachers.length - linkedTeacherCount} pendientes`
                  : teacherLinksLoaded
                    ? "No disponible"
                    : "Cargando…"}
              </span>
            </div>
            <p>
              Las identidades docentes se vinculan automáticamente solo cuando el correo institucional coincide de forma
              única con el de una cuenta Better Auth verificada. No se requiere vinculación manual.
            </p>
            <div className="admin-section-title">
              <label className="field-label">
                Buscar por docente, identificador o correo
                <input
                  type="search"
                  value={teacherSearch}
                  onChange={(event) => setTeacherSearch(event.target.value)}
                  placeholder="Nombre, identificador o correo"
                />
              </label>
              <button
                className="button subtle"
                disabled={!teacherLinksLoaded}
                onClick={() =>
                  void refreshTeacherLinks().catch((reason: unknown) => {
                    setTeacherLinksLoaded(true);
                    setError(errorText(reason));
                  })
                }
              >
                Actualizar
              </button>
            </div>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Docente</th>
                    <th scope="col">Correo institucional</th>
                    <th scope="col">Cuenta asociada</th>
                    <th scope="col">Vínculo</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTeachers.map((teacher) => {
                    const teacherId = valueOfTeacher(teacher, "id");
                    const authUserId = valueOfTeacher(teacher, "auth_user_id");
                    const linkedAccount = access?.users.find((user) => user.id === authUserId);
                    return (
                      <tr key={teacherId}>
                        <td data-label="Docente">
                          {valueOfTeacher(teacher, "first_name")} {valueOfTeacher(teacher, "last_name")}
                          <br />
                          <small>{teacherId}</small>
                        </td>
                        <td data-label="Correo institucional">
                          {valueOfTeacher(teacher, "institutional_email") || "—"}
                        </td>
                        <td data-label="Cuenta asociada">{authUserId ? (linkedAccount?.email ?? authUserId) : "—"}</td>
                        <td data-label="Vínculo">{authUserId ? "Vinculada" : "Pendiente de coincidencia"}</td>
                      </tr>
                    );
                  })}
                  {teacherLinks && teacherLinks.teachers.length === 0 && (
                    <tr>
                      <td className="admin-table-empty" colSpan={4}>
                        No hay identidades docentes.
                      </td>
                    </tr>
                  )}
                  {teacherLinks && teacherLinks.teachers.length > 0 && filteredTeachers.length === 0 && (
                    <tr>
                      <td className="admin-table-empty" colSpan={4}>
                        Ninguna identidad coincide con la búsqueda.
                      </td>
                    </tr>
                  )}
                  {!teacherLinksLoaded && (
                    <tr>
                      <td className="admin-table-empty" colSpan={4} role="status">
                        Cargando identidades docentes…
                      </td>
                    </tr>
                  )}
                  {teacherLinksLoaded && !teacherLinks && (
                    <tr>
                      <td className="admin-table-empty" colSpan={4} role="alert">
                        No se pudieron cargar las identidades docentes.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="admin-section" aria-labelledby="student-link-heading">
            <div className="admin-section-title">
              <h3 id="student-link-heading">Acceso estudiantil</h3>
            </div>
            <p>Los vínculos se crean automáticamente al ingresar la cuenta o aplicar una importación académica.</p>
            <details className="admin-subsection">
              <summary>Resolver una excepción de vinculación</summary>
              <div className="record-form-grid">
                <label className="field-label">
                  Cuenta institucional verificada
                  <select
                    value={studentUserId}
                    disabled={busy}
                    onChange={(event) => setStudentUserId(event.target.value)}
                  >
                    <option value="">Selecciona una cuenta</option>
                    {unlinkedUsers.map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.name} — {user.email}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field-label">
                  Registro académico
                  <select value={studentId} disabled={busy} onChange={(event) => setStudentId(event.target.value)}>
                    <option value="">Selecciona un estudiante</option>
                    {unlinkedStudents.map((student) => (
                      <option key={student.id} value={student.id}>
                        {student.lastName}, {student.firstName} — {student.id}
                        {student.institutionalEmail ? ` · ${student.institutionalEmail}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="button-row">
                  <button
                    className="button primary"
                    disabled={busy || !studentUserId || !studentId}
                    onClick={() => void linkStudent()}
                  >
                    Vincular cuenta
                  </button>
                </div>
              </div>
            </details>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Estudiante</th>
                    <th scope="col">Cuenta vinculada</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {linkedStudents.map((student) => (
                    <tr key={student.id}>
                      <td data-label="Estudiante">
                        {student.lastName}, {student.firstName} — {student.id}
                        {student.institutionalEmail && (
                          <>
                            <br />
                            <small>{student.institutionalEmail}</small>
                          </>
                        )}
                      </td>
                      <td data-label="Cuenta vinculada">
                        {access?.users.find((user) => user.id === student.authUserId)?.email ?? student.authUserId}
                      </td>
                      <td data-label="Acciones">
                        <button
                          className="button subtle"
                          disabled={busy}
                          onClick={() => void unlinkStudent(student.id, `${student.lastName}, ${student.firstName}`)}
                        >
                          Retirar vínculo
                        </button>
                      </td>
                    </tr>
                  ))}
                  {access && linkedStudents.length === 0 && (
                    <tr>
                      <td className="admin-table-empty" colSpan={3}>
                        No hay estudiantes vinculados.
                      </td>
                    </tr>
                  )}
                  {!accessLoaded && (
                    <tr>
                      <td className="admin-table-empty" colSpan={3} role="status">
                        Cargando vínculos estudiantiles…
                      </td>
                    </tr>
                  )}
                  {accessLoaded && !access && (
                    <tr>
                      <td className="admin-table-empty" colSpan={3} role="alert">
                        No se pudieron cargar los vínculos estudiantiles.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="admin-section" aria-labelledby="guest-project-heading">
            <div className="admin-section-title">
              <h3 id="guest-project-heading">Proyectos visibles para invitados</h3>
            </div>
            <label className="field-label">
              Cuenta con rol de invitado
              <select value={guestUserId} disabled={busy} onChange={(event) => setGuestUserId(event.target.value)}>
                <option value="">Selecciona una cuenta</option>
                {guests.map((guest) => (
                  <option key={guest.id} value={guest.id}>
                    {guest.name} — {guest.email}
                  </option>
                ))}
              </select>
            </label>
            {guestUserId &&
              access?.projects.map((project) => {
                const assigned = project.guestUserIds.includes(guestUserId);
                return (
                  <label className="role-permission-option" key={project.id}>
                    <input
                      type="checkbox"
                      checked={assigned}
                      disabled={busy}
                      onChange={(event) => void toggleGuestProject(guestUserId, project.id, event.target.checked)}
                    />
                    <span>
                      {project.title} — {project.course}, grupo {project.group}
                    </span>
                  </label>
                );
              })}
          </section>
        </>
      )}
    </div>
  );
}
