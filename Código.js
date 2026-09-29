/**
 * ============================================================
 * OBTENER DATOS ESTÁTICOS PARA EL FRONTEND
 * ============================================================
 */

function obtenerDatosEstaticos() {

  // ==========================================================
  // 1. CACHÉ
  // ==========================================================

  var cache =
    CacheService.getScriptCache();

  var cacheKey =
    "datos_estaticos_frontend";

  var cacheado =
    cache.get(cacheKey);

  if (cacheado !== null) {

    return JSON.parse(
      cacheado
    );

  }


  // ==========================================================
  // 2. PROYECTO GOOGLE CLOUD / FIRESTORE
  // ==========================================================

  var projectId =
    GCP_PROJECT_ID;


  // ==========================================================
  // 3. URL DEL DOCUMENTO FIRESTORE
  // ==========================================================

  var url =
    "https://firestore.googleapis.com/v1/projects/" +
    projectId +
    "/databases/(default)/documents/" +
    "configuracion/catalogos";


  // ==========================================================
  // 4. LEER DOCUMENTO DESDE FIRESTORE
  // ==========================================================

  var respuesta =
    UrlFetchApp.fetch(
      url,
      {

        method:
          "GET",

        headers: {
          Authorization:
            "Bearer " +
            ScriptApp.getOAuthToken()
        },

        muteHttpExceptions:
          true

      }
    );

  var codigo =
    respuesta.getResponseCode();


  // ==========================================================
  // 5. DOCUMENTO NO ENCONTRADO
  // ==========================================================

  if (
    codigo === 404
  ) {

    throw new Error(
      "No existe el documento Firestore " +
      "/configuracion/catalogos. " +
      "Ejecuta primero sincronizarCatalogosDesdeSheets()."
    );

  }


  // ==========================================================
  // 6. VALIDAR RESPUESTA HTTP
  // ==========================================================

  if (
    codigo < 200 ||
    codigo >= 300
  ) {

    throw new Error(
      "Error al consultar los catálogos en Firestore. " +
      "HTTP " +
      codigo + ": " +
      respuesta.getContentText()
    );

  }


  // ==========================================================
  // 7. PARSEAR DOCUMENTO FIRESTORE
  // ==========================================================

  var documento =
    JSON.parse(
      respuesta.getContentText()
    );


  var campos =
    documento.fields || {};


  // ==========================================================
  // 8. FIRESTORE → JAVASCRIPT
  // ==========================================================

  var datos =
    convertirValorFirestore_({
      mapValue: {
        fields:
          campos
      }
    });


  if (
    !datos ||
    typeof datos !== "object"
  ) {

    throw new Error(
      "El documento /configuracion/catalogos " +
      "no contiene una estructura válida."
    );

  }


  // ==========================================================
  // 9. VALIDAR ESTRUCTURA DE CATÁLOGOS
  // ==========================================================

  var evidenciasProducto =
    Array.isArray(
      datos.evidenciasProducto
    )
      ? datos.evidenciasProducto
      : [];


  var evidenciasDesempeno =
    Array.isArray(
      datos.evidenciasDesempeno
    )
      ? datos.evidenciasDesempeno
      : [];


  var modalidadesMuestra =
    Array.isArray(
      datos.modalidadesMuestra
    )
      ? datos.modalidadesMuestra
      : [];


  var lineasInvestigacion =
    Array.isArray(
      datos.lineasInvestigacion
    )
      ? datos.lineasInvestigacion
      : [];


  var agendaCteiEx =
    Array.isArray(
      datos.agendaCteiEx
    )
      ? datos.agendaCteiEx
      : [];

  var contextoProyectos =
    Array.isArray(
      datos.contextoProyectos
    )
      ? datos.contextoProyectos
      : [];


  // ==========================================================
  // 10. RESULTADO PARA EL FRONTEND
  // ==========================================================

  var resultado = {

    status:
      "SUCCESS",

    EvidenciasProducto:
      evidenciasProducto,

    EvidenciasDesempeno:
      evidenciasDesempeno,

    ModalidadesMuestra:
      modalidadesMuestra,

    LineasInvestigacion:
      lineasInvestigacion,

    AgendaCTEIEx:
      agendaCteiEx,

    ContextoProyectos:
      contextoProyectos

  };


  // ==========================================================
  // 11. CACHÉ
  // ==========================================================

  cache.put(
    cacheKey,
    JSON.stringify(
      resultado
    ),
    CACHE_SECONDS
  );


  // ==========================================================
  // 12. RETORNAR
  // ==========================================================

  return resultado;

}


/**
 * ============================================================
 * ESTUDIANTES DEL GRUPO
 * ============================================================
 */

function leerEstudiantesDelGrupo(
  idGrupo
) {

  idGrupo =
    String(
      idGrupo || ""
    ).trim();


  if (!idGrupo) {

    throw new Error(
      "Debe indicarse un grupo."
    );

  }


  // ==========================================================
  // 1. VALIDAR FORMATO DEL GRUPO
  // ==========================================================

  var partes =
    idGrupo.split("-");


  if (
    partes.length !== 2 ||
    !partes[0] ||
    !partes[1]
  ) {

    throw new Error(
      "El identificador del grupo no tiene un formato válido."
    );

  }


  // ==========================================================
  // 2. CACHÉ
  // ==========================================================

  var cache =
    CacheService.getScriptCache();


  var cacheKey =
    "matricula:" +
    versionCacheMatriculas_() + ":" +
    idGrupo +
    ":" +
    (
      PERIODO_MATRICULAS ||
      "todos"
    );


  var cacheado =
    cache.get(
      cacheKey
    );


  if (
    cacheado !== null
  ) {

    return JSON.parse(
      cacheado
    );

  }


  // ==========================================================
  // 3. CONSTRUIR URL DEL DOCUMENTO FIRESTORE
  // ==========================================================

  var projectId =
    GCP_PROJECT_ID;


  var url =
    "https://firestore.googleapis.com/v1/projects/" +
    projectId +
    "/databases/(default)/documents/" +
    "matriculas/" +
    encodeURIComponent(
      String(PERIODO_MATRICULAS)
    ) +
    "/grupos/" +
    encodeURIComponent(
      idGrupo
    );


  // ==========================================================
  // 4. LEER DOCUMENTO
  // ==========================================================

  var respuesta =
    UrlFetchApp.fetch(
      url,
      {

        method:
          "GET",

        headers: {

          Authorization:
            "Bearer " +
            ScriptApp.getOAuthToken()

        },

        muteHttpExceptions:
          true

      }
    );


  var codigo =
    respuesta.getResponseCode();


  // ==========================================================
  // 5. GRUPO NO ENCONTRADO
  // ==========================================================

  if (
    codigo === 404
  ) {

    return [];

  }


  if (
    codigo < 200 ||
    codigo >= 300
  ) {

    throw new Error(
      "Error al consultar matrícula del grupo " +
      idGrupo +
      " en Firestore. " +
      "HTTP " +
      codigo +
      ": " +
      respuesta.getContentText()
    );

  }


  // ==========================================================
  // 6. CONVERTIR DOCUMENTO
  // ==========================================================

  var documento =
    JSON.parse(
      respuesta.getContentText()
    );


  var campos =
    documento.fields || {};


  var datos =
    convertirValorFirestore_({
      mapValue: {
        fields:
          campos
      }
    });


  // ==========================================================
  // 7. OBTENER ESTUDIANTES
  // ==========================================================

  var estudiantes =
    Array.isArray(
      datos.estudiantes
    )
      ? datos.estudiantes
      : [];


  // ==========================================================
  // 8. MAPEAR AL FORMATO QUE YA USA EL FRONTEND
  // ==========================================================

  var resultado =
    estudiantes.map(
      function(estudiante) {

        return {

          identificacion:
            String(
              estudiante.Identificacion || ""
            ).trim(),

          nombres:
            String(
              estudiante.NombresDeEstudiante || ""
            ).trim(),

          apellidos:
            String(
              estudiante.ApellidosDeEstudiante || ""
            ).trim(),

          email:
            String(
              estudiante.Email || ""
            ).trim(),

          emailInstitucional:
            String(
              estudiante.EmailInstitucional ||
              estudiante.emailInstitucional ||
              ""
            ).trim(),

        };

      }
    );


  // ==========================================================
  // 9. ORDENAR
  // ==========================================================

  resultado.sort(
    function(a, b) {

      var apellidoA =
        a.apellidos.toLowerCase();

      var apellidoB =
        b.apellidos.toLowerCase();


      if (
        apellidoA < apellidoB
      ) {

        return -1;

      }


      if (
        apellidoA > apellidoB
      ) {

        return 1;

      }


      return a.nombres
        .toLowerCase()
        .localeCompare(
          b.nombres.toLowerCase()
        );

    }
  );


  // ==========================================================
  // 10. CACHÉ
  // ==========================================================

  cache.put(
    cacheKey,
    JSON.stringify(
      resultado
    ),
    CACHE_SECONDS
  );


  return resultado;

}


/**
 * ============================================================
 * PROCESAR CURRÍCULO
 * ============================================================
 */

