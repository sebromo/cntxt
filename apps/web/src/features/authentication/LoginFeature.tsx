import { useEffect, useState } from "react";
import { api, type AuthOptions } from "../../api";
import { authClient } from "../../auth";
import { BrandImage } from "../branding";

export function LoginFeature({ error }: { error: string }) {
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [googleDomain, setGoogleDomain] = useState("");
  const [authOptions, setAuthOptions] = useState<AuthOptions | null>(null);
  const [authOptionsError, setAuthOptionsError] = useState("");
  const [authOptionsRetry, setAuthOptionsRetry] = useState(0);
  const [siteLogoUrl, setSiteLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void api
      .authOptions()
      .then((options) => {
        if (active) {
          setAuthOptions(options);
          setAuthOptionsError("");
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setAuthOptionsError(
            reason instanceof Error ? reason.message : "No fue posible cargar los métodos de acceso."
          );
        }
      });
    void api
      .siteBranding()
      .then(({ logoUrl }) => {
        if (active) setSiteLogoUrl(logoUrl);
      })
      .catch((reason: unknown) => {
        if (active)
          setLocalError(reason instanceof Error ? reason.message : "No fue posible cargar el logo del sitio.");
      });
    return () => {
      active = false;
    };
  }, [authOptionsRetry]);

  const passwordLoginEnabled = authOptions?.passwordEnabled ?? true;
  const googleDomains = authOptions?.googleEnabled ? authOptions.googleDomains : [];
  const googleLoginEnabled = googleDomains.length > 0;
  const selectedGoogleDomain = googleDomains.includes(googleDomain) ? googleDomain : (googleDomains[0] ?? "");

  return (
    <main className="login">
      <aside className="login-visual" aria-label="CNTXT, proyectos de aula">
        <div className="login-visual-brand">
          <BrandImage
            src={siteLogoUrl}
            alt="CNTXT"
            className="login-visual-logo"
            fallbackClassName="login-visual-logo-fallback"
          />
          <span>PROYECTOS DE AULA</span>
        </div>
        <div className="login-visual-copy">
          <span>APRENDIZAJE CON CONTEXTO</span>
          <h2>Conecta el currículo con cada proyecto.</h2>
          <p>Un espacio para integrar matrícula, currículo y experiencias de aula.</p>
        </div>
        <small>Institución Universitaria Pascual Bravo</small>
      </aside>
      <section className="login-panel" aria-labelledby="login-title">
        <div className="login-brand-mark" aria-label="CNTXT">
          <BrandImage src={siteLogoUrl} alt="" className="login-brand-image" fallbackClassName="login-brand-fallback" />
        </div>
        <span className="login-kicker">ACCESO A CNTXT</span>
        <h1 id="login-title">Le damos la bienvenida!</h1>
        <p className="login-intro">Ingresa para continuar con tus proyectos de aula.</p>
        <div className="login-access-note">
          <strong>Acceso restringido</strong>
          <span>Solo pueden ingresar cuentas con dominios autorizados para esta instalación.</span>
        </div>
        <div className="login-actions">
          {passwordLoginEnabled && (
            <>
              <h2 className="login-method-heading">Cuenta local</h2>
              <form
                className="login-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  setBusy(true);
                  setLocalError("");
                  void authClient.signIn
                    .email({ email, password, callbackURL: window.location.origin })
                    .then(({ error: signInError }) => {
                      if (signInError) setLocalError(signInError.message ?? "No fue posible iniciar sesión.");
                    })
                    .catch((reason: unknown) =>
                      setLocalError(reason instanceof Error ? reason.message : "No fue posible iniciar sesión.")
                    )
                    .finally(() => setBusy(false));
                }}
              >
                <label className="field-label">
                  Correo institucional
                  <input
                    type="email"
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="nombre@institucion.edu"
                  />
                </label>
                <label className="field-label">
                  Contraseña
                  <input
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </label>
                <button className="button primary" type="submit" disabled={busy}>
                  {busy ? "Ingresando..." : "Ingresar con correo y contraseña"}
                </button>
              </form>
            </>
          )}
          {passwordLoginEnabled && googleLoginEnabled && <div className="login-divider">o</div>}
          {googleLoginEnabled && (
            <>
              <label className="field-label login-domain-select">
                Dominio autorizado
                <select value={selectedGoogleDomain} onChange={(event) => setGoogleDomain(event.target.value)}>
                  {googleDomains.map((domain) => (
                    <option key={domain} value={domain}>
                      @{domain}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="button login-google"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  setLocalError("");
                  const isConsumerGoogleDomain = ["gmail.com", "googlemail.com"].includes(selectedGoogleDomain);
                  void authClient.signIn
                    .social({
                      provider: "google",
                      callbackURL: window.location.origin,
                      ...(!isConsumerGoogleDomain ? { additionalParams: { hd: selectedGoogleDomain } } : {})
                    })
                    .then(({ error: signInError }) => {
                      if (signInError) setLocalError(signInError.message ?? "No fue posible iniciar sesión.");
                    })
                    .catch((reason: unknown) =>
                      setLocalError(reason instanceof Error ? reason.message : "No fue posible iniciar sesión.")
                    )
                    .finally(() => setBusy(false));
                }}
              >
                {busy ? "Abriendo Google..." : `Continuar con Google · @${selectedGoogleDomain}`}
              </button>
              <small>La selección orienta el acceso; el servidor valida el dominio del correo verificado.</small>
            </>
          )}
          {!authOptions && !localError && !authOptionsError && <small role="status">Cargando métodos de acceso…</small>}
          {authOptionsError && (
            <div className="login-options-warning" role="status">
              <span>No se pudieron confirmar los métodos configurados. El servidor seguirá validando tu cuenta.</span>
              <button
                className="button subtle"
                type="button"
                onClick={() => {
                  setAuthOptionsError("");
                  setAuthOptionsRetry((attempt) => attempt + 1);
                }}
              >
                Reintentar
              </button>
            </div>
          )}
          {authOptions && !passwordLoginEnabled && !googleLoginEnabled && (
            <div className="login-options-warning" role="status">
              No hay métodos de acceso disponibles. Contacta al administrador del sistema.
            </div>
          )}
          {(error || localError) && (
            <div className="alert error" role="alert">
              {error || localError}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
