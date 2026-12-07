import { useEffect, useState } from "react";
import { api, type ServerSettings } from "../../../api";
import { Actions, messageOf, Page } from "../ServerAdminComponents";
export function GeneralSettings({
  settings,
  onSaved,
  onError,
  onDirtyChange
}: {
  settings: ServerSettings;
  onSaved: (settings: ServerSettings) => void;
  onError: (message: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [form, setForm] = useState(settings.general);
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm(settings.general), [settings]);
  const hasUnsavedChanges =
    form.supportContact !== settings.general.supportContact ||
    form.supportEmail !== settings.general.supportEmail ||
    form.institutionalContact !== settings.general.institutionalContact;
  useEffect(() => {
    onDirtyChange(hasUnsavedChanges);
    return () => onDirtyChange(false);
  }, [hasUnsavedChanges, onDirtyChange]);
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
            disabled={busy}
            maxLength={160}
            onChange={(event) => setForm({ ...form, supportContact: event.target.value })}
          />
        </label>
        <label className="field-label">
          Correo de soporte
          <input
            type="email"
            value={form.supportEmail}
            disabled={busy}
            maxLength={254}
            onChange={(event) => setForm({ ...form, supportEmail: event.target.value })}
          />
        </label>
        <label className="field-label">
          Información de contacto institucional
          <textarea
            rows={4}
            value={form.institutionalContact}
            disabled={busy}
            maxLength={500}
            onChange={(event) => setForm({ ...form, institutionalContact: event.target.value })}
          />
        </label>
        <Actions busy={busy} onSave={() => void save()} onCancel={() => setForm(settings.general)} />
      </div>
    </Page>
  );
}

export function SessionSettings({
  settings,
  onSaved,
  onError,
  onDirtyChange
}: {
  settings: ServerSettings;
  onSaved: (settings: ServerSettings) => void;
  onError: (message: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [form, setForm] = useState(settings.sessions);
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm(settings.sessions), [settings]);
  const hasUnsavedChanges =
    form.lifetimeMinutes !== settings.sessions.lifetimeMinutes ||
    form.refreshMinutes !== settings.sessions.refreshMinutes;
  useEffect(() => {
    onDirtyChange(hasUnsavedChanges);
    return () => onDirtyChange(false);
  }, [hasUnsavedChanges, onDirtyChange]);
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
            disabled={busy}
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
            disabled={busy}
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