function sincronizarCatalogosDesdeSheets() {

  try {

    // ============================================================
    // 1. ABRIR LIBRO DE INFORMACIÓN INSTITUCIONAL
    // ============================================================

    const spreadsheet =
      SpreadsheetApp.openById(
        ID_HOJA_INFO_PB
      );


    // ============================================================
    // 2. EVIDENCIAS DE PRODUCTO
    // ============================================================

    const hojaTipologia =
      spreadsheet.getSheetByName(
        "EvidenciaProducto"
      );

    if (!hojaTipologia) {

      throw new Error(
        'No se encontró la hoja "EvidenciaProducto".'
      );

    }


    const datosTipologia =
      hojaTipologia
        .getDataRange()
        .getValues();


    if (
      datosTipologia.length < 2
    ) {

      throw new Error(
        'La hoja "EvidenciaProducto" no contiene datos.'
      );

    }


    const encabezadosTipologia =
      datosTipologia[0].map(
        function(h) {

          return String(h).trim();

        }
      );


    const idxTipologiaId =
      encabezadosTipologia.indexOf(
        "id"
      );


    const idxTipologiaNombre =
      encabezadosTipologia.indexOf(
        "nombre"
      );


    if (
      idxTipologiaId === -1 ||
      idxTipologiaNombre === -1
    ) {

      throw new Error(
        'La hoja "EvidenciaProducto" debe contener las columnas "id" y "nombre".'
      );

    }


    const evidenciasProducto =
      datosTipologia
        .slice(1)
        .filter(
          function(fila) {

            return (
              fila[idxTipologiaId] !== "" &&
              fila[idxTipologiaId] !== null
            );

          }
        )
        .map(
          function(fila) {

            return {

              id:
                String(
                  fila[idxTipologiaId]
                ).trim(),

              nombre:
                String(
                  fila[idxTipologiaNombre] || ""
                ).trim()

            };

          }
        );


    // ============================================================
    // 3. EVIDENCIAS DE DESEMPEÑO
    // ============================================================

    const hojaModalidades =
      spreadsheet.getSheetByName(
        "EvidenciaDesempeno"
      );


    if (!hojaModalidades) {

      throw new Error(
        'No se encontró la hoja "EvidenciaDesempeno".'
      );

    }


    const datosModalidades =
      hojaModalidades
        .getDataRange()
        .getValues();


    if (
      datosModalidades.length < 2
    ) {

      throw new Error(
        'La hoja "EvidenciaDesempeno" no contiene datos.'
      );

    }


    const encabezadosModalidades =
      datosModalidades[0].map(
        function(h) {

          return String(h).trim();

        }
      );


    const idxModalidadId =
      encabezadosModalidades.indexOf(
        "id"
      );


    const idxModalidadNombre =
      encabezadosModalidades.indexOf(
        "nombre"
      );


    if (
      idxModalidadId === -1 ||
      idxModalidadNombre === -1
    ) {

      throw new Error(
        'La hoja "EvidenciaDesempeno" debe contener las columnas "id" y "nombre".'
      );

    }


    const evidenciasDesempeno =
      datosModalidades
        .slice(1)
        .filter(
          function(fila) {

            return (
              fila[idxModalidadId] !== "" &&
              fila[idxModalidadId] !== null
            );

          }
        )
        .map(
          function(fila) {

            return {

              id:
                String(
                  fila[idxModalidadId]
                ).trim(),

              nombre:
                String(
                  fila[idxModalidadNombre] || ""
                ).trim()

            };

          }
        );


    // ============================================================
    // 4. MODALIDAD DE MUESTRA
    // ============================================================

    const hojaModalidadMuestra =
      spreadsheet.getSheetByName(
        "ModalidadMuestra"
      );

    if (!hojaModalidadMuestra) {
      throw new Error(
        'No se encontró la hoja "ModalidadMuestra".'
      );
    }

    const datosModalidadMuestra =
      hojaModalidadMuestra
        .getDataRange()
        .getValues();

    if (datosModalidadMuestra.length < 2) {
      throw new Error(
        'La hoja "ModalidadMuestra" no contiene datos.'
      );
    }

    const encabezadosModalidadMuestra =
      datosModalidadMuestra[0].map(function(h) {
        return String(h).trim();
      });

    const idxModalidadMuestraId =
      encabezadosModalidadMuestra.indexOf("id");

    const idxModalidadMuestraNombre =
      encabezadosModalidadMuestra.indexOf("nombre");

    if (
      idxModalidadMuestraId === -1 ||
      idxModalidadMuestraNombre === -1
    ) {
      throw new Error(
        'La hoja "ModalidadMuestra" debe contener las columnas "id" y "nombre".'
      );
    }

    const modalidadesMuestra =
      datosModalidadMuestra
        .slice(1)
        .filter(function(fila) {
          return (
            fila[idxModalidadMuestraId] !== "" &&
            fila[idxModalidadMuestraId] !== null
          );
        })
        .map(function(fila) {
          return {
            id: String(fila[idxModalidadMuestraId]).trim(),
            nombre: String(
              fila[idxModalidadMuestraNombre] || ""
            ).trim()
          };
        });


    // ============================================================
    // 5. LÍNEAS DE INVESTIGACIÓN
    // ============================================================

    const hojaLineas =
      spreadsheet.getSheetByName(
        "LineaInvestigacion"
      );


    if (!hojaLineas) {

      throw new Error(
        'No se encontró la hoja "LineaInvestigacion".'
      );

    }


    const datosLineas =
      hojaLineas
        .getDataRange()
        .getValues();


    if (
      datosLineas.length < 2
    ) {

      throw new Error(
        'La hoja "LineaInvestigacion" no contiene datos.'
      );

    }


    const encabezadosLineas =
      datosLineas[0].map(
        function(h) {

          return String(h).trim();

        }
      );


    const idxLineaId =
      encabezadosLineas.indexOf(
        "id"
      );


    const idxLineaGrupo =
      encabezadosLineas.indexOf(
        "grupoInv"
      );


    const idxLineaNombre =
      encabezadosLineas.indexOf(
        "nombre"
      );


    if (
      idxLineaId === -1 ||
      idxLineaGrupo === -1 ||
      idxLineaNombre === -1
    ) {

      throw new Error(
        'La hoja "LineaInvestigacion" debe contener las columnas "id", "grupoInv" y "nombre".'
      );

    }


    const lineasInvestigacion =
      datosLineas
        .slice(1)
        .filter(
          function(fila) {

            return (
              fila[idxLineaId] !== "" &&
              fila[idxLineaId] !== null
            );

          }
        )
        .map(
          function(fila) {

            return {

              id:
                String(
                  fila[idxLineaId]
                ).trim(),

              grupoInv:
                String(
                  fila[idxLineaGrupo] || ""
                ).trim(),

              nombre:
                String(
                  fila[idxLineaNombre] || ""
                ).trim()

            };

          }
        );


    // ============================================================
    // 6. AGENDA CTeI+Ex
    // ============================================================

    const hojaAgendaCteiEx =
      spreadsheet.getSheetByName(
        "ctei+ex"
      );

    if (!hojaAgendaCteiEx) {
      throw new Error(
        'No se encontró la hoja "ctei+ex".'
      );
    }

    const datosAgendaCteiEx =
      hojaAgendaCteiEx
        .getDataRange()
        .getValues();

    if (datosAgendaCteiEx.length < 2) {
      throw new Error(
        'La hoja "ctei+ex" no contiene datos.'
      );
    }

    const encabezadosAgendaCteiEx =
      datosAgendaCteiEx[0].map(function(h) {
        return String(h).trim();
      });

    const idxAgendaCteiExId =
      encabezadosAgendaCteiEx.indexOf("id");

    const idxAgendaCteiExNombre =
      encabezadosAgendaCteiEx.indexOf("nombre");

    if (
      idxAgendaCteiExId === -1 ||
      idxAgendaCteiExNombre === -1
    ) {
      throw new Error(
        'La hoja "ctei+ex" debe contener las columnas "id" y "nombre".'
      );
    }

    const agendaCteiEx =
      datosAgendaCteiEx
        .slice(1)
        .filter(function(fila) {
          return (
            fila[idxAgendaCteiExId] !== "" &&
            fila[idxAgendaCteiExId] !== null
          );
        })
        .map(function(fila) {
          return {
            id: String(fila[idxAgendaCteiExId]).trim(),
            nombre: String(
              fila[idxAgendaCteiExNombre] || ""
            ).trim()
          };
        });


    // ============================================================
    // 7. CONTEXTO DE PROYECTOS
    // ============================================================

    const hojaContextoProyectos =
      spreadsheet.getSheetByName(
        "contextoProyectos"
      );

    if (!hojaContextoProyectos) {
      throw new Error(
        'No se encontró la hoja "contextoProyectos".'
      );
    }

    const datosContextoProyectos =
      hojaContextoProyectos
        .getDataRange()
        .getValues();

    if (datosContextoProyectos.length < 2) {
      throw new Error(
        'La hoja "contextoProyectos" no contiene datos.'
      );
    }

    const encabezadosContextoProyectos =
      datosContextoProyectos[0].map(function(h) {
        return String(h).trim();
      });

    const idxContextoProyectoId =
      encabezadosContextoProyectos.indexOf("id");

    const idxContextoProyectoNombre =
      encabezadosContextoProyectos.indexOf("nombre");

    if (
      idxContextoProyectoId === -1 ||
      idxContextoProyectoNombre === -1
    ) {
      throw new Error(
        'La hoja "contextoProyectos" debe contener las columnas "id" y "nombre".'
      );
    }

    const contextoProyectos =
      datosContextoProyectos
        .slice(1)
        .filter(function(fila) {
          return (
            fila[idxContextoProyectoId] !== "" &&
            fila[idxContextoProyectoId] !== null
          );
        })
        .map(function(fila) {
          return {
            id: String(fila[idxContextoProyectoId]).trim(),
            nombre: String(
              fila[idxContextoProyectoNombre] || ""
            ).trim()
          };
        });


    // ============================================================
    // 7. CONSTRUIR DOCUMENTO
    // ============================================================

    const catalogos = {

      evidenciasProducto:
        evidenciasProducto,

      evidenciasDesempeno:
        evidenciasDesempeno,

      modalidadesMuestra:
        modalidadesMuestra,

      lineasInvestigacion:
        lineasInvestigacion,

      agendaCteiEx:
        agendaCteiEx,

      contextoProyectos:
        contextoProyectos,

      sincronizacion: {

        fuente:
          "Google Sheets",

        archivo:
          "Info_PB",

        fecha:
          new Date().toISOString()

      }

    };


    // ============================================================
    // 8. CONVERSIÓN JAVASCRIPT → FIRESTORE REST
    //
    // Se utiliza exactamente el mismo mecanismo que ya usa
    // el resto de tu Código.gs:
    //
    // JavaScript
    //      ↓
    // Firestore REST Value
    //      ↓
    // UrlFetchApp
    //
    // ============================================================

    // ============================================================
    // 7. CONVERTIR CATÁLOGOS A FIRESTORE
    // ============================================================

    const firestoreData =
      convertirAFirestore_(
        catalogos
      );


    // ============================================================
    // 8. PROYECTO FIREBASE / GOOGLE CLOUD
    //
    // IMPORTANTE:
    //
    // GCP_PROJECT_ID identifica el proyecto de Google Cloud.
    //
    // La constante que ya utilizas para este proyecto es:
    //
    // GCP_PROJECT_ID
    //
    // Su valor es:
    //
    // celtic-origin-508311-g0
    //
    // El proyecto de Google Cloud también contiene Firestore
    // donde está Firestore.
    //
    // ============================================================

    const projectId =
      GCP_PROJECT_ID;


    // ============================================================
    // 9. URL REST DE FIRESTORE
    // ============================================================

    const url =
      "https://firestore.googleapis.com/v1/projects/" +
      projectId +
      "/databases/(default)/documents/" +
      "configuracion/catalogos";


    // ============================================================
    // 10. GUARDAR EN FIRESTORE
    //
    // Mismo patrón que el resto de Código.gs:
    //
    // UrlFetchApp.fetch()
    // + OAuthToken
    // + PATCH
    //
    // ============================================================

    const response =
      UrlFetchApp.fetch(
        url,
        {

          method:
            "PATCH",

          contentType:
            "application/json",

          headers: {

            Authorization:
              "Bearer " +
              ScriptApp.getOAuthToken()

          },

          payload:
            JSON.stringify({

              fields:
                firestoreData.mapValue.fields

            }),

          muteHttpExceptions:
            true

        }
      );


    // ============================================================
    // 11. VALIDAR RESPUESTA
    // ============================================================

    const codigo =
      response.getResponseCode();


    const texto =
      response.getContentText();


    if (
      codigo < 200 ||
      codigo >= 300
    ) {

      throw new Error(

        "Error al guardar catálogos en Firestore. " +
        "HTTP " +
        codigo +
        ": " +
        texto

      );

    }


    // ============================================================
    // 12. INVALIDAR CACHÉ
    // ============================================================

    CacheService
      .getScriptCache()
      .remove(
        "datos_estaticos_frontend"
      );


    // ============================================================
    // 13. RESULTADO
    // ============================================================

    return {

      status:
        "SUCCESS",

      mensaje:
        "Catálogos sincronizados correctamente con Firestore.",

      resumen: {

        evidenciasProducto:
          evidenciasProducto.length,

        evidenciasDesempeno:
          evidenciasDesempeno.length,

        modalidadesMuestra:
          modalidadesMuestra.length,

        lineasInvestigacion:
          lineasInvestigacion.length,

        agendaCteiEx:
          agendaCteiEx.length

      }

    };


  } catch (error) {

    console.error(
      "Error en sincronizarCatalogosDesdeSheets:",
      error
    );


    return {

      status:
        "ERROR",

      message:
        error.message

    };

  }

}

