# Matriz de migración preliminar

**Estado:** inventario y candidatos, sin decisiones definitivas.

| ID | Sistema actual | Dependencia | Función/archivo | Destino candidato | Complejidad | Riesgo | Decisión pendiente |
|---|---|---|---|---|---|---|---|
| M-01 | Web App | HtmlService/template | `WebApp.js`, `Index.html` | frontend estático / React / TS | Alta | Alto | estrategia de composición y URL |
| M-02 | RPC navegador | `google.script.run` | 7 llamadas HTML | HTTP/JSON Worker | Alta | Crítico | contrato, errores, CORS y auth |
| M-03 | Identidad | `Session` + dominio | `Código.js` | OIDC/Google Identity o Apps Script temporal | Alta | Crítico | proveedor y claims |
| M-04 | Catálogos | Firestore + CacheService | `obtenerDatosEstaticos` | Worker + Firestore + cache pendiente | Media | Alto | cache/invalidation |
| M-05 | Currículos | Firestore + CacheService | `obtenerCurriculoPorCurso` | Worker + Firestore | Media | Medio | 404, índices y TTL |
| M-06 | Matrícula | Sheets + Firestore REST | `sincronizarMatriculasDesdeSheets` | Google Sheets API/job/Apps Script temporal | Alta | Crítico | credenciales, schedule y atomicidad |
| M-07 | Grupos/estudiantes | Firestore + Session | contexto/estudiantes | Worker + Firestore | Alta | Alto | autorización por grupo y datos personales |
| M-08 | Proyectos | Firestore PATCH + CacheService | guardar/obtener proyecto | Worker + Firestore | Alta | Crítico | concurrencia/idempotencia/versiones |
| M-09 | Búsqueda PIA | Firestore `runQuery` | `buscarCursosIntegracion` | Worker + Firestore | Media | Medio | índices, límites y paginación |
| M-10 | Exportación | PropertiesService + JWT RSA + Sheets | `exportprojects.js` | job Worker/GitHub/Apps Script temporal | Alta | Crítico | custodia de clave y permisos |
| M-11 | Fuentes de catálogo | SpreadsheetApp | `sincronizarCatalogosDesdeSheets` | Sheets API o permanencia temporal | Media | Alto | frecuencia y fuente maestra |
| M-12 | Caché | CacheService + Script Properties | funciones de lectura/matrícula | KV/Cache API/Durable Objects/propio | Media | Alto | TTL, invalidación y stampede |
| M-13 | Borradores | `sessionStorage` | `NucleoFrontend.html` | frontend estático/sessionStorage | Baja | Medio | privacidad y compatibilidad |
| M-14 | Estilos/UI | Bootstrap CDN + CSS | `Index.html`, `style.html` | frontend estático/CDN | Baja | Bajo | conservar o empaquetar |
| M-15 | Firestore | REST API | todas las rutas | Firestore existente | Media | Crítico | credencial y reglas; no D1 en Fase 0 |
| M-16 | Manifest/deploy | Apps Script/clasp | `appsscript.json`, `.clasp.json` | configuración Cloudflare pendiente | Media | Alto | entorno, secretos y rollback |

`CONFIRMED` La matriz no convierte automáticamente Apps Script en Worker: varias funciones dependen de Sheets, sesión, OAuth, caché o administración y podrían permanecer temporalmente en Apps Script.
