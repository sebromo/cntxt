# Autenticación y autorización

## Lo que sabemos

### Identidad

`CONFIRMED` Las funciones de negocio obtienen `Session.getActiveUser().getEmail()` y normalizan el correo con trim/lowercase. El manifest declara `userinfo.email` y la Web App tiene acceso `DOMAIN`.

`CONFIRMED` Se acepta únicamente un correo que termine en `@pascualbravo.edu.co`, según `DOMINIO_INSTITUCIONAL`. `obtenerContextoUsuario` devuelve docente y grupos consultados por email institucional.

`CONFIRMED` El acceso a la Web App está configurado como `DOMAIN`; esto es una restricción de despliegue, no una prueba completa de autorización por operación.

### Autorización

`CONFIRMED` `consultarGruposDocente_` filtra matrícula por `docente.emailInstitucionalDocente`. `consultarDocenteYGrupo_` se usa para comprobar que el grupo corresponde al usuario en carga de estudiantes, lectura de proyecto y guardado.

`CONFIRMED` `guardarProyectoAula` valida dominio, grupo asignado, autorización de datos, catálogos, matrícula y estructura del payload antes de escribir.

`CONFIRMED` El frontend oculta/muestra secciones según respuestas, pero el backend también realiza controles esenciales. No se observa una lista de roles explícita ni Firebase Auth.

### Servicios y credenciales

`CONFIRMED` Firestore se accede con `ScriptApp.getOAuthToken()` en el backend principal. `exportprojects.js` usa una cuenta de servicio y obtiene su clave privada desde Script Properties para firmar JWT.

`UNKNOWN` MFA, grupos institucionales, roles administrativos, permisos de edición de Sheets/Properties, reglas de Firestore, revocación, auditoría y comportamiento de `Session` en todos los modos de despliegue.

## Hallazgos para migración

- `HALLAZGO` La identidad depende del contexto Apps Script y no viaja explícitamente como token en `google.script.run`.
- `RIESGO ALTO` Un Worker deberá validar tokens/sesión en cada endpoint; no puede confiar en un email enviado por el navegador.
- `RIESGO MEDIO` El sufijo de dominio por sí solo no demuestra que una cuenta esté autorizada para un grupo; debe conservarse la consulta de pertenencia.
- `DECISIÓN PENDIENTE` OIDC/Google Identity, sesión propia, proxy temporal hacia Apps Script o solución institucional.
- `DECISIÓN PENDIENTE` Tratamiento separado para funciones administrativas de exportación y sincronización.

## Implementación nueva

`PARTIAL` El Worker valida Google ID tokens con JWKS de Google usando issuer, audience, expiración, correo verificado y dominio institucional. El frontend inicia Google Identity Services y conserva el token únicamente en `sessionStorage` para el flujo de la sesión. El Worker nunca entrega credenciales administrativas al navegador.

`BLOCKED` La implementación no puede probarse contra Google hasta configurar `GOOGLE_CLIENT_ID`, consent screen, orígenes autorizados y un entorno de staging.

## Lo que debemos decidir en Fase 1

1. Proveedor de identidad y formato de claims.
2. Cómo representar email, identificador docente, período y pertenencia a grupo.
3. Autorización por recurso: lectura de matrícula, proyecto propio, catálogos y búsqueda de integración.
4. Gestión y rotación de credenciales Google/Firestore.
5. Política de CORS, CSRF, expiración, revocación y logging.
6. Si las sincronizaciones administrativas permanecen temporalmente en Apps Script.