function obtenerCurriculoPorCurso(codigoCurso) {

  codigoCurso =
    String(codigoCurso || "").trim();

  if (!codigoCurso) {

    throw new Error(
      "Debe indicarse el código del curso."
    );

  }


  var cache =
    CacheService.getScriptCache();

  var cacheKey =
    "curriculo:" + codigoCurso;

  var cacheado =
    cache.get(cacheKey);

  if (cacheado !== null) {

    return JSON.parse(
      cacheado
    );

  }


  var url =
    "https://firestore.googleapis.com/v1/projects/" +
    GCP_PROJECT_ID +
    "/databases/(default)/documents/curriculos/" +
    encodeURIComponent(codigoCurso);


  var respuesta =
    UrlFetchApp.fetch(
      url,
      {
        method: "GET",

        headers: {
          Authorization:
            "Bearer " +
            ScriptApp.getOAuthToken()
        },

        muteHttpExceptions: true
      }
    );


  var codigo =
    respuesta.getResponseCode();


  if (codigo === 404) {

    return null;

  }


  if (
    codigo < 200 ||
    codigo >= 300
  ) {

    throw new Error(
      "Error al consultar el currículo del curso " +
      codigoCurso +
      " en Firestore. HTTP " +
      codigo +
      ": " +
      respuesta.getContentText()
    );

  }


  var documento =
    JSON.parse(
      respuesta.getContentText()
    );


  var campos =
    documento.fields || {};


  var curso =
    convertirValorFirestore_({
      mapValue: {
        fields: campos
      }
    });


  var resultado = {

    codigoCurso:
      String(
        curso.codigo_curso || codigoCurso
      ).trim(),

    nombre:
      String(
        curso.nombre || ""
      ),

    unidadResultadoAprendizaje:
      String(
        curso.unidad_resultado_aprendizaje || ""
      ),

    unidadesDidacticas:
      Array.isArray(
        curso.unidades_didacticas
      )
        ? curso.unidades_didacticas
        : [],

    iras:
      Array.isArray(
        curso.iras
      )
        ? curso.iras
        : []

  };


  cache.put(
    cacheKey,
    JSON.stringify(resultado),
    CACHE_SECONDS
  );


  return resultado;

}

/**
 * ============================================================
 * UTILIDADES
 * ============================================================
 */

function normalizarTexto(valor) {

  return String(
    valor || ""
  )
    .trim()
    .toLowerCase();

}


function claveCacheProyectoAula_(idGrupo) {

  return "proyecto_aula:" +
    (PERIODO_OPERATIVO || "todos") + ":" +
    normalizarTexto(idGrupo);

}


function versionCacheMatriculas_() {

  return PropertiesService
    .getScriptProperties()
    .getProperty(
      "CACHE_VERSION_MATRICULAS"
    ) || "0";

}


function invalidarCacheMatriculas_() {

  PropertiesService
    .getScriptProperties()
    .setProperty(
      "CACHE_VERSION_MATRICULAS",
      String(Date.now())
    );

}



/**
 * ============================================================
 * CONTEXTO DEL USUARIO
 * ============================================================
 */

function obtenerEstudiantesDelGrupo(
  idGrupo
) {

  try {

    var correo =
      normalizarTexto(
        Session
          .getActiveUser()
          .getEmail()
      );


    if (
      !correo ||
      !correo.endsWith(
        "@" +
        DOMINIO_INSTITUCIONAL
      )
    ) {

      return {

        status:
          "ERROR",

        message:
          "No se pudo validar la cuenta institucional del docente."

      };

    }


    var docente =
      consultarDocenteYGrupo_(
        correo,
        idGrupo
      );


    if (!docente) {

      throw new Error(
        "El grupo seleccionado no está asignado al docente autenticado."
      );

    }


    return {

      status:
        "SUCCESS",

      estudiantes:
        leerEstudiantesDelGrupo(
          idGrupo
        )

    };


  } catch (error) {

    return {

      status:
        "ERROR",

      message:
        "No fue posible cargar los estudiantes del grupo: " +
        error.toString()

    };

  }

}


/**
 * ============================================================
 * CONTEXTO DEL DOCENTE
 * ============================================================
 */

function obtenerContextoUsuario() {

  var correo =
    normalizarTexto(
      Session
        .getActiveUser()
        .getEmail()
    );


  if (!correo) {

    return {

      status:
        "ERROR",

      message:
        "No fue posible identificar la cuenta institucional. Verifica que la aplicación esté restringida a usuarios de la organización."

    };

  }


  if (
    !correo.endsWith(
      "@" +
      DOMINIO_INSTITUCIONAL
    )
  ) {

    return {

      status:
        "ERROR",

      message:
        "La cuenta autenticada no pertenece al dominio institucional autorizado."

    };

  }


  var grupos =
    consultarGruposDocente_(
      correo
    );


  if (
    grupos.length === 0
  ) {

    return {

      status:
        "ERROR",

      message:
        "No se encontraron grupos asignados para el correo institucional autenticado."

    };

  }


  var primerGrupo =
    grupos[0];


  return {

    status:
      "SUCCESS",

    docente: {

      idDocente:
        primerGrupo.idDocente,

      nombre:
        primerGrupo.nombreDocenteCompleto ||
        [
          primerGrupo.nombreDocente,
          primerGrupo.apellidoDocente
        ]
          .filter(Boolean)
          .join(" "),

      apellido:
        primerGrupo.apellidoDocente,

      email:
        correo

    },

    grupos:
      grupos

  };

}


/**
 * ============================================================
 * GRUPOS DEL DOCENTE
 * ============================================================
 */

