import { useEffect, useState, type ChangeEvent } from "react";
import { DEFAULT_SITE_BRANDING_THEME, parseSiteBrandingTheme, type SiteBrandingTheme } from "@cntxt/shared";
import { api } from "../../api";
import { DEFAULT_INSTITUTION_BANNER_URL, applySiteBrandingTheme } from "../../site-branding";
import { BrandImage } from "./BrandImage";

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

const themeFields: Array<{ key: keyof SiteBrandingTheme; label: string }> = [
  { key: "primary", label: "Color de marca y menús" },
  { key: "pageBackground", label: "Fondo de página" },
  { key: "surface", label: "Tarjetas y superficies" },
  { key: "text", label: "Texto principal" },
  { key: "muted", label: "Texto secundario" },
  { key: "border", label: "Bordes y separadores" }
];

export function BrandingWorkspace({
  onBannerUrlChange,
  onDirtyChange
}: {
  onBannerUrlChange: (bannerUrl: string | null) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [theme, setTheme] = useState<SiteBrandingTheme>(DEFAULT_SITE_BRANDING_THEME);
  const [savedTheme, setSavedTheme] = useState<SiteBrandingTheme>(DEFAULT_SITE_BRANDING_THEME);
  const [themeErrors, setThemeErrors] = useState<string[]>([]);
  const [bannerUnavailable, setBannerUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const hasUnsavedChanges =
    file !== null || bannerFile !== null || JSON.stringify(theme) !== JSON.stringify(savedTheme);

  useEffect(() => {
    onDirtyChange(hasUnsavedChanges);
  }, [hasUnsavedChanges, onDirtyChange]);

  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  useEffect(() => {
    const controller = new AbortController();
    void api
      .siteBranding(controller.signal)
      .then((branding) => {
        if (controller.signal.aborted) return;
        setLogoUrl(branding.logoUrl);
        setBannerUrl(branding.bannerUrl);
        setTheme(branding.theme);
        setSavedTheme(branding.theme);
        applySiteBrandingTheme(branding.theme);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(errorText(reason));
      });
    return () => controller.abort();
  }, []);

  const chooseLogo = (event: ChangeEvent<HTMLInputElement>) => {
    setFile(event.target.files?.[0] ?? null);
    setError("");
    setNotice("");
  };

  const chooseBanner = (event: ChangeEvent<HTMLInputElement>) => {
    setBannerFile(event.target.files?.[0] ?? null);
    setError("");
    setNotice("");
  };

  const changeTheme = (key: keyof SiteBrandingTheme, value: string) => {
    const next = { ...theme, [key]: value };
    setTheme(next);
    const validation = parseSiteBrandingTheme(next);
    setThemeErrors(validation.success ? [] : validation.errors);
    setError("");
    setNotice("");
  };

  const uploadLogo = async () => {
    if (!file) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await api.updateLogo(file);
      setLogoUrl(saved.logoUrl ? `${saved.logoUrl}?v=${Date.now()}` : null);
      setFile(null);
      setNotice("El logo del sitio se actualizó.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const removeLogo = async () => {
    if (!window.confirm("¿Retirar el logotipo personalizado del sitio y restaurar el logotipo de CNTXT?")) return;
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

  const uploadBanner = async () => {
    if (!bannerFile) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await api.updateBanner(bannerFile);
      setBannerUrl(saved.bannerUrl ? `${saved.bannerUrl}?v=${Date.now()}` : null);
      onBannerUrlChange(saved.bannerUrl);
      setBannerUnavailable(false);
      setBannerFile(null);
      setNotice("El banner de inicio se actualizó.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const removeBanner = async () => {
    if (!window.confirm("¿Retirar el banner personalizado y restaurar la imagen institucional predeterminada?")) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.removeBanner();
      setBannerUrl(null);
      onBannerUrlChange(null);
      setBannerUnavailable(false);
      setNotice("Se restauró el banner institucional predeterminado.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const saveTheme = async () => {
    const validation = parseSiteBrandingTheme(theme);
    if (!validation.success) {
      setThemeErrors(validation.errors);
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await api.updateBrandingTheme(validation.data);
      setTheme(saved.theme);
      setSavedTheme(saved.theme);
      setThemeErrors([]);
      applySiteBrandingTheme(saved.theme);
      setNotice("La paleta de colores se actualizó.");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const resetTheme = () => {
    setTheme(DEFAULT_SITE_BRANDING_THEME);
    const validation = parseSiteBrandingTheme(DEFAULT_SITE_BRANDING_THEME);
    setThemeErrors(validation.success ? [] : validation.errors);
    setError("");
    setNotice("");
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
          El archivo se almacena en el volumen persistente del servicio. Se aceptan PNG, JPEG o WebP de hasta 2 MiB. Si
          el logo no está disponible, CNTXT se mostrará como respaldo.
        </p>
        <div className="branding-preview">
          <BrandImage
            src={logoUrl}
            alt="Logo actual del sitio"
            className="branding-preview-image"
            fallbackClassName="branding-preview-fallback"
          />
        </div>
        <label className="field-label">
          Seleccionar nuevo logo
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={chooseLogo} />
        </label>
        {file && (
          <p className="muted">
            {file.name} ({Math.ceil(file.size / 1024)} KiB)
          </p>
        )}
        <div className="button-row">
          <button className="button primary" disabled={busy || !file} onClick={() => void uploadLogo()}>
            {busy ? "Guardando..." : "Guardar logo"}
          </button>
          {logoUrl && (
            <button className="button subtle" disabled={busy || file !== null} onClick={() => void removeLogo()}>
              Restaurar CNTXT
            </button>
          )}
        </div>
      </section>
      <section className="admin-section" aria-labelledby="banner-heading">
        <div className="admin-section-title">
          <h3 id="banner-heading">Banner de inicio</h3>
        </div>
        <p>
          Esta imagen aparece en la página de inicio y se ajusta al ancho de su columna. Se aceptan PNG, JPEG o WebP de
          hasta 2 MiB; al retirar un banner personalizado se restaura la imagen institucional predeterminada.
        </p>
        <div className="branding-banner-preview">
          {bannerUnavailable ? (
            <div
              className="institution-banner institution-banner-fallback"
              role="img"
              aria-label="Banner no disponible"
            >
              <strong>Banner institucional</strong>
            </div>
          ) : (
            <img
              src={bannerUrl ?? DEFAULT_INSTITUTION_BANNER_URL}
              alt="Vista previa del banner de inicio"
              onError={() => setBannerUnavailable(true)}
            />
          )}
        </div>
        <label className="field-label">
          Seleccionar nuevo banner
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={chooseBanner} />
        </label>
        {bannerFile && (
          <p className="muted">
            {bannerFile.name} ({Math.ceil(bannerFile.size / 1024)} KiB)
          </p>
        )}
        <div className="button-row">
          <button className="button primary" disabled={busy || !bannerFile} onClick={() => void uploadBanner()}>
            {busy ? "Guardando..." : "Guardar banner"}
          </button>
          {bannerUrl && (
            <button
              className="button subtle"
              disabled={busy || bannerFile !== null}
              onClick={() => void removeBanner()}
            >
              Restaurar imagen predeterminada
            </button>
          )}
        </div>
      </section>
      <section className="admin-section" aria-labelledby="branding-theme-heading">
        <div className="admin-section-title">
          <h3 id="branding-theme-heading">Colores del sitio</h3>
        </div>
        <p>
          Elige una paleta para la marca, el fondo, las superficies y el texto. Se comprueba el contraste WCAG AA para
          mantener el contenido legible.
        </p>
        <div className="branding-theme-fields">
          {themeFields.map(({ key, label }) => (
            <label className="branding-color-field" htmlFor={`branding-${key}`} key={key}>
              <span>{label}</span>
              <input
                id={`branding-${key}`}
                type="color"
                value={theme[key]}
                disabled={busy}
                onChange={(event) => changeTheme(key, event.target.value)}
              />
              <code>{theme[key]}</code>
            </label>
          ))}
        </div>
        <div
          className="branding-theme-preview"
          style={{
            backgroundColor: theme.pageBackground,
            borderColor: theme.border,
            color: theme.text
          }}
        >
          <div className="branding-theme-preview-surface" style={{ backgroundColor: theme.surface }}>
            <span style={{ color: theme.muted }}>Vista previa de menús, texto y superficies</span>
            <span style={{ color: theme.primary }}>Enlace de marca</span>
            <button type="button" style={{ backgroundColor: theme.primary }}>
              Acción principal
            </button>
          </div>
        </div>
        {themeErrors.length > 0 && (
          <ul className="alert error branding-theme-errors" role="alert">
            {themeErrors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        )}
        <div className="button-row">
          <button
            className="button primary"
            disabled={busy || themeErrors.length > 0 || JSON.stringify(theme) === JSON.stringify(savedTheme)}
            onClick={() => void saveTheme()}
          >
            {busy ? "Guardando..." : "Guardar colores"}
          </button>
          <button className="button subtle" disabled={busy} onClick={resetTheme}>
            Restaurar colores CNTXT
          </button>
        </div>
      </section>
    </div>
  );
}
