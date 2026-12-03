# Arquitectura del producto

## Objetivo

Convertir una referencia catastral en un expediente territorial estructurado y verificable, y generar un dossier PDF de calidad. La identidad visual, el modelo de producto y los flujos son nuevos; los desarrollos técnicos previos se aprovechan como inventario de capacidades, no como interfaz que deba reproducirse.

## Componentes

- **Web:** Nginx + HTML/CSS/JavaScript. La experiencia principal es el análisis por referencia catastral.
- **API:** Node.js 22 + Express. Gestiona sesión, orquesta consultas externas, persiste resultados y entrega PDF.
- **Datos:** PostgreSQL 18. Los análisis se almacenan en `cadastral_analyses`; geometría en GeoJSON JSONB y procedencia en `source_metadata`.
- **Cartografía:** Catastro INSPIRE WFS y PNOA WMS. Las coordenadas se normalizan a EPSG:4326 para GeoJSON; se proyectan a EPSG:3857 para solicitar mapas PNOA.
- **Documentos:** PDFKit, con diseño editorial, tablas, mapa, fuentes, fecha de consulta y límites del documento.
- **Motor económico futuro:** módulos desacoplados de comparación, rentas, coste, ajustes y conciliación.

## Flujo de datos

1. Validación de RC (14, 18 o 20 caracteres).
2. Consulta de datos catastrales no protegidos mediante `Consulta_DNPRC` (JSON).
3. Consulta de parcela mediante INSPIRE WFS `GetParcel`.
4. Normalización de bienes asociados, localización, finca, construcciones y subparcelas.
5. Persistencia del resultado, GeoJSON y fuentes en PostgreSQL.
6. Recuperación opcional de ortofotografía PNOA WMS.
7. Generación y registro del dossier PDF.

## Compatibilidad y evolución

La base PostgreSQL actual no tiene extensión PostGIS instalada. Por ello, esta fase guarda GeoJSON sin cambiar el motor ni los volúmenes existentes. La incorporación de PostGIS requerirá un plan de migración independiente y probado. Los servicios GIS heredados (orquestador, geovisores, CAD, urbanismo, clima y herramientas documentales) se integrarán como adaptadores cuando se haya validado su utilidad, cobertura, licencia y estabilidad.

## Seguridad

Las consultas externas se realizan desde el servidor. La interfaz nunca recibe credenciales de servicios internos. El área privada requiere sesión. Solo se consulta información catastral no protegida; no se intenta obtener titularidad ni otros datos reservados.
