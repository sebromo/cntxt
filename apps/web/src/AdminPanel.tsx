import { useEffect, useState } from "react";
import { api, type SitePermission } from "./api";
import { AcademicAdminFeature } from "./features/academic-admin/AcademicAdminFeature";
import { BrandingWorkspace, RolePermissionsWorkspace } from "./SiteSettingsPanel";

type AdminTab = "academic" | "identities" | "audit" | "roles" | "branding";

type Row = Record<string, unknown>;

const valueOf = (row: Row, key: string): string => String(row[key] ?? "");
const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

export function AdminPanel({
  onClose,
  isSiteAdmin = true,
  permissions = []
}: {
  onClose?: () => void;
  isSiteAdmin?: boolean;
  permissions?: SitePermission[];
}) {
  const [tab, setTab] = useState<AdminTab>(() =>
    isSiteAdmin || permissions.includes("academic.import") || permissions.includes("academic.manage")
      ? "academic"
      : "identities"
  );
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const tabs: AdminTab[] = [
    ...(isSiteAdmin || permissions.includes("academic.import") || permissions.includes("academic.manage")
      ? (["academic"] as const)
      : []),
    ...(isSiteAdmin ? (["identities", "audit", "roles", "branding"] as const) : [])
  ];
  useEffect(() => {
    if (!tabs.includes(tab)) setTab(tabs[0] ?? "academic");
  }, [tab, tabs]);

  return (
    <section className="admin-panel" aria-labelledby="admin-title">
      <div className="admin-heading">
        <div>
          <span className="eyebrow">CNTXT / ADMINISTRACIÓN</span>
          <h2 id="admin-title">Administración del sitio</h2>
        </div>
        {onClose && (
          <button className="button subtle" onClick={onClose}>
            Volver a proyectos
          </button>
        )}
      </div>
      <nav className="admin-tabs" aria-label="Administración del sitio">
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
            {item === "academic"
              ? "Datos académicos"
              : item === "identities"
                ? "Vínculos docentes"
                : item === "audit"
                  ? "Auditoría"
                  : item === "roles"
                    ? "Roles y accesos"
                    : "Marca del sitio"}
          </button>
        ))}
      </nav>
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
      {tab === "academic" && <AcademicAdminFeature isSiteAdmin={isSiteAdmin} permissions={permissions} />}
      {tab === "identities" && <IdentityWorkspace setError={setError} setNotice={setNotice} />}
      {tab === "audit" && <AuditWorkspace setError={setError} />}
      {tab === "roles" && <RolePermissionsWorkspace />}
      {tab === "branding" && <BrandingWorkspace />}
    </section>
  );
}

