# Metodología de análisis y valoración

## Fase A — Identificación catastral (implementada)

- Validar la referencia catastral.
- Consultar datos no protegidos de Catastro.
- Diferenciar finca/parcela e inmuebles asociados.
- Recuperar dirección/localización, naturaleza, uso, superficies, antigüedad, unidades constructivas y subparcelas cuando la fuente los devuelva.
- Recuperar geometría INSPIRE y registrar CRS, fuente y fecha.

## Fase B — Contexto territorial (parcialmente implementada)

- Visor con PNOA actual e histórico, IGN raster, IGN Base, Catastro WMS y OpenStreetMap/Esri.
- Clasificación del suelo del SIU nacional.
- Planeamiento y zonificación GVA para Alicante, Castellón y Valencia; capas IDERM para Murcia.
- Exportación de geometría parcelaria a GeoJSON y KML.
- Pendientes: altimetría, pendiente, orientación, accesibilidad, espacios protegidos, Red Natura 2000, montes, vías pecuarias, clima y otras variables pertinentes. Los servicios no integrados requieren validar disponibilidad y cobertura.

Cada capa deberá guardar proveedor, fecha, escala/resolución, CRS, licencia, cobertura y limitaciones.

## Fase C — Valoración económica (pendiente de implementación)

Métodos previstos, según naturaleza y disponibilidad de evidencia:

- Comparación con muestras verificables y ajustes justificados.
- Capitalización de rentas para activos productivos cuando existan datos suficientes.
- Coste de reposición de construcciones y mejoras cuando corresponda.
- Conciliación de métodos, escenarios y sensibilidad.

No se generará un valor de mercado automático por el mero hecho de disponer de una referencia catastral. No se inventarán comparables, rentas, precios ni coeficientes. El cálculo deberá conservar fórmula, parámetros, fuente, fecha, hipótesis y responsable de revisión.

## Fase D — Documento

El dossier catastral actual documenta identificación, datos de fuente, ortofotografía y contexto urbanístico disponible. Los futuros informes de valoración añadirán metodología, evidencia económica, hipótesis, ajustes, conciliación y revisión técnica. Un dossier informativo no se presentará como certificación ni como tasación homologada.
