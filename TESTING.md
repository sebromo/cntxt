# Pruebas

## Comandos del proyecto

```bash
npm run typecheck
npm test
npm run build
npm run deploy:dry-run -w @cntxt/worker
```

Los tests usan datos sintéticos. Las pruebas actuales cubren validación compartida, conversión de filas de Sheets a grupos/currículos (incluidas etiquetas IRA repetidas bajo ERA diferentes), rechazo de filas contradictorias y restricciones esperadas en las migraciones versionadas.

## Cobertura PostgreSQL requerida

La conectividad Hyperdrive ya había sido probada. Las migraciones 1–4 de CNTXT se aplicaron en desarrollo y la migración 4 incorpora la jerarquía curricular URA/ERA/IRA. El seed transaccional de Sheets terminó con 83 elementos de catálogo, 2.875 grupos, 10.537 estudiantes y 49 currículos.

Las siguientes pruebas de integración aisladas aún deben completarse contra PostgreSQL:

- migraciones reproducibles, checksums y reejecución idempotente;
- lecturas/escrituras del repositorio y claves foráneas;
- guardado transaccional de proyecto, rollback y conflicto de versión;
- validación de matrícula, equipos, catálogos, IRAs e integraciones;
- autorización del docente ante grupos propios y ajenos;
- transacción y reintentos de sincronización Sheets → PostgreSQL.

No usar datos personales reales en pruebas, logs ni snapshots. Las pruebas de OAuth requieren un cliente Google y un origen autorizado; si el proveedor externo no está disponible, distinguir ese bloqueo de resultados locales.