function IdentityWorkspace({
  setError,
  setNotice
}: {
  setError: (value: string) => void;
  setNotice: (value: string) => void;
}) {
  const [teachers, setTeachers] = useState<Row[]>([]);
  const [identities, setIdentities] = useState<Row[]>([]);
  const [teacherId, setTeacherId] = useState("");
  const [authUserId, setAuthUserId] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const result = await api.teacherLinks();
    setTeachers(result.teachers);
    setIdentities(result.identities);
  };
  useEffect(() => {
    void load().catch((reason: unknown) => setError(errorMessage(reason)));
  }, []);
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
  return (
    <div className="admin-two-column admin-content">
      <section className="admin-section">
        <div className="admin-section-title">
          <h3>Vínculos existentes</h3>
          <button
            className="button subtle"
            onClick={() => void load().catch((reason: unknown) => setError(errorMessage(reason)))}
          >
            Actualizar
          </button>
        </div>
        <div className="admin-list">
          {teachers
            .filter((teacher) => teacher.auth_user_id)
            .map((teacher) => (
              <div className="admin-list-row" key={valueOf(teacher, "id")}>
                <strong>
                  {valueOf(teacher, "first_name")} {valueOf(teacher, "last_name")}
                </strong>
                <span>
                  {valueOf(teacher, "id")} · {valueOf(teacher, "institutional_email")}
                </span>
                <small>Cuenta: {valueOf(teacher, "auth_user_id")}</small>
                <button
                  className="button danger"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await api.unlinkTeacher(valueOf(teacher, "id"));
                      await load();
                      setNotice("Vínculo docente retirado.");
                    })
                  }
                >
                  Desvincular
                </button>
              </div>
            ))}
        </div>
      </section>
      <section className="admin-section">
        <h3>Vincular identidad verificada</h3>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await api.linkTeacher(teacherId, authUserId);
              await load();
              setTeacherId("");
              setAuthUserId("");
              setNotice("Identidad vinculada al docente.");
            });
          }}
        >
          <label className="field-label">
            Docente
            <select required value={teacherId} onChange={(event) => setTeacherId(event.target.value)}>
              <option value="">Seleccionar docente sin vínculo</option>
              {teachers
                .filter((teacher) => !teacher.auth_user_id)
                .map((teacher) => (
                  <option key={valueOf(teacher, "id")} value={valueOf(teacher, "id")}>
                    {valueOf(teacher, "first_name")} {valueOf(teacher, "last_name")} · {valueOf(teacher, "id")}
                  </option>
                ))}
            </select>
          </label>
          <label className="field-label">
            Cuenta Better Auth verificada
            <select required value={authUserId} onChange={(event) => setAuthUserId(event.target.value)}>
              <option value="">Seleccionar cuenta sin vínculo</option>
              {identities.map((identity) => (
                <option key={valueOf(identity, "id")} value={valueOf(identity, "id")}>
                  {valueOf(identity, "email")} · {valueOf(identity, "name")}
                </option>
              ))}
            </select>
          </label>
          <button className="button primary" type="submit" disabled={busy || !teacherId || !authUserId}>
            Confirmar vínculo
          </button>
        </form>
      </section>
    </div>
  );
}

function AuditWorkspace({ setError }: { setError: (value: string) => void }) {
  const [result, setResult] = useState<{ total: number; rows: Row[] }>({ total: 0, rows: [] });
  const [offset, setOffset] = useState(0);
  const load = async (nextOffset = 0) => {
    setResult(await api.adminAudit(nextOffset));
    setOffset(nextOffset);
  };
  useEffect(() => {
    void load().catch((reason: unknown) => setError(errorMessage(reason)));
  }, []);
  return (
    <section className="admin-section admin-content">
      <div className="admin-section-title">
        <h3>Historial de cambios</h3>
        <button
          className="button subtle"
          onClick={() => void load().catch((reason: unknown) => setError(errorMessage(reason)))}
        >
          Actualizar
        </button>
      </div>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Actor</th>
              <th>Acción</th>
              <th>Entidad</th>
              <th>Clave</th>
              <th>Detalle</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <tr key={valueOf(row, "id")}>
                <td>{new Date(valueOf(row, "createdAt")).toLocaleString()}</td>
                <td>{valueOf(row, "actor")}</td>
                <td>{valueOf(row, "action")}</td>
                <td>{valueOf(row, "entity")}</td>
                <td>{JSON.stringify(row.key)}</td>
                <td>
                  {valueOf(row, "field") || ""}{" "}
                  {valueOf(row, "old") && `· ${valueOf(row, "old")} → ${valueOf(row, "new")}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="admin-pagination">
        <button
          className="button subtle"
          disabled={!offset}
          onClick={() => void load(Math.max(0, offset - 50)).catch((reason: unknown) => setError(errorMessage(reason)))}
        >
          Anterior
        </button>
        <span>{result.total} registros</span>
        <button
          className="button subtle"
          disabled={offset + 50 >= result.total}
          onClick={() => void load(offset + 50).catch((reason: unknown) => setError(errorMessage(reason)))}
        >
          Siguiente
        </button>
      </div>
    </section>
  );
}
