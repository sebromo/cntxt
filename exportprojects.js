var ID_PROYECTO_FIREBASE =
  "celtic-origin-508311-g0";

var ID_HOJA_EXPORTACION =
  "14Go2pwE6IjwBBFNl8yeFtTXFcSUqtLCAeWfTjk8ZsBo";

var EMAIL_CUENTA_SERVICIO =
  "firebase-adminsdk-fbsvc@celtic-origin-508311-g0.iam.gserviceaccount.com";

var PROPIEDAD_CLAVE_PRIVADA =
  "FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY";

var TAMANO_PAGINA_FIRESTORE =
  300;


function sincronizarTodasLasColecciones() {
  var credenciales = obtenerCredencialesExportacion_();
  var token = obtenerTokenAcceso(
    credenciales.email,
    credenciales.privateKey
  );
  var libro = SpreadsheetApp.openById(
    ID_HOJA_EXPORTACION
  );

  var proyectos = listarDocumentosFirestore_(
    "proyectos_aula",
    token
  );
  var curriculos = listarDocumentosFirestore_(
    "curriculos",
    token
  );

  exportarProyectos_(libro, proyectos);
  exportarCurriculos_(libro, curriculos);

  Logger.log(
    "Exportación completada: " +
    proyectos.length +
    " proyectos y " +
    curriculos.length +
    " currículos."
  );
}


function sincronizarMatriculasExportacion() {
  var libro = SpreadsheetApp.openById(
    ID_HOJA_EXPORTACION
  );

  exportarMatriculas_(libro);

  Logger.log(
    "Exportación de matrículas completada."
  );
}


function obtenerCredencialesExportacion_() {
  var propiedades = PropertiesService.getScriptProperties();
  var privateKey = propiedades.getProperty(
    PROPIEDAD_CLAVE_PRIVADA
  );

  if (!privateKey) {
    throw new Error(
      "Configura FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY en las propiedades " +
      "del script. No guardes la clave privada en el código."
    );
  }

  return {
    email: EMAIL_CUENTA_SERVICIO,
    privateKey: privateKey.replace(/\\n/g, "\n")
  };
}


function listarDocumentosFirestore_(coleccion, token) {
  var documentos = [];
  var pageToken = "";

  do {
    var url =
      "https://firestore.googleapis.com/v1/projects/" +
      encodeURIComponent(ID_PROYECTO_FIREBASE) +
      "/databases/(default)/documents/" +
      encodeURIComponent(coleccion) +
      "?pageSize=" + TAMANO_PAGINA_FIRESTORE;

    if (pageToken) {
      url += "&pageToken=" + encodeURIComponent(pageToken);
    }

    var respuesta = UrlFetchApp.fetch(url, {
      method: "get",
      headers: {
        Authorization: "Bearer " + token
      },
      muteHttpExceptions: true
    });
    var codigo = respuesta.getResponseCode();
    var texto = respuesta.getContentText();

    if (codigo < 200 || codigo >= 300) {
      throw new Error(
        "Error al listar " + coleccion +
        " en Firestore. HTTP " + codigo + ": " + texto
      );
    }

    var datos = JSON.parse(texto || "{}");
    if (Array.isArray(datos.documents)) {
      documentos = documentos.concat(datos.documents);
    }
    pageToken = datos.nextPageToken || "";
  } while (pageToken);

  return documentos;
}


function exportarProyectos_(libro, documentos) {
  var proyectos = [[
    "id_proyecto_aula", "periodo", "id_grupo", "codigo_curso",
    "numero_grupo", "id_docente", "nombre_docente", "apellido_docente",
    "email_docente", "titulo", "enunciado", "estado",
    "fecha_creacion", "fecha_actualizacion"
  ]];
  var equipos = [[
    "id_proyecto_aula", "periodo", "id_grupo", "codigo_curso",
    "numero_grupo", "numero_proyecto", "titulo_proyecto",
    "tipo_proyecto", "es_pia", "contexto", "integracion"
  ]];
  var estudiantes = [[
    "id_proyecto_aula", "periodo", "id_grupo", "codigo_curso",
    "numero_grupo", "numero_proyecto", "cedula", "equipo_numero",
    "clave_cruce"
  ]];

  documentos.forEach(function(documento) {
    var datos = convertirDocumentoFirestore_(documento);
    var proyecto = normalizarProyecto_(
      datos,
      ultimoSegmento_(documento.name)
    );

    proyectos.push([
      proyecto.id, proyecto.periodo, proyecto.idGrupo,
      proyecto.codigoCurso, proyecto.numeroGrupo, proyecto.idDocente,
      proyecto.nombreDocente, proyecto.apellidoDocente,
      proyecto.emailDocente, proyecto.titulo, proyecto.enunciado,
      proyecto.estado, proyecto.fechaCreacion,
      proyecto.fechaActualizacion
    ]);

    proyecto.equipos.forEach(function(equipo) {
      equipos.push([
        proyecto.id, proyecto.periodo, proyecto.idGrupo,
        proyecto.codigoCurso, proyecto.numeroGrupo, equipo.numero,
        equipo.titulo, equipo.tipo, equipo.esPia,
        equipo.contexto, equipo.integracion
      ]);

      equipo.estudiantes.forEach(function(estudiante) {
        estudiantes.push([
          proyecto.id, proyecto.periodo, proyecto.idGrupo,
          proyecto.codigoCurso, proyecto.numeroGrupo, equipo.numero,
          estudiante.cedula, estudiante.equipo,
          construirClaveCruce_(
            proyecto.periodo,
            proyecto.idGrupo,
            estudiante.cedula
          )
        ]);
      });
    });
  });

  escribirHoja_(libro, "proyectos_aula", proyectos);
  escribirHoja_(libro, "proyectos_aula_equipos", equipos);
  escribirHoja_(libro, "proyectos_aula_estudiantes", estudiantes);
}


