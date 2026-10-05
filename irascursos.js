const ID_HOJA_CURRICULOS_IRA =
  "18kwEx_tb_BXp-sKlbYh6Ep5HIUPV02dA7YsXb69rSRY";

const TAMANO_LOTE_CURRICULOS_FIRESTORE = 400;

const CAMPOS_CURRICULO_FIRESTORE = [
  "codigo_curso",
  "nombre",
  "unidad_resultado_aprendizaje",
  "iras",
  "unidades_didacticas"
];


function sincronizarCurriculosDesdeSheets() {
  try {
    console.log("[IRA] Iniciando sincronización de currículos Sheets → Firestore.");

    var spreadsheet =
      SpreadsheetApp.openById(
        ID_HOJA_CURRICULOS_IRA
      );

    var hojas =
      spreadsheet.getSheets();

    var cursos =
      Object.create(null);

    var cursosVacios =
      Object.create(null);

    var codigosProcesados =
      Object.create(null);

    var hojasProcesadas = 0;

    hojas.forEach(function(hoja) {
      var datos =
        hoja.getDataRange().getValues();

      var hojaVacia =
        !datos.some(function(fila) {
          return fila.some(function(valor) {
            return (
              valor !== null &&
              valor !== undefined &&
              String(valor).trim() !== ""
            );
          });
        });

      if (hojaVacia) {
          console.log(
            '[IRA] Hoja "' + hoja.getName() +
            '" completamente vacía; se omite. Sus cursos Firestore no reportados se evaluarán en la reconciliación.'
          );
        return;
      }

      var columnaParametros = -1;

      if (datos.length && datos[0].length) {
        for (
          var columna = 0;
          columna < datos[0].length;
          columna++
        ) {
          if (
            normalizarClaveCurriculoIRA_(datos[0][columna]) ===
            "CODIGOCURSO"
          ) {
            columnaParametros = columna;
            break;
          }
        }
      }

      if (columnaParametros === -1) {
        throw new Error(
          'La fila de encabezados de la hoja "' + hoja.getName() +
          '" debe contener "codigoCurso" antes de las columnas de cursos.'
        );
      }

      var cursosAntes =
        Object.keys(cursos).length;

      var vaciosAntes =
        Object.keys(cursosVacios).length;

      procesarHojaCurriculosIRA_(
        hoja.getName(),
        datos,
        columnaParametros,
        cursos,
        cursosVacios,
        codigosProcesados
      );

      if (
        Object.keys(cursos).length > cursosAntes ||
        Object.keys(cursosVacios).length > vaciosAntes
      ) {
        hojasProcesadas++;
      }

      console.log(
        '[IRA] Hoja "' + hoja.getName() + '" procesada: ' +
        (Object.keys(cursos).length - cursosAntes) +
        " curso(s) con datos, " +
        (Object.keys(cursosVacios).length - vaciosAntes) +
        " columna(s) de curso vacía(s)."
      );
    });

    var documentos =
      Object.keys(cursos)
        .sort()
        .map(function(codigoCurso) {
          return construirDocumentoCurriculoIRA_(
            cursos[codigoCurso]
          );
        });

    var codigosVacios =
      Object.keys(cursosVacios);

    if (
      !documentos.length &&
      !codigosVacios.length
    ) {
      console.log(
        "[IRA] No hay cursos reportados ni códigos en columnas vacías; no se consultará ni modificará Firestore."
      );
      return {
        status: "SUCCESS",
        mensaje:
          "No se encontraron cursos reportados; no se realizaron cambios en Firestore.",
        hojasProcesadas: 0,
        cursosProcesados: 0,
        cursosNuevos: 0,
        cursosModificados: 0,
        cursosSinCambios: 0,
        cursosEscritos: 0,
        cursosEliminados: 0
      };
    }

    var projectId =
      GCP_PROJECT_ID;

    var token =
      ScriptApp.getOAuthToken();

    console.log(
      "[IRA] Leyendo currículos existentes en Firestore para reconciliar toda la colección..."
    );

    var documentosExistentes =
      leerCurriculosFirestore_(
        projectId,
        token
      );

    console.log(
      "[IRA] Firestore contiene " +
      documentosExistentes.length +
      " currículo(s)."
    );

    var firestorePorCodigo =
      Object.create(null);

    documentosExistentes.forEach(function(documento) {
      var codigoCurso =
        extraerCodigoCurriculoFirestore_(
          documento.name
        );

      if (codigoCurso) {
        firestorePorCodigo[codigoCurso] = documento;
      }
    });

    var operaciones = [];
    var cursosNuevos = 0;
    var cursosModificados = 0;
    var cursosSinCambios = 0;

    console.log(
      "[IRA] Comparando " + documentos.length +
      " curso(s) con datos contra Firestore..."
    );

    documentos.forEach(function(documento) {
      var existente =
        firestorePorCodigo[documento.codigo_curso];

      var operation = {
        update: {
          name:
            "projects/" +
            projectId +
            "/databases/(default)/documents/curriculos/" +
            encodeURIComponent(documento.codigo_curso),
          fields:
            serializarCurriculoFirestore_(documento)
              .mapValue.fields
        },
        updateMask: {
          fieldPaths:
            CAMPOS_CURRICULO_FIRESTORE
        }
      };

      if (!existente) {
        cursosNuevos++;
        operaciones.push({
          codigoCurso: documento.codigo_curso,
          tipo: "WRITE",
          write: operation
        });
        return;
      }

      var datosExistentes =
        convertirDocumentoCurriculoFirestore_(
          existente.fields || {}
        );

      if (
        curriculosEquivalentes_(
          documento,
          datosExistentes
        )
      ) {
        cursosSinCambios++;
        return;
      }

      cursosModificados++;
      operaciones.push({
        codigoCurso: documento.codigo_curso,
        tipo: "WRITE",
        write: operation
      });
    });

    var codigosEliminadosDetectados = [];

    Object.keys(firestorePorCodigo).forEach(function(codigoCurso) {
      if (cursos[codigoCurso]) {
        return;
      }

      var existente =
        firestorePorCodigo[codigoCurso];

      operaciones.push({
        codigoCurso: codigoCurso,
        tipo: "DELETE",
        write: {
          delete: existente.name
        }
      });

      codigosEliminadosDetectados.push(codigoCurso);
    });

    console.log(
      "[IRA] Resultado de comparación: " + cursosNuevos +
      " nuevo(s), " + cursosModificados +
      " modificado(s), " + cursosSinCambios +
      " sin cambios, " + codigosEliminadosDetectados.length +
      " para eliminar."
    );

    if (codigosEliminadosDetectados.length) {
      console.log(
        "[IRA] IDs que se eliminarán: " +
        codigosEliminadosDetectados.slice(0, 50).join(", ") +
        (codigosEliminadosDetectados.length > 50 ? " ..." : "")
      );
    }

    var cache =
      CacheService.getScriptCache();

    var totalLotes =
      Math.ceil(
        operaciones.length /
        TAMANO_LOTE_CURRICULOS_FIRESTORE
      );

    var cursosEscritos = 0;
    var cursosEliminados = 0;

    if (!operaciones.length) {
      console.log(
        "[IRA] No hay escrituras ni eliminaciones pendientes."
      );
    }

    for (
      var inicio = 0;
      inicio < operaciones.length;
      inicio += TAMANO_LOTE_CURRICULOS_FIRESTORE
    ) {
      var loteOperaciones =
        operaciones.slice(
          inicio,
          inicio + TAMANO_LOTE_CURRICULOS_FIRESTORE
        );

      var writes =
        loteOperaciones.map(function(operacion) {
          return operacion.write;
        });

      var escriturasLote =
        loteOperaciones.filter(function(operacion) {
          return operacion.tipo === "WRITE";
        }).length;

      var eliminacionesLote =
        loteOperaciones.length - escriturasLote;

      console.log(
        "[IRA] Enviando lote " +
        (Math.floor(inicio / TAMANO_LOTE_CURRICULOS_FIRESTORE) + 1) +
        "/" + totalLotes + ": " + escriturasLote +
        " escritura(s), " + eliminacionesLote + " eliminación(es)."
      );

      var respuesta =
        UrlFetchApp.fetch(
          "https://firestore.googleapis.com/v1/projects/" +
            projectId +
            "/databases/(default)/documents:commit",
          {
            method: "POST",
            contentType: "application/json",
            headers: {
              Authorization:
                "Bearer " + token
            },
            payload: JSON.stringify({
              writes: writes
            }),
            muteHttpExceptions: true
          }
        );

      var codigoRespuesta =
        respuesta.getResponseCode();

      if (
        codigoRespuesta < 200 ||
        codigoRespuesta >= 300
      ) {
        console.error(
          "[IRA] Falló el lote " +
          (Math.floor(inicio / TAMANO_LOTE_CURRICULOS_FIRESTORE) + 1) +
          "/" + totalLotes + ": HTTP " + codigoRespuesta + "."
        );
        throw new Error(
          "Firestore rechazó el lote " +
          (Math.floor(inicio / TAMANO_LOTE_CURRICULOS_FIRESTORE) + 1) +
          " de " + totalLotes +
          ". HTTP " + codigoRespuesta + ": " +
          respuesta.getContentText()
        );
      }

      loteOperaciones.forEach(function(operacion) {
        if (operacion.tipo === "WRITE") {
          cursosEscritos++;
        } else {
          cursosEliminados++;
        }

        cache.remove(
          "curriculo:" + operacion.codigoCurso
        );
      });

      console.log(
        "[IRA] Lote " +
        (Math.floor(inicio / TAMANO_LOTE_CURRICULOS_FIRESTORE) + 1) +
        "/" + totalLotes + " confirmado por Firestore."
      );
    }

    console.log(
      "[IRA] Sincronización completada: " + cursosNuevos +
      " nuevo(s), " + cursosModificados +
      " modificado(s), " + cursosSinCambios +
      " sin cambios, " + cursosEscritos +
      " escrito(s), " + cursosEliminados + " eliminado(s)."
    );

    return {
      status: "SUCCESS",
      mensaje:
        "Currículos comparados y sincronizados correctamente con Firestore.",
      hojasProcesadas: hojasProcesadas,
      cursosProcesados: documentos.length,
      cursosNuevos: cursosNuevos,
      cursosModificados: cursosModificados,
      cursosSinCambios: cursosSinCambios,
      cursosEscritos: cursosEscritos,
      cursosEliminados: cursosEliminados,
      cursosColumnasVacias: codigosVacios.length
    };

  } catch (error) {
    console.error(
      "Error en sincronizarCurriculosDesdeSheets:",
      error
    );

    return {
      status: "ERROR",
      message: error.message || String(error)
    };
  }
}


