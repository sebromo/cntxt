# Estrategia de pruebas futura

## Estado del repositorio

`CONFIRMED` No se observan archivos ni comandos de tests. No se implementan pruebas en Fase 0.

## Equivalencia funcional

Construir fixtures anonimizados y comparar aplicación actual vs. migrada para:

1. `obtenerContextoUsuario`: dominio válido, dominio inválido, usuario sin grupos, grupos múltiples.
2. `obtenerEstudiantesDelGrupo`: grupo propio, grupo ajeno, grupo inexistente, matrícula vacía.
3. `obtenerCurriculoPorCurso`: curso válido, 404, datos incompletos, curso con IRA.
4. `obtenerDatosEstaticos`: catálogos completos, campos ausentes, documento 404 y error HTTP.
5. `obtenerProyectoPorGrupo`: existente, inexistente, grupo no autorizado, campos opcionales/históricos.
6. `buscarCursosIntegracion`: prefijos, sin resultados, caracteres especiales, límites y paginación.
7. `guardarProyectoAula`: payload válido, cada validación negativa, idempotencia, fechas, actualización y conflictos.

## Persistencia y servicios

- Comparar rutas, nombres de documento, tipos Firestore, arrays, objetos y timestamps.
- Verificar sincronización de catálogos y matrícula con encabezados exactos, períodos, grupos obsoletos, lotes de 500 y reintentos.
- Probar exportación sin exponer la clave privada.
- Probar errores de Google Sheets, Firestore, OAuth y respuestas JSON inválidas.

## Seguridad

- Identidad ausente, token expirado, dominio no permitido, claims alterados.
- Autorización cruzada entre docentes/grupos/proyectos.
- CORS, CSRF, replay, rate limiting y logs sin PII innecesaria.
- Acceso mínimo de credenciales y rotación.

## Frontend/E2E

- Carga inicial, selección rápida de dos grupos y descarte de respuestas antiguas.
- Cargas paralelas de currículo/catálogos/estudiantes.
- Restauración y borrado de borrador `sessionStorage`.
- Guardado exitoso, error estructurado, excepción RPC y pérdida de red.
- Compatibilidad de Bootstrap/assets y vista responsive.

## Concurrencia y operación

- Dos guardados simultáneos del mismo grupo.
- Sincronización matrícula concurrente con lecturas.
- Expiración e invalidación de caché, cache stampede y respuestas stale.
- Timeouts, lotes, paginación y reintentos idempotentes.

`UNKNOWN` No se pueden definir valores de carga, SLA, RPO/RTO o cobertura objetivo sin métricas y requisitos de producción.
