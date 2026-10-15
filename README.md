# CNTXT

Aplicación nueva de React/TypeScript y Cloudflare Workers/TypeScript. El Worker usa PostgreSQL a través del binding Cloudflare Hyperdrive (`HYPERDRIVE`). Firestore no forma parte del flujo de ejecución normal. Google Sheets continúa siendo fuente de catálogos, currículos y matrículas; la sincronización programada escribe directamente en PostgreSQL.

## Estructura

- `apps/web`: frontend React + Vite.
- `apps/worker`: API, autenticación Google, repositorios PostgreSQL, migraciones y sincronización de Sheets.
- `packages/shared`: contratos y reglas de validación compartidos.
- `apps/worker/src/db/migrations`: migraciones SQL versionadas para el esquema aislado `cntxt`.

## Desarrollo y validación local

Requisitos: Node.js 20+ y npm 10+.

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run deploy:dry-run -w @cntxt/worker
```

Para ejecutar frontend y Worker localmente:

```bash
npm run dev
```

Configura las variables locales requeridas por el Worker en un archivo `.dev.vars` ignorado por Git. No guardes secretos en variables `VITE_*`; esas variables se incorporan al bundle frontend.

## Arquitectura de datos

- El Worker crea un cliente `pg` por operación con `env.HYPERDRIVE.connectionString` y lo cierra al terminar; no mantiene un pool de conexiones en el entorno Worker.
- Los objetos de CNTXT viven en el esquema PostgreSQL `cntxt`, aislados de los demás esquemas de la base compartida.
- Las migraciones versionadas normalizan períodos, docentes, cursos, grupos, estudiantes, matrículas, currículos (URA → ERA → IRA), catálogos, proyectos, equipos, miembros e integraciones. Los identificadores se almacenan como texto; un IRA se identifica por su curso y sus URA/ERA padre, por lo que etiquetas repetidas no colisionan. Las columnas descriptivas usan prefijos de entidad (por ejemplo, `course_name`, `student_first_name`, `teacher_first_name`); las columnas terminadas en `_snapshot` preservan el valor histórico del proyecto.
- Los encabezados de Sheets se conservan en la frontera de importación. `Asignatura` alimenta `course_name` y `AsignaturaSinonimo` alimenta `course_alias`; el frontend y la API usan el concepto `nombreCurso`. El correo del docente procede únicamente de `EmailInstitucionalDocente`; `EmailDocente` no se lee ni se usa como fallback. La API y la base lo identifican como `emailDocenteInstitucional` y `teacher_email_institutional`.
- Las claves relacionales siguen siendo texto: `student_id` procede de `Identificacion`; `group_id` se forma con código de curso y grupo, y es único junto con `period_id`; los proyectos conservan `project_id` y además tienen unicidad por período y grupo. Las claves foráneas conectan matrículas, grupos, equipos, estudiantes, integraciones y proyectos sin duplicar los nombres del estudiante en tablas de relación.
- Los cambios de un proyecto se guardan en una transacción y usan una versión esperada para detectar escrituras concurrentes.
- La autenticación de cada ruta `/api/*` valida un Google ID token, correo verificado y dominio `pascualbravo.edu.co`; el Worker comprueba además que el docente sea dueño del grupo.
- Durante las pruebas, el Cron temporal cada diez minutos valida y sincroniza catálogos, matrículas y currículos desde Sheets; al terminar, debe restaurarse a cada seis horas. Registros ausentes se desactivan, no se eliminan, para preservar referencias e historial de proyectos.
- La importación de matrícula solo solicita a Sheets las columnas necesarias para identificación del grupo/docente y matrícula; PostgreSQL conserva la identificación y el nombre del estudiante requeridos por la aplicación, no teléfonos, direcciones ni emails personales. La API de estudiantes devuelve solo identificación y nombre.

## Configuración

Mantén la configuración Hyperdrive existente en `apps/worker/wrangler.jsonc`; no crees un segundo binding. Los valores no secretos configuran períodos, IDs de libros y orígenes permitidos. Configura `GOOGLE_SERVICE_ACCOUNT_JSON` como secreto del Worker para acceso de solo lectura a Sheets. El cliente Google OAuth debe autorizar el origen del frontend.

Las migraciones SQL 1–4 ya se aplicaron en PostgreSQL de desarrollo y se verificaron sus tablas e índices en `cntxt`. Las migraciones 005 y 006 de esta rama siguen pendientes; deben aplicarse antes de desplegar el Worker actualizado. La migración 006 borra correos existentes en docentes y snapshots de grupos porque no se puede determinar si se originaron en `EmailDocente` o `EmailInstitucionalDocente`; el siguiente seed los repuebla solo con la fuente institucional. Los snapshots de proyectos, guardados desde la cuenta autenticada al guardar, se preservan. Para un entorno nuevo, el rol debe poder crear el esquema o recibir `USAGE, CREATE` sobre él. El endpoint de migración está bloqueado por defecto y requiere `ENVIRONMENT=migration` y `DATABASE_MIGRATION_TOKEN`.

Para iniciar el desarrollo con datos institucionales, el endpoint de operación temporal permite inspeccionar conteos de Sheets y del esquema (`x-database-migration-action: seed-inspect`) y luego ejecutar la sincronización transaccional (`seed-sheets`). Ambos requieren el mismo entorno `migration` y token; el seed no consulta Firebase. La sincronización es idempotente y conserva los registros ausentes como inactivos.

## API

- `GET /health`
- `GET /api/auth/me`
- `GET /api/contexto`
- `GET /api/catalogos`
- `GET /api/curriculos/:codigoCurso`
- `GET /api/grupos/:idGrupo/estudiantes`
- `GET /api/grupos/:idGrupo/proyecto`
- `PUT` o `POST /api/grupos/:idGrupo/proyecto`
- `GET /api/cursos/integracion?q=...`

## Migración de datos y despliegue

Firebase/Firestore no es fuente para esta aplicación y no se implementará importación desde sus colecciones. El seed de desarrollo desde Google Sheets se completó con 83 catálogos, 2.875 grupos, 10.537 estudiantes y 49 currículos. Si un código de curso aparece más de una vez, se conserva únicamente la primera aparición según el orden de los libros configurados; las siguientes no se combinan ni sobrescriben el currículo. Los grupos y matrículas se conservan aunque falte la identidad o el correo docente; esa asignación queda sin resolver y solo una sincronización posterior con datos corregidos puede habilitar el acceso. Las asignaciones docentes contradictorias se conservan sin conceder acceso a ninguna identidad.

No desplegar a producción hasta validar fuentes, permisos, pruebas de integración y OAuth. Ejecutar `seed-inspect` y revisar los conteos/conflictos antes de `seed-sheets`; la carga es transaccional e idempotente.

La configuración actual de Workers VPC Service depende de una excepción TLS por el certificado autofirmado de PostgreSQL. Se documenta como mejora de seguridad independiente; esta migración no la modifica.
