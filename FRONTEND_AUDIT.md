# Auditoría del frontend

## Estructura

`CONFIRMED` `Index.html` es la página raíz. Usa Bootstrap 5.3.0 desde jsDelivr, un banner remoto de Googleusercontent, `include('style')` y `include('scripts')`. `scripts.html` incluye ocho templates HTML.

| Archivo | Responsabilidad observada |
|---|---|
| `Index.html` | Contenedor, identificación visual, tabla de cursos/grupos, carga de Bootstrap. |
| `AutenticacionFrontend.html` | Llama `obtenerContextoUsuario`, muestra docente, cursos y grupos. |
| `EstudiantesFrontend.html` | Llama `obtenerEstudiantesDelGrupo` y mantiene estudiantes disponibles. |
| `PrincipalFrontend.html` | Selección de grupo, cargas paralelas, formulario, búsqueda de integración, guardado. |
| `NucleoFrontend.html` | Estado global y borradores por grupo en `sessionStorage`. |
| `CargaProyectoFrontend.html` | Campos/componentes de carga de proyectos específicos. |
| `DisponibilidadEstudiantesFrontend.html` | Interfaz de disponibilidad de estudiantes según código incluido. |
| `IrasFrontend.html` | Render/carga de indicadores IRA. |
| `AyudasFrontend.html` | Ayudas y modales. |
| `style.html` | CSS propio. |

`CONFIRMED` No hay React, TypeScript, bundler ni componentes compilados observados. El frontend es HTML + JavaScript vanilla + Bootstrap.

## Llamadas RPC completas

| ID | Archivo y punto | Función | Entrada | Salida consumida | Lectura/escritura | Dependencias |
|---|---|---|---|---|---|---|
| RPC-01 | `AutenticacionFrontend.html` | `obtenerContextoUsuario()` | Ninguna | `{status, message?, docente, grupos}` | Lectura/contexto | `Session`, Firestore matrícula, cache grupos |
| RPC-02 | `EstudiantesFrontend.html` | `obtenerEstudiantesDelGrupo(idGrupo)` | `idGrupo` | `{status, message?, estudiantes}` | Lectura | `Session`, autorización grupo, Firestore matrícula, cache matrícula |
| RPC-03 | `PrincipalFrontend.html` | `obtenerCurriculoPorCurso(codCurso)` | código curso | objeto currículo o `null` | Lectura | Firestore currículo, cache currículo |
| RPC-04 | `PrincipalFrontend.html` | `obtenerDatosEstaticos()` | Ninguna | `{status, seis arrays de catálogos}` | Lectura | Firestore configuración, cache catálogos |
| RPC-05 | `PrincipalFrontend.html` | `obtenerProyectoPorGrupo(idGrupo)` | `idGrupo` | `{status, existe, proyecto}` | Lectura | `Session`, autorización grupo, Firestore proyecto, cache proyecto |
| RPC-06 | `PrincipalFrontend.html` | `buscarCursosIntegracion(criterio)` | texto de búsqueda | `{status, cursos}` | Lectura | Firestore `runQuery`, búsqueda por prefijo |
| RPC-07 | `PrincipalFrontend.html` | `guardarProyectoAula(payload)` | payload completo del formulario | respuesta de guardado con estado/ID según código | Escritura | `Session`, matrícula, catálogos, Firestore PATCH, invalidación cache |

`CONFIRMED` Las RPC tienen `withSuccessHandler` y `withFailureHandler`. Las cargas de currículo, catálogos y estudiantes se inician en paralelo al activar un grupo. `solicitudGrupoActual` evita aplicar respuestas viejas; esto es una dependencia funcional al rediseñar la API/UI.

## Estado y persistencia cliente

- `CONFIRMED` Variables globales mantienen curso, currículo, estudiantes, IRA manuales y catálogo.
- `CONFIRMED` `sessionStorage` guarda un borrador por `idGrupo` bajo una clave prefijada. Guarda autorización, texto, catálogos, IRA manuales y proyectos.
- `CONFIRMED` Se eliminan/restauran borradores mediante eventos `input` y `change`.
- `UNKNOWN` Política de privacidad/retención del borrador, comportamiento con varios tabs y límite efectivo del navegador.
- `CONFIRMED` No se observaron cookies propias ni `google.script.url`.

## Validación y errores

`CONFIRMED` Hay validación de formulario en frontend y validación extensa duplicada en backend. Los errores de RPC se muestran en mensajes de UI y se restauran botones/estado.

`RISK` La equivalencia futura debe conservar la distinción entre error de transporte, error de autenticación/autorización, respuesta de negocio `{status: "ERROR"}` y respuestas `null`/`404`.

## Dependencias de HtmlService

- `<?!= include('style'); ?>` y `<?!= include('scripts'); ?>` requieren evaluación server-side.
- `<base target="_top">` depende del contenedor Web App.
- `google.script.run` no existe fuera de Apps Script.
- URLs externas: Bootstrap CDN y banner Googleusercontent.
- `CONFIRMED` No se observan variables `<?= ... ?>` de datos dinámicos; sí inclusiones `<?!= ... ?>`.