function consultarGruposDocente_(correo) {

  correo =
    normalizarTexto(
      correo
    );


  if (!correo) {
    return [];
  }


  // ==========================================================
  // CACHÉ
  // ==========================================================

  var cache =
    CacheService.getScriptCache();

  var cacheKey =
    "firestore_grupos_docente:" +
    versionCacheMatriculas_() + ":" +
    correo +
    ":" +
    (
      PERIODO_MATRICULAS ||
      "todos"
    );

  var cacheado =
    cache.get(cacheKey);


  if (cacheado !== null) {

    try {

      var datosCache =
        JSON.parse(cacheado);

      if (Array.isArray(datosCache)) {
        return datosCache;
      }

    } catch (errorCache) {

      cache.remove(
        cacheKey
      );

    }

  }


  // ==========================================================
  // FIRESTORE
  // ==========================================================

  var projectId =
    GCP_PROJECT_ID;


  var parentPeriodo =
    "projects/" +
    projectId +
    "/databases/(default)/documents/" +
    "matriculas/" +
    encodeURIComponent(
      String(PERIODO_MATRICULAS)
    );


  var url =
    "https://firestore.googleapis.com/v1/" +
    parentPeriodo +
    ":runQuery";


  // ==========================================================
  // CONSULTA
  // ==========================================================

  var payload = {

    structuredQuery: {

      from: [

        {
          collectionId:
            "grupos"
        }

      ],

      where: {

        fieldFilter: {

          field: {

            fieldPath:
              "docente.emailInstitucionalDocente"

          },

          op:
            "EQUAL",

          value: {

            stringValue:
              correo

          }

        }

      }

    }

  };


  // ==========================================================
  // EJECUTAR
  // ==========================================================

  var respuesta =
    UrlFetchApp.fetch(
      url,
      {

        method:
          "POST",

        contentType:
          "application/json",

        headers: {

          Authorization:
            "Bearer " +
            ScriptApp.getOAuthToken()

        },

        payload:
          JSON.stringify(
            payload
          ),

        muteHttpExceptions:
          true

      }
    );


  var codigo =
    respuesta.getResponseCode();


  var texto =
    respuesta.getContentText()
      .trim();


  // ==========================================================
  // VALIDAR RESPUESTA HTTP
  // ==========================================================

  if (
    codigo < 200 ||
    codigo >= 300
  ) {

    throw new Error(
      "Error al consultar grupos del docente en Firestore. " +
      "HTTP " +
      codigo +
      ": " +
      texto
    );

  }


  // ==========================================================
  // RESPUESTA VACÍA
  // ==========================================================

  if (!texto) {
    return [];
  }


  // ==========================================================
  // PARSEAR RESPUESTA COMPLETA
  // ==========================================================

  /*
   * Firestore está devolviendo runQuery como un arreglo JSON:
   *
   * [
   *   {
   *     "document": {
   *       ...
   *     }
   *   },
   *   {
   *     "document": {
   *       ...
   *     }
   *   }
   * ]
   *
   * Por tanto, NO debemos separar por saltos de línea.
   */

  var resultados;

  try {

    resultados =
      JSON.parse(
        texto
      );

  } catch (errorParse) {

    throw new Error(
      "Firestore devolvió una respuesta JSON inválida " +
      "al consultar los grupos del docente: " +
      errorParse.message +
      ". Respuesta recibida: " +
      texto.substring(
        0,
        1000
      )
    );

  }


  if (
    !Array.isArray(
      resultados
    )
  ) {

    throw new Error(
      "La respuesta de Firestore al consultar los grupos " +
      "no tiene el formato esperado. " +
      "Se esperaba un arreglo JSON."
    );

  }


  // ==========================================================
  // PROCESAR GRUPOS
  // ==========================================================

  var grupos = [];


  resultados.forEach(
    function(resultado) {

      // ------------------------------------------------------
      // Algunos resultados de runQuery pueden no contener
      // documento.
      // ------------------------------------------------------

      if (
        !resultado ||
        !resultado.document
      ) {

        return;

      }


      var documento =
        resultado.document;


      var campos =
        documento.fields || {};


      // ------------------------------------------------------
      // Firestore → JavaScript
      // ------------------------------------------------------

      var datos =
        convertirValorFirestore_({
          mapValue: {
            fields:
              campos
          }
        });


      if (
        !datos ||
        typeof datos !== "object"
      ) {

        return;

      }


      // ------------------------------------------------------
      // Datos anidados
      // ------------------------------------------------------

      var docente =
        datos.docente || {};

      var curso =
        datos.curso || {};


      // ------------------------------------------------------
      // Construir contrato del grupo
      // ------------------------------------------------------

      var grupo = {

        idGrupo:
          String(
            datos.idGrupo ||
            ""
          ).trim(),


        codigoCurso:
          String(
            datos.codigoCursoFuncional ||
            curso.codigoInterno ||
            ""
          ).trim(),


        nombreCurso:
          String(
            curso.asignatura ||
            ""
          ).trim(),


        numeroGrupo:
          String(
            datos.numeroGrupo ||
            ""
          ).trim(),


        idDocente:
          String(
            docente.identificacionDocente ||
            ""
          ).trim(),


        nombreDocente:
          String(
            docente.nombresDeDocente ||
            ""
          ).trim(),


        apellidoDocente:
          String(
            docente.apellidosDeDocente ||
            ""
          ).trim(),


        nombreDocenteCompleto:
          [
            docente.nombresDeDocente,
            docente.apellidosDeDocente
          ]
            .filter(
              Boolean
            )
            .join(" ")
            .trim(),


        totalEstudiantes:
          datos.totalEstudiantes !==
          undefined
            ? Number(
                datos.totalEstudiantes
              )
            : Array.isArray(
                datos.estudiantes
              )
                ? datos.estudiantes.length
                : 0

      };


      // ------------------------------------------------------
      // Agregar únicamente grupos válidos
      // ------------------------------------------------------

      if (
        grupo.idGrupo
      ) {

        grupos.push(
          grupo
        );

      }

    }
  );


  // ==========================================================
  // ORDENAR
  // ==========================================================

  grupos.sort(
    function(a, b) {

      var cursoA =
        a.codigoCurso.toLowerCase();

      var cursoB =
        b.codigoCurso.toLowerCase();


      if (
        cursoA < cursoB
      ) {

        return -1;

      }


      if (
        cursoA > cursoB
      ) {

        return 1;

      }


      return a.numeroGrupo.localeCompare(
        b.numeroGrupo,
        undefined,
        {
          numeric: true
        }
      );

    }
  );


  // ==========================================================
  // CACHÉ
  // ==========================================================

  cache.put(
    cacheKey,
    JSON.stringify(
      grupos
    ),
    CACHE_SECONDS
  );


  // ==========================================================
  // RETORNAR
  // ==========================================================

  return grupos;

}


function buscarCursosIntegracion(
  criterio
) {

  criterio =
    String(criterio || "").trim();

  if (!criterio) {
    return {
      status: "SUCCESS",
      cursos: []
    };
  }

  var resultados = [];
  var vistos = {};

  [
    [
      "codigoCursoFuncional",
      criterio.toUpperCase()
    ],
    [
      "curso.asignatura",
      criterio.toUpperCase()
    ]
  ].forEach(function(busqueda) {

    var grupos =
      buscarGruposPorPrefijo_(
        busqueda[0],
        busqueda[1]
      );

    grupos.forEach(function(grupo) {

      if (
        grupo.idGrupo &&
        !vistos[grupo.idGrupo]
      ) {
        vistos[grupo.idGrupo] = true;
        resultados.push(grupo);
      }

    });

  });

  return {
    status: "SUCCESS",
    cursos: resultados
  };
}


function buscarGruposPorPrefijo_(
  fieldPath,
  criterio
) {

  var parentPeriodo =
    "projects/" +
    GCP_PROJECT_ID +
    "/databases/(default)/documents/" +
    "matriculas/" +
    encodeURIComponent(
      String(PERIODO_MATRICULAS)
    );

  var payload = {
    structuredQuery: {
      from: [
        {
          collectionId: "grupos"
        }
      ],
      where: {
        compositeFilter: {
          op: "AND",
          filters: [
            {
              fieldFilter: {
                field: {
                  fieldPath: fieldPath
                },
                op: "GREATER_THAN_OR_EQUAL",
                value: {
                  stringValue: criterio
                }
              }
            },
            {
              fieldFilter: {
                field: {
                  fieldPath: fieldPath
                },
                op: "LESS_THAN",
                value: {
                  stringValue: criterio + "\uf8ff"
                }
              }
            }
          ]
        }
      },
      orderBy: [
        {
          field: {
            fieldPath: fieldPath
          },
          direction: "ASCENDING"
        }
      ],
    }
  };

  var respuesta =
    UrlFetchApp.fetch(
      "https://firestore.googleapis.com/v1/" +
      parentPeriodo +
      ":runQuery",
      {
        method: "POST",
        contentType: "application/json",
        headers: {
          Authorization:
            "Bearer " +
            ScriptApp.getOAuthToken()
        },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      }
    );

  var codigo =
    respuesta.getResponseCode();

  if (codigo < 200 || codigo >= 300) {
    throw new Error(
      "Error al consultar cursos de integración. " +
      "HTTP " +
      codigo +
      ": " +
      respuesta.getContentText()
    );
  }

  var resultados =
    JSON.parse(
      respuesta.getContentText() || "[]"
    );

  return resultados
    .filter(function(resultado) {
      return resultado && resultado.document;
    })
    .map(function(resultado) {

      var datos =
        convertirValorFirestore_({
          mapValue: {
            fields:
              resultado.document.fields || {}
          }
        });

      var docente = datos.docente || {};
      var curso = datos.curso || {};

      return {
        idGrupo:
          String(datos.idGrupo || "").trim(),
        codigoCursoFuncional:
          String(
            datos.codigoCursoFuncional ||
            curso.codigoInterno ||
            ""
          ).trim(),
        asignatura:
          String(curso.asignatura || "").trim(),
        numeroGrupo:
          String(datos.numeroGrupo || "").trim(),
        nombresDeDocente:
          String(docente.nombresDeDocente || "").trim(),
        apellidosDeDocente:
          String(docente.apellidosDeDocente || "").trim()
      };

    });
}