function procesarHojaCurriculosIRA_(
  nombreHoja,
  datos,
  columnaParametros,
  cursos,
  cursosVacios,
  codigosProcesados
) {
  if (
    !datos.length ||
    !datos[0].length ||
    columnaParametros < 0 ||
    columnaParametros >= datos[0].length - 1
  ) {
    return 0;
  }

  var cursosProcesados = 0;

  for (
    var columna = columnaParametros + 1;
    columna < datos[0].length;
    columna++
  ) {
    var codigoCurso =
      String(datos[0][columna] || "").trim();

    if (!codigoCurso) {
      continue;
    }

    if (codigosProcesados[codigoCurso]) {
      continue;
    }

    codigosProcesados[codigoCurso] = true;

    var tieneContenido = false;

    for (
      var filaContenido = 1;
      filaContenido < datos.length;
      filaContenido++
    ) {
      var valorContenido =
        datos[filaContenido][columna];

      if (
        valorContenido !== null &&
        valorContenido !== undefined &&
        String(valorContenido).trim() !== ""
      ) {
        tieneContenido = true;
        break;
      }
    }

    if (!tieneContenido) {
      cursosVacios[codigoCurso] = true;
      continue;
    }

    var curso = {
      codigo_curso: codigoCurso,
      nombre: "",
      unidad_resultado_aprendizaje: "",
      eras: Object.create(null),
      iras: Object.create(null),
      hojas: [nombreHoja]
    };

    cursos[codigoCurso] = curso;
    cursosProcesados++;

    for (
      var fila = 1;
      fila < datos.length;
      fila++
    ) {
      var clave =
        normalizarClaveCurriculoIRA_(
          datos[fila][columnaParametros]
        );

      if (!clave) {
        continue;
      }

      var valor =
        String(datos[fila][columna] || "").trim();

      if (clave === "NOMBRECURSO") {
        combinarCampoCurriculoIRA_(
          curso,
          "nombre",
          valor,
          codigoCurso,
          nombreHoja,
          "nombreCurso"
        );
        continue;
      }

      if (clave === "UNIDADRESULTADOAPRENDIZAJE") {
        combinarCampoCurriculoIRA_(
          curso,
          "unidad_resultado_aprendizaje",
          valor,
          codigoCurso,
          nombreHoja,
          "unidadResultadoAprendizaje"
        );
        continue;
      }

      var coincidenciaEra =
        clave.match(/^ERA(\d+)$/);

      if (coincidenciaEra) {
        combinarValorCurriculoIRA_(
          curso.eras,
          coincidenciaEra[1],
          valor,
          codigoCurso,
          nombreHoja,
          "ERA " + coincidenciaEra[1]
        );
        continue;
      }

      var coincidenciaIra =
        clave.match(/^IRA(\d+)([A-Z]+)$/);

      if (coincidenciaIra && valor) {
        var claveIra =
          coincidenciaIra[1] + "-" + coincidenciaIra[2];

        combinarValorCurriculoIRA_(
          curso.iras,
          claveIra,
          valor,
          codigoCurso,
          nombreHoja,
          "IRA_" + claveIra.replace("-", "_")
        );
      }
    }
  }

  return cursosProcesados;
}


