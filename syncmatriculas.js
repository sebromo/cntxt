/**
 * ============================================================
 * SINCRONIZAR MATRÍCULA
 *
 * Google Sheets → Firestore
 *
 * Estrategia incremental:
 *
 *   Grupo nuevo       → WRITE
 *   Grupo modificado  → WRITE
 *   Grupo igual       → NO HACER NADA
 *   Grupo eliminado   → DELETE
 *
 * IMPORTANTE:
 *
 * La estructura del documento Firestore NO cambia.
 * ============================================================
 */


/**
 * ============================================================
 * CONFIGURACIÓN
 * ============================================================
 */


/*
 * Número máximo de documentos enviados en cada commit.
 *
 * Se mantiene deliberadamente en 100 para reducir el tamaño
 * de cada operación y disminuir el riesgo de RESOURCE_EXHAUSTED.
 */
const FIRESTORE_BATCH_SIZE = 100;


/*
 * Número máximo de reintentos después de errores transitorios.
 */
const FIRESTORE_MAX_RETRIES = 6;


/*
 * Primer tiempo de espera para exponential backoff.
 *
 * Secuencia:
 *
 * 1 s
 * 2 s
 * 4 s
 * 8 s
 * 16 s
 * 32 s
 */
const FIRESTORE_BACKOFF_BASE_MS = 1000;


/*
 * Pausa entre lotes exitosos.
 */
const FIRESTORE_DELAY_BETWEEN_BATCHES_MS = 1000;


/*
 * Activa/desactiva el registro detallado.
 *
 * TRUE:
 *
 *   muestra etapas, tiempos, lotes, páginas, etc.
 *
 * FALSE:
 *
 *   solamente muestra información esencial.
 */
const FIRESTORE_LOG_DETALLADO = true;


/*
 * Si se activa, registra también los IDs de los grupos
 * nuevos y modificados.
 *
 * NO registra información de estudiantes.
 */
const FIRESTORE_LOG_IDS_GRUPOS = true;


/**
 * ============================================================
 * LOGGING
 * ============================================================
 */


/**
 * Registro general de sincronización.
 */
function logSincronizacion_(mensaje) {

  console.log(
    `[MATRÍCULA] ${mensaje}`
  );

}


/**
 * Registro solamente cuando está activado el modo detallado.
 */
function logSincronizacionDetallado_(mensaje) {

  if (
    FIRESTORE_LOG_DETALLADO
  ) {

    console.log(
      `[MATRÍCULA] ${mensaje}`
    );

  }

}


/**
 * Registrar duración de una etapa.
 */
function logTiempoSincronizacion_(
  etapa,
  inicio
) {

  const segundos =
    (
      Date.now() -
      inicio
    ) / 1000;


  logSincronizacionDetallado_(
    `${etapa}: ${segundos.toFixed(2)} s`
  );


  return segundos;

}


/**
 * ============================================================
 * LISTAR DOCUMENTOS ACTUALES DE MATRÍCULA
 *
 * Devuelve los documentos completos.
 *
 * Esto permite comparar:
 *
 *     Sheets vs Firestore
 *
 * antes de generar las escrituras.
 * ============================================================
 */

function listarDocumentosMatricula_(
  baseUrl
) {

  const inicioTotal =
    Date.now();


  const documentos = [];


  let pageToken = "";


  let pagina = 0;


  do {

    pagina++;


    const inicioPagina =
      Date.now();


    logSincronizacionDetallado_(
      `Firestore: leyendo página ${pagina}...`
    );


    let url =
      `${baseUrl}/matriculas/` +
      `${encodeURIComponent(String(PERIODO_MATRICULAS))}/grupos` +
      "?pageSize=3000";


    if (
      pageToken
    ) {

      url +=
        "&pageToken=" +
        encodeURIComponent(pageToken);

    }


    const respuesta =
      firestoreFetchConReintento_(
        url,
        {

          method:
            "get",

          headers: {

            Authorization:
              `Bearer ${ScriptApp.getOAuthToken()}`

          },

          muteHttpExceptions:
            true

        },

        `listar grupos de matrícula, página ${pagina}`
      );


    const resultado =
      JSON.parse(
        respuesta.getContentText() || "{}"
      );


    let documentosPagina = 0;


    if (
      Array.isArray(
        resultado.documents
      )
    ) {

      resultado.documents.forEach(
        function(documento) {

          if (
            documento &&
            documento.name
          ) {

            documentos.push(
              documento
            );

            documentosPagina++;

          }

        }
      );

    }


    logSincronizacionDetallado_(
      `Firestore: página ${pagina} → ` +
      `${documentosPagina} documentos.`
    );


    pageToken =
      resultado.nextPageToken || "";


  } while (
    pageToken
  );


  logTiempoSincronizacion_(
    `Lectura completa de Firestore (${documentos.length} grupos)`,
    inicioTotal
  );


  return documentos;

}


/**
 * ============================================================
 * ELIMINAR DOCUMENTOS OBSOLETOS
 * ============================================================
 */

