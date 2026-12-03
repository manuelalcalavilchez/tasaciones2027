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

### Fase C — primera implementación técnica

Se dispone de una hoja de valoración por análisis catastral con tres cálculos condicionados a datos aportados:

- Comparación: media simple de los precios unitarios de comparables marcados como verificados, tras aplicar el ajuste porcentual introducido para cada muestra.
- Capitalización: renta anual declarada dividida por la tasa de capitalización declarada.
- Coste: suma de coste de reposición y mejoras, reducida por la depreciación declarada.

El valor adoptado permanece como decisión manual. El PDF conserva los datos de partida, resultados, comparables, hipótesis y limitaciones. La etiqueta de verificación es una declaración del usuario, no una validación automática de la fuente.

La hoja conserva además la descripción de cultivos y aprovechamientos catastrales y campos de documentación para rendimientos, mejoras, instalaciones, reservas y afecciones. Estos campos descriptivos no se convierten en valores económicos sin evidencia y parámetros explícitos.

### Fase D — relieve y afecciones espaciales

El análisis territorial bajo demanda obtiene una rejilla MDT del WCS del IGN/IDEE, calcula estadísticas de elevación sobre celdas interiores a la parcela y estima pendiente/orientación con una ventana 3×3. La resolución se adapta a la extensión y se documenta el tamaño de muestra. La ficha oficial del producto MDT05 indica paso de malla de 5 m y alturas ortométricas; el metadato de unidad del rango en `DescribeCoverage` no es coherente con el producto y se advierte expresamente.

Para espacios protegidos se consultan las capas MITECO/IEPNB 2024 de Red Natura 2000 y Espacios Naturales Protegidos. La BBOX limita candidatos y la aplicación calcula la intersección real de polígonos con la geometría de parcela. Las fuentes fallidas o resultados truncados dejan el resultado en estado parcial; no se interpreta una consulta incompleta como ausencia de afecciones.

### Fase E — afecciones hidráulicas y vías pecuarias

Se amplía el cruce espacial con la Red General de Vías Pecuarias 2024 (geometría lineal) y con las capas del SNCZI: DPH deslindado, DPH estimado, zona de flujo preferente y zonas inundables T=10/50/100/500. El motor admite intersecciones línea-polígono y polígono-polígono, y mantiene cada figura y periodo de retorno separados. Las consultas limitadas, incompletas o fallidas se muestran como parciales; no se traducen en ausencia de afección. La cartografía de apoyo no sustituye la resolución ni el informe de la autoridad competente.

### Fase F — contexto de incendios y erosión

Se incorporan al visor las capas WMS de frecuencia histórica de incendios (1996–2005 y 2006–2015) y las capas INES de erosión laminar, eólica, potencial, movimientos en masa y cárcavas. Se mantienen como visualización contextual; no se generan alertas actuales ni se declaran intersecciones o niveles de riesgo parcelario sin una fuente de consulta y un método de cálculo verificables.
