/***************************************************************
 * ENCNTXT
 * GOOGLE SHEETS / FIRESTORE -> BIGQUERY
 *
 * FLUJO 1
 *   Google Sheets -> BigQuery.matriculas
 *
 * FLUJO 2
 *   Firestore /proyectos_aula
 *            +
 *   Firestore /configuracion/catalogos
 *            -> BigQuery
 *
 * La tabla matriculas se copia desde Google Sheets:
 * - mismas columnas
 * - mismo orden de columnas
 * - mismas filas
 * - mismo orden de filas
 *
 * No se consulta Firestore para matrícula.
 * No crea ni actualiza vistas.
 ***************************************************************/


/***************************************************************
 * CONFIGURACIÓN
 ***************************************************************/

const BQ_CONFIG = {
  PROJECT_ID: 'celtic-origin-508311-g0',
  DATASET_ID: 'cntxt_analitica',
  LOCATION: 'US',

  FIRESTORE_PROJECT_ID: 'celtic-origin-508311-g0',
  FIRESTORE_DATABASE: '(default)',
  FIRESTORE_COLLECTION: 'proyectos_aula',
  FIRESTORE_CATALOG_DOCUMENT: 'configuracion/catalogos',

  FIRESTORE_PAGE_SIZE: 1000,
  CATALOG_CACHE_SECONDS: 21600,

  MAX_BATCH_CHARS: 7000000,
  POLL_INITIAL_MS: 1000,
  POLL_MAX_MS: 8000,

  HASH_PREFIX: 'CNTXT_BQ_HASH_',
  HASH_MATRICULAS: 'CNTXT_BQ_HASH_MATRICULAS_SHEETS',
  CATALOG_CACHE_KEY: 'CNTXT_CATALOGOS'
};


/***************************************************************
 * GOOGLE SHEETS - MATRÍCULA
 ***************************************************************/

const SHEETS_CONFIG = {
  // Si el proyecto está vinculado al Spreadsheet, puede quedar ''.
  SPREADSHEET_ID: '1_VKgbtzut39tqNhM-tfEDUnm3D1yOCeRpsC2uM3CxQw',

  SHEET_NAME: 'Hoja1',
  HEADER_ROW: 1
};


/***************************************************************
 * AUXILIAR DE ESQUEMA
 ***************************************************************/

function C(nombre, tipo, modo) {
  return {
    name: nombre,
    type: tipo,
    mode: modo || 'NULLABLE'
  };
}


/***************************************************************
 * ESQUEMAS DE TABLAS FIRESTORE -> BIGQUERY
 ***************************************************************/