function eliminarDocumentosFirestore_(
  baseUrl,
  nombres
) {

  if (
    !nombres ||
    !nombres.length
  ) {

    logSincronizacionDetallado_(
      "No hay grupos para eliminar."
    );


    return 0;

  }


  const inicioTotal =
    Date.now();


  const totalLotes =
    Math.ceil(
      nombres.length /
      FIRESTORE_BATCH_SIZE
    );


  let eliminados = 0;


  logSincronizacion_(
    `Eliminando ${nombres.length} grupos obsoletos ` +
    `en ${totalLotes} lote(s)...`
  );


  for (
    let inicio = 0;
    inicio < nombres.length;
    inicio += FIRESTORE_BATCH_SIZE
  ) {

    const numeroLote =
      Math.floor(
        inicio /
        FIRESTORE_BATCH_SIZE
      ) + 1;


    const grupoNombres =
      nombres.slice(
        inicio,
        inicio + FIRESTORE_BATCH_SIZE
      );


    logSincronizacionDetallado_(
      `DELETE lote ${numeroLote}/${totalLotes}: ` +
      `${grupoNombres.length} documento(s).`
    );


    const writes =
      grupoNombres.map(
        function(nombre) {

          return {

            delete:
              nombre

          };

        }
      );


    const inicioLote =
      Date.now();


    firestoreCommitConReintento_(
      baseUrl,
      writes,
      `eliminar grupos obsoletos, lote ${numeroLote}/${totalLotes}`
    );


    const segundosLote =
      (
        Date.now() -
        inicioLote
      ) / 1000;


    eliminados +=
      grupoNombres.length;


    logSincronizacionDetallado_(
      `DELETE lote ${numeroLote}/${totalLotes}: OK ` +
      `(${grupoNombres.length} documentos, ` +
      `${segundosLote.toFixed(2)} s).`
    );


    if (
      inicio +
      FIRESTORE_BATCH_SIZE <
      nombres.length
    ) {

      logSincronizacionDetallado_(
        `Pausa de ` +
        `${FIRESTORE_DELAY_BETWEEN_BATCHES_MS} ms ` +
        `antes del siguiente lote DELETE.`
      );


      Utilities.sleep(
        FIRESTORE_DELAY_BETWEEN_BATCHES_MS
      );

    }

  }


  logTiempoSincronizacion_(
    `Eliminación de ${eliminados} grupos`,
    inicioTotal
  );


  return eliminados;

}


/**
 * ============================================================
 * ESCRIBIR DOCUMENTOS MODIFICADOS / NUEVOS
 * ============================================================
 */

function enviarEscriturasFirestore_(
  baseUrl,
  escrituras
) {

  if (
    !escrituras ||
    !escrituras.length
  ) {

    logSincronizacion_(
      "No hay escrituras necesarias."
    );


    return 0;

  }


  const inicioTotal =
    Date.now();


  const totalLotes =
    Math.ceil(
      escrituras.length /
      FIRESTORE_BATCH_SIZE
    );


  let escritos = 0;


  logSincronizacion_(
    `Escribiendo ${escrituras.length} grupo(s) ` +
    `en ${totalLotes} lote(s)...`
  );


  for (
    let inicio = 0;
    inicio < escrituras.length;
    inicio += FIRESTORE_BATCH_SIZE
  ) {

    const numeroLote =
      Math.floor(
        inicio /
        FIRESTORE_BATCH_SIZE
      ) + 1;


    const grupoEscrituras =
      escrituras.slice(
        inicio,
        inicio + FIRESTORE_BATCH_SIZE
      );


    logSincronizacionDetallado_(
      `WRITE lote ${numeroLote}/${totalLotes}: ` +
      `${grupoEscrituras.length} documento(s).`
    );


    const inicioLote =
      Date.now();


    firestoreCommitConReintento_(
      baseUrl,
      grupoEscrituras,
      `escribir grupos, lote ${numeroLote}/${totalLotes}`
    );


    const segundosLote =
      (
        Date.now() -
        inicioLote
      ) / 1000;


    escritos +=
      grupoEscrituras.length;


    logSincronizacionDetallado_(
      `WRITE lote ${numeroLote}/${totalLotes}: OK ` +
      `(${grupoEscrituras.length} documentos, ` +
      `${segundosLote.toFixed(2)} s).`
    );


    if (
      inicio +
      FIRESTORE_BATCH_SIZE <
      escrituras.length
    ) {

      logSincronizacionDetallado_(
        `Pausa de ` +
        `${FIRESTORE_DELAY_BETWEEN_BATCHES_MS} ms ` +
        `antes del siguiente lote WRITE.`
      );


      Utilities.sleep(
        FIRESTORE_DELAY_BETWEEN_BATCHES_MS
      );

    }

  }


  logTiempoSincronizacion_(
    `Escritura de ${escritos} grupos`,
    inicioTotal
  );


  return escritos;

}


/**
 * ============================================================
 * COMMIT FIRESTORE CON RETRY + EXPONENTIAL BACKOFF
 * ============================================================
 */

