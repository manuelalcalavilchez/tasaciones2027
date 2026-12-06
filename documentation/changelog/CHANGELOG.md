# Changelog

## 0.2.0 — primer flujo catastral y dossier
- API de producción incorporada al repositorio como código versionado.
- Consulta de datos catastrales no protegidos mediante `Consulta_DNPRC`.
- Consulta de geometría INSPIRE WFS `GetParcel` y almacenamiento GeoJSON.
- Historial de análisis catastrales con procedencia y fecha.
- Dossier PDF con datos descriptivos, unidades constructivas, subparcelas, ortofoto PNOA y limitaciones.
- Nueva pantalla de análisis por referencia catastral y retirada de la marca provisional anterior.
- Registro de generación de informes y métricas del panel.
- Actualización de Express a 4.22.3; auditoría de dependencias de producción sin vulnerabilidades.

## 0.1.0 — scaffold inicial
- Primera estructura del frontend, API, documentación y despliegue Docker.

## 0.3.0 — Visor territorial y cartografía contextual

- Visor Leaflet con bases PNOA, IGN raster, IGN Base, Esri y OpenStreetMap.
- Capas Catastro y SIU; planeamiento GVA/Murcia según provincia obtenida de Catastro, no inferida de la referencia.
- Selección de PNOA histórico 2004–2024 y vuelos históricos disponibles.
- Exportación de geometría parcelaria a GeoJSON y KML.
- Dossier PDF ampliado con mapa de planeamiento/clasificación del suelo y fuente registrada.


## Enfoque agrario

- El producto se limita a análisis y tasación de fincas rústicas y explotaciones agrarias.
- Las capas de planeamiento urbano SIU, ICV y Murcia quedan fuera del visor y del registro activo de fuentes.
- Se conservan Catastro, SIGPAC, relieve, recursos hídricos, espacios protegidos, vías pecuarias, incendios y erosión como contexto rural.

## Centro documental unificado

- Biblioteca privada de dossiers catastrales y hojas de valoración con búsqueda y filtros.
- Registro aditivo `generated_reports`, manteniendo lectura de los registros históricos `cadastral_reports`.
- Descarga regenerada desde el análisis o valoración de origen con comprobación de propiedad y rol.
- Recuperación de generadores PDF y dependencia `pdfkit` en la imagen de API.

## Enfoque agrario

- El producto se limita a análisis y tasación de fincas rústicas y explotaciones agrarias.
- Las capas de planeamiento urbano SIU e ICV quedan fuera del visor y del registro activo de fuentes.
- Se conservan Catastro, SIGPAC, relieve, recursos hídricos, espacios protegidos, vías pecuarias, incendios y erosión como contexto rural.
- Los análisis y hojas históricas explícitamente marcados como urbanos se conservan en modo de solo consulta y quedan excluidos de nuevas tasaciones, lotes e informes agrarios.

## 2026-12-06 · Visor PNOA y originales SIGPAC FEGA

- Añadido visor Leaflet al centro documental, con ortofoto PNOA del IGN, mapa base alternativo, recintos GeoJSON y fichas emergentes.
- Añadida conservación bajo demanda del paquete municipal oficial SIGPAC FEGA en GeoPackage ZIP (SHP ZIP alternativo), detectando campaña y municipio desde la referencia catastral.
- Los originales se conservan sin transformación, con SHA-256, URL exacta, campaña, fecha, licencia y atribución; límite de descarga 180 MB.
- La biblioteca distingue originales oficiales y extractos derivados; dossier y tasación enlazan directamente al paquete original cuando está conservado.
- Añadidas pruebas de integridad, descarga oficial simulada, permisos, visor y etiquetas documentales.

- Configurado volumen persistente EasyPanel para los documentos fuente y recuperacion automatica de GeoJSON derivados ausentes desde el analisis almacenado, sin reconstruir ni falsear originales oficiales.
