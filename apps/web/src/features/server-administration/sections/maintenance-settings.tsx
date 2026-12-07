import { useEffect, useState } from "react";
import { api, type ServerSettings } from "../../../api";
import { Actions, messageOf, Page } from "../ServerAdminComponents";
export function MaintenanceSettings({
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
  const [form, setForm] = useState(settings.maintenance);
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm(settings.maintenance), [settings]);
  const hasUnsavedChanges =
    form.enabled !== settings.maintenance.enabled || form.message !== settings.maintenance.message;
  useEffect(() => {
    onDirtyChange(hasUnsavedChanges);
    return () => onDirtyChange(false);
  }, [hasUnsavedChanges, onDirtyChange]);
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
            disabled={busy}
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
            disabled={busy}
            onChange={(event) => setForm({ ...form, message: event.target.value })}
          />
        </label>
        <Actions busy={busy} onSave={() => void save()} onCancel={() => setForm(settings.maintenance)} />
      </div>
    </Page>
  );
}

export function CleanupSettings({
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
