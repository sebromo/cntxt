# Cntxt Cloudflare

Migración arquitectónica de Cntxt desde Google Apps Script hacia React/Vite y Cloudflare Workers, conservando Firestore existente. Los archivos Apps Script originales permanecen en la raíz como referencia y fallback administrativo.

## Estructura

- `apps/worker`: API REST TypeScript para Cloudflare Workers.
- `apps/web`: frontend React + Vite.
- `packages/shared`: tipos de dominio y validaciones compartidas.
- `MIGRATION_*.md`, `*_AUDIT.md`, `FIRESTORE_MODEL.md`: auditoría y decisiones.

## Desarrollo local

Requisitos: Node.js 20+ y npm 10+.

```bash
npm install
npm run typecheck
npm test
npm run build
```

Para iniciar frontend y Worker en paralelo:

```bash
npm run dev
```

Variables frontend (`apps/web/.env.local`, no commitear secretos):

```dotenv
VITE_API_BASE_URL=http://localhost:8787
VITE_GOOGLE_CLIENT_ID=your-google-oauth-client-id.apps.googleusercontent.com
```

Variables Worker: `apps/worker/wrangler.jsonc` contiene configuración no secreta de staging. Configurar el secreto antes de ejecutar rutas de datos:

```bash
npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON
```

El valor debe ser el JSON de una cuenta de servicio con mínimo acceso Firestore. No debe estar en Git ni en variables `VITE_*`. Configurar también `GOOGLE_CLIENT_ID` como variable de entorno del Worker y autorizar el origen frontend en `ALLOWED_ORIGIN`.

## API implementada

## Staging actual

- Frontend: `https://cntxt-web-staging.pages.dev`
- Worker: `https://cntxt-api.romo1128.workers.dev`
- Firestore: exclusivamente colecciones `_cf`.
- Sincronización programada: cada 6 horas; requiere compartir `Info_PB` y la hoja de matrículas con la cuenta de servicio del Worker.

- `GET /health`
- `GET /api/auth/me`
- `GET /api/contexto`
- `GET /api/catalogos`
- `GET /api/curriculos/:codigoCurso`
- `GET /api/grupos/:idGrupo/estudiantes`
- `GET /api/grupos/:idGrupo/proyecto`
- `PUT /api/grupos/:idGrupo/proyecto`
- `GET /api/cursos/integracion?q=...`

Todas las rutas `/api/*` requieren un Google ID token Bearer y validan dominio institucional y correo verificado. Las escrituras validan autorización, matrícula, catálogos y reglas de equipos en backend.

## Despliegue

No se ejecuta deployment automáticamente. Después de configurar cuenta, proyecto y secretos:

```bash
npm run build
npx wrangler deploy -c apps/worker/wrangler.jsonc
```

El frontend puede desplegarse en Cloudflare Pages o mediante assets estáticos de Workers. La aplicación Apps Script original no se modifica ni se elimina.

## Operación staging

Construir y publicar el frontend con la API remota de staging:

```bash
npm run deploy:web:staging
```

Publicar el Worker, si se modifica su código:

```bash
npx wrangler deploy -c apps/worker/wrangler.jsonc
```

La sincronización Sheets -> Firestore se ejecuta mediante el Cron `0 */6 * * *` y escribe en `configuracion_cf`, `matriculas_cf` y `curriculos_cf`. Los currículos se leen de los tres libros configurados en `GOOGLE_SHEETS_CURRICULUM_IDS`; la cuenta de servicio necesita acceso de lectura a `Info_PB`, la hoja de matrículas y esos tres libros. El secreto `GOOGLE_SERVICE_ACCOUNT_JSON` debe existir en el Worker.

## Limitaciones actuales

- Las exportaciones administrativas de `exportprojects.js` siguen en Apps Script y no se han migrado.
- No se consultan ni modifican datos de producción durante el desarrollo.
- Reglas e índices Firestore reales no están disponibles en el repositorio y deben verificarse antes de un despliegue de producción.
- La prueba E2E OAuth requiere una sesión institucional real y se valida manualmente en staging.