function construirDocumentoCurriculoIRA_(curso) {
  var clavesIra =
    Object.keys(curso.iras)
      .sort(function(claveA, claveB) {
        var partesA = claveA.split("-");
        var partesB = claveB.split("-");
        var diferenciaEra =
          Number(partesA[0]) - Number(partesB[0]);

        if (diferenciaEra !== 0) {
          return diferenciaEra;
        }

        return partesA[1].localeCompare(partesB[1]);
      });

  var iras =
    clavesIra.map(function(claveIra) {
      var partes = claveIra.split("-");
      var numeroEra = partes[0];
      var letraIra = partes[1];
      var textoEra = curso.eras[numeroEra] || "";

      if (!textoEra) {
        throw new Error(
          "El curso " + curso.codigo_curso +
          " tiene " + claveIra +
          " con indicador, pero no tiene texto para ERA " + numeroEra +
          " en las hojas " + curso.hojas.join(", ") + "."
        );
      }

      return {
        clave:
          "ERA" + numeroEra + " - " + letraIra,
        era:
          textoEra,
        id:
          curso.codigo_curso +
          "-ERA" + numeroEra +
          "-IRA" + letraIra,
        indicador:
          curso.iras[claveIra]
      };
    });

  var numerosEra =
    Object.keys(curso.eras)
      .filter(function(numeroEra) {
        return Boolean(curso.eras[numeroEra]);
      })
      .sort(function(numeroA, numeroB) {
        return Number(numeroA) - Number(numeroB);
      });

  var unidadesDidacticas =
    numerosEra.map(function(numeroEra) {
      return {
        numero: Number(numeroEra),
        era: curso.eras[numeroEra],
        indicadores: iras.filter(function(ira) {
          return ira.clave.indexOf("ERA" + numeroEra + " - ") === 0;
        })
      };
    });

  return {
    codigo_curso: curso.codigo_curso,
    nombre: curso.nombre,
    unidad_resultado_aprendizaje:
      curso.unidad_resultado_aprendizaje,
    iras: iras,
    unidades_didacticas: unidadesDidacticas
  };
}


