# Dependencias de Google Apps Script

**Estado:** inventario estático Fase 0. No se implementan reemplazos.

| API / mecanismo | Ubicación | Finalidad y contrato observado | Alternativa candidata | Decisión |
|---|---|---|---|---|
| `HtmlService` | `WebApp.js`, `Index.html` | Sirve y evalúa templates; `include()` compone HTML/JS/CSS. | Frontend estático, React/TypeScript u otra composición de assets. | Pendiente; requiere separar presentación de templating. |
| `google.script.run` | `AutenticacionFrontend.html`, `EstudiantesFrontend.html`, `PrincipalFrontend.html` | RPC asíncrono frontend -> funciones globales Apps Script. | `fetch` HTTP/JSON hacia API. | Pendiente; contratos deben estabilizarse. |
| `Session.getActiveUser()` | `Código.js` | Obtiene email del usuario para identidad y autorización. | OIDC/Google Identity, sesión propia o permanecer temporalmente en Apps Script. | Pendiente crítico. |
| `UrlFetchApp` | `Código.js`, `exportprojects.js` | Llamadas Firestore REST y token OAuth/JWT. | `fetch` del Worker, Google APIs, servicio intermedio. | Pendiente; revisar credenciales y scopes. |
| `ScriptApp.getOAuthToken()` | `Código.js` | Bearer para Firestore REST bajo scopes del manifest. | OAuth service account, Workload Identity, credencial gestionada o puente Apps Script. | Pendiente crítico. |
| `SpreadsheetApp` | `Código.js`, `exportprojects.js` | Lectura de catálogo/matrícula y escritura de exportaciones. | Google Sheets API, job externo o permanencia temporal. | Pendiente; documentar frecuencia y permisos. |
| `CacheService.getScriptCache()` | `Código.js` | Cache compartida de catálogos, matrícula, grupos, currículo y proyecto; TTL 300 s. | KV, Cache API, Durable Objects, cache propia. | Decisión pendiente, no asumir KV. |
| `PropertiesService.getScriptProperties()` | `Código.js`, `exportprojects.js` | Versión de caché matrícula y clave privada de cuenta de servicio. | Secrets/vars del proveedor, almacenamiento seguro. | Pendiente; rotación y alcance deben investigarse. |
| `Utilities.base64EncodeWebSafe` | `exportprojects.js` | Construcción de JWT de cuenta de servicio. | Librería/runtime criptográfico del Worker, Google auth gestionado. | Pendiente; validar soporte y modelo de secretos. |
| `Utilities.computeRsaSha256Signature` | `exportprojects.js` | Firma RSA-SHA256 del JWT. | Web Crypto API o servicio de identidad. | Pendiente; no traducir literalmente sin verificar formato. |
| `ContentService` | Búsqueda estática | No observado en código. | N/A | `UNKNOWN` si existe en otro despliegue. |
| `DriveApp`, `GmailApp`, `MailApp`, `LockService`, `ScriptApp` triggers | Búsqueda estática | No observado, salvo `ScriptApp.getOAuthToken`. | N/A o alternativa por decidir. | `UNKNOWN` para triggers instalados en consola; APIs no observadas. |

## Manifest y configuración

`CONFIRMED` `appsscript.json` declara runtime V8, zona horaria `America/Bogota`, logging Stackdriver, acceso de Web App `DOMAIN`, ejecución como usuario que despliega y scopes para datastore, requests externos, spreadsheets y email del usuario.

`CONFIRMED` `.clasp.json` contiene `scriptId` y extensiones `.js`, `.html`, `.json`; es metadata de despliegue Apps Script.

`UNKNOWN` No se puede confirmar solo desde archivos si el manifest refleja todos los permisos efectivos del proyecto desplegado o si hay scopes añadidos por servicios avanzados.

## Dependencias que no son trasladables literalmente

1. `google.script.run` depende del RPC y serialización de Apps Script; la API futura necesita contratos HTTP, códigos de estado, CORS y sesión.
2. `HtmlService` evalúa plantillas en servidor y proporciona `base target="_top"`; un frontend estático no recibe automáticamente `include()` ni contexto de Apps Script.
3. `Session` y `ScriptApp.getOAuthToken()` dependen del contexto de ejecución y autorización de Google.
4. `CacheService` y `PropertiesService` tienen alcance, persistencia y permisos propios de Apps Script.
5. `SpreadsheetApp` y sus objetos `Spreadsheet`/`Sheet` no son compatibles con el runtime de un Worker.
6. La firma RSA de `Utilities` debe rediseñarse alrededor de gestión de claves, no copiarse sin validar.

Información necesaria antes de sustituirlas: despliegues reales, usuarios, permisos, frecuencia, latencia, volúmenes, tolerancia a datos stale, rotación de credenciales, reglas Firestore y requisitos de seguridad.
