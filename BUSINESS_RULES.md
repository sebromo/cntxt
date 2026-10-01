# Reglas de negocio observadas

**No se evalúa si son correctas.** Las reglas se extraen del código actual y deben preservarse o decidirse explícitamente.

| ID | Regla | Ubicación | Datos | Tipo | Estado |
|---|---|---|---|---|---|
| BR-01 | Solo correo con dominio `pascualbravo.edu.co` | `Código.js`, contexto/estudiantes/guardado | email | autorización | explícita |
| BR-02 | El usuario debe tener grupos asignados en matrícula | `obtenerContextoUsuario` | matrícula, email docente | autorización/flujo | explícita |
| BR-03 | Un grupo consultado debe pertenecer al docente autenticado | `consultarDocenteYGrupo_` y consumidores | grupo, email | autorización/integridad | explícita |
| BR-04 | Debe existir `idGrupo` | `guardarProyectoAula` | payload | validación | explícita |
| BR-05 | Debe aceptarse tratamiento de datos | `guardarProyectoAula` | `autorizacionDatos` | autorización/flujo | explícita |
| BR-06 | Título y enunciado generales no pueden estar vacíos | guardado | texto | validación | explícita |
| BR-07 | Debe haber al menos un IRA | guardado | `listaIras` | validación | explícita |
| BR-08 | Evidencias, líneas y agenda requieren al menos un ID válido | guardado + catálogos | arrays de IDs | validación/integridad | explícita |
| BR-09 | Modalidad única y detalle obligatorio | guardado | modalidad/detalle | validación | explícita |
| BR-10 | Debe existir al menos un proyecto específico | guardado | `listaProyectos` | validación | explícita |
| BR-11 | Número de proyecto entero entre 1 y 999 y no repetido | guardado | `numeroProyecto` | integridad | explícita |
| BR-12 | Título de cada equipo es obligatorio | guardado | proyecto | validación | explícita |
| BR-13 | Tipo de equipo solo `PA` o `PIA` | guardado | `tipoProyecto`/`esPia` | validación | explícita |
| BR-14 | Cada equipo requiere al menos un contexto válido | guardado + catálogo | contexto | validación/integridad | explícita |
| BR-15 | PIA requiere al menos una integración | guardado | integraciones | validación/flujo | explícita |
| BR-16 | Cada equipo requiere al menos un estudiante | guardado | estudiantes | validación | explícita |
| BR-17 | Estudiante debe estar matriculado en el grupo | `validarEstudiantesDelGrupo` | cédula, grupo | autorización/integridad | explícita |
| BR-18 | Un estudiante no puede pertenecer a dos equipos | guardado | cédula | integridad | explícita |
| BR-19 | `equipoNumero` debe coincidir con número del proyecto | guardado | equipo/proyecto | integridad | explícita |
| BR-20 | ID de proyecto se forma con período, docente, curso y grupo | guardado/lectura | identificadores | persistencia | explícita |
| BR-21 | Estado de proyecto guardado es `Enviado` | `guardarProyectoAula` | estado | persistencia | explícita |
| BR-22 | Se conserva `fecha_creacion` si el documento existente tiene timestamp | guardado | fechas | persistencia | explícita |
| BR-23 | Matrícula solo procesa el período configurado | sincronización matrícula | `Periodo` | flujo | explícita |
| BR-24 | Matrícula exige 27 encabezados exactos y orden fijo | sincronización matrícula | Sheets | integridad | explícita |
| BR-25 | Código de curso funcional usa código antes de ` - ` en `AsignaturaSinonimo` si existe; si no, `CodigoInterno` | sincronización matrícula | columnas Sheets | cálculo | explícita |
| BR-26 | Grupo se conserva como texto y forma `codigoCursoFuncional-numeroGrupo` | sincronización matrícula | curso/grupo | cálculo | explícita |
| BR-27 | Sincronización elimina grupos Firestore ausentes en la fuente del período | sincronización matrícula | documentos | persistencia | explícita |
| BR-28 | Caché usa TTL de 300 segundos y versión para matrícula | múltiples funciones | cache/properties | rendimiento | explícita |

## Hallazgos y decisiones pendientes

- `HALLAZGO` Las validaciones de formulario aparecen en frontend y backend; la duplicación debe inventariarse antes de eliminar cualquiera.
- `HALLAZGO` Hay nombres con convenciones distintas: `ModalidadMuestra`, `listaIras`/`iras`, camelCase en payload y snake_case en Firestore.
- `RIESGO` Cambiar IDs, mayúsculas, strings de grupo o fechas puede romper consultas, cruces y exportaciones.
- `UNKNOWN` No hay reglas explícitas de estados distintos de `Enviado`, transición, edición posterior o cierre de período.
- `UNKNOWN` No se puede confirmar si catálogos contienen IDs únicos en la fuente real.