function firestoreCommitConReintento_(
  baseUrl,
  writes,
  descripcion
) {

  let intento = 0;


  while (
    true
  ) {

    const inicioIntento =
      Date.now();


    const respuesta =
      UrlFetchApp.fetch(
        `${baseUrl}:commit`,
        {

          method:
            "post",

          contentType:
            "application/json",

          headers: {

            Authorization:
              `Bearer ${ScriptApp.getOAuthToken()}`

          },

          payload:
            JSON.stringify({

              writes:
                writes

            }),

          muteHttpExceptions:
            true

        }
      );


    const codigoRespuesta =
      respuesta.getResponseCode();


    const segundos =
      (
        Date.now() -
        inicioIntento
      ) / 1000;


    // ========================================================
    // ÉXITO
    // ========================================================

    if (
      codigoRespuesta >= 200 &&
      codigoRespuesta < 300
    ) {

      logSincronizacionDetallado_(
        `Firestore commit OK: ` +
        `${writes.length} documento(s), ` +
        `${segundos.toFixed(2)} s.`
      );


      return;

    }


    // ========================================================
    // DETERMINAR SI EL ERROR ES REINTENTABLE
    // ========================================================

    const reintentable =
      (
        codigoRespuesta === 429 ||
        codigoRespuesta === 500 ||
        codigoRespuesta === 502 ||
        codigoRespuesta === 503 ||
        codigoRespuesta === 504
      );


    if (
      !reintentable ||
      intento >= FIRESTORE_MAX_RETRIES
    ) {

      throw new Error(
        `Error Firestore al ${descripcion} ` +
        `(${codigoRespuesta}) después de ` +
        `${intento + 1} intento(s): ` +
        respuesta.getContentText()
      );

    }


    // ========================================================
    // EXPONENTIAL BACKOFF
    // ========================================================

    const espera =
      FIRESTORE_BACKOFF_BASE_MS *
      Math.pow(
        2,
        intento
      );


    logSincronizacion_(
      `Firestore respondió ${codigoRespuesta} ` +
      `al ${descripcion}. ` +
      `Reintento ${intento + 1}/` +
      `${FIRESTORE_MAX_RETRIES} ` +
      `en ${espera / 1000} s.`
    );


    Utilities.sleep(
      espera
    );


    intento++;

  }

}


/**
 * ============================================================
 * FETCH FIRESTORE CON RETRY
 *
 * Utilizado principalmente para GET/listado.
 * ============================================================
 */

function firestoreFetchConReintento_(
  url,
  opciones,
  descripcion
) {

  let intento = 0;


  while (
    true
  ) {

    const respuesta =
      UrlFetchApp.fetch(
        url,
        opciones
      );


    const codigoRespuesta =
      respuesta.getResponseCode();


    if (
      codigoRespuesta >= 200 &&
      codigoRespuesta < 300
    ) {

      return respuesta;

    }


    const reintentable =
      (
        codigoRespuesta === 429 ||
        codigoRespuesta === 500 ||
        codigoRespuesta === 502 ||
        codigoRespuesta === 503 ||
        codigoRespuesta === 504
      );


    if (
      !reintentable ||
      intento >= FIRESTORE_MAX_RETRIES
    ) {

      throw new Error(
        `Error Firestore al ${descripcion} ` +
        `(${codigoRespuesta}) después de ` +
        `${intento + 1} intento(s): ` +
        respuesta.getContentText()
      );

    }


    const espera =
      FIRESTORE_BACKOFF_BASE_MS *
      Math.pow(
        2,
        intento
      );


    logSincronizacion_(
      `Firestore respondió ${codigoRespuesta} ` +
      `al ${descripcion}. ` +
      `Reintento ${intento + 1}/` +
      `${FIRESTORE_MAX_RETRIES} ` +
      `en ${espera / 1000} s.`
    );


    Utilities.sleep(
      espera
    );


    intento++;

  }

}


/**
 * ============================================================
 * SINCRONIZAR MATRÍCULA SHEETS → FIRESTORE
 * ============================================================
 */

