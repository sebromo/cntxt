import type { ServerDiagnostics } from "../../../api";
import { formatUptime, Loading, Page, ReadOnly } from "../ServerAdminComponents";
export function SystemPaths({ diagnostics }: { diagnostics: ServerDiagnostics | null }) {
  return (
    <Page
      title="Rutas del sistema"
      description="Información técnica de solo lectura. Las rutas no pueden editarse desde el sitio."
    >
      {!diagnostics ? (
        <Loading />
      ) : (
        <div className="server-settings-card">
          <ReadOnly label="Aplicación" value={diagnostics.paths.application} />
          <ReadOnly label="Archivos temporales" value={diagnostics.paths.temporary} />
          <ReadOnly label="Identidad visual persistente" value={diagnostics.paths.branding} />
        </div>
      )}
    </Page>
  );
}

export function EnvironmentStatus({ diagnostics }: { diagnostics: ServerDiagnostics | null }) {
  return (
    <Page
      title="Entorno"
      description="Resumen de versión y disponibilidad. No se muestran variables de entorno ni credenciales."
    >
      {!diagnostics ? (
        <Loading />
      ) : (
        <div className="server-settings-card server-diagnostics-grid">
          <ReadOnly label="Versión de CNTXT" value={diagnostics.applicationVersion} />
          <ReadOnly label="Node.js" value={diagnostics.nodeVersion} />
          <ReadOnly label="Entorno" value={diagnostics.environment} />
          <ReadOnly label="Tiempo activo" value={formatUptime(diagnostics.uptimeSeconds)} />
          <ReadOnly
            label="Conexión PostgreSQL"
            value={diagnostics.database.available ? "Disponible" : "No disponible"}
          />
          <ReadOnly
            label="Migraciones aplicadas"
            value={`${diagnostics.database.migrationCount} (última ${diagnostics.database.migrationVersion ?? "sin datos"})`}
          />
          <ReadOnly
            label="Almacenamiento temporal"
            value={diagnostics.storage.temporary ? "Disponible" : "No disponible"}
          />
          <ReadOnly
            label="Almacenamiento de identidad visual"
            value={diagnostics.storage.branding ? "Disponible" : "No disponible"}
          />
        </div>
      )}
    </Page>
  );
}

export function PerformanceStatus({ diagnostics }: { diagnostics: ServerDiagnostics | null }) {
  return (
    <Page
      title="Rendimiento"
      description="Diagnósticos ligeros del proceso y del pool de conexiones; no se recopilan métricas de usuarios."
    >
      {!diagnostics ? (
        <Loading />
      ) : (
        <div className="server-settings-card server-diagnostics-grid">
          <ReadOnly
            label="Estado básico de salud"
            value={
              diagnostics.database.available
                ? "API y base de datos disponibles"
                : "Revisar disponibilidad de PostgreSQL"
            }
          />
          <ReadOnly
            label="Conexiones en uso"
            value={String(diagnostics.database.pool.total - diagnostics.database.pool.idle)}
          />
          <ReadOnly label="Conexiones inactivas" value={String(diagnostics.database.pool.idle)} />
          <ReadOnly label="Solicitudes esperando conexión" value={String(diagnostics.database.pool.waiting)} />
          <ReadOnly label="Confianza del proxy inverso" value={diagnostics.trustProxy} />
        </div>
      )}
    </Page>
  );
}

export function UpdateStatus({ diagnostics }: { diagnostics: ServerDiagnostics | null }) {
  return (
    <Page title="Actualizaciones" description="CNTXT no descarga ni instala actualizaciones automáticamente.">
      <div className="server-settings-card">
        <ReadOnly label="Versión instalada" value={diagnostics?.applicationVersion ?? "Cargando…"} />
        <p>
          Actualiza mediante el procedimiento de despliegue Docker documentado por el operador. Las notificaciones
          remotas de nuevas versiones no están configuradas.
        </p>
      </div>
    </Page>
  );
}

export function FileTypes() {
  return (
    <Page
      title="Tipos de archivo"
      description="Tipos y límites efectivos definidos por CNTXT. Estos límites no se pueden editar desde esta página."
    >
      <div className="server-settings-card">
        <ReadOnly label="Importación académica" value="CSV · máximo 25 MiB" />
        <ReadOnly label="Identidad visual del sitio" value="PNG, JPEG o WebP · máximo 2 MiB" />
        <p className="admin-muted">
          Los límites son parte de la validación del servidor y no se cambian dinámicamente.
        </p>
      </div>
    </Page>
  );
}
