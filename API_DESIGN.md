# Diseño preliminar de API

La implementación nueva usa estos endpoints como contrato inicial. El contrato aún requiere validación de integración en staging.

| ID | Función actual | Método/ruta candidato | Entrada | Salida observada | Auth/authz | Efectos/Google | Preguntas |
|---|---|---|---|---|---|---|---|
| API-01 | `obtenerContextoUsuario` | `GET /api/contexto` | identidad de sesión, no body | docente + grupos o error | identidad + dominio + grupos asignados | Firestore matrícula/cache | ¿La identidad se obtiene por OIDC? ¿Qué status HTTP? |
| API-02 | `obtenerEstudiantesDelGrupo` | `GET /api/grupos/:idGrupo/estudiantes` | `idGrupo` | array estudiantes | usuario asignado al grupo | Firestore matrícula/cache | ¿Se exponen datos personales completos? |
| API-03 | `obtenerCurriculoPorCurso` | `GET /api/curriculos/:codigoCurso` | path | currículo o ausencia | autenticación; alcance pendiente | Firestore currículo/cache | ¿404 o payload nulo? |
| API-04 | `obtenerDatosEstaticos` | `GET /api/catalogos` | ninguno | seis arrays y status | autenticación pendiente | Firestore configuración/cache | ¿Versionado/invalidation requerido? |
| API-05 | `obtenerProyectoPorGrupo` | `GET /api/grupos/:idGrupo/proyecto` | path | existe/proyecto | usuario asignado al grupo | Firestore proyecto/cache | ¿ETag/versionado para evitar overwrite? |
| API-06 | `buscarCursosIntegracion` | `GET /api/cursos/integracion?q=...` | criterio | cursos | autenticación y alcance pendiente | Firestore query | ¿Límite, paginación e índices? |
| API-07 | `guardarProyectoAula` | `PUT /api/grupos/:idGrupo/proyecto` o `POST` | JSON payload completo | status, ID, mensaje, actualizado según implementación | identidad + grupo + reglas de payload | Firestore PATCH/cache | ¿Idempotencia, concurrencia y versionado? |

## Implementación actual

El Worker implementa `GET /health`, `GET /api/auth/me`, `GET /api/contexto`, `GET /api/catalogos`, `GET /api/curriculos/:codigoCurso`, `GET /api/grupos/:idGrupo/estudiantes`, `GET /api/grupos/:idGrupo/proyecto`, `PUT /api/grupos/:idGrupo/proyecto` y `GET /api/cursos/integracion?q=...`. Las rutas `/api/*` usan Bearer Google ID token y devuelven errores HTTP estructurados.

## Contratos que deben preservarse

- `CONFIRMED` El backend actual distingue respuestas estructuradas `{status: "SUCCESS"}`/`{status: "ERROR"}` de excepciones capturadas por `withFailureHandler`.
- `CONFIRMED` Currículo inexistente retorna `null`; proyecto inexistente retorna `{status: "SUCCESS", existe: false, proyecto: null}`.
- `CONFIRMED` Guardado recibe objeto con grupo, autorización, campos generales, catálogos y equipos/estudiantes.
- `CONFIRMED` La persistencia usa snake_case en Firestore aunque parte del payload/UI use camelCase.

## Fuera de este diseño preliminar

Las funciones de sincronización Sheets -> Firestore y exportación Firestore -> Sheets no se exponen como RPC frontend. Podrían ser jobs administrativos o permanecer temporalmente en Apps Script; no se decide aquí.

`UNKNOWN` No se conocen consumidores externos, requisitos de compatibilidad, límites de payload, paginación requerida por producción, CORS esperado, formato de errores institucional ni SLA.
