# Riesgos de migración

| ID | Severidad | Descripción | Evidencia | Impacto | Mitigación candidata | Estado |
|---|---|---|---|---|---|---|
| R-01 | CRÍTICO | Pérdida o suplantación de identidad al reemplazar `Session`. | `Código.js` usa `Session.getActiveUser().getEmail()`. | Acceso cruzado a grupos/proyectos. | Diseñar y probar OIDC/sesión; validar claims en servidor. | BLOCKED: falta decisión de identidad |
| R-02 | CRÍTICO | Exposición o uso incorrecto de credenciales Firestore/Sheets. | OAuth token Apps Script; clave privada leída desde Script Properties. | Acceso total o interrupción de servicio. | Secrets manager, mínimo privilegio, rotación y auditoría. | BLOCKED |
| R-03 | CRÍTICO | Cambio accidental del modelo Firestore/IDs/campos. | IDs y snake_case construidos manualmente. | Datos ilegibles, duplicados o pérdida de continuidad. | Pruebas de contrato y catálogo de campos observado. | TODO |
| R-04 | ALTO | Sobrescritura concurrente de proyectos. | Lectura previa + PATCH; no se observa `LockService`/ETag. | Pérdida silenciosa de cambios. | Control de versión, transacción/ETag o política explícita. | TODO |
| R-05 | ALTO | Caché stale o cache stampede tras cambio de runtime. | TTL 300 s, versión de matrícula en Properties. | UI inconsistente y carga excesiva. | Definir TTL, invalidación, claves, fallos y concurrencia. | TODO |
| R-06 | ALTO | CORS/CSRF y cookies no definidos para API nueva. | Hoy el RPC vive dentro de Apps Script. | Requests no autorizados o frontend inoperable. | Diseñar origen, tokens, CSRF y preflight. | BLOCKED |
| R-07 | ALTO | Google APIs/Sheets no disponibles desde Worker sin rediseño de auth. | `SpreadsheetApp`, `ScriptApp`, `UrlFetchApp`. | Sin sincronización de matrícula/catálogos. | Evaluar Sheets API y job temporal. | TODO |
| R-08 | ALTO | Triggers reales no visibles en el repositorio. | No hay archivos de triggers; consola Apps Script no auditada. | Procesos administrativos omitidos. | Inventariar triggers y horarios en entorno real. | BLOCKED |
| R-09 | MEDIO | HtmlService/includes no existen en frontend estático. | `<?!= include(...) ?>`, `google.script.run`. | Página incompleta o rutas rotas. | Inventario de assets y pruebas E2E. | TODO |
| R-10 | MEDIO | Datos personales de estudiantes en respuestas, caché y sessionStorage. | Matrícula incluye identificación, emails, teléfonos y dirección. | Exposición/compliance. | Clasificar datos, minimizar respuesta, revisar retención y logs. | TODO |
| R-11 | MEDIO | Diferencias de zona horaria/serialización de fechas. | Manifest `America/Bogota`; Firestore timestamps y `toISOString`. | Fechas de autorización/actualización incorrectas. | Casos de prueba con zona horaria explícita. | TODO |
| R-12 | MEDIO | Errores silenciosos en borradores frontend. | `catch` retorna sin informar en `sessionStorage`. | Pérdida de trabajo local. | Decidir equivalencia y telemetría. | TODO |
| R-13 | MEDIO | Límites de payload, lotes y Firestore. | Batches de 500; `pageSize` 3000/300. | Fallos parciales o timeout. | Medir producción, paginar y hacer operaciones reintentables. | TODO |
| R-14 | BAJO | CDN externo Bootstrap/banner. | URLs jsDelivr y Googleusercontent. | UI degradada si CDN falla. | Política de assets/CSP y fallback. | TODO |
| R-15 | BAJO | Dependencia de encabezados exactos de Sheets. | 27 columnas en orden fijo. | Sincronización bloqueada ante cambio fuente. | Contrato/versionado de fuente y monitoreo. | TODO |

`UNKNOWN` Severidades son valoración de migración basada en código, no un análisis de producción, pentest ni revisión de reglas Firestore.
