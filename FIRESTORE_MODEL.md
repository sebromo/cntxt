# Modelo observado de Firestore

**Alcance:** únicamente estructura derivada del código; Firestore no fue consultado ni modificado. Firestore es schemaless: los campos listados no constituyen un esquema garantizado.

## Proyecto y base

- `CONFIRMED` Proyecto configurado: `celtic-origin-508311-g0` en `Configuracion.js` y `exportprojects.js`.
- `CONFIRMED` Base usada en URLs: `(default)`.
- `CONFIRMED` Acceso observado: Firestore REST mediante `UrlFetchApp`.
- `UNKNOWN` Reglas Firestore, índices, documentos históricos, tamaño y datos reales.

## Colecciones y operaciones

El código Apps Script existente conserva y continúa usando las colecciones originales (`configuracion`, `curriculos`, `matriculas` y `proyectos_aula`). El Worker Cloudflare no las lee ni las escribe: usa exclusivamente las colecciones aisladas con sufijo `_cf`.

| Colección/ruta | Operaciones observadas | Funciones | Campos observados | Relaciones/observaciones |
|---|---|---|---|---|
| `/configuracion/catalogos` | Legacy Apps Script | `obtenerDatosEstaticos`, `sincronizarCatalogosDesdeSheets` | Catálogos | Se conserva intacta para la aplicación anterior. |
| `/configuracion_cf/catalogos` | GET Worker | `CntxtRepository.catalogs` | Catálogos | Colección aislada para la nueva aplicación. |
| `/matriculas/{periodo}/grupos/{idGrupo}` | Legacy Apps Script | Sincronización y lectura original | Matrícula | Se conserva intacta para la aplicación anterior. |
| `/matriculas_cf/{periodo}/grupos/{idGrupo}` | GET/runQuery Worker | `CntxtRepository` | Matrícula | Colección aislada para la nueva aplicación. |
| `/proyectos_aula/{documentId}` | Legacy Apps Script | Guardado, lectura y exportación original | Proyecto de aula | Se conserva intacta para la aplicación anterior. |
| `/proyectos_aula_cf/{documentId}` | GET; PATCH Worker | `CntxtRepository` | Proyecto de aula | Colección aislada para la nueva aplicación. |
| `/curriculos/{codigoCurso}` | Legacy Apps Script | Lectura y exportación original | Currículo | Se conserva intacta para la aplicación anterior. |
| `/curriculos_cf/{codigoCurso}` | GET Worker | `CntxtRepository.curriculum` | Currículo | Colección aislada para la nueva aplicación. |

## `/configuracion/catalogos`

`OBSERVED` Los elementos de catálogo tienen al menos `id` y `nombre`; las líneas también usan `grupoInv`. La sincronización agrega fuente, archivo y fecha bajo `sincronizacion` según el código de construcción. La salida para frontend renombra las claves a `EvidenciasProducto`, `EvidenciasDesempeno`, `ModalidadesMuestra`, `LineasInvestigacion`, `AgendaCTEIEx`, `ContextoProyectos`.

`OPTIONAL/INFERRED` El backend tolera arrays ausentes convirtiéndolos en `[]`; eso indica campos esperados pero opcionales desde la perspectiva de lectura, no un esquema obligatorio.

## `/matriculas`

`OBSERVED` El período operativo de código es `20262` en el clon. La sincronización lee 27 encabezados exactos desde Sheets y agrupa registros por `idGrupo`.

`OBSERVED` Objeto de grupo:

- grupo: `periodo` number, `idGrupo` string, `codigoCursoFuncional` string, `numeroGrupo` string;
- `curso`: `codigoInterno`, `asignatura`, `asignaturaSinonimo`, `jornada`, `horario`;
- `docente`: identificación, apellidos, nombres, email personal, email institucional;
- `estudiantes`: objetos con identificación, nombres, apellidos, emails, teléfonos, dirección, estado, programa, convenio y departamento;
- `totalEstudiantes` number;
- `sincronizacion`: fuente, período y fecha.

`CONFIRMED` La sincronización elimina documentos existentes que no aparecen en el conjunto esperado y escribe grupos en lotes de 500. No usa transacción.

## `/proyectos_aula`

`OBSERVED` Campos construidos por `guardarProyectoAula`: `id_proyecto_aula`, `periodo`, `id_grupo`, `autorizacion_datos`, `fecha_autorizacion_datos`, `codigo_curso`, `numero_grupo`, `id_docente`, `nombre_docente`, `apellido_docente`, `email_docente`, `programa` (se escribe `null`), `titulo`, `enunciado`, `estado` (`Enviado`), `fecha_creacion`, `fecha_actualizacion`, `iras`, `listaEvidenciasProducto`, `listaEvidenciasDesempeno`, `ModalidadMuestra`, `detalle_modalidad_muestra`, `listaLineasInvest`, `listaAgendaCteiEx`, `proyectos`.

`OBSERVED` Cada elemento de `proyectos` contiene `numero_proyecto`, `titulo`, `contexto`, `tipo_proyecto` (`PA`/`PIA`), `es_pia`, `integraciones` y `estudiantes`. Los estudiantes contienen `cedula` y `equipo_numero`; las integraciones contienen `idGrupo`, `asignatura`, `nombresDeDocente`, `apellidosDeDocente`.

`INFERRED` El documento representa un proyecto de aula por grupo/docente/curso, pero el identificador también depende del período y no se garantiza unicidad histórica fuera de esa fórmula.

## Accesos, consistencia y desconocidos

- `CONFIRMED` No se observan transacciones Firestore.
- `CONFIRMED` La escritura de proyecto es lectura previa + PATCH completo.
- `CONFIRMED` Sincronización matrícula usa commits batch de hasta 500 y eliminación posterior.
- `UNKNOWN` Índices necesarios para `runQuery`; dependen del despliegue real y de los filtros observados.
- `UNKNOWN` Campos heredados, documentos históricos y variantes no consumidas por el código actual.
- `UNKNOWN` Si las rutas se contienen en reglas de seguridad para evitar acceso cruzado.
