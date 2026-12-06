import { useEffect, useState, type ReactNode } from "react";
import { api, type AdminAuthSettings, type ServerDiagnostics, type ServerSettings } from "./api";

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

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

const formatUptime = (seconds: number): string => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [days ? `${days} d` : "", hours ? `${hours} h` : "", `${minutes} min`].filter(Boolean).join(" ");
};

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

function Page({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="server-settings-page">
      <div className="server-settings-page-heading">
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      {children}
    </section>
  );
}

function Loading() {
  return (
    <div className="server-settings-card" aria-busy="true">
      Cargando configuración…
    </div>
  );
}

function GeneralSettings({
  settings,
  onSaved,
  onError
}: {
  settings: ServerSettings;
  onSaved: (settings: ServerSettings) => void;
  onError: (message: string) => void;
}) {
  const [form, setForm] = useState(settings.general);
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm(settings.general), [settings]);
  const save = async () => {
    setBusy(true);
    onError("");
    try {
      onSaved(await api.updateServerGeneral(form));
    } catch (reason) {
      onError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Page title="General" description="Información de contacto que CNTXT puede mostrar a quienes usan el sitio.">
      <div className="server-settings-card">
        <label className="field-label">
          Contacto de soporte
          <input
            value={form.supportContact}
            maxLength={160}
            onChange={(event) => setForm({ ...form, supportContact: event.target.value })}
          />
        </label>
        <label className="field-label">
          Correo de soporte
          <input
            type="email"
            value={form.supportEmail}
            maxLength={254}
            onChange={(event) => setForm({ ...form, supportEmail: event.target.value })}
          />
        </label>
        <label className="field-label">
          Información de contacto institucional
          <textarea
            rows={4}
            value={form.institutionalContact}
            maxLength={500}
            onChange={(event) => setForm({ ...form, institutionalContact: event.target.value })}
          />
        </label>
        <Actions busy={busy} onSave={() => void save()} onCancel={() => setForm(settings.general)} />
      </div>
    </Page>
  );
}

function SessionSettings({
  settings,
  onSaved,
  onError
}: {
  settings: ServerSettings;
  onSaved: (settings: ServerSettings) => void;
  onError: (message: string) => void;
}) {
  const [form, setForm] = useState(settings.sessions);
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm(settings.sessions), [settings]);
  const save = async () => {
    setBusy(true);
    onError("");
    try {
      onSaved(await api.updateServerSessions(form));
    } catch (reason) {
      onError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Page
      title="Sesiones"
      description="La duración se aplica a nuevas sesiones; al reducirla, las sesiones existentes se limitan inmediatamente."
    >
      <div className="server-settings-card">
        <label className="field-label">
          Duración máxima (minutos)
          <input
            type="number"
            min={5}
            max={43200}
            value={form.lifetimeMinutes}
            onChange={(event) => setForm({ ...form, lifetimeMinutes: Number(event.target.value) })}
          />
        </label>
        <label className="field-label">
          Actualizar sesión después de (minutos)
          <input
            type="number"
            min={1}
            max={43200}
            value={form.refreshMinutes}
            onChange={(event) => setForm({ ...form, refreshMinutes: Number(event.target.value) })}
          />
        </label>
        <p className="admin-muted">
          Las cookies continúan siendo HttpOnly y SameSite=Lax; el atributo Secure se mantiene activo cuando la URL
          pública usa HTTPS.
        </p>
        <Actions busy={busy} onSave={() => void save()} onCancel={() => setForm(settings.sessions)} />
      </div>
    </Page>
  );
}