function sincronizarMatriculasDesdeSheets() {

  const inicioTotal =
    Date.now();


  logSincronizacion_(
    "================================================"
  );


  logSincronizacion_(
    "INICIO DE SINCRONIZACIÓN DE MATRÍCULA"
  );


  logSincronizacion_(
    `Periodo: ${PERIODO_MATRICULAS}`
  );


  logSincronizacion_(
    `Estrategia: incremental`
  );


  logSincronizacion_(
    "================================================"
  );


  // ==========================================================
  // 1. LEER GOOGLE SHEETS
  // ==========================================================

  const inicioSheets =
    Date.now();


  logSincronizacion_(
    "1/8 — Leyendo Google Sheets..."
  );


  const spreadsheet =
    SpreadsheetApp.openById(
      ID_HOJA_MATRICULAS
    );


  const hoja =
    spreadsheet.getSheetByName(
      NOMBRE_HOJA_MATRICULAS
    );


  if (
    !hoja
  ) {

    throw new Error(
      `No existe la hoja "${NOMBRE_HOJA_MATRICULAS}".`
    );

  }


  const datos =
    hoja.getDataRange().getValues();


  if (
    datos.length < 2
  ) {

    throw new Error(
      "La hoja no contiene registros de matrícula."
    );

  }


  logSincronizacion_(
    `Sheets leído: ${datos.length - 1} filas de datos.`
  );


  logTiempoSincronizacion_(
    "Lectura Google Sheets",
    inicioSheets
  );


  // ==========================================================
  // 2. VALIDAR ENCABEZADOS
  // ==========================================================

  const inicioValidacion =
    Date.now();


  logSincronizacion_(
    "2/8 — Validando estructura de columnas..."
  );


  const encabezadosEsperados = [

    "Periodo",
    "CodigoEstudiante",
    "TipoDeIdentificacion",
    "Identificacion",
    "ApellidosDeEstudiante",
    "NombresDeEstudiante",
    "Email",
    "EmailInstitucional",
    "TelefonoEstudiante",
    "CelularEstudiante",
    "DireccionEstudiante",
    "EstadoDeEstudiante",
    "Programa",
    "Convenio",
    "Departamento",
    "CodigoInterno",
    "Asignatura",
    "AsignaturaSinonimo",
    "Grupo",
    "Jornada",
    "EstadoDeAsignatura",
    "Horario",
    "IdentificacionDocente",
    "ApellidosDeDocente",
    "NombresDeDocente",
    "EmailDocente",
    "EmailInstitucionalDocente"

  ];


  const encabezados =
    datos[0].map(String);


  if (
    encabezados.length !==
    encabezadosEsperados.length
  ) {

    throw new Error(
      `Se esperaban ${encabezadosEsperados.length} columnas, ` +
      `pero la hoja tiene ${encabezados.length}.`
    );

  }


  encabezadosEsperados.forEach(
    function(nombre, i) {

      if (
        encabezados[i] !== nombre
      ) {

        throw new Error(
          `Encabezado incorrecto en la columna ${i + 1}: ` +
          `se esperaba "${nombre}" y se encontró "${encabezados[i]}".`
        );

      }

    }
  );


  const idx = {};


  encabezadosEsperados.forEach(
    function(nombre, i) {

      idx[nombre] =
        i;

    }
  );


  logTiempoSincronizacion_(
    "Validación de estructura",
    inicioValidacion
  );


  // ==========================================================
  // 3. CONSTRUIR GRUPOS DESDE SHEETS
  // ==========================================================

  const inicioConstruccion =
    Date.now();


  logSincronizacion_(
    "3/8 — Construyendo grupos desde Sheets..."
  );


  const grupos = {};


  let filasPeriodo =
    0;


  let estudiantesConstruidos =
    0;


  for (
    let i = 1;
    i < datos.length;
    i++
  ) {

    const row =
      datos[i];


    // --------------------------------------------------------
    // Ignorar filas completamente vacías
    // --------------------------------------------------------

    if (
      row.every(
        function(valor) {

          return (
            valor === "" ||
            valor === null
          );

        }
      )
    ) {

      continue;

    }


    // --------------------------------------------------------
    // Periodo
    // --------------------------------------------------------

    const periodo =
      String(
        row[idx.Periodo] || ""
      ).trim();


    if (
      periodo !==
      String(PERIODO_MATRICULAS)
    ) {

      continue;

    }


    filasPeriodo++;


    // --------------------------------------------------------
    // Datos del curso
    // --------------------------------------------------------

    const codigoInterno =
      String(
        row[idx.CodigoInterno] || ""
      ).trim();


    const asignatura =
      String(
        row[idx.Asignatura] || ""
      ).trim();


    const asignaturaSinonimo =
      String(
        row[idx.AsignaturaSinonimo] || ""
      ).trim();


    const numeroGrupo =
      String(
        row[idx.Grupo] || ""
      ).trim();


    // --------------------------------------------------------
    // Validaciones
    // --------------------------------------------------------

    if (
      !codigoInterno
    ) {

      throw new Error(
        `Fila ${i + 1}: CodigoInterno está vacío.`
      );

    }


    if (
      !numeroGrupo
    ) {

      throw new Error(
        `Fila ${i + 1}: Grupo está vacío.`
      );

    }


    // ========================================================
    // CÓDIGO FUNCIONAL
    // ========================================================

    let codigoCursoFuncional =
      codigoInterno;


    if (
      asignaturaSinonimo
    ) {

      const partesSinonimo =
        asignaturaSinonimo.split(
          " - "
        );


      const codigoSinonimo =
        String(
          partesSinonimo[0] || ""
        ).trim();


      if (
        codigoSinonimo
      ) {

        codigoCursoFuncional =
          codigoSinonimo;

      }

    }


    // ========================================================
    // ID GRUPO
    // ========================================================

    const idGrupo =
      `${codigoCursoFuncional}-${numeroGrupo}`;


    // ========================================================
    // CREAR GRUPO
    // ========================================================

    if (
      !grupos[idGrupo]
    ) {

      grupos[idGrupo] = {

        periodo:
          Number(periodo),

        idGrupo:
          idGrupo,

        codigoCursoFuncional:
          codigoCursoFuncional,

        numeroGrupo:
          numeroGrupo,


        curso: {

          codigoInterno:
            codigoInterno,

          asignatura:
            asignatura,

          asignaturaSinonimo:
            asignaturaSinonimo,

          jornada:
            String(
              row[idx.Jornada] || ""
            ).trim(),

          horario:
            String(
              row[idx.Horario] || ""
            ).trim()

        },


        docente: {

          identificacionDocente:
            String(
              row[idx.IdentificacionDocente] || ""
            ).trim(),

          apellidosDeDocente:
            String(
              row[idx.ApellidosDeDocente] || ""
            ).trim(),

          nombresDeDocente:
            String(
              row[idx.NombresDeDocente] || ""
            ).trim(),

          emailDocente:
            String(
              row[idx.EmailDocente] || ""
            ).trim(),

          emailInstitucionalDocente:
            String(
              row[idx.EmailInstitucionalDocente] || ""
            ).trim()

        },


        estudiantes: []

      };

    }


    const grupo =
      grupos[idGrupo];


    // ========================================================
    // COMPLETAR CURSO
    // ========================================================

    const jornada =
      String(
        row[idx.Jornada] || ""
      ).trim();


    const horario =
      String(
        row[idx.Horario] || ""
      ).trim();


    if (
      !grupo.curso.codigoInterno &&
      codigoInterno
    ) {

      grupo.curso.codigoInterno =
        codigoInterno;

    }


    if (
      !grupo.curso.asignatura &&
      asignatura
    ) {

      grupo.curso.asignatura =
        asignatura;

    }


    if (
      !grupo.curso.asignaturaSinonimo &&
      asignaturaSinonimo
    ) {

      grupo.curso.asignaturaSinonimo =
        asignaturaSinonimo;

    }


    if (
      !grupo.curso.jornada &&
      jornada
    ) {

      grupo.curso.jornada =
        jornada;

    }


    if (
      !grupo.curso.horario &&
      horario
    ) {

      grupo.curso.horario =
        horario;

    }


    // ========================================================
    // COMPLETAR DOCENTE
    // ========================================================

    const identificacionDocente =
      String(
        row[idx.IdentificacionDocente] || ""
      ).trim();


    const apellidosDocente =
      String(
        row[idx.ApellidosDeDocente] || ""
      ).trim();


    const nombresDocente =
      String(
        row[idx.NombresDeDocente] || ""
      ).trim();


    const emailDocente =
      String(
        row[idx.EmailDocente] || ""
      ).trim();


    const emailInstitucionalDocente =
      String(
        row[idx.EmailInstitucionalDocente] || ""
      ).trim();


    if (
      !grupo.docente.identificacionDocente &&
      identificacionDocente
    ) {

      grupo.docente.identificacionDocente =
        identificacionDocente;

    }


    if (
      !grupo.docente.apellidosDeDocente &&
      apellidosDocente
    ) {

      grupo.docente.apellidosDeDocente =
        apellidosDocente;

    }


    if (
      !grupo.docente.nombresDeDocente &&
      nombresDocente
    ) {

      grupo.docente.nombresDeDocente =
        nombresDocente;

    }


    if (
      !grupo.docente.emailDocente &&
      emailDocente
    ) {

      grupo.docente.emailDocente =
        emailDocente;

    }


    if (
      !grupo.docente.emailInstitucionalDocente &&
      emailInstitucionalDocente
    ) {

      grupo.docente.emailInstitucionalDocente =
        emailInstitucionalDocente;

    }


    // ========================================================
    // ESTUDIANTE
    // ========================================================

    const estudiante = {

      CodigoEstudiante:
        String(
          row[idx.CodigoEstudiante] || ""
        ).trim(),

      TipoDeIdentificacion:
        String(
          row[idx.TipoDeIdentificacion] || ""
        ).trim(),

      Identificacion:
        String(
          row[idx.Identificacion] || ""
        ).trim(),

      ApellidosDeEstudiante:
        String(
          row[idx.ApellidosDeEstudiante] || ""
        ).trim(),

      NombresDeEstudiante:
        String(
          row[idx.NombresDeEstudiante] || ""
        ).trim(),

      Email:
        String(
          row[idx.Email] || ""
        ).trim(),

      EmailInstitucional:
        String(
          row[idx.EmailInstitucional] || ""
        ).trim(),

      TelefonoEstudiante:
        String(
          row[idx.TelefonoEstudiante] || ""
        ).trim(),

      CelularEstudiante:
        String(
          row[idx.CelularEstudiante] || ""
        ).trim(),

      DireccionEstudiante:
        String(
          row[idx.DireccionEstudiante] || ""
        ).trim(),

      EstadoDeEstudiante:
        String(
          row[idx.EstadoDeEstudiante] || ""
        ).trim(),

      Programa:
        String(
          row[idx.Programa] || ""
        ).trim(),

      Convenio:
        String(
          row[idx.Convenio] || ""
        ).trim(),

      Departamento:
        String(
          row[idx.Departamento] || ""
        ).trim(),

      EstadoDeAsignatura:
        String(
          row[idx.EstadoDeAsignatura] || ""
        ).trim()

    };


    grupo.estudiantes.push(
      estudiante
    );


    estudiantesConstruidos++;

  }


  const idsGrupos =
    Object.keys(
      grupos
    );


  if (
    idsGrupos.length === 0
  ) {

    throw new Error(
      `No se encontraron registros para el periodo ` +
      `${PERIODO_MATRICULAS}.`
    );

  }


  // ==========================================================
  // COMPLETAR INFORMACIÓN DE SINCRONIZACIÓN
  // ==========================================================

  /*
   * IMPORTANTE:
   *
   * Esta fecha solamente se utiliza en el documento que sería
   * escrito.
   *
   * La función de comparación elimina este campo antes de
   * comparar, por lo que un cambio de fecha NO genera una
   * escritura innecesaria.
   */

  const fechaSincronizacion =
    new Date().toISOString();


  idsGrupos.forEach(
    function(idGrupo) {

      const grupo =
        grupos[idGrupo];


      if (
        !grupo.estudiantes.length
      ) {

        throw new Error(
          `El grupo ${idGrupo} no tiene estudiantes.`
        );

      }


      grupo.totalEstudiantes =
        grupo.estudiantes.length;


      grupo.sincronizacion = {

        fuente:
          "Google Sheets",

        periodo:
          grupo.periodo,

        fecha:
          fechaSincronizacion

      };

    }
  );


  logSincronizacion_(
    `Grupos construidos desde Sheets: ${idsGrupos.length}`
  );


  logSincronizacion_(
    `Filas del periodo ${PERIODO_MATRICULAS}: ${filasPeriodo}`
  );


  logSincronizacion_(
    `Estudiantes construidos: ${estudiantesConstruidos}`
  );


  logTiempoSincronizacion_(
    "Construcción de grupos",
    inicioConstruccion
  );


  // ==========================================================
  // 4. CONFIGURACIÓN FIRESTORE
  // ==========================================================

  const inicioConfiguracion =
    Date.now();


  logSincronizacion_(
    "4/8 — Preparando conexión con Firestore..."
  );


  const projectId =
    GCP_PROJECT_ID;


  const baseUrl =
    `https://firestore.googleapis.com/v1/projects/` +
    `${projectId}/databases/(default)/documents`;


  const documentBaseName =
    `projects/${projectId}` +
    `/databases/(default)/documents`;


  logSincronizacionDetallado_(
    `Proyecto Google Cloud: ${projectId}`
  );


  logTiempoSincronizacion_(
    "Configuración Firestore",
    inicioConfiguracion
  );


  // ==========================================================
  // 5. LEER FIRESTORE
  // ==========================================================

  const inicioFirestore =
    Date.now();


  logSincronizacion_(
    "5/8 — Leyendo grupos actuales de Firestore..."
  );


  const documentosExistentes =
    listarDocumentosMatricula_(
      baseUrl
    );


  logSincronizacion_(
    `Firestore contiene ${documentosExistentes.length} grupos.`
  );


  logTiempoSincronizacion_(
    "Lectura de grupos actuales",
    inicioFirestore
  );


  // ==========================================================
  // 6. COMPARAR SHEETS VS FIRESTORE
  // ==========================================================

  const inicioComparacion =
    Date.now();


  logSincronizacion_(
    "6/8 — Comparando Sheets vs Firestore..."
  );


  // ----------------------------------------------------------
  // Crear índice de documentos actuales
  // ----------------------------------------------------------

  const firestorePorId =
    {};


  documentosExistentes.forEach(
    function(documento) {

      const idGrupo =
        extraerIdGrupoDesdeNombreFirestore_(
          documento.name
        );


      if (
        idGrupo
      ) {

        firestorePorId[idGrupo] =
          documento;

      }

    }
  );


  // ----------------------------------------------------------
  // Variables de comparación
  // ----------------------------------------------------------

  const escrituras =
    [];


  let gruposNuevos =
    0;


  let gruposModificados =
    0;


  let gruposSinCambios =
    0;


  let estudiantesProcesados =
    0;


  const idsNuevos =
    [];


  const idsModificados =
    [];


  // ----------------------------------------------------------
  // Comparar cada grupo de Sheets
  // ----------------------------------------------------------

  idsGrupos.forEach(
    function(idGrupo) {

      const grupo =
        grupos[idGrupo];


      estudiantesProcesados +=
        grupo.estudiantes.length;


      // ------------------------------------------------------
      // Documento esperado
      //
      // ESTA ESTRUCTURA ES EXACTAMENTE LA QUE SE ESCRIBE
      // EN FIRESTORE.
      // ------------------------------------------------------

      const documentoEsperado = {

        periodo:
          grupo.periodo,

        idGrupo:
          grupo.idGrupo,

        codigoCursoFuncional:
          grupo.codigoCursoFuncional,

        numeroGrupo:
          grupo.numeroGrupo,

        curso:
          grupo.curso,

        docente:
          grupo.docente,

        totalEstudiantes:
          grupo.totalEstudiantes,

        estudiantes:
          grupo.estudiantes,

        sincronizacion:
          grupo.sincronizacion

      };


      // ------------------------------------------------------
      // Nombre Firestore
      // ------------------------------------------------------

      const nombreDocumento =
        `${documentBaseName}/matriculas/` +
        `${grupo.periodo}/grupos/` +
        `${encodeURIComponent(idGrupo)}`;


      // ------------------------------------------------------
      // Documento actual
      // ------------------------------------------------------

      const documentoExistente =
        firestorePorId[idGrupo];


      // ------------------------------------------------------
      // GRUPO NUEVO
      // ------------------------------------------------------

      if (
        !documentoExistente
      ) {

        escrituras.push({

          update: {

            name:
              nombreDocumento,

            fields:
              convertirAFirestore_(
                documentoEsperado
              ).mapValue.fields

          }

        });


        gruposNuevos++;


        idsNuevos.push(
          idGrupo
        );


        return;

      }


      // ------------------------------------------------------
      // FIRESTORE → JAVASCRIPT
      // ------------------------------------------------------

      const contenidoExistente =
        firestoreDocumentToObject_(
          documentoExistente
        );


      // ------------------------------------------------------
      // COMPARAR
      // ------------------------------------------------------

      const igual =
        documentosFirestoreEquivalentes_(
          documentoEsperado,
          contenidoExistente
        );


      if (
        igual
      ) {

        gruposSinCambios++;

        return;

      }


      // ------------------------------------------------------
      // GRUPO MODIFICADO
      // ------------------------------------------------------

      escrituras.push({

        update: {

          name:
            nombreDocumento,

          fields:
            convertirAFirestore_(
              documentoEsperado
            ).mapValue.fields

        }

      });


      gruposModificados++;


      idsModificados.push(
        idGrupo
      );

    }
  );


  // ==========================================================
  // DETERMINAR GRUPOS ELIMINADOS
  // ==========================================================

  const gruposEliminadosNombres =
    [];


  const idsEliminados =
    [];


  Object.keys(
    firestorePorId
  ).forEach(
    function(idGrupo) {

      if (
        !grupos[idGrupo]
      ) {

        const documento =
          firestorePorId[idGrupo];


        gruposEliminadosNombres.push(
          documento.name
        );


        idsEliminados.push(
          idGrupo
        );

      }

    }
  );


  // ==========================================================
  // RESULTADO DE COMPARACIÓN
  // ==========================================================

  logSincronizacion_(
    `Grupos en Sheets: ${idsGrupos.length}`
  );


  logSincronizacion_(
    `Grupos en Firestore: ${documentosExistentes.length}`
  );


  logSincronizacion_(
    `Grupos nuevos: ${gruposNuevos}`
  );


  logSincronizacion_(
    `Grupos modificados: ${gruposModificados}`
  );


  logSincronizacion_(
    `Grupos sin cambios: ${gruposSinCambios}`
  );


  logSincronizacion_(
    `Grupos eliminados: ${gruposEliminadosNombres.length}`
  );


  logSincronizacion_(
    `Escrituras necesarias: ${escrituras.length}`
  );


  if (
    FIRESTORE_LOG_IDS_GRUPOS
  ) {

    if (
      idsNuevos.length
    ) {

      logSincronizacionDetallado_(
        `IDs nuevos: ${idsNuevos.join(", ")}`
      );

    }


    if (
      idsModificados.length
    ) {

      logSincronizacionDetallado_(
        `IDs modificados: ${idsModificados.join(", ")}`
      );

    }


    if (
      idsEliminados.length
    ) {

      logSincronizacionDetallado_(
        `IDs eliminados: ${idsEliminados.join(", ")}`
      );

    }

  }


  logTiempoSincronizacion_(
    "Comparación Sheets vs Firestore",
    inicioComparacion
  );


  // ==========================================================
  // 7. ESCRIBIR NUEVOS / MODIFICADOS
  // ==========================================================

  const inicioEscritura =
    Date.now();


  logSincronizacion_(
    "7/8 — Aplicando cambios en Firestore..."
  );


  const gruposEscritos =
    enviarEscriturasFirestore_(
      baseUrl,
      escrituras
    );


  logSincronizacion_(
    `WRITE completado: ${gruposEscritos} grupo(s).`
  );


  // ==========================================================
  // ELIMINAR OBSOLETOS
  // ==========================================================

  const gruposEliminados =
    eliminarDocumentosFirestore_(
      baseUrl,
      gruposEliminadosNombres
    );


  logSincronizacion_(
    `DELETE completado: ${gruposEliminados} grupo(s).`
  );


  logTiempoSincronizacion_(
    "Aplicación de cambios Firestore",
    inicioEscritura
  );


  // ==========================================================
  // 8. INVALIDAR CACHE
  // ==========================================================

  const inicioCache =
    Date.now();


  logSincronizacion_(
    "8/8 — Invalidando caché de matrícula..."
  );


  invalidarCacheMatriculas_();


  logTiempoSincronizacion_(
    "Invalidación de caché",
    inicioCache
  );


  // ==========================================================
  // RESULTADO FINAL
  // ==========================================================

  const segundosTotal =
    (
      Date.now() -
      inicioTotal
    ) / 1000;


  logSincronizacion_(
    "================================================"
  );


  logSincronizacion_(
    "SINCRONIZACIÓN COMPLETADA"
  );


  logSincronizacion_(
    `Periodo: ${PERIODO_MATRICULAS}`
  );


  logSincronizacion_(
    `Grupos Sheets: ${idsGrupos.length}`
  );


  logSincronizacion_(
    `Grupos nuevos: ${gruposNuevos}`
  );


  logSincronizacion_(
    `Grupos modificados: ${gruposModificados}`
  );


  logSincronizacion_(
    `Grupos sin cambios: ${gruposSinCambios}`
  );


  logSincronizacion_(
    `Grupos escritos: ${gruposEscritos}`
  );


  logSincronizacion_(
    `Grupos eliminados: ${gruposEliminados}`
  );


  logSincronizacion_(
    `Estudiantes procesados: ${estudiantesProcesados}`
  );


  logSincronizacion_(
    `Tiempo total: ${segundosTotal.toFixed(2)} s`
  );


  logSincronizacion_(
    "================================================"
  );


  return {

    ok:
      true,

    periodo:
      Number(
        PERIODO_MATRICULAS
      ),

    gruposProcesados:
      idsGrupos.length,

    gruposNuevos:
      gruposNuevos,

    gruposModificados:
      gruposModificados,

    gruposSinCambios:
      gruposSinCambios,

    gruposEscritos:
      gruposEscritos,

    gruposEliminados:
      gruposEliminados,

    estudiantesProcesados:
      estudiantesProcesados,

    tiempoSegundos:
      Number(
        segundosTotal.toFixed(2)
      )

  };

}


