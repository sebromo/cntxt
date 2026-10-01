# TODO de migración

## Estado actualizado

La API Worker y el frontend React/Vite ya están implementados en `apps/worker` y `apps/web`. Las tareas que requieren credenciales, consola GCP/Firebase o validación contra datos reales permanecen bloqueadas; el código Apps Script original continúa intacto.

En Fase 0 las tareas permanecen principalmente en `TODO`, `BLOCKED` o `DEFERRED`.

| ID | Descripción | Archivos/entornos afectados | Dependencias | Estado | Criterio de aceptación | Observaciones |
|---|---|---|---|---|---|---|
| T-01 | Confirmar despliegues Apps Script y triggers instalados. | Consola Apps Script, `appsscript.json` | acceso administrativo | BLOCKED | Inventario firmado de deployments/triggers/horarios. | No determinable desde clon. |
| T-02 | Definir proveedor de identidad y autorización. | `AUTHENTICATION.md`, futura API/frontend | requisitos institucionales | BLOCKED | Decisión documentada con claims, sesiones, roles y revocación. | No implementar en Fase 0. |
| T-03 | Levantar reglas e índices Firestore reales. | Firestore/GCP | permisos GCP | BLOCKED | Export/documentación de rules, índices y entornos. | No se consultó Firestore. |
| T-04 | Congelar contrato de las 7 RPC. | HTML y `Código.js` | pruebas de comportamiento | TODO | Fixtures de entrada/salida/error aprobados. | Mantener nombres actuales hasta diseño. |
| T-05 | Verificar estructura real de las cuatro áreas Firestore. | Firestore + `FIRESTORE_MODEL.md` | acceso lectura | BLOCKED | Muestra de documentos comparada con modelo observado. | No modificar datos. |
| T-06 | Medir volúmenes, límites y latencias. | producción | métricas | TODO | Baseline de lecturas, escrituras, lotes y concurrencia. | Necesario para Worker y cache. |
| T-07 | Diseñar estrategia de caché e invalidación. | funciones cacheadas | decisión de plataforma | TODO | TTL/keys/fallos/stampede documentados y probados. | No asumir KV. |
| T-08 | Diseñar control de concurrencia de proyectos. | `guardarProyectoAula` | Firestore/versionado | TODO | Política para conflictos y reintentos. | Código actual no se corrige aquí. |
| T-09 | Diseñar acceso seguro a Firestore y Sheets. | secretos, jobs | identidad GCP | BLOCKED | Credenciales mínimas, rotación y auditoría aprobadas. | Clave actual redactada en auditoría. |
| T-10 | Decidir qué sincronizaciones permanecen temporalmente en Apps Script. | `sincronizar*`, `exportprojects.js` | T-01, T-09 | TODO | Responsables y calendario de transición. | No traducir literalmente. |
| T-11 | Separar frontend de HtmlService. | `Index.html`, `scripts.html`, includes | T-04, T-02 | TODO | Build estático conserva flujos y assets. | Requiere pruebas E2E. |
| T-12 | Definir API HTTP preliminar y errores. | `API_DESIGN.md` | T-02, T-04 | TODO | OpenAPI/contrato aprobado, sin ambigüedad de status. | Este documento solo propone. |
| T-13 | Crear pruebas de equivalencia. | `TESTING.md`, futura suite | datos anonimizados | TODO | Golden cases de lectura/escritura/autorización. | No existen tests en clon. |
| T-14 | Revisar privacidad y retención de datos personales. | frontend, logs, Firestore | política institucional | BLOCKED | Requisitos de datos aprobados. | Matrícula contiene PII. |
| T-15 | Planificar despliegue, rollback y observabilidad. | `DEPLOYMENT.md` | arquitectura futura | TODO | Runbook probado en staging. | No hay config Cloudflare en repo. |
| T-16 | Configurar OAuth Client ID y consent screen en staging. | Google Cloud / `apps/web` | propietario Google Cloud | BLOCKED | Login real obtiene ID token verificable. | No se inventan credenciales. |
| T-17 | Configurar `GOOGLE_SERVICE_ACCOUNT_JSON` como Cloudflare Secret. | Worker / GCP | propietario GCP y Cloudflare | BLOCKED | Lectura Firestore staging pasa. | Nunca debe entrar a Git. |
| T-18 | Ejecutar pruebas de integración con Firestore controlado. | Worker / Firestore | T-03, T-17 | BLOCKED | Lecturas/escrituras equivalentes verificadas. | Sin tocar producción. |
| T-19 | Migrar sincronizaciones Sheets y exportaciones como jobs separados. | `sincronizar*`, `exportprojects.js` | T-06, T-09 | DEFERRED | Jobs con scheduling y mínimo privilegio. | No son endpoints web públicos. |
