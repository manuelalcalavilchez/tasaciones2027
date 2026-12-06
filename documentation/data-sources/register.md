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

## Licencias, cobertura y fechas de referencia (revisión 2026-12-06)

Las fuentes no comparten una licencia única. La licencia se verifica por servicio o conjunto; cuando el metadato de la capa no la declara, se marca como no especificada y no se presume CC BY.

| Fuente/servicio | Licencia o condición de reutilización | Cobertura | Fecha o vigencia publicada | Obligaciones y límites |
|---|---|---|---|---|
| Catastro — `Consulta_DNPRC` (COVCCallejero) | Servicio web libre para datos no protegidos; no se declara una licencia CC BY específica. Aplican las condiciones de la Sede Electrónica. | Territorio nacional bajo competencia de la DGC; País Vasco y Navarra tienen catastros forales. | El servicio no expone fecha de actualización por inmueble; `accessedAt` registra la consulta. | Atribuir a la Dirección General del Catastro. Respetar límites de frecuencia/concurrencia; la prohibición de automatización de servicios interactivos de la SEC no debe extrapolarse sin verificar la clasificación concreta del webservice. |
| Catastro — INSPIRE WFS `GetParcel` | Licencia DGC INSPIRE v1.0 (julio 2016). Permite uso propio y productos de valor añadido transformados, incluso comerciales; prohíbe redistribuir la información catastral original sin transformación. | Territorio nacional bajo competencia de la DGC. | El WFS no expone fecha de actualización por inmueble; se conserva fecha de consulta. | Atribución DGC; no presentar el producto derivado como cartografía oficial certificada ni alterar el sentido de los datos. No publicar descargas de la geometría original como si fuera un dataset propio. |
| IGN/CNIG — PNOA actual e histórico | Ortofoto PNOA: licencia CNIG compatible con CC BY 4.0 y atribución IGN/CNIG. Si el WMS muestra Copernicus Sentinel-2, se aplica su aviso legal propio y debe indicarse el año al comunicar/distribuir el dato. | Cobertura nacional, con fechas, resoluciones y disponibilidad variables por tesela. | El WMS actual es dinámico; la fecha de captura es específica de cada tesela. A escalas pequeñas puede mostrar Copernicus Sentinel-2. La aplicación no recibe actualmente fecha/año por tesela; no se debe inventar ni presentar la imagen como una ortofoto PNOA fechada. Los vuelos históricos tienen sus propios años. | No usar la ortofoto como medición automática de superficie ni como prueba jurídica. |
| IGN/CNIG — MDT WCS (`Elevacion4258_5/25/200`) | CC BY 4.0 para los productos CNIG; atribución IGN/CNIG. | Cobertura nacional según producto y hoja; resolución seleccionada 5, 25 o 200 m. | La capa de 5 m corresponde a la familia MDT05 de primera cobertura; la fecha varía por hoja y no se expone en la respuesta WCS. | Mantener la advertencia de metadatos/unidad vertical. No describir MDT05 primera cobertura como un modelo actualizado de 2026. |
| MITECO / IEPNB — WFS de Natura 2000, ENP y vías pecuarias | La ficha del WFS no declara una licencia específica por capa. El aviso legal del portal de datos abiertos establece condiciones generales de reutilización cuando el recurso está cubierto; no se presume CC BY para cada capa ni se excluyen derechos de terceros. | España; capas consultadas por BBOX. | Los nombres `rn2000_2024`, `enp_2024` y `rgvp_2024` indican versión 2024, pero el servicio no expone fecha exacta de publicación/actualización. | Atribuir a MITECO/IEPNB. Verificar los derechos específicos de cada capa antes de redistribuir geometrías originales. |
| MITECO / SNCZI — WFS de DPH y zonas inundables | La ficha de catálogo remite al aviso legal de MITECO; no declara una licencia CC BY específica para cada capa WFS. | España; consulta espacial por BBOX. | La ficha de catálogo consultada declara última actualización 2022-06-02 y frecuencia trimestral; la fecha efectiva de cada capa WFS no se expone y el dato de catálogo puede estar desactualizado. | Atribuir a MITECO/SNCZI. Un resultado sin intersección no sustituye un certificado ni una consulta administrativa de inundabilidad. |
| FEGA — SIGPAC OGC API Features | CC BY 4.0; atribución FEGA. | España; escala de referencia 1:5.000. | La colección OGC API declara extensión temporal desde 2011-11-11 sin fecha final y no publica `updated`; el servicio indica campaña en uso, pero no fecha concreta de actualización en los metadatos consultados. | Atribuir a FEGA; no interpretar recintos o usos declarados como título de propiedad ni como rendimiento económico. |
| ICV — WMS de planeamiento; SIU — WMS de clases de suelo | La licencia específica de estas capas no aparece declarada en los metadatos WMS consultados. No se presume la licencia general de otros productos del ICV. | ICV: Alicante, Castellón y Valencia; SIU: cobertura nacional. | La fecha de vigencia depende del instrumento urbanístico/municipio; el WMS consultado no ofrece una fecha única de actualización. | Uso visual y orientativo. No equivale a certificado urbanístico ni permite redistribuir los datos originales sin verificar las condiciones del proveedor y del municipio. |
| Esri World Imagery / OpenStreetMap | Esri: términos propietarios de Esri, no es una licencia abierta. OSM: datos bajo ODbL 1.0 y política de uso del servidor de teselas. | Cobertura global; fechas de imagen OSM/Esri variables según zona. | No existe una fecha única; depende de la tesela. | Mantener atribución visible. No realizar descargas masivas ni redistribuir teselas como datos propios. |
| MITECO / IEPNB / INES — WMS de incendios y erosión | Licencia específica no declarada en los metadatos de cada capa; consultar aviso legal MITECO y posibles derechos de terceros. | Cobertura según capa temática. | Incendios: periodos históricos cerrados 1996–2005 y 2006–2015; no representan riesgo actual. | Solo overlay visual en esta versión; no generar índices actuales de riesgo a partir de estas capas. |