function normalizarProyecto_(datos, id) {
  var equiposOrigen = Array.isArray(datos.proyectos)
    ? datos.proyectos
    : Array.isArray(datos.equipos)
      ? datos.equipos
      : [];

  var proyecto = {
    id: valorTexto_(datos.id_proyecto_aula || id),
    periodo: valorTexto_(datos.periodo),
    idGrupo: valorTexto_(datos.id_grupo),
    codigoCurso: valorTexto_(datos.codigo_curso),
    numeroGrupo: valorTexto_(datos.numero_grupo),
    idDocente: valorTexto_(datos.id_docente),
    nombreDocente: valorTexto_(datos.nombre_docente),
    apellidoDocente: valorTexto_(datos.apellido_docente),
    emailDocente: valorTexto_(datos.email_docente),
    titulo: valorTexto_(datos.titulo),
    enunciado: valorTexto_(datos.enunciado),
    estado: valorTexto_(datos.estado),
    fechaCreacion: valorTexto_(datos.fecha_creacion),
    fechaActualizacion: valorTexto_(datos.fecha_actualizacion),
    equipos: []
  };

  proyecto.equipos = equiposOrigen.map(function(origen, indice) {
    var numero = Number(
      origen.numero_proyecto || origen.numeroProyecto || indice + 1
    );
    var estudiantesOrigen = Array.isArray(origen.estudiantes)
      ? origen.estudiantes
      : [];

    return {
      numero: numero,
      titulo: valorTexto_(origen.titulo),
      tipo: valorTexto_(origen.tipo_proyecto || origen.tipoProyecto),
      esPia: origen.es_pia === true || origen.esPia === true,
      contexto: Array.isArray(origen.contexto)
        ? origen.contexto.map(valorTexto_).join(" | ")
        : valorTexto_(origen.contexto),
      integracion: Array.isArray(origen.integraciones)
        ? origen.integraciones.map(function(integracion) {
            if (integracion && typeof integracion === "object") {
              return [
                integracion.idGrupo,
                integracion.asignatura,
                [
                  integracion.nombresDeDocente,
                  integracion.apellidosDeDocente
                ]
                  .filter(Boolean)
                  .join(" ")
              ]
                .filter(Boolean)
                .join(" - ");
            }

            return "";
          })
          .filter(Boolean)
          .join(" | ")
        : "",
      estudiantes: estudiantesOrigen.map(function(estudiante) {
        return {
          cedula: valorTexto_(
            estudiante.cedula || estudiante.identificacion
          ),
          equipo: Number(
            estudiante.equipo_numero || estudiante.equipoNumero || numero
          )
        };
      })
    };
  });

  return proyecto;
}


function exportarCurriculos_(libro, documentos) {
  var curriculos = [[
    "codigo_curso", "nombre", "unidad_resultado_aprendizaje"
  ]];
  var iras = [[
    "codigo_curso", "ira_id", "indicador"
  ]];

  documentos.forEach(function(documento) {
    var datos = convertirDocumentoFirestore_(documento);
    var codigo = valorTexto_(
      datos.codigo_curso || ultimoSegmento_(documento.name)
    );

    curriculos.push([
      codigo,
      valorTexto_(datos.nombre),
      valorTexto_(datos.unidad_resultado_aprendizaje)
    ]);

    (Array.isArray(datos.iras) ? datos.iras : []).forEach(function(ira, indice) {
      iras.push([
        codigo,
        valorTexto_(ira.id || indice + 1),
        valorTexto_(ira.indicador || ira.nombre || ira.descripcion)
      ]);
    });
  });

  escribirHoja_(libro, "curriculos", curriculos);
  escribirHoja_(libro, "curriculos_ira", iras);
}