/**
 * ============================================================
 * DOCENTE + GRUPO
 * ============================================================
 */

function consultarDocenteYGrupo_(
  correo,
  idGrupo
) {

  var grupos =
    consultarGruposDocente_(
      correo
    );


  return grupos.find(
    function(grupo) {

      return String(
        grupo.idGrupo
      ) === String(
        idGrupo
      );

    }
  ) || null;

}


/**
 * ============================================================
 * VALIDAR ESTUDIANTES
 * ============================================================
 */

function validarEstudiantesDelGrupo(
  idGrupo,
  listaEstudiantes
) {

  var estudiantes =
    leerEstudiantesDelGrupo(
      idGrupo
    );

  if (
    estudiantes.length === 0
  ) {

    throw new Error(
      "No hay matrícula disponible para el grupo seleccionado."
    );

  }

  var matriculados = {};

  estudiantes.forEach(
    function(estudiante) {

      matriculados[
        String(
          estudiante.identificacion
        )
      ] = true;

    }
  );

  (
    listaEstudiantes || []
  ).forEach(
    function(estudiante) {

      var cedula =
        String(
          estudiante.cedula || ""
        ).trim();

      if (
        !cedula ||
        !matriculados[cedula]
      ) {

        throw new Error(
          "El estudiante " +
          cedula +
          " no pertenece al grupo seleccionado."
        );

      }

    }
  );

}


function validarIdEnCatalogoProyecto_(
  valor,
  catalogo,
  nombreCampo
) {

  var id =
    String(valor || "").trim();

  var existe =
    Array.isArray(catalogo) &&
    catalogo.some(function(item) {

      return String(
        item && item.id
      ).trim() === id;

    });

  if (!existe) {
    throw new Error(
      "El valor seleccionado para " +
      nombreCampo +
      " no existe en el catálogo vigente."
    );
  }
}


/**
 * ============================================================
 * GUARDAR PROYECTO DE AULA
 * ============================================================
 */

