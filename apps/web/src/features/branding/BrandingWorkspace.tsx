import { useEffect, useState, type ChangeEvent } from "react";
import { api } from "../../api";

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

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
      .catch((reason: unknown) => setError(errorText(reason)));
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
