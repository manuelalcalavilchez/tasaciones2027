# V茅lez-Rubio 路 ensayo local del 27-12-2026

Se abri贸 la p谩gina real /app/analisis-catastral.html en Chromium, con sesi贸n de ensayo, servidor Node del clon, PGlite y extensi贸n experimental PostGIS en memoria. Adaptaciones del lanzador para local: rutas de SQL fuera del contenedor, escucha en loopback y est谩ticos desde Express. Sin ejecutar seed de expedientes de /app. No equivale al entorno Swarm ni prueba concurrencia o rendimiento bajo carga.

Se pegaron referencias en unified-references y se puls贸 unified-process, la entrada que re煤ne los antiguos flujos de finca y lote. Se esper贸 a finalizar. La prueba comprueba b煤squeda, selector, descarga, texto y SHA-256, retorno al visor y descarga del dossier preexistente. Sin errores JS en el recorrido final. El control de relieve 3D respondi贸 con la alternativa expl铆cita 2D por falta de token. No se verific贸 render Cesium real ni se usaron servicios de pago.

|Entrada|Contraste observado|Resultado|
|---|---|---|
|04099A04000064|Almendro secano 2,35 ha y pastos 0,1912 ha. Cuatro recintos SIGPAC con 25.405,80 m虏 de solapes frente a 25.412 m虏 de parcela.|2 UHV, anexo 2 p谩ginas y dossier 13|
|La anterior y 04099A04000069|La segunda tiene 11.130 m虏 en subparcelas frente a 10.524 m虏 de parcela. Se marca discrepancia y se bloquean aceptaciones.|3 UHV propuestas sin sumar ni extrapolar, anexo 3 p谩ginas y dossier 13|

La prueba recorri贸 2,5 km/92 d铆as, 5 km/183 d铆as y 10 km/365 d铆as. Sin licencias propias cargadas. Cero registros, cero aceptados y alerta en cada unidad. No se puede inferir ausencia de transacciones ni medir cobertura de proveedor, porcentajes de cierres, duplicados, coste por testigo, concordancia o calibraci贸n con una base vac铆a. La evidencia de clasificaci贸n y revisi贸n procede de simulaci贸n separada en memoria. No hay revisi贸n firmada ni homogeneizaci贸n.

### Reproducci贸n en un clon de ensayo privado

PowerShell, Node 24, Python con Playwright, Chromium y PyMuPDF. Se requieren los puertos locales 55981 y 35981 libres. La simulaci贸n no accede al exterior. El piloto utiliza servicios oficiales de la aplicaci贸n. Los resultados se generan en .git/check. No copiar los datos a Git.

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd install --prefix .git/check --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.4 @electric-sql/pglite-postgis@0.3.4 @electric-sql/pglite-socket@0.3.5
node --test tests/testigos.test.js
node scripts/ensayo-testigos.mjs
Push-Location .git/check
npm.cmd pack cesium@1.148.0 --ignore-scripts --silent
if ((Get-FileHash cesium-1.148.0.tgz).Hash -ne '86f01a1e5a9d28029bb8c3c95c160730e3fececa2df617ec29e705ec960b0fce') { throw 'Revisar Cesium' }
tar -xf cesium-1.148.0.tgz package/Build/Cesium package/LICENSE.md
Pop-Location
# Anteponer al PATH los binarios de PostgreSQL 17 con PostGIS disponible.
python scripts/piloto-pg17.py
node scripts/auditar-fuentes.mjs | Set-Content -Encoding utf8BOM .git/check/fuentes.csv
npm.cmd test
```

La simulaci贸n separada prueba migraci贸n, retirada, nueva instalaci贸n, rechazo sin permiso, importaci贸n de prueba, consulta espacial con un resultado, aislamiento, motivo obligatorio, decisi贸n, bytes del PDF, hashes, bloqueo de actualizaci贸n y revocaci贸n. 7/7 pruebas espec铆ficas. Suite general 245/252 frente a 238/245 en 4d8eda4. Mismos siete fallos en ambos clones: coherencia-visual:174, document-centre:53, kml-export:132, pdf-bloque-a:175 y 223, report-ui:74 y visor-3d-cesium:198. Tres buscan una versi贸n anterior de cadastre.js. No se alteraron los tests previos.

SHA-256 del anexo de finca 93c3c9a2d6b1f10edf7b6162bf9aa97e40449f8d5a9286f7001fe60fc5551e30 y de su snapshot 24e218bd99bfac7b9497b2d549780718d923fc885e93b947612226dca16e4b31.
SHA-256 del anexo de lote a1a561657fd4cd7d9404b2b79f9c3a9f93dea518b5585918caa9c1b72884e718 y de su snapshot 8747bb758f3908cddc43b9fbda7e2be4c3ac000ddb3fcd6c9157edd6e13cb426.
7/7 pruebas espec韋icas. Suite del redise駉 integrado 294/294. El lanzador nativo crea un directorio temporal y utiliza SCRAM en loopback. Verifica instalaci髇, retirada, nueva instalaci髇 y, tras los dos recorridos, retirada con datos y recuperaci髇. Comprueba los identificadores y hashes de los anexos y el n鷐ero de an醠isis durante la retirada. Luego detiene el cl鷖ter y elimina solo su directorio temporal. La simulaci髇 de aportaciones es independiente, sobre PGlite.

SHA-256 del anexo de finca 44997d67088eaa19f55410edbe2362b2504a6cfa8942449e347bcd2459cb714f y de su snapshot 85ba0bf5a5e21b705fe48586fdb9cc8d75acaa0d83be7015a4e0402385996474.
SHA-256 del anexo de lote 360e1c06498a0b444c409f827fab7fc0b7cfcde17661f47e0bcbec600c0fa497 y de su snapshot c1f58e2e574144b15fc8d542902b362e9e255b7cd0793a8f8c15c7e1293a3f79.