function guardarProyectoAula(payload) {

  try {

    payload = payload || {};

    if (!payload.idGrupo) {
      throw new Error("Debe seleccionarse un grupo.");
    }

    if (payload.autorizacionDatos !== true) {
      throw new Error(
        "Debe autorizar el tratamiento de datos personales antes de guardar el proyecto."
      );
    }

    // ---------------------------------------------------------
    // Autenticación
    // ---------------------------------------------------------

    var correoAutenticado =
      normalizarTexto(Session.getActiveUser().getEmail());

    if (
      !correoAutenticado ||
      !correoAutenticado.endsWith("@" + DOMINIO_INSTITUCIONAL)
    ) {
      throw new Error(
        "No se pudo validar la cuenta institucional del docente."
      );
    }

    // ---------------------------------------------------------
    // Validar grupo
    // ---------------------------------------------------------

    var docenteAutenticado =
      consultarDocenteYGrupo_(
        correoAutenticado,
        payload.idGrupo
      );

    if (!docenteAutenticado) {
      throw new Error(
        "El grupo seleccionado no está asignado al docente autenticado."
      );
    }

    // ---------------------------------------------------------
    // Validar título
    // ---------------------------------------------------------

    var tituloGeneral =
      String(payload.titulo || "").trim();

    if (!tituloGeneral) {
      throw new Error(
        "El Proyecto de Aula debe tener un título general."
      );
    }

    var enunciadoGeneral =
      String(payload.enunciado || "").trim();

    if (!enunciadoGeneral) {
      throw new Error(
        "El Proyecto de Aula debe tener un enunciado o descripción."
      );
    }

    if (
      !Array.isArray(payload.listaIras) ||
      payload.listaIras.length === 0
    ) {
      throw new Error(
        "Debe seleccionarse o registrar al menos un indicador IRA."
      );
    }

    var catalogosProyecto =
      obtenerDatosEstaticos();

    var listasCatalogo = [
      [
        payload.listaEvidenciasProducto,
        catalogosProyecto.EvidenciasProducto,
        "la evidencia de producto"
      ],
      [
        payload.listaEvidenciasDesempeno,
        catalogosProyecto.EvidenciasDesempeno,
        "la evidencia de desempeño"
      ],
      [
        payload.ModalidadMuestra,
        catalogosProyecto.ModalidadesMuestra,
        "la modalidad de muestra"
      ],
      [
        payload.listaLineasInvest,
        catalogosProyecto.LineasInvestigacion,
        "la línea de investigación"
      ],
      [
        payload.listaAgendaCteiEx,
        catalogosProyecto.AgendaCTEIEx,
        "la agenda CTeI+Ex"
      ]
    ];

    listasCatalogo.forEach(function(listaCatalogo) {
      if (listaCatalogo[2] === "la modalidad de muestra") {
        if (!String(listaCatalogo[0] || "").trim()) {
          throw new Error(
            "Debe seleccionarse una modalidad de muestra."
          );
        }

        validarIdEnCatalogoProyecto_(
          listaCatalogo[0],
          listaCatalogo[1],
          listaCatalogo[2]
        );

        return;
      }

      if (
        !Array.isArray(listaCatalogo[0]) ||
        listaCatalogo[0].length === 0
      ) {
        throw new Error(
          "Debe seleccionarse al menos una " +
          listaCatalogo[2] +
          "."
        );
      }

      listaCatalogo[0].forEach(function(id) {

      validarIdEnCatalogoProyecto_(
        id,
        listaCatalogo[1],
        listaCatalogo[2]
      );

      });
    });

    if (
      !String(
        payload.detalleModalidadMuestra ||
        ""
      ).trim()
    ) {
      throw new Error(
        "Debe ingresar la información adicional de la modalidad."
      );
    }

    // ---------------------------------------------------------
    // Validar proyectos
    // ---------------------------------------------------------

    if (
      !Array.isArray(payload.listaProyectos) ||
      payload.listaProyectos.length === 0
    ) {
      throw new Error(
        "Debe existir al menos un proyecto específico de equipo."
      );
    }

    var proyectos = [];
    var numerosProyectos = {};
    var todosLosEstudiantes = [];
    var equiposPorEstudiante = {};

    payload.listaProyectos.forEach(function(proyecto) {

      if (!proyecto) {
        throw new Error(
          "Existe un proyecto de equipo inválido."
        );
      }

      var numeroProyecto =
        Number(proyecto.numeroProyecto);

      if (
        !Number.isInteger(numeroProyecto) ||
        numeroProyecto < 1 ||
        numeroProyecto > 999
      ) {
        throw new Error(
          "El número de proyecto/equipo debe ser un entero entre 1 y 999."
        );
      }

      if (numerosProyectos[numeroProyecto]) {
        throw new Error(
          "El proyecto/equipo " +
          numeroProyecto +
          " está repetido."
        );
      }

      numerosProyectos[numeroProyecto] = true;

      var tituloProyecto =
        String(proyecto.titulo || "").trim();

      if (!tituloProyecto) {
        throw new Error(
          "Cada equipo debe tener un título de proyecto específico."
        );
      }

      var tipoProyecto =
        String(
          proyecto.tipoProyecto ||
          (proyecto.esPia === true ? "PIA" : "PA")
        ).trim().toUpperCase();

      if (
        tipoProyecto !== "PA" &&
        tipoProyecto !== "PIA"
      ) {
        throw new Error(
          "Cada proyecto de equipo debe indicar si es PA o PIA."
        );
      }

      var esPia =
        tipoProyecto === "PIA";

      var contextos =
        Array.isArray(proyecto.contexto)
          ? proyecto.contexto
              .map(function(id) {
                return String(id).trim();
              })
              .filter(function(id) {
                return id !== "";
              })
          : String(proyecto.contexto || "").trim()
            ? [String(proyecto.contexto).trim()]
            : [];

      if (!contextos.length) {
        throw new Error(
          "El proyecto del equipo " +
          numeroProyecto +
          " debe indicar el ámbito de contextualización / articulación."
        );
      }

      contextos.forEach(function(contexto) {
        validarIdEnCatalogoProyecto_(
          contexto,
          catalogosProyecto.ContextoProyectos,
          "el ámbito de contextualización / articulación"
        );
      });

      var integraciones =
        Array.isArray(proyecto.integraciones)
          ? proyecto.integraciones.map(function(valor) {
              return {
                idGrupo: String(valor.idGrupo || "").trim(),
                asignatura: String(valor.asignatura || "").trim(),
                nombresDeDocente: String(valor.nombresDeDocente || "").trim(),
                apellidosDeDocente: String(valor.apellidosDeDocente || "").trim()
              };
            }).filter(function(integracion) {
              return integracion.idGrupo;
            })
          : [];

      if (
        esPia &&
        integraciones.length === 0
      ) {
        throw new Error(
          "Los proyectos integradores deben indicar el código y nombre del curso, o el nombre de la estrategia académica con la que se integran."
        );
      }

      if (
        !Array.isArray(proyecto.estudiantes) ||
        proyecto.estudiantes.length === 0
      ) {
        throw new Error(
          "El proyecto del equipo " +
          numeroProyecto +
          " debe tener al menos un estudiante."
        );
      }

      var estudiantes =
        proyecto.estudiantes.map(function(estudiante) {

          if (!estudiante) {
            throw new Error(
              "Existe un estudiante inválido en el proyecto " +
              numeroProyecto +
              "."
            );
          }

          var cedula =
            String(estudiante.cedula || "").trim();

          var equipoNumero =
            Number(estudiante.equipoNumero);

          if (!cedula) {
            throw new Error(
              "Existe un estudiante sin cédula válida."
            );
          }

          if (
            Object.prototype.hasOwnProperty.call(
              equiposPorEstudiante,
              cedula
            )
          ) {
            throw new Error(
              "El estudiante " +
              cedula +
              " no puede pertenecer a más de un equipo."
            );
          }

          if (
            !Number.isInteger(equipoNumero) ||
            equipoNumero !== numeroProyecto
          ) {
            throw new Error(
              "Los estudiantes del proyecto " +
              numeroProyecto +
              " deben pertenecer al equipo " +
              numeroProyecto +
              "."
            );
          }

          equiposPorEstudiante[cedula] = numeroProyecto;

          todosLosEstudiantes.push({
            cedula: cedula,
            equipoNumero: equipoNumero
          });

          return {
            cedula: cedula,
            equipo_numero: equipoNumero
          };
        });

      proyectos.push({
        numero_proyecto: numeroProyecto,
        titulo: tituloProyecto,
        contexto: contextos,
        tipo_proyecto: tipoProyecto,
        es_pia: esPia,
        integraciones: esPia
          ? integraciones
          : [],
        estudiantes: estudiantes
      });
    });

    // ---------------------------------------------------------
    // Validar matrícula una sola vez para todo el Proyecto
    // ---------------------------------------------------------

    validarEstudiantesDelGrupo(
      payload.idGrupo,
      todosLosEstudiantes
    );

    // ---------------------------------------------------------
    // ID único
    // ---------------------------------------------------------

    var idProyectoAula =
      String(PERIODO_OPERATIVO) +
      "-" +
      String(docenteAutenticado.idDocente) +
      "-" +
      String(docenteAutenticado.codigoCurso || "") +
      "-" +
      String(docenteAutenticado.numeroGrupo || "");

    // ---------------------------------------------------------
    // Documento Firestore
    // ---------------------------------------------------------

    var url =
      "https://firestore.googleapis.com/v1/projects/" +
      GCP_PROJECT_ID +
      "/databases/(default)/documents/proyectos_aula/" +
      idProyectoAula;

    var token =
      ScriptApp.getOAuthToken();

    // ---------------------------------------------------------
    // Consultar documento existente
    // ---------------------------------------------------------

    var lectura =
      UrlFetchApp.fetch(url, {
        method: "GET",
        headers: {
          Authorization: "Bearer " + token
        },
        muteHttpExceptions: true
      });

    var codigoLectura =
      lectura.getResponseCode();

    var proyectoExistente = null;

    if (codigoLectura === 200) {
      proyectoExistente =
        JSON.parse(lectura.getContentText());
    } else if (codigoLectura !== 404) {
      throw new Error(
        "Error al consultar Proyecto de Aula en Firestore. " +
        "HTTP " +
        codigoLectura +
        ": " +
        lectura.getContentText()
      );
    }

    var proyectoExistia =
      proyectoExistente !== null;

    // ---------------------------------------------------------
    // Fecha de creación
    // ---------------------------------------------------------

    var fechaCreacion;

    if (
      proyectoExistia &&
      proyectoExistente.fields &&
      proyectoExistente.fields.fecha_creacion
    ) {

      var campoFecha =
        proyectoExistente.fields.fecha_creacion;

      if (campoFecha.timestampValue) {
        fechaCreacion =
          new Date(campoFecha.timestampValue);
      } else {
        fechaCreacion =
          new Date();
      }

    } else {
      fechaCreacion =
        new Date();
    }

    var fechaActualizacion =
      new Date();

    // ---------------------------------------------------------
    // Construir Proyecto de Aula
    // ---------------------------------------------------------

    var proyectoAula = {

      id_proyecto_aula:
        idProyectoAula,

      periodo:
        Number(PERIODO_OPERATIVO),

      id_grupo:
        String(payload.idGrupo),

      autorizacion_datos:
        true,

      fecha_autorizacion_datos:
        fechaActualizacion,

      codigo_curso:
        String(docenteAutenticado.codigoCurso || ""),

      numero_grupo:
        String(docenteAutenticado.numeroGrupo || ""),

      id_docente:
        String(docenteAutenticado.idDocente),

      nombre_docente:
        String(docenteAutenticado.nombreDocente || ""),

      apellido_docente:
        String(docenteAutenticado.apellidoDocente || ""),

      email_docente:
        correoAutenticado,

      programa:
        null,

      titulo:
        tituloGeneral,

      enunciado:
        enunciadoGeneral,

      estado:
        "Enviado",

      fecha_creacion:
        fechaCreacion,

      fecha_actualizacion:
        fechaActualizacion,

      iras:
        Array.isArray(payload.listaIras)
          ? payload.listaIras
              .map(function(id) {
                return String(id).trim();
              })
              .filter(function(id) {
                return id !== "";
              })
          : [],

      listaEvidenciasProducto:
        Array.isArray(payload.listaEvidenciasProducto)
          ? payload.listaEvidenciasProducto
              .map(function(id) {
                return String(id).trim();
              })
              .filter(function(id) {
                return id !== "";
              })
          : [],

      listaEvidenciasDesempeno:
        Array.isArray(payload.listaEvidenciasDesempeno)
          ? payload.listaEvidenciasDesempeno
              .map(function(id) {
                return String(id).trim();
              })
              .filter(function(id) {
                return id !== "";
              })
          : [],

      ModalidadMuestra:
        String(payload.ModalidadMuestra || "").trim(),

      detalle_modalidad_muestra:
        String(
          payload.detalleModalidadMuestra || ""
        ).trim(),

      listaLineasInvest:
        Array.isArray(payload.listaLineasInvest)
          ? payload.listaLineasInvest
              .map(function(id) {
                return String(id).trim();
              })
              .filter(function(id) {
                return id !== "";
              })
          : [],

      listaAgendaCteiEx:
        Array.isArray(payload.listaAgendaCteiEx)
          ? payload.listaAgendaCteiEx
              .map(function(id) {
                return String(id).trim();
              })
              .filter(function(id) {
                return id !== "";
              })
          : [],

      proyectos:
        proyectos
    };

    // ---------------------------------------------------------
    // Convertir JavaScript → Firestore REST
    // ---------------------------------------------------------

    // ---------------------------------------------------------
    // Guardar documento
    // ---------------------------------------------------------

    var fields = {};

    Object.keys(proyectoAula).forEach(function(nombreCampo) {
      fields[nombreCampo] =
        convertirAFirestore_(
          proyectoAula[nombreCampo]
        );
    });

    var respuesta =
      UrlFetchApp.fetch(url, {
        method: "PATCH",
        contentType: "application/json",
        headers: {
          Authorization: "Bearer " + token
        },
        payload: JSON.stringify({
          fields: fields
        }),
        muteHttpExceptions: true
      });

    var codigo =
      respuesta.getResponseCode();

    var contenido =
      respuesta.getContentText();

    if (codigo < 200 || codigo >= 300) {
      throw new Error(
        "Error al guardar Proyecto de Aula en Firestore. " +
        "HTTP " +
        codigo +
        ": " +
        contenido
      );
    }

    // ---------------------------------------------------------
    // Invalidar caché
    // ---------------------------------------------------------

    CacheService
      .getScriptCache()
      .remove(
        claveCacheProyectoAula_(
          payload.idGrupo
        )
      );

    // ---------------------------------------------------------
    // Respuesta
    // ---------------------------------------------------------

    return {

      status:
        "SUCCESS",

      idProyectoAula:
        idProyectoAula,

      message:
        proyectoExistia
          ? "Proyecto de Aula actualizado exitosamente."
          : "Proyecto de Aula registrado exitosamente.",

      actualizado:
        proyectoExistia
    };

  } catch (error) {

    return {

      status:
        "ERROR",

      message:
        "Ocurrió un error al guardar: " +
        error.toString()
    };

  }
}


/**
 * ============================================================
 * OBTENER PROYECTO DE AULA DE UN GRUPO
 * ============================================================
 */


