# Registro de fuentes de datos — versión desplegada

La web pública presenta el detalle legible para usuarios en `frontend/pages/fuentes-datos.html`. Este registro técnico identifica los servicios realmente utilizados por el código de la rama principal.

## Fuentes de datos estructurados y cálculos

| Organismo / proveedor | Servicio y capas | Uso real en la aplicación | Tratamiento y límites |
|---|---|---|---|
| Dirección General del Catastro | COVCCallejero `Consulta_DNPRC` (JSON) | Datos descriptivos no protegidos por referencia | Normalización de unidades, finca, construcciones y subparcelas. No aporta titularidad ni valor por el servicio libre. |
| Dirección General del Catastro | INSPIRE WFS 2.0.0 `GetParcel` | Geometría de parcela | Solicitud en EPSG:4258 y normalización a GeoJSON EPSG:4326. Si falla, geometría no disponible. |
| IGN / CNIG / IDEE | WCS 2.0.1 `Elevacion4258_5`, `Elevacion4258_25`, `Elevacion4258_200` | Elevación, pendiente y orientación | ASCII Grid, selección de resolución y celdas dentro del polígono. Diferencias finitas 3×3. Límite de 180.000 celdas. Licencia de ficha MDT05 CC BY 4.0; advertencia de metadatos WCS conservada. |
| MITECO / IEPNB | WFS `RN2000:rn2000_2024`, `ENP:enp_2024` | Intersecciones con Red Natura 2000 y espacios protegidos | BBOX inicial, GeoJSON e intersección geométrica local. Límites de entidades y tamaño; truncamiento se marca parcial. |
| MITECO / IEPNB | WFS `vias_pecuarias:rgvp_2024` | Intersección de vías pecuarias | Geometrías lineales y comprobación de cruce/tacto/interior. La situación jurídica debe confirmarse con la autoridad competente. |
| MITECO / SNCZI | WFS `agua:DPH_Deslindado`, `DPH_Estimado`, `ZI_Laminas_ZFP`, `Zi_laminas_q10/q50/q100/q500` | Intersecciones hidráulicas y zonas inundables | BBOX + recorte de geometrías a la BBOX parcelaria + intersección local exacta. Límite general de respuesta 8 MiB y 16 MiB para q500 por sus entidades multiparte extensas. Se mantienen separadas las categorías y periodos de retorno. Si se supera el límite, se informa fuente no disponible/parcial; nunca se interpreta como ausencia de afección. No es un dictamen jurídico ni una probabilidad parcelaria. |
| FEGA / SIGPAC-Hubcloud | OGC API Features colecciones `recintos`, `cultivo_declarado` | Recintos agrícolas y declaraciones de cultivo | BBOX, paginación limitada, normalización e intersección local. Unión por clave SIGPAC compuesta. Máximo 3 páginas/3.000 entidades por colección; resultado parcial si se alcanza el límite. Licencia declarada CC BY 4.0. |

## Capas de visualización del mapa

| Fuente | Servicio / capa | Función y limitación |
|---|---|---|
| IGN / CNIG | PNOA Máxima Actualidad WMS `OI.OrthoimageCoverage` | Ortofotografía actual; contexto visual, no medición automatizada. |
| IGN / CNIG | PNOA histórico WMS | Capas PNOA anuales, SIGPAC y vuelos históricos disponibles en el selector. |
| IGN | WMS `mtn_rasterizado`; WMTS IGN Base | Cartografía base. |
| Esri | World Imagery | Imagen satelital de contexto. |
| OpenStreetMap | Tiles estándar | Cartografía colaborativa, con atribución a sus colaboradores. |
| Catastro | WMS `Catastro` | Representación parcelaria visual; la geometría de análisis procede del WFS INSPIRE. |
| Sistema de Información Urbana | WMS `OGC_Clases_Suelo` | Contexto de clasificación del suelo nacional. |
| Institut Cartogràfic Valencià | WMS `Planeamiento.Clasificacion`, `Planeamiento.Zonificacion` | Solo provincias de Alicante, Castellón y Valencia. No equivale a certificado urbanístico municipal. |
| MITECO / IEPNB | WMS de Red Natura, ENP y vías pecuarias | Visualización de capas nacionales. |
| MITECO / SNCZI | WMS DPH, ZFP y escenarios q10/q50/q100/q500 | Visualización de cartografía hidráulica. |
| MITECO / IEPNB / INES | WMS incendios históricos 1996–2005 y 2006–2015; erosión laminar/eólica/potencial, movimientos en masa y cárcavas | Solo overlays visuales; no se calculan intersecciones parcelarias ni índices numéricos de riesgo. |
| FEGA / SIGPAC-Hubcloud | WMS `AU.Sigpac:recinto`, `AU.Sigpac:cultivo_declarado` | Capas visuales agrícolas. |