/**
 * ============================================================
 * EXTRAER ID DE GRUPO DESDE RESOURCE NAME
 *
 * Ejemplo:
 *
 * projects/celtic-origin-508311-g0/
 * databases/(default)/documents/
 * matriculas/20262/grupos/EA0350-101
 *
 * devuelve:
 *
 * EA0350-101
 * ============================================================
 */

function extraerIdGrupoDesdeNombreFirestore_(
  nombre
) {

  if (
    !nombre
  ) {

    return "";

  }


  const partes =
    String(
      nombre
    ).split("/");


  const indiceGrupos =
    partes.lastIndexOf(
      "grupos"
    );


  if (
    indiceGrupos < 0 ||
    indiceGrupos + 1 >= partes.length
  ) {

    return "";

  }


  return decodeURIComponent(
    partes[
      indiceGrupos + 1
    ]
  );

}


/**
 * ============================================================
 * CONVERTIR DOCUMENTO FIRESTORE → JAVASCRIPT
 * ============================================================
 */

function firestoreDocumentToObject_(
  documento
) {

  if (
    !documento ||
    !documento.fields
  ) {

    return {};

  }


  const resultado =
    {};


  Object.keys(
    documento.fields
  ).forEach(
    function(nombreCampo) {

      resultado[nombreCampo] =
        convertirValorFirestore_(
          documento.fields[
            nombreCampo
          ]
        );

    }
  );


  return resultado;

}


