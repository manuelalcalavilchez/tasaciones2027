# Plan de validación

## Pruebas ejecutadas en la integración inicial

- Referencia de ejemplo publicada en la documentación oficial del Catastro: `2749704YJ0624N0001DI`.
- `Consulta_DNPRC`: respuesta JSON válida, inmueble y localización GODELLETA (VALENCIA), superficie de finca 839 m² y tres unidades constructivas.
- INSPIRE WFS `GetParcel`: geometría MultiPolygon recuperada y transformada a GeoJSON EPSG:4326.
- PNOA WMS: imagen PNG recuperada para la extensión de la parcela.
- WMS GetMap validados: Catastro e IGN raster; capas agrícolas y territoriales se validan por separado según cobertura.
- PNOA histórico: capas 2024, 2021, SIGPAC, OLISTAT y vuelos históricos respondieron; algunas capas devuelven imagen vacía fuera de su cobertura.
- Visor Leaflet: controles de capas, selección histórica, contorno parcelario y exportación KML/GeoJSON.
- Validación sintáctica Node.js de `server.js`, `cadastre.js` y `report.js`.
- `npm audit --omit=dev`: cero vulnerabilidades tras actualizar Express a 4.22.3.

## Validación pendiente antes de uso profesional

- Referencias rústicas de 14/18/20 caracteres, inmuebles vinculados a fincas agrícolas y referencias con varios bienes; rechazar solicitudes explícitas de tasación urbana.
- Casos sin geometría, sin ortofoto, servicio Catastro temporalmente caído y respuestas de error.
- Polígonos con huecos, multipolígonos y CRS distintos.
- Comparación de superficies y atributos con documentos catastrales vigentes.
- Revisión visual de todas las páginas PDF, paginación, tablas extensas y acentos.
- Pruebas en navegador de controles Leaflet, capas WMS, selección histórica y exportaciones.
- Revisión de fuentes, licencias, fecha de captura y resolución de cada capa.
- Pruebas de permisos, sesiones, aislamiento de análisis por usuario y generación simultánea de PDF.
- Revisión profesional de metodología económica antes de emitir valores.
