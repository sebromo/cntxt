import { useState } from "react";
import type { PortalView } from "../navigation";
import { DEFAULT_INSTITUTION_BANNER_URL } from "../site-branding";

interface PortalHomeProps {
  bannerUrl: string | null;
  userName?: string;
  roles: string[];
  navItems: Array<{ view: PortalView; label: string }>;
  onNavigate: (view: PortalView) => void;
}

const roleLabels: Record<string, string> = {
  administrator: "Administrador",
  administrative: "Gestor",
  teacher: "Docente",
  student: "Estudiante",
  guest: "Invitado"
};

export function PortalHome({ bannerUrl, userName, roles, navItems, onNavigate }: PortalHomeProps) {
  const [bannerUnavailable, setBannerUnavailable] = useState(false);

  return (
    <section className="portal-home" aria-labelledby="portal-home-title">
      <span className="eyebrow">CNTXT · ESPACIO DE TRABAJO</span>
      <h1 id="portal-home-title">Bienvenido{userName ? `, ${userName}` : ""}</h1>
      <p>
        Accede a las herramientas disponibles para tus roles:{" "}
        {roles.map((role) => roleLabels[role] ?? role).join(", ") || "sin rol asignado"}.
      </p>
      {bannerUnavailable ? (
        <div
          className="institution-banner institution-banner-fallback"
          role="img"
          aria-label="Identidad institucional de la Institución Universitaria Pascual Bravo"
        >
          <strong>Institución Universitaria Pascual Bravo</strong>
        </div>
      ) : (
        <img
          className="institution-banner"
          src={bannerUrl ?? DEFAULT_INSTITUTION_BANNER_URL}
          alt="Banner institucional de la Institución Universitaria Pascual Bravo"
          onError={() => setBannerUnavailable(true)}
        />
      )}
      {navItems.length === 1 ? (
        <div className="alert">
          Tu cuenta aún no tiene permisos de trabajo asignados. Contacta al administrador del sitio.
        </div>
      ) : (
        <div className="portal-shortcuts">
          {navItems
            .filter((item) => item.view !== "home")
            .map((item) => (
              <button className="portal-shortcut" key={item.view} onClick={() => onNavigate(item.view)}>
                <strong>{item.label}</strong>
                <span>Ir al espacio</span>
              </button>
            ))}
        </div>
      )}
    </section>
  );
}