const BQ_SCHEMAS = {

  experiencias: [
    C('id_experiencia', 'STRING', 'REQUIRED'),
    C('periodo', 'STRING'),
    C('id_grupo', 'STRING'),
    C('codigo_curso', 'STRING'),
    C('numero_grupo', 'STRING'),
    C('id_docente', 'STRING'),
    C('nombre_docente', 'STRING'),
    C('apellido_docente', 'STRING'),
    C('email_docente', 'STRING'),
    C('programa', 'STRING'),
    C('titulo', 'STRING'),
    C('enunciado', 'STRING'),
    C('estado', 'STRING'),
    C('autorizacion_datos', 'BOOLEAN'),
    C('fecha_autorizacion_datos', 'TIMESTAMP'),
    C('modalidad_muestra_id', 'STRING'),
    C('modalidad_muestra', 'STRING'),
    C('detalle_modalidad_muestra', 'STRING'),
    C('fecha_creacion', 'TIMESTAMP'),
    C('fecha_actualizacion', 'TIMESTAMP'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  proyectos: [
    C('id_proyecto', 'STRING', 'REQUIRED'),
    C('id_experiencia', 'STRING', 'REQUIRED'),
    C('periodo', 'STRING'),
    C('codigo_curso', 'STRING'),
    C('grupo', 'STRING'),
    C('numero_proyecto', 'STRING'),
    C('titulo_proyecto', 'STRING'),
    C('tipo_proyecto', 'STRING'),
    C('es_pia', 'BOOLEAN'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  proyecto_estudiantes: [
    C('id_proyecto_estudiante', 'STRING', 'REQUIRED'),
    C('id_proyecto', 'STRING', 'REQUIRED'),
    C('id_experiencia', 'STRING', 'REQUIRED'),
    C('cedula', 'STRING', 'REQUIRED'),
    C('equipo_numero', 'STRING'),
    C('periodo', 'STRING'),
    C('codigo_curso', 'STRING'),
    C('grupo', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  proyecto_integraciones: [
    C('id_proyecto_integracion', 'STRING', 'REQUIRED'),
    C('id_proyecto', 'STRING', 'REQUIRED'),
    C('id_experiencia', 'STRING', 'REQUIRED'),
    C('integracion_orden', 'STRING'),
    C('integracion_id_grupo', 'STRING'),
    C('integracion_asignatura', 'STRING'),
    C('integracion_nombres_docente', 'STRING'),
    C('integracion_apellidos_docente', 'STRING'),
    C('periodo', 'STRING'),
    C('codigo_curso', 'STRING'),
    C('grupo', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  experiencia_lineas: [
    C('id_experiencia_linea', 'STRING', 'REQUIRED'),
    C('id_experiencia', 'STRING', 'REQUIRED'),
    C('linea_investigacion_id', 'STRING'),
    C('linea_investigacion', 'STRING'),
    C('grupo_inv', 'STRING'),
    C('periodo', 'STRING'),
    C('codigo_curso', 'STRING'),
    C('grupo', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  experiencia_iras: [
    C('id_experiencia_ira', 'STRING', 'REQUIRED'),
    C('id_experiencia', 'STRING', 'REQUIRED'),
    C('ira_orden', 'STRING'),
    C('ira', 'STRING'),
    C('periodo', 'STRING'),
    C('codigo_curso', 'STRING'),
    C('grupo', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  experiencia_evidencias_producto: [
    C('id_experiencia_evidencia_producto', 'STRING', 'REQUIRED'),
    C('id_experiencia', 'STRING', 'REQUIRED'),
    C('evidencia_producto_id', 'STRING'),
    C('evidencia_producto', 'STRING'),
    C('periodo', 'STRING'),
    C('codigo_curso', 'STRING'),
    C('grupo', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  experiencia_evidencias_desempeno: [
    C('id_experiencia_evidencia_desempeno', 'STRING', 'REQUIRED'),
    C('id_experiencia', 'STRING', 'REQUIRED'),
    C('evidencia_desempeno_id', 'STRING'),
    C('evidencia_desempeno', 'STRING'),
    C('periodo', 'STRING'),
    C('codigo_curso', 'STRING'),
    C('grupo', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  experiencia_agenda_ctei_ex: [
    C('id_experiencia_agenda_ctei_ex', 'STRING', 'REQUIRED'),
    C('id_experiencia', 'STRING', 'REQUIRED'),
    C('agenda_ctei_ex_id', 'STRING'),
    C('agenda_ctei_ex', 'STRING'),
    C('periodo', 'STRING'),
    C('codigo_curso', 'STRING'),
    C('grupo', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  proyecto_contextos: [
    C('id_proyecto_contexto', 'STRING', 'REQUIRED'),
    C('id_proyecto', 'STRING', 'REQUIRED'),
    C('id_experiencia', 'STRING', 'REQUIRED'),
    C('contexto_id', 'STRING'),
    C('contexto', 'STRING'),
    C('periodo', 'STRING'),
    C('codigo_curso', 'STRING'),
    C('grupo', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  catalogo_lineas: [
    C('id', 'STRING', 'REQUIRED'),
    C('nombre', 'STRING'),
    C('grupo_inv', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  catalogo_agenda_ctei_ex: [
    C('id', 'STRING', 'REQUIRED'),
    C('nombre', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  catalogo_evidencias_producto: [
    C('id', 'STRING', 'REQUIRED'),
    C('nombre', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  catalogo_evidencias_desempeno: [
    C('id', 'STRING', 'REQUIRED'),
    C('nombre', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  catalogo_contextos: [
    C('id', 'STRING', 'REQUIRED'),
    C('nombre', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ],

  catalogo_modalidades_muestra: [
    C('id', 'STRING', 'REQUIRED'),
    C('nombre', 'STRING'),
    C('fecha_sincronizacion', 'TIMESTAMP', 'REQUIRED')
  ]
};


/***************************************************************
 * FUNCIÓN 1
 *
 * GOOGLE SHEETS -> BIGQUERY.matriculas
 ***************************************************************/

function sincronizarMatriculasDesdeSheets() {

  const lock = LockService.getScriptLock();

  if (!lock.tryLock(1000)) {
    throw new Error('Ya hay una sincronización en ejecución.');
  }

  const inicio = new Date();

  try {

    console.log('============================================');
    console.log('INICIO MATRÍCULA: SHEETS -> BIGQUERY');
    console.log('============================================');

    asegurarDatasetBigQuery_();

    const hoja = obtenerHojaMatriculas_();
    const rango = hoja.getDataRange();
    const valores = rango.getDisplayValues();

    if (!valores.length) {
      throw new Error(
        'La hoja "' +
        SHEETS_CONFIG.SHEET_NAME +
        '" no contiene datos.'
      );
    }

    const encabezados = valores[0].map(function(valor) {
      return String(valor);
    });

    validarEncabezadosMatriculas_(encabezados);

    const filas = valores.slice(1);

    if (!filas.length) {
      throw new Error(
        'La hoja "' +
        SHEETS_CONFIG.SHEET_NAME +
        '" solo contiene encabezados. ' +
        'Se cancela la sincronización para no vaciar la tabla matriculas.'
      );
    }

    const hash = hashMatriz_(valores);
    const propiedades =
      PropertiesService.getScriptProperties();

    const hashAnterior =
      propiedades.getProperty(
        BQ_CONFIG.HASH_MATRICULAS
      );

    if (hashAnterior === hash) {

      console.log(
        'Matrícula sin cambios. No se carga BigQuery.'
      );

      return;
    }

    console.log(
      'Columnas matrícula: ' +
      encabezados.length
    );

    console.log(
      'Filas matrícula: ' +
      filas.length
    );

    const schema = encabezados.map(function(nombre) {
      return C(nombre, 'STRING');
    });

    cargarMatrizBigQuery_(
      'matriculas',
      filas,
      schema
    );

    propiedades.setProperty(
      BQ_CONFIG.HASH_MATRICULAS,
      hash
    );

    console.log(
      'Matrícula actualizada correctamente.'
    );

    console.log(
      'Duración: ' +
      ((new Date() - inicio) / 1000).toFixed(1) +
      ' s'
    );

    console.log('============================================');

  } finally {

    lock.releaseLock();
  }
}


/***************************************************************
 * OBTENER HOJA DE MATRÍCULA
 ***************************************************************/

function obtenerHojaMatriculas_() {

  let spreadsheet;

  if (SHEETS_CONFIG.SPREADSHEET_ID) {

    spreadsheet =
      SpreadsheetApp.openById(
        SHEETS_CONFIG.SPREADSHEET_ID
      );

  } else {

    spreadsheet =
      SpreadsheetApp.getActiveSpreadsheet();
  }

  if (!spreadsheet) {

    throw new Error(
      'No se pudo abrir el Spreadsheet. ' +
      'Configure SHEETS_CONFIG.SPREADSHEET_ID.'
    );
  }

  const hoja =
    spreadsheet.getSheetByName(
      SHEETS_CONFIG.SHEET_NAME
    );

  if (!hoja) {

    throw new Error(
      'No existe la hoja "' +
      SHEETS_CONFIG.SHEET_NAME +
      '".'
    );
  }

  return hoja;
}


/***************************************************************
 * VALIDACIÓN DE ENCABEZADOS
 *
 * No se modifican los encabezados.
 * Si uno no es válido para BigQuery, se detiene la carga.
 ***************************************************************/

function validarEncabezadosMatriculas_(encabezados) {

  const usados = {};

  encabezados.forEach(function(nombre, index) {

    if (!nombre || nombre !== nombre.trim()) {

      throw new Error(
        'Encabezado inválido en columna ' +
        (index + 1) +
        ': "' +
        nombre +
        '"'
      );
    }

    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(nombre)) {

      throw new Error(
        'El encabezado "' +
        nombre +
        '" no es un nombre de columna válido para BigQuery.'
      );
    }

    if (usados[nombre]) {

      throw new Error(
        'El encabezado "' +
        nombre +
        '" está repetido.'
      );
    }

    usados[nombre] = true;
  });
}


/***************************************************************
 * FUNCIÓN 2
 *
 * FIRESTORE -> BIGQUERY
 *
 * Sincroniza todo excepto matrícula.
 ***************************************************************/

function sincronizarTodoLoDemasDesdeFirebase() {

  const lock = LockService.getScriptLock();

  if (!lock.tryLock(1000)) {
    throw new Error('Ya hay una sincronización en ejecución.');
  }

  const inicio = new Date();

  try {

    console.log('============================================');
    console.log('INICIO FIRESTORE -> BIGQUERY');
    console.log('============================================');

    asegurarDatasetBigQuery_();

    const documentos =
      obtenerTodosLosProyectosFirestore_();

    console.log(
      'Documentos Firestore: ' +
      documentos.length
    );

    const catalogos =
      obtenerCatalogosFirestore_();

    const modelo =
      construirModeloAnalitico_(
        documentos,
        catalogos,
        inicio
      );

    const propiedades =
      PropertiesService
        .getScriptProperties()
        .getProperties();

    const hashes = {};
    let actualizadas = 0;
    let sinCambios = 0;

    Object.keys(modelo).forEach(function(nombreTabla) {

      const filas =
        modelo[nombreTabla] || [];

      const hash =
        hashFilas_(filas);

      const clave =
        BQ_CONFIG.HASH_PREFIX +
        nombreTabla;

      hashes[clave] = hash;

      if (propiedades[clave] === hash) {

        console.log(
          'Sin cambios: ' +
          nombreTabla
        );

        sinCambios++;
        return;
      }

      console.log(
        'Actualizando: ' +
        nombreTabla +
        ' | Filas: ' +
        filas.length
      );

      cargarTablaBigQuery_(
        nombreTabla,
        filas
      );

      actualizadas++;
    });

    PropertiesService
      .getScriptProperties()
      .setProperties(
        hashes,
        false
      );

    console.log(
      'Tablas actualizadas: ' +
      actualizadas
    );

    console.log(
      'Tablas sin cambios: ' +
      sinCambios
    );

    console.log(
      'Duración: ' +
      ((new Date() - inicio) / 1000).toFixed(1) +
      ' s'
    );

    console.log(
      'SINCRONIZACIÓN FIRESTORE COMPLETADA'
    );

    console.log('============================================');

  } catch (error) {

    console.error(
      'ERROR: ' +
      (error.message || error)
    );

    throw error;

  } finally {

    lock.releaseLock();
  }
}


/***************************************************************
 * MODELO ANALÍTICO
 ***************************************************************/

function construirModeloAnalitico_(
  documentos,
  catalogos,
  fechaSincronizacion
) {

  const timestamp =
    (
      fechaSincronizacion ||
      new Date()
    ).toISOString();

  const modelo = {

    experiencias: [],
    proyectos: [],
    proyecto_estudiantes: [],
    proyecto_integraciones: [],
    experiencia_lineas: [],
    experiencia_iras: [],
    experiencia_evidencias_producto: [],
    experiencia_evidencias_desempeno: [],
    experiencia_agenda_ctei_ex: [],
    proyecto_contextos: [],
    catalogo_lineas: [],
    catalogo_agenda_ctei_ex: [],
    catalogo_evidencias_producto: [],
    catalogo_evidencias_desempeno: [],
    catalogo_contextos: [],
    catalogo_modalidades_muestra: []
  };

  const mapas =
    construirMapasCatalogos_(catalogos);

  agregarCatalogosModelo_(
    modelo,
    catalogos,
    timestamp
  );

  const keys = {
    experiencia: new Set(),
    proyecto: new Set(),
    estudiante: new Set(),
    integracion: new Set(),
    linea: new Set(),
    ira: new Set(),
    evidenciaProducto: new Set(),
    evidenciaDesempeno: new Set(),
    agenda: new Set(),
    contexto: new Set()
  };

  documentos.forEach(function(doc) {

    const datos =
      doc.data || {};

    const idExperiencia =
      normalizarString_(
        datos.id_proyecto_aula ||
        extraerIdDocumento_(doc.name)
      );

    if (!idExperiencia) {
      return;
    }

    const periodo =
      normalizarString_(datos.periodo);

    const codigoCurso =
      normalizarString_(datos.codigo_curso);

    const grupo =
      normalizarGrupo_(datos.numero_grupo);

    const idGrupo =
      normalizarString_(datos.id_grupo);

    /***********************************************************
     * EXPERIENCIA
     ***********************************************************/

    if (!keys.experiencia.has(idExperiencia)) {

      keys.experiencia.add(idExperiencia);

      const modalidad =
        resolverCatalogoItem_(
          datos.ModalidadMuestra ||
          datos.modalidad_muestra,
          mapas.modalidades
        );

      modelo.experiencias.push({

        id_experiencia: idExperiencia,
        periodo: periodo,
        id_grupo: idGrupo,
        codigo_curso: codigoCurso,
        numero_grupo: grupo,

        id_docente:
          normalizarString_(datos.id_docente),

        nombre_docente:
          normalizarString_(datos.nombre_docente),

        apellido_docente:
          normalizarString_(datos.apellido_docente),

        email_docente:
          normalizarString_(datos.email_docente),

        programa:
          normalizarString_(datos.programa),

        titulo:
          normalizarString_(datos.titulo),

        enunciado:
          normalizarString_(datos.enunciado),

        estado:
          normalizarString_(datos.estado),

        autorizacion_datos:
          normalizarBooleano_(
            datos.autorizacion_datos
          ),

        fecha_autorizacion_datos:
          normalizarTimestamp_(
            datos.fecha_autorizacion_datos
          ),

        modalidad_muestra_id:
          modalidad.id,

        modalidad_muestra:
          modalidad.nombre,

        detalle_modalidad_muestra:
          normalizarString_(
            datos.detalle_modalidad_muestra
          ),

        fecha_creacion:
          normalizarTimestamp_(
            datos.fecha_creacion
          ),

        fecha_actualizacion:
          normalizarTimestamp_(
            datos.fecha_actualizacion
          ),

        fecha_sincronizacion:
          timestamp
      });
    }

    /***********************************************************
     * LÍNEAS
     ***********************************************************/

    arraySeguro_(
      datos.listaLineasInvest ||
      datos.lineasInvestigacion
    ).forEach(function(item, index) {

      const info =
        resolverCatalogoItem_(
          item,
          mapas.lineas
        );

      const valor =
        info.id ||
        info.nombre ||
        String(index);

      const key =
        idExperiencia +
        '|' +
        valor;

      if (keys.linea.has(key)) {
        return;
      }

      keys.linea.add(key);

      modelo.experiencia_lineas.push({

        id_experiencia_linea:
          hashKey_(key),

        id_experiencia:
          idExperiencia,

        linea_investigacion_id:
          info.id,

        linea_investigacion:
          info.nombre,

        grupo_inv:
          info.grupoInv,

        periodo:
          periodo,

        codigo_curso:
          codigoCurso,

        grupo:
          grupo,

        fecha_sincronizacion:
          timestamp
      });
    });

    /***********************************************************
     * IRAs
     ***********************************************************/

    arraySeguro_(
      datos.iras
    ).forEach(function(item, index) {

      const ira =
        extraerValorCatalogo_(item);

      if (!ira) {
        return;
      }

      const key =
        idExperiencia +
        '|' +
        ira;

      if (keys.ira.has(key)) {
        return;
      }

      keys.ira.add(key);

      modelo.experiencia_iras.push({

        id_experiencia_ira:
          hashKey_(key),

        id_experiencia:
          idExperiencia,

        ira_orden:
          String(index + 1),

        ira:
          ira,

        periodo:
          periodo,

        codigo_curso:
          codigoCurso,

        grupo:
          grupo,

        fecha_sincronizacion:
          timestamp
      });
    });

    /***********************************************************
     * EVIDENCIAS PRODUCTO
     ***********************************************************/

    arraySeguro_(
      datos.listaEvidenciasProducto ||
      datos.evidenciasProducto
    ).forEach(function(item) {

      const info =
        resolverCatalogoItem_(
          item,
          mapas.evidenciasProducto
        );

      if (!info.id && !info.nombre) {
        return;
      }

      const key =
        idExperiencia +
        '|' +
        (info.id || info.nombre);

      if (keys.evidenciaProducto.has(key)) {
        return;
      }

      keys.evidenciaProducto.add(key);

      modelo.experiencia_evidencias_producto.push({

        id_experiencia_evidencia_producto:
          hashKey_(key),

        id_experiencia:
          idExperiencia,

        evidencia_producto_id:
          info.id,

        evidencia_producto:
          info.nombre,

        periodo:
          periodo,

        codigo_curso:
          codigoCurso,

        grupo:
          grupo,

        fecha_sincronizacion:
          timestamp
      });
    });

    /***********************************************************
     * EVIDENCIAS DESEMPEÑO
     ***********************************************************/

    arraySeguro_(
      datos.listaEvidenciasDesempeno ||
      datos.evidenciasDesempeno
    ).forEach(function(item) {

      const info =
        resolverCatalogoItem_(
          item,
          mapas.evidenciasDesempeno
        );

      if (!info.id && !info.nombre) {
        return;
      }

      const key =
        idExperiencia +
        '|' +
        (info.id || info.nombre);

      if (keys.evidenciaDesempeno.has(key)) {
        return;
      }

      keys.evidenciaDesempeno.add(key);

      modelo.experiencia_evidencias_desempeno.push({

        id_experiencia_evidencia_desempeno:
          hashKey_(key),

        id_experiencia:
          idExperiencia,

        evidencia_desempeno_id:
          info.id,

        evidencia_desempeno:
          info.nombre,

        periodo:
          periodo,

        codigo_curso:
          codigoCurso,

        grupo:
          grupo,

        fecha_sincronizacion:
          timestamp
      });
    });

    /***********************************************************
     * AGENDA CTEI
     ***********************************************************/

    arraySeguro_(
      datos.listaAgendaCteiEx ||
      datos.agendaCteiEx
    ).forEach(function(item) {

      const info =
        resolverCatalogoItem_(
          item,
          mapas.agenda
        );

      if (!info.id && !info.nombre) {
        return;
      }

      const key =
        idExperiencia +
        '|' +
        (info.id || info.nombre);

      if (keys.agenda.has(key)) {
        return;
      }

      keys.agenda.add(key);

      modelo.experiencia_agenda_ctei_ex.push({

        id_experiencia_agenda_ctei_ex:
          hashKey_(key),

        id_experiencia:
          idExperiencia,

        agenda_ctei_ex_id:
          info.id,

        agenda_ctei_ex:
          info.nombre,

        periodo:
          periodo,

        codigo_curso:
          codigoCurso,

        grupo:
          grupo,

        fecha_sincronizacion:
          timestamp
      });
    });

    /***********************************************************
     * PROYECTOS
     ***********************************************************/

    arraySeguro_(
      datos.proyectos
    ).forEach(function(
      proyecto,
      proyectoIndex
    ) {

      const numeroProyecto =
        normalizarString_(
          proyecto.numero_proyecto
        ) ||
        String(proyectoIndex + 1);

      const idProyecto =
        idExperiencia +
        '::' +
        numeroProyecto;

      if (!keys.proyecto.has(idProyecto)) {

        keys.proyecto.add(idProyecto);

        modelo.proyectos.push({

          id_proyecto:
            idProyecto,

          id_experiencia:
            idExperiencia,

          periodo:
            periodo,

          codigo_curso:
            codigoCurso,

          grupo:
            grupo,

          numero_proyecto:
            numeroProyecto,

          titulo_proyecto:
            normalizarString_(
              proyecto.titulo
            ),

          tipo_proyecto:
            normalizarString_(
              proyecto.tipo_proyecto
            ),

          es_pia:
            normalizarBooleano_(
              proyecto.es_pia
            ),

          fecha_sincronizacion:
            timestamp
        });
      }

      /*********************************************************
       * CONTEXTOS
       *********************************************************/

      arraySeguro_(
        proyecto.contexto
      ).forEach(function(item) {

        const info =
          extraerElementoGenerico_(item);

        const contextoId =
          normalizarString_(info.id);

        const contextoNombre =
          normalizarString_(info.nombre) ||
          extraerValorCatalogo_(item);

        if (!contextoId && !contextoNombre) {
          return;
        }

        const key =
          idProyecto +
          '|' +
          (contextoId || contextoNombre);

        if (keys.contexto.has(key)) {
          return;
        }

        keys.contexto.add(key);

        modelo.proyecto_contextos.push({

          id_proyecto_contexto:
            hashKey_(key),

          id_proyecto:
            idProyecto,

          id_experiencia:
            idExperiencia,

          contexto_id:
            contextoId,

          contexto:
            contextoNombre,

          periodo:
            periodo,

          codigo_curso:
            codigoCurso,

          grupo:
            grupo,

          fecha_sincronizacion:
            timestamp
        });
      });

      /*********************************************************
       * INTEGRACIONES
       *********************************************************/

      arraySeguro_(
        proyecto.integraciones
      ).forEach(function(
        integracion,
        index
      ) {

        const idGrupoIntegracion =
          normalizarString_(
            integracion.idGrupo
          );

        const asignatura =
          normalizarString_(
            integracion.asignatura
          );

        const nombresDocente =
          normalizarString_(
            integracion.nombresDeDocente
          );

        const apellidosDocente =
          normalizarString_(
            integracion.apellidosDeDocente
          );

        const key =
          idProyecto +
          '|' +
          idGrupoIntegracion +
          '|' +
          asignatura +
          '|' +
          nombresDocente +
          '|' +
          apellidosDocente;

        if (keys.integracion.has(key)) {
          return;
        }

        keys.integracion.add(key);

        modelo.proyecto_integraciones.push({

          id_proyecto_integracion:
            hashKey_(key),

          id_proyecto:
            idProyecto,

          id_experiencia:
            idExperiencia,

          integracion_orden:
            String(index + 1),

          integracion_id_grupo:
            idGrupoIntegracion,

          integracion_asignatura:
            asignatura,

          integracion_nombres_docente:
            nombresDocente,

          integracion_apellidos_docente:
            apellidosDocente,

          periodo:
            periodo,

          codigo_curso:
            codigoCurso,

          grupo:
            grupo,

          fecha_sincronizacion:
            timestamp
        });
      });

      /*********************************************************
       * ESTUDIANTES DEL PROYECTO
       *********************************************************/

      arraySeguro_(
        proyecto.estudiantes
      ).forEach(function(estudiante) {

        const cedula =
          normalizarString_(
            estudiante.cedula
          );

        if (!cedula) {
          return;
        }

        const key =
          idProyecto +
          '|' +
          cedula;

        if (keys.estudiante.has(key)) {
          return;
        }

        keys.estudiante.add(key);

        modelo.proyecto_estudiantes.push({

          id_proyecto_estudiante:
            hashKey_(key),

          id_proyecto:
            idProyecto,

          id_experiencia:
            idExperiencia,

          cedula:
            cedula,

          equipo_numero:
            normalizarString_(
              estudiante.equipo_numero
            ),

          periodo:
            periodo,

          codigo_curso:
            codigoCurso,

          grupo:
            grupo,

          fecha_sincronizacion:
            timestamp
        });
      });
    });
  });

  return modelo;
}


/***************************************************************
 * CATÁLOGOS
 ***************************************************************/

function obtenerCatalogosFirestore_() {

  const cache =
    CacheService.getScriptCache();

  const cacheado =
    cache.get(
      BQ_CONFIG.CATALOG_CACHE_KEY
    );

  if (cacheado) {

    console.log(
      'Catálogos: CACHE'
    );

    return JSON.parse(cacheado);
  }

  console.log(
    'Catálogos: FIRESTORE'
  );

  const url =
    'https://firestore.googleapis.com/v1/projects/' +
    BQ_CONFIG.FIRESTORE_PROJECT_ID +
    '/databases/' +
    BQ_CONFIG.FIRESTORE_DATABASE +
    '/documents/' +
    BQ_CONFIG.FIRESTORE_CATALOG_DOCUMENT;

  const response =
    firestoreGet_(url);

  const catalogos =
    firestoreFieldsToJs_(
      response.fields || {}
    );

  try {

    cache.put(
      BQ_CONFIG.CATALOG_CACHE_KEY,
      JSON.stringify(catalogos),
      BQ_CONFIG.CATALOG_CACHE_SECONDS
    );

  } catch (e) {

    console.warn(
      'No fue posible guardar catálogo en caché.'
    );
  }

  return catalogos;
}


function limpiarCacheAnalitica() {

  CacheService
    .getScriptCache()
    .remove(
      BQ_CONFIG.CATALOG_CACHE_KEY
    );

  console.log(
    'Caché de catálogos eliminada.'
  );
}


function construirMapasCatalogos_(catalogos) {

  return {

    lineas:
      construirCatalogMap_(
        catalogos.lineasInvestigacion
      ),

    agenda:
      construirCatalogMap_(
        catalogos.agendaCteiEx
      ),

    evidenciasProducto:
      construirCatalogMap_(
        catalogos.evidenciasProducto
      ),

    evidenciasDesempeno:
      construirCatalogMap_(
        catalogos.evidenciasDesempeno
      ),

    contextos:
      construirCatalogMap_(
        catalogos.contextoProyectos
      ),

    modalidades:
      construirCatalogMap_(
        catalogos.modalidadesMuestra
      )
  };
}


function construirCatalogMap_(items) {

  const map = new Map();

  arraySeguro_(items).forEach(function(item) {

    const info =
      extraerElementoGenerico_(item);

    const id =
      normalizarString_(info.id);

    if (!id) {
      return;
    }

    map.set(id, {

      id: id,

      nombre:
        normalizarString_(
          info.nombre
        ),

      grupoInv:
        normalizarString_(
          info.grupoInv
        )
    });
  });

  return map;
}


function agregarCatalogosModelo_(
  modelo,
  catalogos,
  timestamp
) {

  agregarCatalogo_(
    modelo.catalogo_lineas,
    catalogos.lineasInvestigacion,
    timestamp,
    true
  );

  agregarCatalogo_(
    modelo.catalogo_agenda_ctei_ex,
    catalogos.agendaCteiEx,
    timestamp
  );

  agregarCatalogo_(
    modelo.catalogo_evidencias_producto,
    catalogos.evidenciasProducto,
    timestamp
  );

  agregarCatalogo_(
    modelo.catalogo_evidencias_desempeno,
    catalogos.evidenciasDesempeno,
    timestamp
  );

  agregarCatalogo_(
    modelo.catalogo_contextos,
    catalogos.contextoProyectos,
    timestamp
  );

  agregarCatalogo_(
    modelo.catalogo_modalidades_muestra,
    catalogos.modalidadesMuestra,
    timestamp
  );
}


function agregarCatalogo_(
  destino,
  items,
  timestamp,
  incluirGrupo
) {

  arraySeguro_(items).forEach(function(item) {

    const info =
      extraerElementoGenerico_(item);

    const id =
      normalizarString_(info.id);

    if (!id) {
      return;
    }

    const fila = {

      id:
        id,

      nombre:
        normalizarString_(
          info.nombre
        ),

      fecha_sincronizacion:
        timestamp
    };

    if (incluirGrupo) {
      fila.grupo_inv =
        normalizarString_(
          info.grupoInv
        );
    }

    destino.push(fila);
  });
}


/***************************************************************
 * FIRESTORE - PROYECTOS
 ***************************************************************/

function obtenerTodosLosProyectosFirestore_() {

  const documentos = [];
  let pageToken = null;

  do {

    let url =
      'https://firestore.googleapis.com/v1/projects/' +
      BQ_CONFIG.FIRESTORE_PROJECT_ID +
      '/databases/' +
      BQ_CONFIG.FIRESTORE_DATABASE +
      '/documents/' +
      BQ_CONFIG.FIRESTORE_COLLECTION +
      '?pageSize=' +
      BQ_CONFIG.FIRESTORE_PAGE_SIZE;

    if (pageToken) {

      url +=
        '&pageToken=' +
        encodeURIComponent(
          pageToken
        );
    }

    const response =
      firestoreGet_(url);

    (response.documents || [])
      .forEach(function(doc) {

        documentos.push({

          name:
            doc.name,

          data:
            firestoreFieldsToJs_(
              doc.fields || {}
            )
        });
      });

    pageToken =
      response.nextPageToken ||
      null;

  } while (pageToken);

  return documentos;
}


function firestoreGet_(url) {

  const response =
    UrlFetchApp.fetch(
      url,
      {
        method: 'get',

        headers: {
          Authorization:
            'Bearer ' +
            ScriptApp.getOAuthToken()
        },

        muteHttpExceptions: true
      }
    );

  const status =
    response.getResponseCode();

  const body =
    response.getContentText();

  if (status < 200 || status >= 300) {

    throw new Error(
      'Firestore HTTP ' +
      status +
      ': ' +
      body
    );
  }

  return JSON.parse(body);
}


/***************************************************************
 * CONVERSIÓN FIRESTORE
 ***************************************************************/

function firestoreFieldsToJs_(fields) {

  const result = {};

  Object.keys(fields || {})
    .forEach(function(key) {

      result[key] =
        firestoreValueToJs_(
          fields[key]
        );
    });

  return result;
}


function firestoreValueToJs_(value) {

  if (!value) {
    return null;
  }

  if (
    Object.prototype.hasOwnProperty.call(
      value,
      'stringValue'
    )
  ) {
    return value.stringValue;
  }

  if (
    Object.prototype.hasOwnProperty.call(
      value,
      'integerValue'
    )
  ) {
    return Number(
      value.integerValue
    );
  }

  if (
    Object.prototype.hasOwnProperty.call(
      value,
      'doubleValue'
    )
  ) {
    return Number(
      value.doubleValue
    );
  }

  if (
    Object.prototype.hasOwnProperty.call(
      value,
      'booleanValue'
    )
  ) {
    return Boolean(
      value.booleanValue
    );
  }

  if (
    Object.prototype.hasOwnProperty.call(
      value,
      'timestampValue'
    )
  ) {
    return value.timestampValue;
  }

  if (
    Object.prototype.hasOwnProperty.call(
      value,
      'referenceValue'
    )
  ) {
    return value.referenceValue;
  }

  if (
    Object.prototype.hasOwnProperty.call(
      value,
      'bytesValue'
    )
  ) {
    return value.bytesValue;
  }

  if (
    Object.prototype.hasOwnProperty.call(
      value,
      'geoPointValue'
    )
  ) {
    return value.geoPointValue;
  }

  if (
    Object.prototype.hasOwnProperty.call(
      value,
      'arrayValue'
    )
  ) {

    return (
      value.arrayValue.values ||
      []
    ).map(function(item) {

      return firestoreValueToJs_(item);
    });
  }

  if (
    Object.prototype.hasOwnProperty.call(
      value,
      'mapValue'
    )
  ) {

    return firestoreFieldsToJs_(
      value.mapValue.fields || {}
    );
  }

  if (
    Object.prototype.hasOwnProperty.call(
      value,
      'nullValue'
    )
  ) {
    return null;
  }

  return null;
}


/***************************************************************
 * BIGQUERY - DATASET
 ***************************************************************/

function asegurarDatasetBigQuery_() {

  try {

    BigQuery.Datasets.get(
      BQ_CONFIG.PROJECT_ID,
      BQ_CONFIG.DATASET_ID
    );

    return;

  } catch (e) {

    const mensaje =
      String(e.message || e);

    if (!/404|not found/i.test(mensaje)) {
      throw e;
    }
  }

  BigQuery.Datasets.insert(

    {
      datasetReference: {
        projectId:
          BQ_CONFIG.PROJECT_ID,

        datasetId:
          BQ_CONFIG.DATASET_ID
      },

      location:
        BQ_CONFIG.LOCATION,

      friendlyName:
        'Analítica EnCntxt',

      description:
        'Data warehouse analítico de EnCntxt.'
    },

    BQ_CONFIG.PROJECT_ID
  );

  console.log(
    'Dataset creado: ' +
    BQ_CONFIG.DATASET_ID
  );
}


/***************************************************************
 * BIGQUERY - TABLAS FIRESTORE
 ***************************************************************/

function cargarTablaBigQuery_(
  nombreTabla,
  filas
) {

  const schema =
    BQ_SCHEMAS[nombreTabla];

  if (!schema) {

    throw new Error(
      'No existe esquema para: ' +
      nombreTabla
    );
  }

  if (!filas.length) {

    asegurarTablaVaciaBigQuery_(
      nombreTabla,
      schema
    );

    return;
  }

  const lotes =
    dividirEnLotesJSONL_(
      filas
    );

  lotes.forEach(function(
    blob,
    index
  ) {

    const job = {

      jobReference: {

        projectId:
          BQ_CONFIG.PROJECT_ID,

        jobId:
          crearJobId_(
            nombreTabla +
            '_' +
            index
          ),

        location:
          BQ_CONFIG.LOCATION
      },

      configuration: {

        load: {

          sourceFormat:
            'NEWLINE_DELIMITED_JSON',

          destinationTable: {

            projectId:
              BQ_CONFIG.PROJECT_ID,

            datasetId:
              BQ_CONFIG.DATASET_ID,

            tableId:
              nombreTabla
          },

          writeDisposition:
            index === 0
              ? 'WRITE_TRUNCATE'
              : 'WRITE_APPEND',

          createDisposition:
            'CREATE_IF_NEEDED',

          schema: {
            fields:
              schema
          },

          ignoreUnknownValues:
            false,

          maxBadRecords:
            0
        }
      }
    };

    const resultado =
      BigQuery.Jobs.insert(
        job,
        BQ_CONFIG.PROJECT_ID,
        blob
      );

    esperarJobBigQuery_(
      resultado.jobReference.jobId
    );
  });
}


/***************************************************************
 * BIGQUERY - MATRÍCULA DESDE SHEETS
 ***************************************************************/

function cargarMatrizBigQuery_(
  nombreTabla,
  filas,
  schema
) {

  const lotes =
    dividirEnLotesCSV_(
      filas
    );

  lotes.forEach(function(
    blob,
    index
  ) {

    const job = {

      jobReference: {

        projectId:
          BQ_CONFIG.PROJECT_ID,

        jobId:
          crearJobId_(
            nombreTabla +
            '_sheets_' +
            index
          ),

        location:
          BQ_CONFIG.LOCATION
      },

      configuration: {

        load: {

          sourceFormat:
            'CSV',

          fieldDelimiter:
            ',',

          encoding:
            'UTF-8',

          allowQuotedNewlines:
            true,

          destinationTable: {

            projectId:
              BQ_CONFIG.PROJECT_ID,

            datasetId:
              BQ_CONFIG.DATASET_ID,

            tableId:
              nombreTabla
          },

          writeDisposition:
            index === 0
              ? 'WRITE_TRUNCATE'
              : 'WRITE_APPEND',

          createDisposition:
            'CREATE_IF_NEEDED',

          schema: {
            fields:
              schema
          },

          ignoreUnknownValues:
            false,

          maxBadRecords:
            0
        }
      }
    };

    const resultado =
      BigQuery.Jobs.insert(
        job,
        BQ_CONFIG.PROJECT_ID,
        blob
      );

    esperarJobBigQuery_(
      resultado.jobReference.jobId
    );
  });
}


/***************************************************************
 * BIGQUERY - TABLA VACÍA
 ***************************************************************/

function asegurarTablaVaciaBigQuery_(
  nombreTabla,
  schema
) {

  try {

    BigQuery.Tables.get(
      BQ_CONFIG.PROJECT_ID,
      BQ_CONFIG.DATASET_ID,
      nombreTabla
    );

    ejecutarQueryBigQuery_(
      'TRUNCATE TABLE ' +
      fq_(nombreTabla)
    );

    return;

  } catch (e) {

    const mensaje =
      String(e.message || e);

    if (!/404|not found/i.test(mensaje)) {
      throw e;
    }
  }

  BigQuery.Tables.insert(

    {
      tableReference: {

        projectId:
          BQ_CONFIG.PROJECT_ID,

        datasetId:
          BQ_CONFIG.DATASET_ID,

        tableId:
          nombreTabla
      },

      schema: {
        fields:
          schema
      }
    },

    BQ_CONFIG.PROJECT_ID,

    BQ_CONFIG.DATASET_ID
  );
}


/***************************************************************
 * BIGQUERY - LOTES JSONL
 ***************************************************************/

function dividirEnLotesJSONL_(filas) {

  const lotes = [];
  let actual = [];
  let caracteres = 0;

  filas.forEach(function(fila) {

    const linea =
      JSON.stringify(
        limpiarUndefined_(fila)
      ) +
      '\n';

    if (
      actual.length &&
      caracteres +
      linea.length >
      BQ_CONFIG.MAX_BATCH_CHARS
    ) {

      lotes.push(
        Utilities.newBlob(
          actual.join(''),
          'application/json',
          'data.jsonl'
        )
      );

      actual = [];
      caracteres = 0;
    }

    actual.push(linea);
    caracteres += linea.length;
  });

  if (actual.length) {

    lotes.push(
      Utilities.newBlob(
        actual.join(''),
        'application/json',
        'data.jsonl'
      )
    );
  }

  return lotes;
}


/***************************************************************
 * BIGQUERY - LOTES CSV
 ***************************************************************/

function dividirEnLotesCSV_(filas) {

  const lotes = [];
  let actual = [];
  let caracteres = 0;

  filas.forEach(function(fila) {

    const linea =
      fila.map(function(valor) {

        return csvCampo_(
          valor
        );

      }).join(',') + '\n';

    if (
      actual.length &&
      caracteres +
      linea.length >
      BQ_CONFIG.MAX_BATCH_CHARS
    ) {

      lotes.push(
        Utilities.newBlob(
          actual.join(''),
          'text/csv',
          'matriculas.csv'
        )
      );

      actual = [];
      caracteres = 0;
    }

    actual.push(linea);
    caracteres += linea.length;
  });

  if (actual.length) {

    lotes.push(
      Utilities.newBlob(
        actual.join(''),
        'text/csv',
        'matriculas.csv'
      )
    );
  }

  return lotes;
}


function csvCampo_(valor) {

  if (
    valor === undefined ||
    valor === null
  ) {
    valor = '';
  }

  return '"' +
    String(valor)
      .replace(/"/g, '""') +
    '"';
}


/***************************************************************
 * BIGQUERY - JOBS
 ***************************************************************/

function esperarJobBigQuery_(jobId) {

  let espera =
    BQ_CONFIG.POLL_INITIAL_MS;

  while (true) {

    const job =
      BigQuery.Jobs.get(
        BQ_CONFIG.PROJECT_ID,
        jobId,
        {
          location:
            BQ_CONFIG.LOCATION
        }
      );

    const status =
      job.status || {};

    if (status.state === 'DONE') {

      if (status.errorResult) {

        throw new Error(
          'BigQuery job falló: ' +
          (
            status.errorResult.message ||
            JSON.stringify(
              status.errorResult
            )
          )
        );
      }

      if (
        status.errors &&
        status.errors.length
      ) {

        console.warn(
          JSON.stringify(
            status.errors
          )
        );
      }

      return job;
    }

    Utilities.sleep(
      espera
    );

    espera =
      Math.min(
        espera * 2,
        BQ_CONFIG.POLL_MAX_MS
      );
  }
}


function ejecutarQueryBigQuery_(sql) {

  const job = {

    jobReference: {

      projectId:
        BQ_CONFIG.PROJECT_ID,

      jobId:
        crearJobId_('sql'),

      location:
        BQ_CONFIG.LOCATION
    },

    configuration: {

      query: {

        query:
          sql,

        useLegacySql:
          false
      }
    }
  };

  const resultado =
    BigQuery.Jobs.insert(
      job,
      BQ_CONFIG.PROJECT_ID
    );

  return esperarJobBigQuery_(
    resultado.jobReference.jobId
  );
}


function fq_(nombre) {

  return (
    '`' +
    BQ_CONFIG.PROJECT_ID +
    '.' +
    BQ_CONFIG.DATASET_ID +
    '.' +
    nombre +
    '`'
  );
}


/***************************************************************
 * HASH - MATRÍCULA DESDE SHEETS
 *
 * Respeta el orden de filas.
 ***************************************************************/

function hashMatriz_(matriz) {

  if (!matriz || !matriz.length) {
    return hashTexto_('');
  }

  const TAMANO_BLOQUE = 500;
  const hashes = [];

  for (
    let inicio = 0;
    inicio < matriz.length;
    inicio += TAMANO_BLOQUE
  ) {

    const limite =
      Math.min(
        inicio + TAMANO_BLOQUE,
        matriz.length
      );

    const bloque = [];

    for (
      let i = inicio;
      i < limite;
      i++
    ) {

      bloque.push(
        JSON.stringify(
          matriz[i]
        )
      );
    }

    const digest =
      Utilities.computeDigest(
        Utilities.DigestAlgorithm.SHA_256,
        bloque.join('\n')
      );

    hashes.push(
      bytesAHex_(digest)
    );
  }

  return hashTexto_(
    hashes.join('\n')
  );
}


/***************************************************************
 * HASH - TABLAS FIRESTORE
 *
 * No depende del orden de las filas.
 * Ignora fecha_sincronizacion.
 ***************************************************************/

function hashFilas_(filas) {

  if (!filas || !filas.length) {
    return hashTexto_('');
  }

  const ordenadas =
    filas.slice();

  ordenadas.sort(
    function(a, b) {

      const ka =
        String(
          a.id_matricula ||
          a.id_proyecto ||
          a.id_experiencia ||
          a.id ||
          ''
        );

      const kb =
        String(
          b.id_matricula ||
          b.id_proyecto ||
          b.id_experiencia ||
          b.id ||
          ''
        );

      if (ka < kb) return -1;
      if (ka > kb) return 1;

      return 0;
    }
  );

  const TAMANO_BLOQUE = 500;
  const hashesBloques = [];

  for (
    let inicio = 0;
    inicio < ordenadas.length;
    inicio += TAMANO_BLOQUE
  ) {

    const limite =
      Math.min(
        inicio + TAMANO_BLOQUE,
        ordenadas.length
      );

    const bloque = [];

    for (
      let i = inicio;
      i < limite;
      i++
    ) {

      const copia =
        Object.assign(
          {},
          ordenadas[i]
        );

      delete copia.fecha_sincronizacion;

      bloque.push(
        JSON.stringify(copia)
      );
    }

    const digest =
      Utilities.computeDigest(
        Utilities.DigestAlgorithm.SHA_256,
        bloque.join('\n')
      );

    hashesBloques.push(
      bytesAHex_(digest)
    );
  }

  return hashTexto_(
    hashesBloques.join('\n')
  );
}


function hashTexto_(texto) {

  return bytesAHex_(
    Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      String(texto || '')
    )
  );
}


function bytesAHex_(bytes) {

  return bytes.map(function(byte) {

    return (
      '0' +
      (byte & 255).toString(16)
    ).slice(-2);

  }).join('');
}


/***************************************************************
 * UTILIDADES
 ***************************************************************/

function crearJobId_(prefijo) {

  return (
    'cntxt_' +
    String(prefijo)
      .replace(
        /[^a-zA-Z0-9_]/g,
        '_'
      ) +
    '_' +
    Date.now() +
    '_' +
    Math.floor(
      Math.random() * 1000000
    )
  );
}


function extraerIdDocumento_(documentName) {

  if (!documentName) {
    return null;
  }

  const partes =
    String(documentName)
      .split('/');

  return partes[
    partes.length - 1
  ];
}


function normalizarString_(valor) {

  if (
    valor === undefined ||
    valor === null
  ) {
    return null;
  }

  if (typeof valor === 'string') {

    const texto =
      valor.trim();

    return texto || null;
  }

  if (
    typeof valor === 'number' ||
    typeof valor === 'boolean'
  ) {
    return String(valor);
  }

  if (typeof valor === 'object') {
    return JSON.stringify(valor);
  }

  return String(valor);
}


function normalizarBooleano_(valor) {

  if (
    valor === undefined ||
    valor === null
  ) {
    return null;
  }

  if (typeof valor === 'boolean') {
    return valor;
  }

  const texto =
    String(valor)
      .trim()
      .toLowerCase();

  if (
    texto === 'true' ||
    texto === '1' ||
    texto === 'si' ||
    texto === 'sí'
  ) {
    return true;
  }

  if (
    texto === 'false' ||
    texto === '0' ||
    texto === 'no'
  ) {
    return false;
  }

  return null;
}


function normalizarGrupo_(valor) {

  const grupo =
    normalizarString_(
      valor
    );

  if (!grupo) {
    return null;
  }

  if (/^\d+$/.test(grupo)) {

    return grupo.padStart(
      3,
      '0'
    );
  }

  return grupo;
}


function normalizarTimestamp_(valor) {

  if (
    valor === undefined ||
    valor === null ||
    valor === ''
  ) {
    return null;
  }

  if (valor instanceof Date) {
    return valor.toISOString();
  }

  const fecha =
    new Date(
      String(valor).trim()
    );

  if (isNaN(fecha.getTime())) {
    return null;
  }

  return fecha.toISOString();
}


function arraySeguro_(valor) {

  return Array.isArray(valor)
    ? valor
    : [];
}


function valorCampo_(
  objeto,
  nombres
) {

  if (
    !objeto ||
    typeof objeto !== 'object'
  ) {
    return null;
  }

  for (
    let i = 0;
    i < nombres.length;
    i++
  ) {

    const nombre =
      nombres[i];

    if (
      !Object.prototype.hasOwnProperty.call(
        objeto,
        nombre
      )
    ) {
      continue;
    }

    const valor =
      objeto[nombre];

    if (
      valor !== undefined &&
      valor !== null &&
      valor !== ''
    ) {
      return valor;
    }
  }

  return null;
}


function extraerElementoGenerico_(item) {

  if (
    item === undefined ||
    item === null
  ) {

    return {
      id: null,
      nombre: null,
      grupoInv: null
    };
  }

  if (
    typeof item === 'string' ||
    typeof item === 'number'
  ) {

    return {
      id: String(item),
      nombre: null,
      grupoInv: null
    };
  }

  if (typeof item === 'object') {

    return {

      id:
        item.id !== undefined
          ? item.id
          : (
              item.idLineaInvestigacion !== undefined
                ? item.idLineaInvestigacion
                : null
            ),

      nombre:
        item.nombre !== undefined
          ? item.nombre
          : (
              item.name !== undefined
                ? item.name
                : (
                    item.descripcion !== undefined
                      ? item.descripcion
                      : null
                  )
            ),

      grupoInv:
        item.grupoInv !== undefined
          ? item.grupoInv
          : (
              item.grupo_investigacion !== undefined
                ? item.grupo_investigacion
                : null
            )
    };
  }

  return {
    id: null,
    nombre: null,
    grupoInv: null
  };
}


function extraerValorCatalogo_(item) {

  const info =
    extraerElementoGenerico_(
      item
    );

  return (
    normalizarString_(
      info.nombre
    ) ||
    normalizarString_(
      info.id
    ) ||
    normalizarString_(
      item
    )
  );
}


function resolverCatalogoItem_(
  item,
  catalogMap
) {

  const info =
    extraerElementoGenerico_(
      item
    );

  const id =
    normalizarString_(
      info.id
    );

  const nombre =
    normalizarString_(
      info.nombre
    );

  if (
    catalogMap &&
    id &&
    catalogMap.has(id)
  ) {

    const catalog =
      catalogMap.get(id);

    return {

      id:
        catalog.id,

      nombre:
        catalog.nombre ||
        nombre,

      grupoInv:
        catalog.grupoInv ||
        normalizarString_(
          info.grupoInv
        )
    };
  }

  return {

    id: id,

    nombre:
      nombre || id,

    grupoInv:
      normalizarString_(
        info.grupoInv
      )
  };
}


function hashKey_(texto) {

  const input =
    String(texto);

  let hash =
    2166136261;

  for (
    let i = 0;
    i < input.length;
    i++
  ) {

    hash ^=
      input.charCodeAt(i);

    hash +=
      (hash << 1) +
      (hash << 4) +
      (hash << 7) +
      (hash << 8) +
      (hash << 24);
  }

  hash >>>= 0;

  return (
    'k_' +
    hash.toString(16)
  );
}


function limpiarUndefined_(objeto) {

  const resultado = {};

  Object.keys(
    objeto || {}
  ).forEach(function(key) {

    resultado[key] =
      objeto[key] === undefined
        ? null
        : objeto[key];
  });

  return resultado;
}


/***************************************************************
 * FORZAR SINCRONIZACIÓN COMPLETA
 ***************************************************************/

function reiniciarHashesBigQuery() {

  const propiedades =
    PropertiesService
      .getScriptProperties();

  const todas =
    propiedades.getProperties();

  Object.keys(todas)
    .forEach(function(key) {

      if (
        key.indexOf(
          BQ_CONFIG.HASH_PREFIX
        ) === 0 ||
        key ===
          BQ_CONFIG.HASH_MATRICULAS
      ) {

        propiedades.deleteProperty(
          key
        );
      }
    });

  console.log(
    'Hashes BigQuery reiniciados.'
  );
}