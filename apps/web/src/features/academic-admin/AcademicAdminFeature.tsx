import { useCallback, useEffect, useState } from "react";
import type { SitePermission } from "../../api";
import { AcademicImportFeature } from "../academic-imports";
import { AcademicRecordsWorkspace } from "./AcademicRecordsFeature";
import { getAcademicAdminTabs, getInitialAcademicAdminTab, type AcademicAdminTab } from "./academic-admin-model";

export function AcademicAdminFeature({
  onClose,
  isSiteAdmin = false,
  permissions = [],
  onDirtyChange
}: {
  onClose?: () => void;
  isSiteAdmin?: boolean;
  permissions?: SitePermission[];
  onDirtyChange: (dirty: boolean) => void;
}) {
  const tabs = getAcademicAdminTabs(isSiteAdmin, permissions);
  const [tab, setTab] = useState<AcademicAdminTab>(() => getInitialAcademicAdminTab(isSiteAdmin, permissions));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const reportDirty = useCallback(
    (dirty: boolean) => {
      setHasUnsavedChanges(dirty);
      onDirtyChange(dirty);
    },
    [onDirtyChange]
  );

  useEffect(() => {
    if (!tabs.includes(tab)) setTab(tabs[0] ?? "imports");
  }, [tab, tabs]);

  return (
    <section className="admin-panel" aria-labelledby="academic-admin-title">
      <div className="admin-heading">
        <div>
          <span className="eyebrow">CNTXT / ADMINISTRACIÓN</span>
          <h2 id="academic-admin-title">Datos académicos</h2>
        </div>
        {onClose && (
          <button className="button subtle" onClick={onClose}>
            Volver a proyectos
          </button>
        )}
      </div>
      {tabs.length > 1 && (
        <nav className="admin-tabs" aria-label="Administración académica">
          {tabs.map((item) => (
            <button
              key={item}
              className={tab === item ? "active" : ""}
              onClick={() => {
                if (item === tab) return;
                if (
                  hasUnsavedChanges &&
                  !window.confirm("Hay cambios académicos sin guardar. ¿Cambiar de sección y descartarlos?")
                ) {
                  return;
                }
                reportDirty(false);
                setTab(item);
                setError("");
                setNotice("");
              }}
            >
              {item === "imports" ? "Importaciones" : "Registros"}
            </button>
          ))}
        </nav>
      )}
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
      {tab === "imports" && tabs.includes("imports") && (
        <AcademicImportFeature setError={setError} setNotice={setNotice} onDirtyChange={reportDirty} />
      )}
      {tab === "records" && tabs.includes("records") && (
        <AcademicRecordsWorkspace setError={setError} setNotice={setNotice} onDirtyChange={reportDirty} />
      )}
      {tabs.length === 0 && <p className="admin-muted">No tienes permisos para administrar datos académicos.</p>}
    </section>
  );
}
