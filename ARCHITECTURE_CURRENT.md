# Arquitectura actual

**Estado de auditoría:** Fase 0, solo lectura. **Fecha:** 2026-09-30.

## Resumen

`CONFIRMED` El sistema es un proyecto Google Apps Script V8 desplegado como Web App. El navegador recibe `Index.html` mediante `HtmlService`, y `Index.html` incluye otros HTML mediante `include()` del lado servidor.

```text
Usuario / navegador
  |
  | GET a Web App de Apps Script
  v
WebApp.js: doGet(e)
  |
  | HtmlService.createTemplateFromFile('Index').evaluate()
  v
Index.html
  |-- <?!= include('style') ?>
  |-- <?!= include('scripts') ?>
       |-- NucleoFrontend
       |-- AyudasFrontend
       |-- AutenticacionFrontend
       |-- IrasFrontend
       |-- CargaProyectoFrontend
       |-- DisponibilidadEstudiantesFrontend
       |-- EstudiantesFrontend
       |-- PrincipalFrontend
  |
  | google.script.run (RPC asíncrono)
  v
Código.js: funciones backend
  |
  | UrlFetchApp + ScriptApp.getOAuthToken()
  v
Firestore REST API (proyecto GCP configurado)

Código.js también usa:
  SpreadsheetApp.openById()
      -> Google Sheets de catálogos y matrícula

exportprojects.js (rutina administrativa separada):
  PropertiesService + JWT/RSA + UrlFetchApp
      -> Firestore REST
      -> Google Sheets de exportación
```

## Archivos de aplicación

| Archivo | Papel observado |
|---|---|
| `WebApp.js` | Entrada `doGet` y helper `include`. |
| `Código.js` | Backend principal: lecturas, validaciones, guardado, sincronizaciones, caché y conversión Firestore REST. |
| `Configuracion.js` | IDs, períodos, TTL y dominio institucional. |
| `exportprojects.js` | Exportación administrativa Firestore -> Sheets usando cuenta de servicio configurada en propiedades. |
| `appsscript.json` | Manifest V8, zona horaria, scopes y configuración de Web App. |
| `Index.html` | Documento HTML raíz, Bootstrap CDN, banner e inclusiones. |
| `scripts.html` | Agregador de templates frontend. |
| `style.html` | CSS incluido por HtmlService. |
| `AutenticacionFrontend.html` | Obtiene identidad/contexto y renderiza grupos del docente. |
| `EstudiantesFrontend.html` | Carga estudiantes de un grupo. |
| `PrincipalFrontend.html` | Flujo principal, formulario, catálogos, currículo, integración y guardado. |
| `NucleoFrontend.html` | Estado global, borrador en `sessionStorage` y utilidades. |
| `CargaProyectoFrontend.html`, `DisponibilidadEstudiantesFrontend.html`, `IrasFrontend.html`, `AyudasFrontend.html` | Partes del formulario y ayudas incluidas en el bundle. |

`CONFIRMED` No hay `.ts`, `.gs`, `package.json`, `wrangler.toml`, `firebase.json`, tests ni configuración de despliegue Cloudflare en el repositorio observado. `.clasp.json` identifica un proyecto Apps Script.

`UNKNOWN` No se puede determinar desde este clon si existen triggers instalados en la consola de Apps Script, reglas de seguridad Firestore, índices configurados, despliegues adicionales, volumen de producción, copias de seguridad o políticas de retención.

## Modelo de ejecución relevante

- `CONFIRMED` `doGet` se ejecuta como usuario que despliega (`executeAs: USER_DEPLOYING`) según `appsscript.json`; el Web App tiene acceso `DOMAIN`.
- `CONFIRMED` Las llamadas `google.script.run` son asíncronas y usan `withSuccessHandler`/`withFailureHandler`.
- `CONFIRMED` El frontend dispara algunas lecturas en paralelo al activar un grupo.
- `CONFIRMED` `solicitudGrupoActual` evita aplicar respuestas de una selección anterior.
- `HYPOTHESIS` Dos guardados concurrentes sobre el mismo proyecto pueden sobrescribirse porque el flujo lee y luego hace `PATCH`, sin `LockService` ni control de versión visible.
