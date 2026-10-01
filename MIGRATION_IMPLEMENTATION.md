# Implementación de la migración

## Estado

`PARTIAL`: el flujo web principal ya tiene una implementación nueva en React/Vite + Cloudflare Worker. El Worker usa exclusivamente `configuracion_cf`, `curriculos_cf`, `matriculas_cf` y `proyectos_aula_cf`; las colecciones originales siguen reservadas para Apps Script. No se declara migración completa porque faltan credenciales, pruebas de integración contra Firestore y los jobs administrativos.

## Componentes creados

| Componente | Estado | Evidencia | Observaciones |
|---|---|---|---|
| Workspace npm | DONE | `package.json`, workspaces | No modifica el proyecto Apps Script. |
| Tipos y validaciones | DONE | `packages/shared/src` | Valida reglas críticas de guardado. |
| Worker HTTP | DONE | `apps/worker/src/index.ts` | Rutas REST, CORS y errores HTTP. |
| Auth Google OIDC | PARTIAL | `apps/worker/src/auth/google.ts`, `apps/web/src/auth.ts` | Requiere Client ID/configuración OAuth real. |
| Firestore REST | PARTIAL | `apps/worker/src/firestore/client.ts` | Requiere secreto de cuenta de servicio. |
| Repositorio Firestore | DONE | `apps/worker/src/repositories/cntxt.ts` | Usa exclusivamente las colecciones aisladas `_cf`; conserva IDs, subrutas y campos observados. |
| Frontend React | PARTIAL | `apps/web/src/App.tsx` | Flujo principal funcional; requiere pruebas E2E y catálogo real. |
| Sincronización Sheets | PARTIAL | `apps/worker/src/sync/sheets.ts` | Catálogos, matrículas y currículos se sincronizan al espacio `_cf`; exportaciones administrativas permanecen en Apps Script. |
| Exportación administrativa | DEFERRED | `exportprojects.js` original | No se expone como endpoint público. |
| Firestore rules/indexes | BLOCKED | No existen en el clon | Requiere acceso a Firebase/GCP. |

## Decisiones de seguridad

- El navegador solo recibe un Google ID token de identidad; nunca recibe credenciales Firestore.
- La cuenta de servicio vive en `GOOGLE_SERVICE_ACCOUNT_JSON` como Cloudflare Secret.
- El Worker valida firma, issuer, audience, email verificado y dominio institucional.
- La autorización se comprueba contra matrícula para cada grupo/proyecto.
- No se añadió bypass de desarrollo ni credencial ficticia.

## Verificación realizada

- `npm run typecheck`: compartido, Worker y frontend.
- `npm test`: validaciones de payload y adaptación Firestore.
- `npm run build`: bundle React/Vite y comprobación TypeScript Worker.
- Worker staging desplegado en `https://cntxt-api.romo1128.workers.dev` con `ENVIRONMENT=staging`.
- Frontend staging publicado en `https://cntxt-web-staging.pages.dev`.
- CORS real verificado para el dominio estable de Pages.
- `GET /health` remoto verificado con HTTP 200; rutas protegidas sin token verificadas con HTTP 401.
- Cron configurado cada 6 horas para sincronización Sheets API hacia `_cf`.

## Bloqueos reales

1. Client ID OAuth Google y configuración de consent screen pertenecen al propietario del proyecto.
2. La cuenta de servicio y sus permisos Firestore no pueden inventarse ni commitearse.
3. Reglas/índices/triggers de producción no están en el repositorio.
4. No puede verificarse equivalencia con documentos reales sin acceso de lectura controlado.
5. La ejecución autenticada no pudo completarse en el navegador compartido porque Google Identity Services reportó `Provider's accounts list is empty`; falta probar con una cuenta institucional disponible.
6. Pages responde en el dominio estable; el alias preview `staging.cntxt-web-staging.pages.dev` no es la URL operativa.
7. La sincronización Sheets está implementada, pero requiere que la cuenta de servicio tenga acceso lector a las dos hojas y aún no se ha observado una ejecución Cron real.

## Próximo orden técnico

1. Configurar OAuth/Secrets en un entorno staging.
2. Probar lecturas contra una base controlada sin escribir producción.
3. Añadir pruebas E2E con datos anonimizados.
4. Migrar sincronizaciones y exportación como jobs administrativos separados.
5. Revisar control de concurrencia/ETag antes de habilitar escrituras productivas.
