# Autenticación y autorización

## Autenticación

El frontend usa Google Identity Services y envía el ID token como Bearer token. El Worker valida firma mediante JWKS de Google, issuer, audiencia, expiración, `email_verified` y el dominio configurado (`pascualbravo.edu.co`). La identidad se deriva exclusivamente de los claims verificados; el servidor no confía en un email enviado por el cliente.

La ruta `GET /api/auth/me` requiere la misma autenticación. Los datos administrativos de Sheets se leen con una cuenta de servicio configurada como secreto del Worker; sus credenciales nunca se entregan al navegador.

## Autorización por recurso

- El contexto lista únicamente grupos activos asignados al email autenticado en el período de matrícula.
- Leer matrícula o proyecto requiere comprobar la pertenencia docente-grupo dentro de PostgreSQL.
- Guardar proyecto repite la misma verificación dentro de la transacción de escritura.
- Las búsquedas de cursos de integración devuelven solo campos necesarios para identificar grupos y docentes.

## Estado de validación

La lógica de autenticación y autorización está implementada en el Worker, pero requiere pruebas con el cliente OAuth institucional y un entorno habilitado. La conexión PostgreSQL fue comprobada previamente por Hyperdrive; la aplicación no pudo instalar su esquema debido a permisos insuficientes del rol. No desplegar a producción hasta validar ambos componentes.

## Operación segura

Configurar `GOOGLE_CLIENT_ID`, los orígenes autorizados y los secretos en el entorno de Cloudflare. No guardar claves privadas ni tokens en el repositorio o el bundle frontend. Mantener mínimo privilegio para la cuenta de Sheets y para `app_user`; el acceso a operaciones de migración requiere además `ENVIRONMENT=migration` y un secreto de corta duración.
