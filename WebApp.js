/**
 * ============================================================
 * SERVIR LA APLICACION WEB
 * ============================================================
 */

function doGet(e) {

  var template =

    HtmlService.createTemplateFromFile(

      'Index'

    );

  return template

    .evaluate()

    .setTitle(

      "Registro de Proyectos de Aula"

    )

    .addMetaTag(

      'viewport',

      'width=device-width, initial-scale=1'

    );

}


/**
 * ============================================================
 * INCLUIR HTML
 * ============================================================
 */

function include(filename) {

  if (!filename) {

    throw new Error(
      "Debes indicar el nombre de un archivo HTML, por ejemplo include('index2')."
    );

  }

  return HtmlService
    .createTemplateFromFile(
      filename
    )
    .evaluate()
    .getContent();

}
