# Vélez-Rubio · ensayo local del 27-12-2026

Se abrió la página real /app/analisis-catastral.html en Chromium, con sesión de ensayo, servidor Node del clon, PGlite y extensión experimental PostGIS en memoria. Adaptaciones del lanzador para local: rutas de SQL fuera del contenedor, escucha en loopback y estáticos desde Express. Sin ejecutar seed de expedientes de /app. No equivale al entorno Swarm ni prueba concurrencia o rendimiento PostgreSQL nativo.

Se pegaron referencias en unified-references y se pulsó unified-process, la entrada que reúne los antiguos flujos de finca y lote. Se esperó a finalizar. La prueba comprueba búsqueda, selector, descarga, texto y SHA-256, retorno al visor y descarga del dossier preexistente. Sin errores JS en el recorrido final. El control de relieve 3D respondió con la alternativa explícita 2D por falta de token. No se verificó render Cesium real ni se usaron servicios de pago.

|Entrada|Contraste observado|Resultado|
|---|---|---|
|04099A04000064|Almendro secano 2,35 ha y pastos 0,1912 ha. Cuatro recintos SIGPAC con 25.405,80 m² de solapes frente a 25.412 m² de parcela.|2 UHV, anexo 2 páginas y dossier 14|
|La anterior y 04099A04000069|La segunda tiene 11.130 m² en subparcelas frente a 10.524 m² de parcela. Se marca discrepancia y se bloquean aceptaciones.|3 UHV propuestas sin sumar ni extrapolar, anexo 2 páginas y dossier 13|

La prueba recorrió 2,5 km/92 días, 5 km/183 días y 10 km/365 días. Sin licencias propias cargadas. Cero registros, cero aceptados y alerta en cada unidad. No se puede inferir ausencia de transacciones ni medir cobertura de proveedor, porcentajes de cierres, duplicados, coste por testigo, concordancia o calibración con una base vacía. La evidencia de clasificación y revisión procede de simulación separada en memoria. No hay revisión firmada ni homogeneización.

### Reproducción en un clon de ensayo privado

PowerShell, Node 24, Python con Playwright, Chromium y PyMuPDF. Se requieren los puertos locales 55981 y 35981 libres. La simulación no accede al exterior. El piloto utiliza servicios oficiales de la aplicación. Los resultados se generan en .git/check. No copiar los datos a Git.

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd install --prefix .git/check --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.4 @electric-sql/pglite-postgis@0.3.4 @electric-sql/pglite-socket@0.3.5
node --test tests/testigos.test.js
node scripts/ensayo-testigos.mjs
Copy-Item scripts/piloto-testigos.mjs .git/check/piloto.mjs
node .git/check/piloto.mjs
node scripts/auditar-fuentes.mjs | Set-Content -Encoding utf8BOM .git/check/fuentes.csv
npm.cmd test
```

La simulación separada prueba migración, retirada, nueva instalación, rechazo sin permiso, importación de prueba, consulta espacial con un resultado, aislamiento, motivo obligatorio, decisión, bytes del PDF, hashes, bloqueo de actualización y revocación. 7/7 pruebas específicas. Suite general 245/252 frente a 238/245 en 4d8eda4. Mismos siete fallos en ambos clones: coherencia-visual:174, document-centre:53, kml-export:132, pdf-bloque-a:175 y 223, report-ui:74 y visor-3d-cesium:198. Tres buscan una versión anterior de cadastre.js. No se alteraron los tests previos.

SHA-256 del anexo de finca 93c3c9a2d6b1f10edf7b6162bf9aa97e40449f8d5a9286f7001fe60fc5551e30 y de su snapshot 24e218bd99bfac7b9497b2d549780718d923fc885e93b947612226dca16e4b31.
SHA-256 del anexo de lote a1a561657fd4cd7d9404b2b79f9c3a9f93dea518b5585918caa9c1b72884e718 y de su snapshot 8747bb758f3908cddc43b9fbda7e2be4c3ac000ddb3fcd6c9157edd6e13cb426.
