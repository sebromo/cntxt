import type { MouseEvent } from "react";
import { getPortalPath, type PortalView } from "../navigation";
import { BrandImage } from "../features/branding";

interface PortalHeaderProps {
  logoUrl: string | null;
  accountName: string;
  navItems: Array<{ view: PortalView; label: string }>;
  activeView: PortalView | null;
  onNavigate: (view: PortalView) => void;
  onLogout: () => void;
}

export function PortalHeader({ logoUrl, accountName, navItems, activeView, onNavigate, onLogout }: PortalHeaderProps) {
  return (
    <header className="portal-header">
      <a
        className="portal-brand"
        href={getPortalPath("home")}
        onClick={(event) => handleNavigation(event, "home", onNavigate)}
      >
        <BrandImage src={logoUrl} alt="" className="portal-brand-logo" />
        <span>Proyectos de aula</span>
      </a>
      <nav className="portal-nav" aria-label="Navegación principal">
        {navItems.map((item) => (
          <a
            key={item.view}
            href={getPortalPath(item.view)}
            className={activeView === item.view ? "active" : ""}
            aria-current={activeView === item.view ? "page" : undefined}
            onClick={(event) => handleNavigation(event, item.view, onNavigate)}
          >
            {item.label}
          </a>
        ))}
      </nav>
      <div className="portal-account">
        <span>{accountName}</span>
        <button className="button subtle" type="button" onClick={onLogout}>
          Cerrar sesión
        </button>
      </div>
    </header>
  );
}

function handleNavigation(
  event: MouseEvent<HTMLAnchorElement>,
  view: PortalView,
  onNavigate: (view: PortalView) => void
) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  onNavigate(view);
}