Cuando el aviso legal de datos abiertos de MITECO sea aplicable al recurso concreto, permite reutilización comercial y no comercial, exige citar la fuente y la fecha de última actualización cuando esté disponible, no implica aval del organismo, y requiere conservar los metadatos y no desnaturalizar la información. La ficha de cada WFS debe confirmarse antes de atribuirle esas condiciones.

### Gaps temporales y legales que deben permanecer visibles

- `accessedAt` es la fecha de acceso, no la fecha de actualización del dataset.
- PNOA no entrega en el resultado actual una fecha de captura por tesela; no se debe inventar una fecha nacional.
- SIGPAC no publica un campo `updated` en las colecciones OGC API consultadas; la campaña vigente no equivale a una fecha de actualización verificable.
- La ficha de catálogo SNCZI consultada tiene fecha 2022-06-02; debe contrastarse con los metadatos de la capa WFS antes de afirmar vigencia.
- IEPNB, ICV y SIU no declaran una licencia específica en los metadatos WFS/WMS consultados. Hasta verificarla, no ofrecer descargas de sus datos originales.
- El JSON original de Catastro se conserva internamente para trazabilidad y ya no se devuelve en las respuestas API. La geometría parcelaria sí se sirve para visualización y puede exportarse a KML; su redistribución requiere revisión jurídica específica.
- El botón de exportación KML de la parcela no se ha eliminado ni cambiado en esta fase.

## Referencias oficiales

- [Servicios web libres del Catastro](https://www.catastro.hacienda.gob.es/ws/Webservices_Libres.pdf)
- [Licencia INSPIRE de la Dirección General del Catastro](https://www.catastro.hacienda.gob.es/webinspire/documentos/Licencia.pdf)
- [Condiciones de uso de la Sede Electrónica del Catastro](https://www.sedecatastro.gob.es/Accesos/SECAccDescargaDatos.aspx)
- [PNOA — visualizadores y servicios](https://pnoa.ign.es/pnoa-imagen/visualizadores-y-servicios-web)
- [Modelo Digital del Terreno IGN](https://pnoa.ign.es/pnoa-lidar/modelo-digital-del-terreno)
- [CNIG — catálogo de productos y condiciones de uso](https://centrodedescargas.cnig.es/CentroDescargas/)
- [SNCZI — MITECO](https://www.miteco.gob.es/eu/agua/temas/gestion-de-los-riesgos-de-inundacion/snczi.html)
- [Catálogo WMS Biodiversidad y Bosques — MITECO](https://www.miteco.gob.es/es/cartografia-y-sig/ide/directorio_datos_servicios/biodiversidad/wms_bdn.html)
- [Aviso legal del portal de datos abiertos MITECO](https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html)
- [FEGA](https://www.fega.gob.es/)
- [SIGPAC OGC API Features](https://sigpac-hubcloud.es/ogcapi)
- [Licencia CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es)
- [Aviso legal de datos Copernicus Sentinel](https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice)
- [Licencia de datos Sentinel — Plan Nacional de Teledetección](https://pnt.ign.es/licencia-de-datos)
- [Términos de Esri](https://www.esri.com/en-us/legal/terms/full-master-agreement)
- [Copyright y licencia de OpenStreetMap](https://www.openstreetmap.org/copyright)

## Incendios forestales y erosión — capas de visualización

| Fuente | Servicio / capa | Estado | Límites |
|---|---|---|---|
| MITECO / IEPNB | WMS `frec_incend_1996_2005` y `frec_incend_2006_2015` | GetCapabilities y GetMap PNG probados; añadidos al visor | Son frecuencias históricas por periodos cerrados, no un índice actual de peligro ni una predicción de incendio. |
| MITECO / INES | WMS `ErosionLaminarNiveles`, `ErosionEolica`, `ErosionPotencialNiveles`, `MovimientosMasa`, `carcavas` | GetCapabilities y GetMap PNG probados; añadidos al visor | Capas de visualización. No se declaran intersecciones parcelarias ni valores de riesgo hasta disponer de una consulta vectorial o raster procesable verificada. |

Fuentes oficiales: [Catálogo WMS Biodiversidad y Bosques del MITECO](https://www.miteco.gob.es/es/cartografia-y-sig/ide/directorio_datos_servicios/biodiversidad/wms_bdn.html).
