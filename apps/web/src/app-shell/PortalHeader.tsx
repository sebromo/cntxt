import type { PortalView } from "../navigation";

interface PortalHeaderProps {
  logoUrl: string | null;
  accountName: string;
  navItems: Array<{ view: PortalView; label: string }>;
  activeView: PortalView;
  onNavigate: (view: PortalView) => void;
  onLogout: () => void;
}

export function PortalHeader({ logoUrl, accountName, navItems, activeView, onNavigate, onLogout }: PortalHeaderProps) {
  return (
    <header className="portal-header">
      <button className="portal-brand" onClick={() => onNavigate("home")} aria-label="CNTXT, ir al inicio">
        {logoUrl ? <img src={logoUrl} alt="" /> : <strong>CNTXT</strong>}
        <span>Proyectos de aula</span>
      </button>
      <nav className="portal-nav" aria-label="Navegación principal">
        {navItems.map((item) => (
          <button
            key={item.view}
            className={activeView === item.view ? "active" : ""}
            aria-current={activeView === item.view ? "page" : undefined}
            onClick={() => onNavigate(item.view)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <div className="portal-account">
        <span>{accountName}</span>
        <button className="button subtle" onClick={onLogout}>
          Cerrar sesión
        </button>
      </div>
    </header>
  );
}