No se activan capas regionales de Murcia en la versión actual.

## Valoración económica

No existe una fuente externa de precios o comparables consultada automáticamente. Los comparables, superficies, precios, ajustes, rentas, tasas, costes y depreciaciones son datos aportados por el usuario. El motor calcula:

- Comparación: media simple de precios unitarios ajustados de comparables marcados como verificados.
- Capitalización: renta anual / (tasa / 100).
- Coste: (coste de reposición + mejoras) × (1 − depreciación / 100).

El estado «verificado» es una declaración del usuario; la aplicación no autentica por sí misma una oferta ni una transacción. El valor adoptado es manual.

## Estados y trazabilidad

- `ok`: respuesta recibida y procesada según el contrato esperado.
- `partial`: respuesta truncada o incompleta; no permite concluir ausencia de afección.
- `unavailable`: error, timeout o respuesta no interpretable.
- `not queried`: operación todavía no ejecutada.

La fecha `accessedAt` representa el instante de consulta, no necesariamente la fecha de actualización del dataset. Cada fuente tiene límites de tamaño, tiempo o número de elementos.

## Referencias oficiales

- [Servicios web libres del Catastro](https://www.catastro.hacienda.gob.es/ws/Webservices_Libres.pdf)
- [Ayuda de servicios web del Catastro](https://www.catastro.hacienda.gob.es/ayuda/servicios_web.htm)
- [Servicios PNOA](https://pnoa.ign.es/pnoa-imagen/visualizadores-y-servicios-web)
- [Modelo Digital del Terreno IGN](https://pnoa.ign.es/pnoa-lidar/modelo-digital-del-terreno)
- [SNCZI — MITECO](https://www.miteco.gob.es/eu/agua/temas/gestion-de-los-riesgos-de-inundacion/snczi.html)
- [Catálogo WMS Biodiversidad y Bosques — MITECO](https://www.miteco.gob.es/es/cartografia-y-sig/ide/directorio_datos_servicios/biodiversidad/wms_bdn.html)
- [FEGA](https://www.fega.gob.es/)
- [SIGPAC OGC API Features](https://sigpac-hubcloud.es/ogcapi)



## Incendios forestales y erosión — capas de visualización

| Fuente | Servicio / capa | Estado | Límites |
|---|---|---|---|
| MITECO / IEPNB | WMS `frec_incend_1996_2005` y `frec_incend_2006_2015` | GetCapabilities y GetMap PNG probados; añadidos al visor | Son frecuencias históricas por periodos cerrados, no un índice actual de peligro ni una predicción de incendio. |
| MITECO / INES | WMS `ErosionLaminarNiveles`, `ErosionEolica`, `ErosionPotencialNiveles`, `MovimientosMasa`, `carcavas` | GetCapabilities y GetMap PNG probados; añadidos al visor | Capas de visualización. No se declaran intersecciones parcelarias ni valores de riesgo hasta disponer de una consulta vectorial o raster procesable verificada. |

Fuentes oficiales: [Catálogo WMS Biodiversidad y Bosques del MITECO](https://www.miteco.gob.es/es/cartografia-y-sig/ide/directorio_datos_servicios/biodiversidad/wms_bdn.html).
