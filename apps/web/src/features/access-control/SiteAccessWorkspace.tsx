import { useEffect, useState } from "react";
import { api, type SitePermission, type SiteRoleSettings } from "../../api";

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

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

export function RolePermissionsWorkspace({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const [roles, setRoles] = useState<SiteRoleSettings[]>([]);
  const [savedRoles, setSavedRoles] = useState<SiteRoleSettings[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void api
      .siteRoleSettings()
      .then(({ roles: current }) => {
        setRoles(current);
        setSavedRoles(current);
      })
      .catch((reason: unknown) => setError(errorText(reason)))
      .finally(() => setLoaded(true));
  }, []);

  const changedRoles = roles.filter((role) => {
    const saved = savedRoles.find((item) => item.code === role.code);
    return (
      !saved ||
      role.permissions.length !== saved.permissions.length ||
      role.permissions.some((permission) => !saved.permissions.includes(permission))
    );
  });

  useEffect(() => {
    onDirtyChange(changedRoles.length > 0);
    return () => onDirtyChange(false);
  }, [changedRoles.length, onDirtyChange]);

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

  const saveChanges = async () => {
    if (!changedRoles.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    let savedCount = 0;
    try {
      for (const role of changedRoles) {
        await api.updateSiteRolePermissions(role.code, role.permissions);
        setSavedRoles((current) => current.map((item) => (item.code === role.code ? role : item)));
        savedCount += 1;
      }
      setNotice(`Permisos guardados para ${savedCount} ${savedCount === 1 ? "rol" : "roles"}.`);
    } catch (reason) {
      setError(errorText(reason));
      if (savedCount) {
        setNotice(
          `Se guardaron los permisos de ${savedCount} ${savedCount === 1 ? "rol" : "roles"}; los cambios restantes siguen pendientes.`
        );
      }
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
      <section className="admin-section" aria-labelledby="role-permissions-heading">
        <div className="admin-section-title">
          <div>
            <h3 id="role-permissions-heading">Permisos por rol</h3>
            <p className="admin-muted">
              Configura qué puede hacer cada función. Docente y Estudiante se derivan de las participaciones académicas.
            </p>
          </div>
          <span className="admin-status">Configuración del sitio</span>
        </div>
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
            <p className="admin-muted" role={loaded ? "alert" : "status"}>
              {loaded ? "No fue posible cargar los permisos por rol." : "Cargando permisos…"}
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
            onClick={() => void saveChanges()}
          >
            {busy ? "Guardando…" : "Guardar cambios"}
          </button>
        </div>
      </section>
    </div>
  );
}