/**
 * ============================================================
 * COMPARAR DOCUMENTOS FIRESTORE
 *
 * NO se compara:
 *
 *     sincronizacion.fecha
 *
 * porque cambia en cada ejecución.
 *
 * Tampoco se considera significativo el orden de los
 * estudiantes.
 * ============================================================
 */

function documentosFirestoreEquivalentes_(
  documentoSheets,
  documentoFirestore
) {

  const a =
    prepararDocumentoParaComparacion_(
      documentoSheets
    );


  const b =
    prepararDocumentoParaComparacion_(
      documentoFirestore
    );


  return (
    JSON.stringify(
      ordenarObjetoCanonico_(
        a
      )
    ) ===
    JSON.stringify(
      ordenarObjetoCanonico_(
        b
      )
    )
  );

}


/**
 * ============================================================
 * NORMALIZAR DOCUMENTO PARA COMPARACIÓN
 * ============================================================
 */

function prepararDocumentoParaComparacion_(
  documento
) {

  const copia =
    JSON.parse(
      JSON.stringify(
        documento || {}
      )
    );


  // ----------------------------------------------------------
  // Ignorar fecha de sincronización
  // ----------------------------------------------------------

  if (
    copia.sincronizacion
  ) {

    delete copia.sincronizacion.fecha;

  }


  // ----------------------------------------------------------
  // Normalizar orden de estudiantes
  // ----------------------------------------------------------

  if (
    Array.isArray(
      copia.estudiantes
    )
  ) {

    copia.estudiantes.sort(
      function(a, b) {

        const claveA =
          String(
            a.CodigoEstudiante ||
            a.Identificacion ||
            ""
          );


        const claveB =
          String(
            b.CodigoEstudiante ||
            b.Identificacion ||
            ""
          );


        return claveA.localeCompare(
          claveB,
          "es"
        );

      }
    );

  }


  return copia;

}


