# Despliegue y operación

## Estado de esta rama

Esta rama contiene una aplicación de desarrollo React/TypeScript y Cloudflare Workers/TypeScript con PostgreSQL a través del binding Hyperdrive existente. Pages no se ha desplegado a producción. El Worker `cntxt-api` se desplegó el 2026-10-15 en la ranura `production` de Cloudflare con `ENVIRONMENT=staging`, después de aplicar las migraciones pendientes. Las migraciones 1–4 se aplicaron mediante un Worker temporal de desarrollo remoto y el esquema `cntxt` se verificó sin modificar `public`. Las migraciones 005 y 006 se aplicaron el 2026-10-15 al esquema `cntxt` de la base compartida `postgres` de staging/desarrollo mediante un Worker temporal; la inspección posterior confirmó el registro de las versiones 1–6 y los nuevos nombres de columna. La sincronización programada del Worker actualizado terminó correctamente: 83 catálogos, 2.875 grupos, 10.537 estudiantes y 49 currículos.

## Requisitos previos de PostgreSQL

La base se comparte con otras aplicaciones. CNTXT usa exclusivamente el esquema `cntxt`; no se alteran objetos ajenos. En el entorno de desarrollo `app_user` recibió `CREATE` sobre la base, suficiente para crear el esquema. En un entorno nuevo se recomienda que DBA cree `cntxt` y conceda `USAGE, CREATE` sobre ese esquema en lugar de permisos generales.

Después de revisar el resultado de inspección, la migración se ejecuta solo en un entorno temporal con `ENVIRONMENT=migration`, el secreto `DATABASE_MIGRATION_TOKEN` y el encabezado de acción `apply`. La misma ruta admite `inspect` sin cambios de esquema. La rutina verifica el esquema y los checksums antes de aplicar SQL transaccionalmente.

El seed de desarrollo se realizó desde las fuentes institucionales de Google Sheets, no desde Firebase: 83 elementos de catálogo, 2.875 grupos, 10.537 estudiantes y 49 currículos. El preflight reportó 100 grupos sin asignación docente y 18 con datos docentes contradictorios; se conservaron grupos y matrículas sin conceder acceso a una identidad dudosa. `seed-inspect` informa únicamente conteos y conflictos (sin filas ni datos personales) y valida encabezados, duplicados y consistencia. `seed-sheets` vuelve a leer y validar las fuentes, y escribe catálogos, matrículas y currículos en una sola transacción. Ambas acciones requieren el modo `migration` y el token.

El currículo conserva la jerarquía URA → ERA → IRA. Las etiquetas IRA pueden repetirse bajo diferentes ERA y se identifican mediante su curso y sus padres, no solo por la etiqueta visible.

Si un código de curso aparece más de una vez entre los libros configurados (o en columnas duplicadas), solo se importa la primera aparición; las posteriores se ignoran completas. El orden de `GOOGLE_SHEETS_CURRICULUM_IDS` determina cuál es la primera. El seed inicial ya insertó 49 códigos de curso únicos.

## Secretos y configuración

- `HYPERDRIVE`: binding ya configurado en `apps/worker/wrangler.jsonc`; no crear uno nuevo.
- `GOOGLE_SERVICE_ACCOUNT_JSON`: secreto de una cuenta de servicio con permisos de lectura de las hojas necesarias.
- `GOOGLE_CLIENT_ID`: cliente OAuth utilizado para validar tokens de Google.
- `DATABASE_MIGRATION_TOKEN`: secreto temporal, requerido solo para operaciones de migración.
- `PERIODO_MATRICULAS`, `PERIODO_OPERATIVO`, IDs de Sheets y dominios/orígenes: variables no secretas.

No incluir secretos en Git ni en variables `VITE_*`. Restringir orígenes permitidos y mantener las rutas `/api/*` protegidas por la autenticación y autorización del Worker.

## Sincronización de datos operativa

Durante las pruebas, el Cron `*/10 * * * *` sincroniza cada diez minutos catálogos, el período de matrículas y los tres libros curriculares configurados. Al terminar las pruebas, restaurar `0 */6 * * *`. El proceso valida la forma de las filas y duplicados antes de abrir una transacción PostgreSQL. Los registros ausentes se marcan inactivos en lugar de eliminarse, y los errores provocan rollback.

`cntxt.courses.course_name` se sincroniza exclusivamente desde la columna `Asignatura` de matrículas. `AsignaturaSinonimo` se conserva en `cntxt.courses.course_alias` para mostrar al docente cuando existe. La sincronización curricular actualiza `cntxt.curricula` y URA/ERA/IRA, pero no reemplaza el nombre del curso. El correo docente se sincroniza exclusivamente desde `EmailInstitucionalDocente`; la columna `EmailDocente` solo forma parte de la validación de encabezados, no se solicita en la lectura selectiva ni se usa como fallback. El campo se llama `teacher_email_institutional` en PostgreSQL y `emailDocenteInstitucional` en API/contratos.

La migración 005 renombra columnas descriptivas genéricas para explicitar su entidad (`course_name`, `teacher_first_name`, `student_first_name`, `project_title`, entre otras). La migración 006 renombra las columnas de correo docente como institucionales y vacía los correos antiguos de docentes y grupos porque podrían proceder de `EmailDocente`; la siguiente sincronización los repuebla desde `EmailInstitucionalDocente`. Conserva el correo de los snapshots de proyectos, que se registra desde la cuenta autenticada al guardar. Los nombres de tablas y las claves (`student_id`, `group_id`, `project_id`) se mantienen.

## TLS

La conectividad actual usa la configuración existente de Workers VPC Service y una excepción de verificación TLS por un certificado PostgreSQL autofirmado. No se cambia como parte rutinaria de esta implementación; reemplazar el certificado y restablecer la validación es una mejora de seguridad pendiente.

## Publicación

No desplegar a producción hasta completar: permisos del esquema, aplicación de migraciones, verificación de fuentes `_cf` y reconciliación de proyectos, pruebas con PostgreSQL y autorización del origen OAuth.

Validación local previa:

```bash
npm run typecheck
npm test
npm run build
npm run deploy:dry-run -w @cntxt/worker
```

El despliegue de Pages no es automático. Para aplicar las migraciones 005 y 006 se desplegó un Worker temporal de migración, que se eliminó después de la verificación. El Worker operativo `cntxt-api` está en la versión `412c8946-dfcf-4fbb-9dd2-33433a4d509e`; no se desplegó Pages ni se hicieron commits o pushes. Una segunda llamada `apply` inmediata devolvió `column "email" does not exist` pese a que la verificación posterior encontró las migraciones 1–6 en el registro; investigar esa anomalía antes de volver a ejecutar `apply`.
