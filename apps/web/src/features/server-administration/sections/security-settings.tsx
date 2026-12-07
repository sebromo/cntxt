import { useEffect, useState } from "react";
import { api, type AdminAuthSettings } from "../../../api";
import { Loading, messageOf, Page } from "../ServerAdminComponents";
export function HttpSettings({
  onError,
  onDirtyChange
}: {
  onError: (message: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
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
  const hasUnsavedChanges = Boolean(
    settings && (authBaseURL !== settings.authBaseURL || allowedOrigins !== settings.allowedOrigins.join("\n"))
  );
  useEffect(() => {
    onDirtyChange(hasUnsavedChanges);
    return () => onDirtyChange(false);
  }, [hasUnsavedChanges, onDirtyChange]);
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
            <input
              type="url"
              required
              value={authBaseURL}
              disabled={busy}
              onChange={(event) => setAuthBaseURL(event.target.value)}
            />
          </label>
          <label className="field-label">
            Orígenes web permitidos
            <textarea
              rows={4}
              required
              value={allowedOrigins}
              disabled={busy}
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

export function AuthenticationSettings({
  onError,
  onNotice,
  onDirtyChange
}: {
  onError: (message: string) => void;
  onNotice: (message: string) => void;
  onDirtyChange: (dirty: boolean) => void;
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
  const hasUnsavedChanges = Boolean(
    settings &&
    (allowedDomains !== settings.allowedDomains.join("\n") ||
      passwordEnabled !== settings.passwordEnabled ||
      googleClientId !== settings.googleClientId ||
      googleClientSecret.length > 0)
  );
  useEffect(() => {
    onDirtyChange(hasUnsavedChanges);
    return () => onDirtyChange(false);
  }, [hasUnsavedChanges, onDirtyChange]);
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
  const cancel = () => {
    if (!settings) return;
    apply(settings);
    setGoogleClientSecret("");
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
                disabled={busy}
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
              disabled={busy}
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
              disabled={busy}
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
              disabled={busy}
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
            <button className="button subtle" disabled={busy} onClick={cancel}>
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
