import { useEffect, useState, type ChangeEvent } from "react";
import { api, type SiteAccessOptions, type SitePermission, type SiteRoleSettings } from "./api";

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

const roleOptions: Array<{ code: "administrator" | "administrative" | "guest"; label: string }> = [
  { code: "administrator", label: "Administrador" },
  { code: "administrative", label: "Administrativo" },
  { code: "guest", label: "Invitado" }
];

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

export function RolePermissionsWorkspace() {
  const [roles, setRoles] = useState<SiteRoleSettings[]>([]);
  const [access, setAccess] = useState<SiteAccessOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [roleUserId, setRoleUserId] = useState("");
  const [roleCode, setRoleCode] = useState<"administrator" | "administrative" | "guest">("administrative");
  const [guestUserId, setGuestUserId] = useState("");
  const [studentUserId, setStudentUserId] = useState("");
  const [studentId, setStudentId] = useState("");

  const refresh = async () => {
    const [roleSettings, accessOptions] = await Promise.all([api.siteRoleSettings(), api.siteAccessOptions()]);
    setRoles(roleSettings.roles);
    setAccess(accessOptions);
  };

  useEffect(() => {
    void refresh().catch((reason: unknown) => setError(errorText(reason)));
  }, []);

  const saveRolePermissions = async (role: SiteRoleSettings) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.updateSiteRolePermissions(role.code, role.permissions);
      setNotice(`Permisos actualizados para ${role.label.toLocaleLowerCase()}.`);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const saveUserRole = async (userId: string, role: "administrator" | "administrative" | "guest", assign: boolean) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.updateSiteUserRole(userId, role, assign);
      await refresh();
      setNotice(assign ? "Rol asignado." : "Rol retirado.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const linkStudent = async () => {
    if (!studentUserId || !studentId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.linkStudent(studentId, studentUserId);
      setStudentUserId("");
      setStudentId("");
      await refresh();
      setNotice("Cuenta vinculada manualmente con el registro estudiantil.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const unlinkStudent = async (id: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.unlinkStudent(id);
      await refresh();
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
      await refresh();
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
      <section className="admin-section" aria-labelledby="role-permissions-heading">
        <div className="admin-section-title">
          <h3 id="role-permissions-heading">Permisos por rol</h3>
          <span className="admin-status ready">Configuración del sitio</span>
        </div>
        <p>Los permisos se validan en el servidor. El rol de administrador conserva el control total del sitio.</p>
        <div className="role-permission-grid">
          {roles.map((role) => (
            <article className="role-permission-card" key={role.code}>
              <h4>{role.label}</h4>
              {role.available.map((permission) => (
                <label className="role-permission-option" key={permission}>
                  <input
                    type="checkbox"
                    checked={role.permissions.includes(permission)}
                    disabled={busy}
                    onChange={() => togglePermission(role, permission)}
                  />
                  <span>{permissionLabels[permission]}</span>
                </label>
              ))}
              <button className="button primary" disabled={busy} onClick={() => void saveRolePermissions(role)}>
                Guardar permisos
              </button>
            </article>
          ))}
        </div>
      </section>

      <section className="admin-section" aria-labelledby="account-roles-heading">
        <div className="admin-section-title">
          <h3 id="account-roles-heading">Roles de cuentas verificadas</h3>
          <span className="admin-status">{access?.users.length ?? 0} cuentas</span>
        </div>
        <p>Docentes se habilitan con su vínculo docente; estudiantes requieren un vínculo académico explícito.</p>
        <div className="record-form-grid">
          <label className="field-label">
            Cuenta verificada
            <select value={roleUserId} onChange={(event) => setRoleUserId(event.target.value)}>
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
            <select value={roleCode} onChange={(event) => setRoleCode(event.target.value as typeof roleCode)}>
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
              onClick={() => void saveUserRole(roleUserId, roleCode, true)}
            >
              Asignar rol
            </button>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Cuenta</th>
                <th>Roles</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {access?.users.map((user) => (
                <tr key={user.id}>
                  <td>
                    {user.name}
                    <br />
                    <small>{user.email}</small>
                  </td>
                  <td>{user.roles.join(", ") || "Sin rol"}</td>
                  <td>
                    <div className="button-row compact">
                      {roleOptions
                        .filter((option) => user.roles.includes(option.code))
                        .map((option) => (
                          <button
                            className="button subtle"
                            disabled={busy}
                            key={option.code}
                            onClick={() => void saveUserRole(user.id, option.code, false)}
                          >
                            Retirar {option.label.toLocaleLowerCase()}
                          </button>
                        ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-section" aria-labelledby="student-link-heading">
        <div className="admin-section-title">
          <h3 id="student-link-heading">Vinculación manual de estudiantes</h3>
        </div>
        <p>Verifica la identidad académica antes de vincular; no se realizan asociaciones automáticas por correo.</p>
        <div className="record-form-grid">
          <label className="field-label">
            Cuenta institucional verificada
            <select value={studentUserId} onChange={(event) => setStudentUserId(event.target.value)}>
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
            <select value={studentId} onChange={(event) => setStudentId(event.target.value)}>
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
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Estudiante</th>
                <th>Cuenta vinculada</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {access?.students
                .filter((student) => student.authUserId)
                .map((student) => (
                  <tr key={student.id}>
                    <td>
                      {student.lastName}, {student.firstName} — {student.id}
                      {student.institutionalEmail && (
                        <>
                          <br />
                          <small>{student.institutionalEmail}</small>
                        </>
                      )}
                    </td>
                    <td>{access.users.find((user) => user.id === student.authUserId)?.email ?? student.authUserId}</td>
                    <td>
                      <button className="button subtle" disabled={busy} onClick={() => void unlinkStudent(student.id)}>
                        Retirar vínculo
                      </button>
                    </td>
                  </tr>
                ))}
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
          <select value={guestUserId} onChange={(event) => setGuestUserId(event.target.value)}>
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
    </div>
  );
}

export function BrandingWorkspace() {
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void api
      .siteBranding()
      .then(({ logoUrl: current }) => setLogoUrl(current))
      .catch((reason: unknown) => {
        setError(errorText(reason));
      });
  }, []);

  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => {
    setFile(event.target.files?.[0] ?? null);
    setError("");
    setNotice("");
  };

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await api.updateLogo(file);
      setLogoUrl(`${saved.logoUrl}?v=${Date.now()}`);
      setFile(null);
      setNotice("El logo del sitio se actualizó.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.removeLogo();
      setLogoUrl(null);
      setNotice("Se restauró el logotipo de CNTXT.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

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
      <section className="admin-section" aria-labelledby="branding-heading">
        <div className="admin-section-title">
          <h3 id="branding-heading">Identidad visual del sitio</h3>
        </div>
        <p>
          El archivo se almacena en el volumen persistente del servicio. Se aceptan PNG, JPEG o WebP de hasta 2 MiB.
        </p>
        <div className="branding-preview">
          {logoUrl ? <img src={logoUrl} alt="Logo actual del sitio" /> : <strong>CNTXT</strong>}
        </div>
        <label className="field-label">
          Seleccionar nuevo logo
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseFile} />
        </label>
        {file && (
          <p className="muted">
            {file.name} ({Math.ceil(file.size / 1024)} KiB)
          </p>
        )}
        <div className="button-row">
          <button className="button primary" disabled={busy || !file} onClick={() => void upload()}>
            {busy ? "Guardando..." : "Guardar logo"}
          </button>
          {logoUrl && (
            <button className="button subtle" disabled={busy} onClick={() => void remove()}>
              Restaurar CNTXT
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
