# Reglas de negocio

Esta implementación conserva en el Worker las reglas identificadas en la versión Apps Script y las hace cumplir antes de escribir el proyecto en PostgreSQL.

## Identidad y grupos

- Solo se aceptan ID tokens de Google con audiencia configurada, correo verificado y dominio institucional `pascualbravo.edu.co`.
- Los grupos y matrículas se consultan para el período configurado.
- Cada lectura o escritura de estudiantes/proyecto verifica que el correo autenticado sea el docente asignado al grupo.
- Un docente sin grupos recibe `NO_GROUPS`; no se realiza una consulta general como fallback.

## Proyecto de aula

- Se requiere grupo, autorización de tratamiento de datos, título y enunciado.
- Se exige al menos un IRA, un proyecto/equipo, estudiantes por equipo y contexto por equipo.
- Las selecciones deben existir en los catálogos activos y los IRAs pertenecen al currículo correspondiente. El currículo sigue la jerarquía URA → ERA → IRA; la identidad de un IRA incluye sus URA y ERA, porque una etiqueta puede repetirse bajo padres distintos.
- El número del proyecto es entero, único y de 1 a 999; el título del equipo es obligatorio.
- Los tipos son PA o PIA. PIA requiere integraciones válidas de grupos del período.
- Cada estudiante debe estar matriculado en el grupo y no puede asignarse a más de un equipo.
- El estado persistido continúa siendo `Enviado`; identificadores de período, curso, grupo, docente y estudiante se almacenan como texto.
- Cada actualización requiere la versión leída por el frontend. Una edición concurrente produce HTTP 409 en lugar de sobrescribir datos.
- Las escrituras de proyecto y sus IRA, catálogos, equipos, contextos, integraciones y miembros son una transacción. Los datos relacionados con docentes/cursos se guardan también como snapshots para el historial.

## Fuentes institucionales

- Sheets sigue siendo fuente de catálogos, matrícula y currículos.
- El nombre canónico de la asignatura en `courses.name` proviene siempre de la columna `Asignatura` de la hoja de matrículas. `AsignaturaSinonimo` se conserva por separado y se prioriza solo como etiqueta visible para el docente. La importación curricular no modifica el nombre canónico.
- Una fila de matrícula sin `Asignatura` aborta la sincronización para no conservar un nombre obsoleto ni sustituirlo con el del libro curricular.
- Si un código de curso aparece más de una vez entre las hojas curriculares, se importa solo la primera aparición en el orden configurado. Las apariciones posteriores se ignoran completas, aunque difieran; no se fusionan ni se sobrescriben.
- La hoja de matrícula exige las 27 columnas esperadas; solo se procesa el período configurado.
- El código funcional usa el prefijo anterior a ` - ` en `AsignaturaSinonimo` si existe; en caso contrario usa `CodigoInterno`.
- El grupo se compone de código funcional y número de grupo, y se mantiene como texto para preservar ceros iniciales.
- Sincronizar datos actualiza registros existentes y marca inactivos los que ya no aparecen; no elimina historial ni matrículas referenciadas.
- IDs duplicados, encabezados distintos, información curricular contradictoria o datos obligatorios de matrícula abortan la transacción. La falta de identidad/correo docente no descarta grupos ni matrículas: quedan sin asignación docente y sin acceso hasta que una sincronización posterior resuelva la fuente. Si una fuente contradice la asignación de docente, la identidad queda sin resolver en vez de elegir arbitrariamente.
- El lector de matrícula solicita únicamente las columnas requeridas para grupos, docentes y matrículas. Solo se retienen identificación, nombre y apellido del estudiante; el endpoint de estudiantes devuelve esos campos mínimos.

## Estado de migración

La sincronización de Sheets escribe directamente en PostgreSQL. Firebase/Firestore no forma parte del origen ni del flujo de esta aplicación en desarrollo. La inspección previa a la carga solo reporta conteos y conflictos; no expone datos personales y no escribe registros.
