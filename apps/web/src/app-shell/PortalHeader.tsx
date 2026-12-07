import type { MouseEvent } from "react";
import { getPortalPath, type PortalView } from "../navigation";

interface PortalHeaderProps {
  accountName: string;
  navItems: Array<{ view: PortalView; label: string }>;
  activeView: PortalView | null;
  onNavigate: (view: PortalView) => void;
  onLogout: () => void;
}

export function PortalHeader({ accountName, navItems, activeView, onNavigate, onLogout }: PortalHeaderProps) {
  return (
    <header className="portal-header">
      <a
        className="portal-brand"
        href={getPortalPath("home")}
        onClick={(event) => handleNavigation(event, "home", onNavigate)}
      >
        <img src="/cntx-mark.svg" alt="CNTX" />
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
      <details className="portal-account">
        <summary className="portal-account-trigger">
          <span className="portal-account-avatar" aria-hidden="true">
            {getInitials(accountName)}
          </span>
          <span className="portal-account-name">{accountName}</span>
          <svg className="portal-account-chevron" viewBox="0 0 16 16" aria-hidden="true">
            <path d="m4 6 4 4 4-4" />
          </svg>
        </summary>
        <div className="portal-account-menu">
          <button type="button" onClick={onLogout}>
            Cerrar sesión
          </button>
        </div>
      </details>
    </header>
  );
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toLocaleUpperCase();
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