/**
 * ============================================================
 * ORDENAR OBJETO CANÓNICAMENTE
 *
 * Permite comparar:
 *
 *     {a:1,b:2}
 *
 * con:
 *
 *     {b:2,a:1}
 *
 * como equivalentes.
 * ============================================================
 */

function ordenarObjetoCanonico_(
  valor
) {

  if (
    Array.isArray(
      valor
    )
  ) {

    return valor.map(
      ordenarObjetoCanonico_
    );

  }


  if (
    valor &&
    typeof valor === "object"
  ) {

    const resultado =
      {};


    Object.keys(
      valor
    )
      .sort()
      .forEach(
        function(clave) {

          resultado[clave] =
            ordenarObjetoCanonico_(
              valor[clave]
            );

        }
      );


    return resultado;

  }


  return valor;

}


/**
 * ============================================================
 * JAVASCRIPT → FIRESTORE REST
 * ============================================================
 */

function convertirAFirestore_(
  valor
) {

  if (
    valor === null ||
    valor === undefined
  ) {

    return {

      nullValue:
        null

    };

  }


  if (
    valor instanceof Date
  ) {

    return {

      timestampValue:
        valor.toISOString()

    };

  }


  if (
    Array.isArray(
      valor
    )
  ) {

    return {

      arrayValue: {

        values:
          valor.map(
            convertirAFirestore_
          )

      }

    };

  }


  if (
    typeof valor === "object"
  ) {

    const fields =
      {};


    Object.keys(
      valor
    ).forEach(
      function(nombreCampo) {

        fields[nombreCampo] =
          convertirAFirestore_(
            valor[
              nombreCampo
            ]
          );

      }
    );


    return {

      mapValue: {

        fields:
          fields

      }

    };

  }


  if (
    typeof valor === "boolean"
  ) {

    return {

      booleanValue:
        valor

    };

  }


  if (
    typeof valor === "number"
  ) {

    return Number.isInteger(
      valor
    )

      ? {

          integerValue:
            String(
              valor
            )

        }

      : {

          doubleValue:
            valor

        };

  }


  return {

    stringValue:
      String(
        valor
      )

  };

}