function obtenerProyectoPorGrupo(idGrupo) {

  var emailUsuario =
    normalizarTexto(
      Session.getActiveUser().getEmail()
    );

  if (
    !emailUsuario ||
    !emailUsuario.endsWith(
      "@" +
      DOMINIO_INSTITUCIONAL
    )
  ) {
    throw new Error(
      "No fue posible validar la cuenta institucional del usuario."
    );
  }

  var contexto =
    consultarDocenteYGrupo_(
      emailUsuario,
      idGrupo
    );

  if (!contexto) {
    throw new Error(
      "El usuario no está autorizado para consultar este grupo."
    );
  }

  var cache =
    CacheService.getScriptCache();

  var cacheKey =
    claveCacheProyectoAula_(idGrupo);

  var cacheado =
    cache.get(cacheKey);

  if (cacheado !== null) {
    return JSON.parse(cacheado);
  }

  // ---------------------------------------------------------
  // ID único del Proyecto de Aula
  // ---------------------------------------------------------

  var idProyectoAula =
    String(PERIODO_OPERATIVO) +
    "-" +
    String(contexto.idDocente) +
    "-" +
    String(contexto.codigoCurso || "") +
    "-" +
    String(contexto.numeroGrupo || "");

  // ---------------------------------------------------------
  // Leer Proyecto de Aula desde Firestore
  // ---------------------------------------------------------

  var url =
    "https://firestore.googleapis.com/v1/projects/" +
    GCP_PROJECT_ID +
    "/databases/(default)/documents/proyectos_aula/" +
    idProyectoAula;

  var respuesta =
    UrlFetchApp.fetch(url, {
      method: "GET",
      headers: {
        Authorization:
          "Bearer " +
          ScriptApp.getOAuthToken()
      },
      muteHttpExceptions: true
    });

  var codigo =
    respuesta.getResponseCode();

  if (codigo === 404) {

    var respuestaSinProyecto = {
      status: "SUCCESS",
      existe: false,
      proyecto: null
    };

    cache.put(
      cacheKey,
      JSON.stringify(respuestaSinProyecto),
      CACHE_SECONDS
    );

    return respuestaSinProyecto;
  }

  if (codigo < 200 || codigo >= 300) {
    throw new Error(
      "Error al consultar Proyecto de Aula en Firestore. " +
      "HTTP " +
      codigo +
      ": " +
      respuesta.getContentText()
    );
  }

  var documento =
    JSON.parse(
      respuesta.getContentText()
    );

  var campos =
    documento.fields || {};

  // ---------------------------------------------------------
  // Conversión Firestore → JavaScript
  // ---------------------------------------------------------

  // ---------------------------------------------------------
  // Convertir documento completo
  // ---------------------------------------------------------

  var datos = {};

  Object.keys(campos).forEach(
    function(nombreCampo) {

      datos[nombreCampo] =
        convertirValorFirestore_(
          campos[nombreCampo]
        );

    }
  );

  // ---------------------------------------------------------
  // Objeto que consume el frontend
  // ---------------------------------------------------------

  var proyecto = {

    idProyectoAula:
      String(
        datos.id_proyecto_aula || ""
      ),

    periodo:
      datos.periodo !== null &&
      datos.periodo !== undefined
        ? Number(datos.periodo)
        : 0,

    idGrupo:
      String(
        datos.id_grupo || ""
      ),

    codigoCurso:
      String(
        datos.codigo_curso || ""
      ),

    numeroGrupo:
      String(
        datos.numero_grupo || ""
      ),

    idDocente:
      String(
        datos.id_docente || ""
      ),

    nombreDocente:
      String(
        datos.nombre_docente || ""
      ),

    apellidoDocente:
      String(
        datos.apellido_docente || ""
      ),

    emailDocente:
      String(
        datos.email_docente || ""
      ),

    programa:
      datos.programa === null
        ? ""
        : String(
            datos.programa || ""
          ),

    titulo:
      String(
        datos.titulo || ""
      ),

    enunciado:
      String(
        datos.enunciado || ""
      ),

    estado:
      String(
        datos.estado || ""
      ),

    fechaCreacion:
      datos.fecha_creacion || "",

    fechaActualizacion:
      datos.fecha_actualizacion || "",

    listaIras:
      Array.isArray(datos.iras)
        ? datos.iras
        : [],

    listaEvidenciasProducto:
      Array.isArray(datos.listaEvidenciasProducto)
        ? datos.listaEvidenciasProducto
        : [],

    listaEvidenciasDesempeno:
      Array.isArray(datos.listaEvidenciasDesempeno)
        ? datos.listaEvidenciasDesempeno
        : [],

    ModalidadMuestra:
      String(datos.ModalidadMuestra || ""),

    detalleModalidadMuestra:
      String(
        datos.detalle_modalidad_muestra || ""
      ),

    listaLineasInvest:
      Array.isArray(datos.listaLineasInvest)
        ? datos.listaLineasInvest
        : [],

    listaAgendaCteiEx:
      Array.isArray(datos.listaAgendaCteiEx)
        ? datos.listaAgendaCteiEx
        : [],

    listaProyectos:
      Array.isArray(datos.proyectos)
        ? datos.proyectos.map(
            function(proyecto) {

              return {

                numeroProyecto:
                  Number(
                    proyecto.numero_proyecto || 0
                  ),

                titulo:
                  String(
                    proyecto.titulo || ""
                  ),

                contexto:
                  Array.isArray(proyecto.contexto)
                    ? proyecto.contexto.map(String)
                    : proyecto.contexto
                      ? [String(proyecto.contexto)]
                      : [],

                esPia:
                  proyecto.es_pia === true ||
                  String(
                    proyecto.tipo_proyecto || ""
                  ).toUpperCase() === "PIA",

                integraciones:
                  Array.isArray(
                    proyecto.integraciones
                  )
                    ? proyecto.integraciones
                        .map(function(valor) {
                          if (valor && typeof valor === "object") {
                            return {
                              idGrupo: String(valor.idGrupo || "").trim(),
                              asignatura: String(valor.asignatura || "").trim(),
                              nombresDeDocente: String(valor.nombresDeDocente || "").trim(),
                              apellidosDeDocente: String(valor.apellidosDeDocente || "").trim()
                            };
                          }

                          return null;
                        })
                        .filter(function(integracion) {
                          return integracion && integracion.idGrupo;
                        })
                    : [],

                estudiantes:
                  Array.isArray(
                    proyecto.estudiantes
                  )
                    ? proyecto.estudiantes.map(
                        function(estudiante) {

                          return {

                            cedula:
                              String(
                                estudiante.cedula || ""
                              ),

                            equipoNumero:
                              Number(
                                estudiante.equipo_numero || 0
                              )

                          };

                        }
                      )
                    : []

              };

            }
          )
        : []

  };

  var respuestaProyecto = {

    status:
      "SUCCESS",

    existe:
      true,

    proyecto:
      proyecto

  };

  cache.put(
    cacheKey,
    JSON.stringify(respuestaProyecto),
    CACHE_SECONDS
  );

  return respuestaProyecto;
}


/**
 * ============================================================
 * SINCRONIZAR MATRÍCULA Sheets → FIRESTORE
 * ============================================================
 */

function listarDocumentosMatricula_(baseUrl) {

  const documentos = [];

  let pageToken = "";

  do {

    let url =
      `${baseUrl}/matriculas/` +
      `${encodeURIComponent(String(PERIODO_MATRICULAS))}/grupos` +
      "?pageSize=3000";

    if (pageToken) {
      url +=
        "&pageToken=" +
        encodeURIComponent(pageToken);
    }

    const respuesta =
      UrlFetchApp.fetch(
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

        }
      );

    const codigoRespuesta =
      respuesta.getResponseCode();

    if (
      codigoRespuesta < 200 ||
      codigoRespuesta >= 300
    ) {

      throw new Error(
        "Error listando grupos existentes en Firestore " +
        `(${codigoRespuesta}): ` +
        respuesta.getContentText()
      );

    }

    const resultado =
      JSON.parse(
        respuesta.getContentText() || "{}"
      );

    if (
      Array.isArray(resultado.documents)
    ) {

      resultado.documents.forEach(
        function(documento) {

          if (
            documento &&
            documento.name
          ) {

            documentos.push(
              documento.name
            );

          }

        }
      );

    }

    pageToken =
      resultado.nextPageToken || "";

  } while (pageToken);

  return documentos;

}


function eliminarDocumentosFirestore_(baseUrl, nombres) {

  for (
    let inicio = 0;
    inicio < nombres.length;
    inicio += 500
  ) {

    const grupoNombres =
      nombres.slice(
        inicio,
        inicio + 500
      );

    const payload = {

      writes:
        grupoNombres.map(
          function(nombre) {

            return {

              delete:
                nombre

            };

          }
        )

    };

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
            JSON.stringify(payload),

          muteHttpExceptions:
            true

        }
      );

    const codigoRespuesta =
      respuesta.getResponseCode();

    if (
      codigoRespuesta < 200 ||
      codigoRespuesta >= 300
    ) {

      throw new Error(
        "Error eliminando grupos obsoletos en Firestore " +
        `(${codigoRespuesta}): ` +
        respuesta.getContentText()
      );

    }

  }

}


function enviarEscriturasFirestore_(baseUrl, escrituras) {

  for (
    let inicio = 0;
    inicio < escrituras.length;
    inicio += 500
  ) {

    const grupoEscrituras =
      escrituras.slice(
        inicio,
        inicio + 500
      );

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
                grupoEscrituras

            }),

          muteHttpExceptions:
            true

        }
      );

    const codigoRespuesta =
      respuesta.getResponseCode();

    if (
      codigoRespuesta < 200 ||
      codigoRespuesta >= 300
    ) {

      throw new Error(
        "Error escribiendo grupos en Firestore " +
        `(${codigoRespuesta}): ` +
        respuesta.getContentText()
      );

    }

  }

}