function HttpSettings({ onError }: { onError: (message: string) => void }) {
  const [settings, setSettings] = useState<AdminAuthSettings | null>(null);
  const [authBaseURL, setAuthBaseURL] = useState("");
  const [allowedOrigins, setAllowedOrigins] = useState("");
  const [busy, setBusy] = useState(false);
  const apply = (value: AdminAuthSettings) => {
    setSettings(value);
    setAuthBaseURL(value.authBaseURL);
    setAllowedOrigins(value.allowedOrigins.join("\n"));
  };
  useEffect(() => {
    void api
      .adminAuthSettings()
      .then(apply)
      .catch((reason: unknown) => onError(messageOf(reason)));
  }, []);
  const callbackUrl = (() => {
    try {
      return new URL("/api/auth/callback/google", authBaseURL).toString();
    } catch {
      return "Ingresa una URL válida para calcular la URI.";
    }
  })();
  const save = async () => {
    if (!settings) return;
    if (
      authBaseURL !== settings.authBaseURL &&
      !window.confirm(
        "Cambiar la URL pública afecta nuevos inicios de sesión y la URI registrada en Google. ¿Continuar?"
      )
    )
      return;
    setBusy(true);
    onError("");
    try {
      const saved = await api.updateAdminAuthSettings({
        authBaseURL,
        allowedOrigins: allowedOrigins
          .split(/[\n,]/)
          .map((value) => value.trim())
          .filter(Boolean),
        allowedDomains: settings.allowedDomains,
        passwordEnabled: settings.passwordEnabled,
        googleClientId: settings.googleClientId
      });
      apply(saved);
    } catch (reason) {
      onError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Page
      title="HTTP"
      description="Define la URL pública de CNTXT y los orígenes web de confianza. Configura TLS y el proxy inverso en la infraestructura."
    >
      {!settings ? (
        <Loading />
      ) : (
        <div className="server-settings-card">
          <label className="field-label">
            URL pública de autenticación
            <input type="url" required value={authBaseURL} onChange={(event) => setAuthBaseURL(event.target.value)} />
          </label>
          <label className="field-label">
            Orígenes web permitidos
            <textarea
              rows={4}
              required
              value={allowedOrigins}
              onChange={(event) => setAllowedOrigins(event.target.value)}
            />
            <small>Un origen por línea. Debe incluir el origen exacto del navegador; no se aceptan rutas.</small>
          </label>
          <div className="server-readonly">
            <span>URI de callback OAuth de Google</span>
            <strong>{callbackUrl}</strong>
          </div>
          <p className="admin-muted">
            El proxy inverso debe enviar correctamente los encabezados Host y X-Forwarded-Proto. La confianza del proxy
            se administra fuera de la aplicación.
          </p>
          <div className="server-settings-actions">
            <button className="button primary" disabled={busy} onClick={() => void save()}>
              {busy ? "Guardando…" : "Guardar cambios"}
            </button>
            <button className="button subtle" disabled={busy} onClick={() => apply(settings)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </Page>
  );
}

function AuthenticationSettings({
  onError,
  onNotice
}: {
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}) {
  const [settings, setSettings] = useState<AdminAuthSettings | null>(null);
  const [allowedDomains, setAllowedDomains] = useState("");
  const [passwordEnabled, setPasswordEnabled] = useState(true);
  const [googleClientId, setGoogleClientId] = useState("");
  const [googleClientSecret, setGoogleClientSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const apply = (value: AdminAuthSettings) => {
    setSettings(value);
    setAllowedDomains(value.allowedDomains.join("\n"));
    setPasswordEnabled(value.passwordEnabled);
    setGoogleClientId(value.googleClientId);
  };
  useEffect(() => {
    void api
      .adminAuthSettings()
      .then(apply)
      .catch((reason: unknown) => onError(messageOf(reason)));
  }, []);
  const save = async (clearGoogleClient = false) => {
    if (!settings) return;
    setBusy(true);
    onError("");
    onNotice("");
    try {
      const saved = await api.updateAdminAuthSettings({
        authBaseURL: settings.authBaseURL,
        allowedOrigins: settings.allowedOrigins,
        allowedDomains: allowedDomains
          .split(/[\n,]/)
          .map((value) => value.trim())
          .filter(Boolean),
        passwordEnabled,
        googleClientId,
        ...(googleClientSecret ? { googleClientSecret } : {}),
        ...(clearGoogleClient ? { clearGoogleClient: true } : {})
      });
      apply(saved);
      setGoogleClientSecret("");
      onNotice("Configuración de autenticación actualizada.");
    } catch (reason) {
      onError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Page
      title="Autenticación"
      description="Configura los métodos de acceso institucional. El registro público permanece desactivado."
    >
      {!settings ? (
        <Loading />
      ) : (
        <div className="server-settings-card">
          <div className="server-settings-status">
            <span>Google OAuth</span>
            <strong className={settings.googleConfigured ? "ready" : ""}>
              {settings.googleConfigured ? "Credenciales configuradas" : "Servicio opcional sin configurar"}
            </strong>
          </div>
          <fieldset className="checks">
            <legend>Métodos de acceso</legend>
            <label>
              <input
                type="checkbox"
                checked={passwordEnabled}
                onChange={(event) => setPasswordEnabled(event.target.checked)}
              />{" "}
              Correo y contraseña
            </label>
            {settings.googleConfigured && (
              <p className="admin-muted">
                Google está habilitado porque hay credenciales válidas guardadas. Usa «Quitar y desactivar Google» para
                apagar este método.
              </p>
            )}
          </fieldset>
          <label className="field-label">
            Dominios de correo permitidos
            <textarea
              rows={3}
              required
              value={allowedDomains}
              onChange={(event) => setAllowedDomains(event.target.value)}
            />
            <small>
              Escribe dominios exactos, uno por línea. Los subdominios no se autorizan automáticamente. Google no puede
              habilitarse sin una política de dominios.
            </small>
          </label>
          <label className="field-label">
            Google Client ID
            <input
              value={googleClientId}
              autoComplete="off"
              onChange={(event) => setGoogleClientId(event.target.value)}
            />
          </label>
          <label className="field-label">
            Google Client Secret
            <input
              type="password"
              autoComplete="new-password"
              value={googleClientSecret}
              onChange={(event) => setGoogleClientSecret(event.target.value)}
              placeholder={
                settings.googleConfigured ? "Vacío para conservar el secreto" : "Ingresa el secreto del cliente"
              }
            />
            <small>Se cifra en PostgreSQL y nunca se devuelve al navegador.</small>
          </label>
          <div className="server-readonly">
            <span>URI de callback OAuth</span>
            <strong>{settings.redirectUri}</strong>
          </div>
          <div className="server-settings-actions">
            <button className="button primary" disabled={busy} onClick={() => void save()}>
              {busy ? "Guardando…" : "Guardar cambios"}
            </button>
            <button className="button subtle" disabled={busy} onClick={() => settings && apply(settings)}>
              Cancelar
            </button>
            {settings.googleConfigured && (
              <button
                className="button danger"
                disabled={busy || !passwordEnabled}
                onClick={() =>
                  window.confirm("Se eliminarán las credenciales guardadas de Google. ¿Continuar?") && void save(true)
                }
              >
                Quitar y desactivar Google
              </button>
            )}
          </div>
        </div>
      )}
    </Page>
  );
}

function MaintenanceSettings({
  settings,
  onSaved,
  onError
}: {
  settings: ServerSettings;
  onSaved: (settings: ServerSettings) => void;
  onError: (message: string) => void;
}) {
  const [form, setForm] = useState(settings.maintenance);
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm(settings.maintenance), [settings]);
  const save = async () => {
    if (
      form.enabled &&
      !settings.maintenance.enabled &&
      !window.confirm(
        "Se bloqueará el uso de CNTXT para usuarios comunes. Tu acceso de administrador al servidor se conservará. ¿Activar mantenimiento?"
      )
    )
      return;
    setBusy(true);
    onError("");
    try {
      onSaved(await api.updateServerMaintenance(form));
    } catch (reason) {
      onError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Page
      title="Modo de mantenimiento"
      description="Impide el uso de la aplicación a usuarios comunes y conserva el acceso de administradores."
    >
      <div className="server-settings-card">
        <label className="role-permission-option">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(event) => setForm({ ...form, enabled: event.target.checked })}
          />
          Activar modo de mantenimiento
        </label>
        <label className="field-label">
          Mensaje mostrado a los usuarios
          <textarea
            rows={4}
            maxLength={500}
            value={form.message}
            onChange={(event) => setForm({ ...form, message: event.target.value })}
          />
        </label>
        <Actions busy={busy} onSave={() => void save()} onCancel={() => setForm(settings.maintenance)} />
      </div>
    </Page>
  );
}

function CleanupSettings({
  onError,
  onNotice
}: {
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (
      !window.confirm(
        "Se eliminarán sesiones vencidas y directorios temporales de cargas con más de 24 horas. No se modifican registros académicos, usuarios ni auditorías. ¿Continuar?"
      )
    )
      return;
    setBusy(true);
    onError("");
    onNotice("");
    try {
      const result = await api.cleanupServer();
      onNotice(
        `Limpieza completada: ${result.expiredSessions} sesiones vencidas y ${result.temporaryUploads} directorios temporales eliminados.`
      );
    } catch (reason) {
      onError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Page
      title="Limpieza"
      description="Operaciones puntuales y seguras para eliminar únicamente recursos temporales vencidos."
    >
      <div className="server-settings-card">
        <h3>Sesiones vencidas</h3>
        <p>Elimina filas de sesión cuya fecha de expiración ya pasó.</p>
        <h3>Cargas temporales huérfanas</h3>
        <p>Elimina directorios temporales cntxt-academic-upload-* con más de 24 horas.</p>
        <p className="admin-muted">
          Nunca se eliminan cuentas, datos académicos, importaciones aplicadas ni el historial de auditoría. Cada
          operación queda auditada.
        </p>
        <button className="button danger" disabled={busy} onClick={() => void run()}>
          {busy ? "Limpiando…" : "Ejecutar limpieza"}
        </button>
      </div>
    </Page>
  );
}

function SystemPaths({ diagnostics }: { diagnostics: ServerDiagnostics | null }) {
  return (
    <Page
      title="Rutas del sistema"
      description="Información técnica de solo lectura. Las rutas no pueden editarse desde el sitio."
    >
      {!diagnostics ? (
        <Loading />
      ) : (
        <div className="server-settings-card">
          <ReadOnly label="Aplicación" value={diagnostics.paths.application} />
          <ReadOnly label="Archivos temporales" value={diagnostics.paths.temporary} />
          <ReadOnly label="Identidad visual persistente" value={diagnostics.paths.branding} />
        </div>
      )}
    </Page>
  );
}

function EnvironmentStatus({ diagnostics }: { diagnostics: ServerDiagnostics | null }) {
  return (
    <Page
      title="Entorno"
      description="Resumen de versión y disponibilidad. No se muestran variables de entorno ni credenciales."
    >
      {!diagnostics ? (
        <Loading />
      ) : (
        <div className="server-settings-card server-diagnostics-grid">
          <ReadOnly label="Versión de CNTXT" value={diagnostics.applicationVersion} />
          <ReadOnly label="Node.js" value={diagnostics.nodeVersion} />
          <ReadOnly label="Entorno" value={diagnostics.environment} />
          <ReadOnly label="Tiempo activo" value={formatUptime(diagnostics.uptimeSeconds)} />
          <ReadOnly
            label="Conexión PostgreSQL"
            value={diagnostics.database.available ? "Disponible" : "No disponible"}
          />
          <ReadOnly
            label="Migraciones aplicadas"
            value={`${diagnostics.database.migrationCount} (última ${diagnostics.database.migrationVersion ?? "sin datos"})`}
          />
          <ReadOnly
            label="Almacenamiento temporal"
            value={diagnostics.storage.temporary ? "Disponible" : "No disponible"}
          />
          <ReadOnly
            label="Almacenamiento de identidad visual"
            value={diagnostics.storage.branding ? "Disponible" : "No disponible"}
          />
        </div>
      )}
    </Page>
  );
}

function PerformanceStatus({ diagnostics }: { diagnostics: ServerDiagnostics | null }) {
  return (
    <Page
      title="Rendimiento"
      description="Diagnósticos ligeros del proceso y del pool de conexiones; no se recopilan métricas de usuarios."
    >
      {!diagnostics ? (
        <Loading />
      ) : (
        <div className="server-settings-card server-diagnostics-grid">
          <ReadOnly
            label="Estado básico de salud"
            value={
              diagnostics.database.available
                ? "API y base de datos disponibles"
                : "Revisar disponibilidad de PostgreSQL"
            }
          />
          <ReadOnly
            label="Conexiones en uso"
            value={String(diagnostics.database.pool.total - diagnostics.database.pool.idle)}
          />
          <ReadOnly label="Conexiones inactivas" value={String(diagnostics.database.pool.idle)} />
          <ReadOnly label="Solicitudes esperando conexión" value={String(diagnostics.database.pool.waiting)} />
          <ReadOnly label="Confianza del proxy inverso" value={diagnostics.trustProxy} />
        </div>
      )}
    </Page>
  );
}

function UpdateStatus({ diagnostics }: { diagnostics: ServerDiagnostics | null }) {
  return (
    <Page title="Actualizaciones" description="CNTXT no descarga ni instala actualizaciones automáticamente.">
      <div className="server-settings-card">
        <ReadOnly label="Versión instalada" value={diagnostics?.applicationVersion ?? "Cargando…"} />
        <p>
          Actualiza mediante el procedimiento de despliegue Docker documentado por el operador. Las notificaciones
          remotas de nuevas versiones no están configuradas.
        </p>
      </div>
    </Page>
  );
}

function FileTypes() {
  return (
    <Page
      title="Tipos de archivo"
      description="Tipos y límites efectivos definidos por CNTXT. Estos límites no se pueden editar desde esta página."
    >
      <div className="server-settings-card">
        <ReadOnly label="Importación académica" value="CSV · máximo 25 MiB" />
        <ReadOnly label="Identidad visual del sitio" value="PNG, JPEG o WebP · máximo 2 MiB" />
        <p className="admin-muted">
          Los límites son parte de la validación del servidor y no se cambian dinámicamente.
        </p>
      </div>
    </Page>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="server-readonly">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function Actions({ busy, onSave, onCancel }: { busy: boolean; onSave: () => void; onCancel: () => void }) {
  return (
    <div className="server-settings-actions">
      <button className="button primary" disabled={busy} onClick={onSave}>
        {busy ? "Guardando…" : "Guardar cambios"}
      </button>
      <button className="button subtle" disabled={busy} onClick={onCancel}>
        Cancelar
      </button>
    </div>
  );
}
