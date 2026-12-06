import { type ReactNode } from "react";

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

export const formatUptime = (seconds: number): string => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [days ? `${days} d` : "", hours ? `${hours} h` : "", `${minutes} min`].filter(Boolean).join(" ");
};

export function Page({ title, description, children }: { title: string; description: string; children: ReactNode }) {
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

export function Loading() {
  return (
    <div className="server-settings-card" aria-busy="true">
      Cargando configuración…
    </div>
  );
}
export function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="server-readonly">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function Actions({ busy, onSave, onCancel }: { busy: boolean; onSave: () => void; onCancel: () => void }) {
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