/**
 * ============================================================
 * FIRESTORE REST → JAVASCRIPT
 * ============================================================
 */

function convertirValorFirestore_(
  valor
) {

  if (
    valor === null ||
    valor === undefined
  ) {

    return null;

  }


  if (
    valor.stringValue !== undefined
  ) {

    return valor.stringValue;

  }


  if (
    valor.integerValue !== undefined
  ) {

    return Number(
      valor.integerValue
    );

  }


  if (
    valor.doubleValue !== undefined
  ) {

    return Number(
      valor.doubleValue
    );

  }


  if (
    valor.booleanValue !== undefined
  ) {

    return valor.booleanValue;

  }


  if (
    valor.timestampValue !== undefined
  ) {

    return valor.timestampValue;

  }


  if (
    valor.nullValue !== undefined
  ) {

    return null;

  }


  if (
    valor.arrayValue !== undefined
  ) {

    return (
      valor.arrayValue.values ||
      []
    ).map(
      convertirValorFirestore_
    );

  }


  if (
    valor.mapValue !== undefined
  ) {

    const campos =
      valor.mapValue.fields ||
      {};


    const objeto =
      {};


    Object.keys(
      campos
    ).forEach(
      function(nombreCampo) {

        objeto[nombreCampo] =
          convertirValorFirestore_(
            campos[
              nombreCampo
            ]
          );

      }
    );


    return objeto;

  }


  throw new Error(
    "Tipo de dato Firestore no soportado."
  );

}