function combinarCampoCurriculoIRA_(
  curso,
  campo,
  valor,
  codigoCurso,
  nombreHoja,
  etiqueta
) {
  if (!valor) {
    return;
  }

  if (curso[campo] && curso[campo] !== valor) {
    throw new Error(
      "El curso " + codigoCurso +
      " tiene valores distintos para " + etiqueta +
      " en hojas que se repiten, incluida " + nombreHoja + "."
    );
  }

  curso[campo] = valor;
}


function combinarValorCurriculoIRA_(
  destino,
  clave,
  valor,
  codigoCurso,
  nombreHoja,
  etiqueta
) {
  if (!valor) {
    return;
  }

  if (destino[clave] && destino[clave] !== valor) {
    throw new Error(
      "El curso " + codigoCurso +
      " tiene valores distintos para " + etiqueta +
      " en hojas repetidas, incluida " + nombreHoja + "."
    );
  }

  destino[clave] = valor;
}


function normalizarClaveCurriculoIRA_(valor) {
  return String(valor || "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[\s_-]+/g, "");
}


function leerCurriculosFirestore_(projectId, token) {
  var documentos = [];
  var pageToken = "";
  var pagina = 0;

  do {
    pagina++;

    console.log(
      "[IRA] Leyendo página " + pagina + " de currículos Firestore..."
    );

    var url =
      "https://firestore.googleapis.com/v1/projects/" +
      projectId +
      "/databases/(default)/documents/curriculos?pageSize=1000";

    if (pageToken) {
      url += "&pageToken=" + encodeURIComponent(pageToken);
    }

    var respuesta =
      UrlFetchApp.fetch(
        url,
        {
          method: "GET",
          headers: {
            Authorization: "Bearer " + token
          },
          muteHttpExceptions: true
        }
      );

    var codigoRespuesta =
      respuesta.getResponseCode();

    if (
      codigoRespuesta < 200 ||
      codigoRespuesta >= 300
    ) {
      throw new Error(
        "No fue posible leer los currículos existentes en Firestore. HTTP " +
        codigoRespuesta + ": " + respuesta.getContentText()
      );
    }

    var resultado =
      JSON.parse(
        respuesta.getContentText() || "{}"
      );

    if (Array.isArray(resultado.documents)) {
      documentos = documentos.concat(resultado.documents);
    }

    console.log(
      "[IRA] Página " + pagina + ": " +
      ((resultado.documents || []).length) + " documento(s)."
    );

    pageToken =
      resultado.nextPageToken || "";

  } while (pageToken);

  return documentos;
}


function extraerCodigoCurriculoFirestore_(nombreDocumento) {
  var partes =
    String(nombreDocumento || "").split("/");

  if (!partes.length) {
    return "";
  }

  try {
    return decodeURIComponent(
      partes[partes.length - 1]
    );
  } catch (error) {
    return partes[partes.length - 1];
  }
}


function convertirDocumentoCurriculoFirestore_(campos) {
  var documento = {};

  Object.keys(campos || {}).forEach(function(nombreCampo) {
    documento[nombreCampo] =
      deserializarCurriculoFirestore_(
        campos[nombreCampo]
      );
  });

  return documento;
}


function deserializarCurriculoFirestore_(valor) {
  if (valor === null || valor === undefined) {
    return null;
  }

  if (valor.stringValue !== undefined) {
    return valor.stringValue;
  }

  if (valor.integerValue !== undefined) {
    return Number(valor.integerValue);
  }

  if (valor.doubleValue !== undefined) {
    return Number(valor.doubleValue);
  }

  if (valor.booleanValue !== undefined) {
    return valor.booleanValue;
  }

  if (valor.timestampValue !== undefined) {
    return valor.timestampValue;
  }

  if (valor.nullValue !== undefined) {
    return null;
  }

  if (valor.arrayValue !== undefined) {
    return (valor.arrayValue.values || [])
      .map(deserializarCurriculoFirestore_);
  }

  if (valor.mapValue !== undefined) {
    return convertirDocumentoCurriculoFirestore_(
      valor.mapValue.fields || {}
    );
  }

  throw new Error(
    "Firestore devolvió un tipo de dato no soportado en curriculos."
  );
}


function curriculosEquivalentes_(esperado, existente) {
  var esperadoComparacion = {};
  var existenteComparacion = {};

  CAMPOS_CURRICULO_FIRESTORE.forEach(function(campo) {
    esperadoComparacion[campo] = esperado[campo];

    if (
      Object.prototype.hasOwnProperty.call(
        existente,
        campo
      )
    ) {
      existenteComparacion[campo] = existente[campo];
    }
  });

  return JSON.stringify(
    ordenarCurriculoCanonico_(esperadoComparacion)
  ) === JSON.stringify(
    ordenarCurriculoCanonico_(existenteComparacion)
  );
}


function ordenarCurriculoCanonico_(valor) {
  if (Array.isArray(valor)) {
    return valor.map(ordenarCurriculoCanonico_);
  }

  if (valor && typeof valor === "object") {
    var ordenado = {};

    Object.keys(valor)
      .sort()
      .forEach(function(clave) {
        ordenado[clave] =
          ordenarCurriculoCanonico_(valor[clave]);
      });

    return ordenado;
  }

  return valor;
}


function serializarCurriculoFirestore_(valor) {
  if (valor === null || valor === undefined) {
    return {
      nullValue: null
    };
  }

  if (Array.isArray(valor)) {
    return {
      arrayValue: {
        values: valor.map(
          serializarCurriculoFirestore_
        )
      }
    };
  }

  if (typeof valor === "object") {
    var fields = {};

    Object.keys(valor).forEach(function(nombreCampo) {
      fields[nombreCampo] =
        serializarCurriculoFirestore_(
          valor[nombreCampo]
        );
    });

    return {
      mapValue: {
        fields: fields
      }
    };
  }

  if (typeof valor === "boolean") {
    return {
      booleanValue: valor
    };
  }

  if (typeof valor === "number") {
    return Number.isInteger(valor)
      ? { integerValue: String(valor) }
      : { doubleValue: valor };
  }

  return {
    stringValue: String(valor)
  };
}