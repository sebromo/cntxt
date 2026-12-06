import { useEffect, useState } from "react";
import { api, type ServerDiagnostics, type ServerSettings } from "../../api";
import { Loading, messageOf } from "./ServerAdminComponents";
import { GeneralSettings, SessionSettings } from "./sections/server-settings";
import { AuthenticationSettings, HttpSettings } from "./sections/security-settings";
import { CleanupSettings, MaintenanceSettings } from "./sections/maintenance-settings";
import { EnvironmentStatus, FileTypes, PerformanceStatus, SystemPaths, UpdateStatus } from "./sections/diagnostics";

type ServerSection =
  | "general"
  | "paths"
  | "sessions"
  | "http"
  | "authentication"
  | "maintenance"
  | "cleanup"
  | "environment"
  | "performance"
  | "updates"
  | "file-types";

const sections: Array<{ id: ServerSection; label: string; group: string }> = [
  { id: "general", label: "General", group: "Servidor" },
  { id: "paths", label: "Rutas del sistema", group: "Servidor" },
  { id: "sessions", label: "Sesiones", group: "Seguridad" },
  { id: "http", label: "HTTP", group: "Seguridad" },
  { id: "authentication", label: "Autenticación", group: "Seguridad" },
  { id: "maintenance", label: "Modo de mantenimiento", group: "Mantenimiento" },
  { id: "cleanup", label: "Limpieza", group: "Mantenimiento" },
  { id: "environment", label: "Entorno", group: "Diagnóstico" },
  { id: "performance", label: "Rendimiento", group: "Diagnóstico" },
  { id: "updates", label: "Actualizaciones", group: "Diagnóstico" },
  { id: "file-types", label: "Tipos de archivo", group: "Diagnóstico" }
];

export function ServerAdminPanel({ onClose }: { onClose?: () => void }) {
  const [section, setSection] = useState<ServerSection>("general");
  const [settings, setSettings] = useState<ServerSettings | null>(null);
  const [diagnostics, setDiagnostics] = useState<ServerDiagnostics | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void api
      .serverSettings()
      .then(setSettings)
      .catch((reason: unknown) => setError(messageOf(reason)));
    void api
      .serverDiagnostics()
      .then(setDiagnostics)
      .catch((reason: unknown) => setError(messageOf(reason)));
  }, []);

  const changeSection = (next: ServerSection) => {
    setSection(next);
    setError("");
    setNotice("");
  };

  const updateSettings = (value: ServerSettings) => {
    setSettings(value);
    setNotice("La configuración se guardó correctamente.");
    setError("");
  };

  return (
    <section className="server-admin" aria-labelledby="server-admin-title">
      <header className="server-admin-heading">
        <div>
          <span className="eyebrow">CNTXT / ADMINISTRACIÓN DEL SERVIDOR</span>
          <h1 id="server-admin-title">Servidor</h1>
          <p>Configura los servicios generales, la seguridad y las operaciones técnicas de CNTXT.</p>
        </div>
        {onClose && (
          <button className="button subtle" onClick={onClose}>
            Volver a proyectos
          </button>
        )}
      </header>
      <div className="server-admin-layout">
        <nav className="server-settings-nav" aria-label="Configuración del servidor">
          {["Servidor", "Seguridad", "Mantenimiento", "Diagnóstico"].map((group) => (
            <div className="server-settings-group" key={group}>
              <span>{group}</span>
              {sections
                .filter((item) => item.group === group)
                .map((item) => (
                  <button
                    key={item.id}
                    className={section === item.id ? "active" : ""}
                    aria-current={section === item.id ? "page" : undefined}
                    onClick={() => changeSection(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
            </div>
          ))}
        </nav>
        <main className="server-settings-content">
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
          {section === "general" &&
            (settings ? (
              <GeneralSettings settings={settings} onSaved={updateSettings} onError={setError} />
            ) : (
              <Loading />
            ))}
          {section === "paths" && <SystemPaths diagnostics={diagnostics} />}
          {section === "sessions" &&
            (settings ? (
              <SessionSettings settings={settings} onSaved={updateSettings} onError={setError} />
            ) : (
              <Loading />
            ))}
          {section === "http" && <HttpSettings onError={setError} />}
          {section === "authentication" && <AuthenticationSettings onError={setError} onNotice={setNotice} />}
          {section === "maintenance" &&
            (settings ? (
              <MaintenanceSettings settings={settings} onSaved={updateSettings} onError={setError} />
            ) : (
              <Loading />
            ))}
          {section === "cleanup" && <CleanupSettings onError={setError} onNotice={setNotice} />}
          {section === "environment" && <EnvironmentStatus diagnostics={diagnostics} />}
          {section === "performance" && <PerformanceStatus diagnostics={diagnostics} />}
          {section === "updates" && <UpdateStatus diagnostics={diagnostics} />}
          {section === "file-types" && <FileTypes />}
        </main>
      </div>
    </section>
  );
}
