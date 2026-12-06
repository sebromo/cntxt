import { useEffect, useState } from "react";
import type { SitePermission } from "../../api";
import { AcademicAdminFeature } from "../academic-admin";
import { BrandingWorkspace } from "../branding";
import { AuditWorkspace } from "./AuditWorkspace";
import { IdentityLinksWorkspace } from "./IdentityLinksWorkspace";
import { RolePermissionsWorkspace } from "./SiteAccessWorkspace";

type AdminTab = "academic" | "identities" | "audit" | "roles" | "branding";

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
      {tab === "identities" && <IdentityLinksWorkspace setError={setError} setNotice={setNotice} />}
      {tab === "audit" && <AuditWorkspace setError={setError} />}
      {tab === "roles" && <RolePermissionsWorkspace />}
      {tab === "branding" && <BrandingWorkspace />}
    </section>
  );
}