function exportarMatriculas_(libro) {
  var libroMatriculas = SpreadsheetApp.openById(
    ID_HOJA_MATRICULAS
  );
  var hojaOrigen = libroMatriculas.getSheetByName(
    NOMBRE_HOJA_MATRICULAS
  );

  if (!hojaOrigen) {
    Logger.log(
      "No se exportó matriculas_detalle: no existe la hoja " +
      NOMBRE_HOJA_MATRICULAS
    );
    return;
  }

  var valores = hojaOrigen.getDataRange().getValues();
  if (!valores.length) {
    escribirHoja_(libro, "matriculas_detalle", []);
    return;
  }

  var encabezados = valores[0].map(String);
  var indices = {};
  encabezados.forEach(function(encabezado, indice) {
    indices[encabezado] = indice;
  });

  var filas = [encabezados.concat(["clave_cruce"])];
  valores.slice(1).forEach(function(fila) {
    var periodo = valorFila_(fila, indices, "Periodo");
    var grupo = valorFila_(fila, indices, "Grupo");
    var cedula = valorFila_(fila, indices, "Identificacion");
    filas.push(fila.concat([
      construirClaveCruce_(periodo, grupo, cedula)
    ]));
  });

  escribirHoja_(libro, "matriculas_detalle", filas);
}


function convertirDocumentoFirestore_(documento) {
  var resultado = {};
  Object.keys(documento.fields || {}).forEach(function(nombre) {
    resultado[nombre] = extraerValorFirestore(
      documento.fields[nombre]
    );
  });
  return resultado;
}


function extraerValorFirestore(campo) {
  if (!campo) return "";
  if (campo.stringValue !== undefined) return campo.stringValue;
  if (campo.integerValue !== undefined) return Number(campo.integerValue);
  if (campo.doubleValue !== undefined) return Number(campo.doubleValue);
  if (campo.booleanValue !== undefined) return campo.booleanValue;
  if (campo.timestampValue !== undefined) return campo.timestampValue;
  if (campo.nullValue !== undefined) return "";

  if (campo.arrayValue) {
    return (campo.arrayValue.values || []).map(
      extraerValorFirestore
    );
  }

  if (campo.mapValue) {
    var mapa = {};
    Object.keys(campo.mapValue.fields || {}).forEach(function(nombre) {
      mapa[nombre] = extraerValorFirestore(
        campo.mapValue.fields[nombre]
      );
    });
    return mapa;
  }

  return "";
}


function escribirHoja_(libro, nombre, filas) {
  var hoja = libro.getSheetByName(nombre) || libro.insertSheet(nombre);
  hoja.clearContents();

  if (!filas.length || !filas[0].length) return;

  hoja.getRange(1, 1, filas.length, filas[0].length).setValues(filas);
  hoja.setFrozenRows(1);
}


function construirClaveCruce_(periodo, grupo, cedula) {
  return [periodo, grupo, cedula].map(function(valor) {
    return valorTexto_(valor);
  }).join("|");
}


function valorFila_(fila, indices, nombre) {
  return indices[nombre] === undefined
    ? ""
    : fila[indices[nombre]];
}


function valorTexto_(valor) {
  if (valor === null || valor === undefined) return "";
  return String(valor).trim();
}


function ultimoSegmento_(nombre) {
  var partes = String(nombre || "").split("/");
  return partes[partes.length - 1] || "";
}


function obtenerTokenAcceso(email, key) {
  var header = JSON.stringify({alg: "RS256", typ: "JWT"});
  var now = Math.floor(Date.now() / 1000);
  var claimSet = JSON.stringify({
    iss: email,
    scope: "https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now
  });
  var toSign = Utilities.base64EncodeWebSafe(header) + "." +
    Utilities.base64EncodeWebSafe(claimSet);
  var signature = Utilities.computeRsaSha256Signature(toSign, key);
  var jwt = toSign + "." +
    Utilities.base64EncodeWebSafe(signature);

  var respuesta = UrlFetchApp.fetch(
    "https://oauth2.googleapis.com/token",
    {
      method: "post",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      payload:
        "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer" +
        "&assertion=" + jwt,
      muteHttpExceptions: true
    }
  );
  var codigo = respuesta.getResponseCode();
  var datos = JSON.parse(respuesta.getContentText() || "{}");

  if (codigo < 200 || codigo >= 300 || !datos.access_token) {
    throw new Error(
      "No fue posible obtener el token de Firebase. HTTP " +
      codigo + ": " + respuesta.getContentText()
    );
  }

  return datos.access_token;
}