function sincronizarMatriculasDesdeSheets() {

  // ==========================================================
  // 1. LEER GOOGLE SHEETS
  // ==========================================================

  const spreadsheet =
    SpreadsheetApp.openById(
      ID_HOJA_MATRICULAS
    );

  const hoja =
    spreadsheet.getSheetByName(
      NOMBRE_HOJA_MATRICULAS
    );

  if (!hoja) {
    throw new Error(
      `No existe la hoja "${NOMBRE_HOJA_MATRICULAS}".`
    );
  }

  const datos =
    hoja.getDataRange().getValues();

  if (datos.length < 2) {
    throw new Error(
      "La hoja no contiene registros de matrícula."
    );
  }


  // ==========================================================
  // 2. VALIDAR ENCABEZADOS
  // ==========================================================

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


  // ==========================================================
  // 3. ÍNDICES DE COLUMNAS
  // ==========================================================

  const idx = {};

  encabezadosEsperados.forEach(
    function(nombre, i) {

      idx[nombre] = i;

    }
  );


  // ==========================================================
  // 4. AGRUPAR REGISTROS POR GRUPO FUNCIONAL
  // ==========================================================

  const grupos = {};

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


    /*
     * Utilizamos la constante ya existente:
     *
     * PERIODO_MATRICULAS
     *
     * No se introduce otra variable de periodo.
     */

    if (
      periodo !==
      String(PERIODO_MATRICULAS)
    ) {

      continue;

    }


    // --------------------------------------------------------
    // Datos básicos del curso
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


    /*
     * IMPORTANTE:
     *
     * Grupo se mantiene como texto.
     *
     * Así:
     *
     * "001" permanece "001"
     *
     * y no se convierte en:
     *
     * 1
     */

    const numeroGrupo =
      String(
        row[idx.Grupo] || ""
      ).trim();


    // --------------------------------------------------------
    // Validaciones básicas
    // --------------------------------------------------------

    if (!codigoInterno) {

      throw new Error(
        `Fila ${i + 1}: CodigoInterno está vacío.`
      );

    }

    if (!numeroGrupo) {

      throw new Error(
        `Fila ${i + 1}: Grupo está vacío.`
      );

    }


    // ========================================================
    // 5. DETERMINAR CÓDIGO DE CURSO FUNCIONAL
    // ========================================================

    /*
     * Regla existente:
     *
     * Si existe AsignaturaSinonimo:
     *
     *     "CODIGO - descripción"
     *
     * se utiliza CODIGO.
     *
     * Si no existe:
     *
     *     se utiliza CodigoInterno.
     */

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
    // 6. ID DEL GRUPO
    // ========================================================

    /*
     * Ejemplos:
     *
     * EA0350-101
     * ME0017-001
     * FB3300-50
     */

    const idGrupo =
      `${codigoCursoFuncional}-${numeroGrupo}`;


    // ========================================================
    // 7. CREAR GRUPO SI NO EXISTE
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
              row[idx.IdentificacionDocente] ||
              ""
            ).trim(),

          apellidosDeDocente:
            String(
              row[idx.ApellidosDeDocente] ||
              ""
            ).trim(),

          nombresDeDocente:
            String(
              row[idx.NombresDeDocente] ||
              ""
            ).trim(),

          emailDocente:
            String(
              row[idx.EmailDocente] ||
              ""
            ).trim(),

          emailInstitucionalDocente:
            String(
              row[idx.EmailInstitucionalDocente] ||
              ""
            ).trim()

        },


        estudiantes: []

      };

    }


    const grupo =
      grupos[idGrupo];


    // ========================================================
    // 8. COMPLETAR DATOS DEL CURSO
    //
    // Solo reemplazar si el valor actual está vacío.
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
    // 9. COMPLETAR DATOS DEL DOCENTE
    //
    // Solo reemplazar si el valor actual está vacío.
    // ========================================================

    const identificacionDocente =
      String(
        row[idx.IdentificacionDocente] ||
        ""
      ).trim();

    const apellidosDocente =
      String(
        row[idx.ApellidosDeDocente] ||
        ""
      ).trim();

    const nombresDocente =
      String(
        row[idx.NombresDeDocente] ||
        ""
      ).trim();

    const emailDocente =
      String(
        row[idx.EmailDocente] ||
        ""
      ).trim();

    const emailInstitucionalDocente =
      String(
        row[idx.EmailInstitucionalDocente] ||
        ""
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
    // 10. CONSTRUIR ESTUDIANTE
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

  }


  // ==========================================================
  // 11. VALIDAR GRUPOS RESULTANTES
  // ==========================================================

  const idsGrupos =
    Object.keys(grupos);


  if (
    idsGrupos.length === 0
  ) {

    throw new Error(
      `No se encontraron registros para el periodo ` +
      `${PERIODO_MATRICULAS}.`
    );

  }


  // ==========================================================
  // 12. COMPLETAR INFORMACIÓN DE SINCRONIZACIÓN
  // ==========================================================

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
          new Date().toISOString()

      };

    }
  );


  // ==========================================================
  // 13. PREPARAR FIRESTORE
  // ==========================================================

  /*
   * IMPORTANTE:
   *
  * Utilizamos GCP_PROJECT_ID porque esa constante
   * ya contiene el ID del proyecto de Google Cloud/Firebase
   * utilizado por el resto de la aplicación.
   *
   * NO utilizamos FIREBASE_PROJECT_ID porque esa constante
   * no existe en Código.gs.
   *
  * Esta constante identifica el proyecto de Google Cloud usado por Firestore.
   */

  const projectId =
    GCP_PROJECT_ID;


  // ----------------------------------------------------------
  // Endpoint HTTP
  // ----------------------------------------------------------

  const baseUrl =
    `https://firestore.googleapis.com/v1/projects/` +
    `${projectId}/databases/(default)/documents`;


  // ----------------------------------------------------------
  // Resource name interno de Firestore
  //
  // Este NO lleva https://
  // ----------------------------------------------------------

  const documentBaseName =
    `projects/${projectId}` +
    `/databases/(default)/documents`;


  const nombresDocumentosExistentes =
    listarDocumentosMatricula_(
      baseUrl
    );

  const nombresDocumentosEsperados = {};

  idsGrupos.forEach(
    function(idGrupo) {

      nombresDocumentosEsperados[
        `${documentBaseName}/matriculas/` +
        `${PERIODO_MATRICULAS}/grupos/` +
        `${encodeURIComponent(idGrupo)}`
      ] = true;

    }
  );

  const nombresDocumentosObsoletos =
    nombresDocumentosExistentes.filter(
      function(nombre) {

        return !nombresDocumentosEsperados[
          nombre
        ];

      }
    );


  let gruposEscritos =
    0;

  let estudiantesEscritos =
    0;

  let gruposEliminados =
    0;


  // ==========================================================
  // 14. CONVERSIÓN JAVASCRIPT → FIRESTORE REST
  // ==========================================================

  // ==========================================================
  // 15. ESCRIBIR CADA GRUPO
  // ==========================================================

  const escrituras = [];


  idsGrupos.forEach(
    function(idGrupo) {

      const grupo =
        grupos[idGrupo];


      // ------------------------------------------------------
      // Documento completo
      // ------------------------------------------------------

      const documento = {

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
      // Nombre interno del documento
      //
      // Ejemplo:
      //
      // projects/celtic-origin-508311-g0/
      // databases/(default)/documents/
      // matriculas/20262/grupos/EA0350-101
      // ------------------------------------------------------

      const nombreDocumento =
        `${documentBaseName}/matriculas/` +
        `${grupo.periodo}/grupos/` +
        `${encodeURIComponent(idGrupo)}`;


      // ------------------------------------------------------
      // Payload
      // ------------------------------------------------------

      const payload = {

        writes: [

          {

            update: {

              name:
                nombreDocumento,

              fields:
                convertirAFirestore_(
                  documento
                ).mapValue.fields

            }

          }

        ]

      };


      // ------------------------------------------------------
      // Escritura
      // ------------------------------------------------------

      escrituras.push(
        payload.writes[0]
      );


      gruposEscritos++;


      estudiantesEscritos +=
        grupo.estudiantes.length;

    }
  );


  enviarEscriturasFirestore_(
    baseUrl,
    escrituras
  );


  eliminarDocumentosFirestore_(
    baseUrl,
    nombresDocumentosObsoletos
  );

  gruposEliminados =
    nombresDocumentosObsoletos.length;


  invalidarCacheMatriculas_();


  // ==========================================================
  // 16. RESULTADO
  // ==========================================================

  return {

    ok:
      true,

    periodo:
      Number(PERIODO_MATRICULAS),

    gruposProcesados:
      idsGrupos.length,

    gruposEscritos:
      gruposEscritos,

    gruposEliminados:
      gruposEliminados,

    estudiantesProcesados:
      estudiantesEscritos

  };

}


function convertirAFirestore_(valor) {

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
    Array.isArray(valor)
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

    const fields = {};

    Object.keys(valor).forEach(
      function(nombreCampo) {

        fields[nombreCampo] =
          convertirAFirestore_(
            valor[nombreCampo]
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

    return Number.isInteger(valor)
      ? {
          integerValue:
            String(valor)
        }
      : {
          doubleValue:
            valor
        };

  }


  return {
    stringValue:
      String(valor)
  };

}


function convertirValorFirestore_(valor) {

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
      valor.arrayValue.values || []
    ).map(
      convertirValorFirestore_
    );

  }


  if (
    valor.mapValue !== undefined
  ) {

    var campos =
      valor.mapValue.fields || {};

    var objeto = {};


    Object.keys(
      campos
    ).forEach(
      function(nombreCampo) {

        objeto[nombreCampo] =
          convertirValorFirestore_(
            campos[nombreCampo]
          );

      }
    );


    return objeto;

  }


  throw new Error(
    "Tipo de dato Firestore no soportado."
  );

}