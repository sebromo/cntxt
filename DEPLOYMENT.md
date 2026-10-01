# Despliegue y operación

## Estado original auditado

- `CONFIRMED` El despliegue actual es Google Apps Script Web App.
- `CONFIRMED` `.clasp.json` contiene el `scriptId` del proyecto.
- `CONFIRMED` `appsscript.json` declara ejecución V8, `executeAs: USER_DEPLOYING`, acceso `DOMAIN`, zona horaria `America/Bogota` y scopes Google.
- `CONFIRMED` No existe configuración Cloudflare Worker, CI/CD, `package.json`, `wrangler.toml` ni workflow en el clon.
- `UNKNOWN` URL pública, número de deployments, proceso CI/CD, variables de entorno, dominios, logs, alertas y rollback del despliegue real.

## Migración nueva

`CONFIRMED` La configuración inicial está en `apps/worker/wrangler.jsonc`, con `apps/worker/src/index.ts` como entrypoint y Vite para `apps/web`. Los valores públicos no contienen credenciales. `GOOGLE_SERVICE_ACCOUNT_JSON` debe configurarse con `wrangler secret put`; `GOOGLE_CLIENT_ID` debe existir como variable del Worker y `VITE_GOOGLE_CLIENT_ID` solo en el build frontend.

`COMPLETED` El despliegue de staging se ejecutó después de configurar la cuenta Cloudflare, el Client ID OAuth y el secreto remoto de Firestore.

## Staging configurado

- Worker: `https://cntxt-api.romo1128.workers.dev`
- Frontend Pages: `https://cntxt-web-staging.pages.dev`
- `ENVIRONMENT=staging`
- `GOOGLE_SERVICE_ACCOUNT_JSON`: configurado como secreto remoto.
- `GOOGLE_CLIENT_ID`: configurado como variable remota.
- Cron: `0 */6 * * *`.
- Pendiente de confirmación externa: registrar el origen Pages en Google Auth Platform como origen autorizado de JavaScript.

### Publicación reproducible

```bash
npm run typecheck
npm test
npm run deploy:web:staging
npx wrangler deploy -c apps/worker/wrangler.jsonc
```

El comando `deploy:web:staging` fuerza `https://cntxt-api.romo1128.workers.dev` como API del build; no debe ejecutarse un build de Pages con `VITE_API_BASE_URL=http://localhost:8787`.

## Elementos sensibles de operación

- `GCP_PROJECT_ID`, IDs de Sheets y `scriptId` aparecen en código/configuración.
- `FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY` se solicita desde Script Properties en `exportprojects.js`; el valor no se reproduce.
- El token OAuth de Apps Script se genera en runtime; no existe como secreto estático en archivos.

## Decisiones futuras

1. Separar entornos y proyectos (desarrollo, staging, producción).
2. Definir secretos y permisos mínimos para Firestore y Google Sheets.
3. Definir si Apps Script continúa ejecutando sincronizaciones administrativas.
4. Definir dominios, CORS, TLS, observabilidad y rollback.
5. Documentar límites de Firestore, Google APIs y Worker antes de estimar capacidad.

`BLOCKED` No debe elaborarse un runbook de Cloudflare definitivo sin inventario de producción, identidad y secretos administrados.
