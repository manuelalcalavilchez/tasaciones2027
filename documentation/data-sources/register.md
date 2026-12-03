# Registro de fuentes de datos

Cada ejecución registra proveedor, servicio, URL, fecha de consulta, cobertura, formato y limitaciones. Los datos no disponibles se muestran como tales; no se sustituyen por valores inferidos.

| Fuente | Servicio / uso | Estado en la primera integración | Límites |
|---|---|---|---|
| Dirección General del Catastro | `COVCCallejero.svc/json/Consulta_DNPRC` | Integrado | Datos catastrales no protegidos; no incluye titularidad ni valor |
| Dirección General del Catastro | INSPIRE WFS `GetParcel` | Integrado | Geometría y superficie según la respuesta disponible |
| IGN / CNIG | PNOA Máxima Actualidad WMS (`OI.OrthoimageCoverage`) | Integrado en PDF | La imagen puede no estar disponible en una consulta concreta; fecha de ortofoto según servicio |
| Orquestador catastral Geotasalia | XML INSPIRE, KML, planos, PNOA, altimetría, pendientes, urbanismo y Red Natura 2000 | Inventariado en auditoría; pendiente de integración modular | Verificar cobertura, CRS, fecha, fuente y licencia de cada capa |
| Geovisores Geotasalia | Capas catastrales y territoriales | Inventariados; pendiente de selección | No se asume que todas las capas sean adecuadas para cada informe |
| Consultor Catastro / usos | Clasificación y datos territoriales | Inventariado; pendiente de integración | Verificar procedencia y actualización de las bases de datos |
| CAD Geotasalia / CADCraft | Edición y revisión geométrica | Inventariado; integración futura | Se utilizará solo donde aporte una operación CAD necesaria |
| BentoPDF | Utilidades de manipulación PDF | Inventariado; no es el motor de informes | El informe propio se genera con PDFKit; BentoPDF puede servir para operaciones posteriores |

## Servicios oficiales integrados

- Catastro: `https://ovc.catastro.meh.es/OVCServWeb/OVCWcfCallejero/COVCCallejero.svc/json/Consulta_DNPRC`
- Cartografía INSPIRE: `https://ovc.catastro.meh.es/INSPIRE/wfsCP.aspx`
- PNOA WMS: `https://www.ign.es/wms-inspire/pnoa-ma`

La consulta `Consulta_DNPRC` acepta referencias de 14, 18 o 20 posiciones; una referencia de 14 posiciones puede devolver todos los inmuebles asociados a la finca. Los servicios libres de Catastro excluyen titularidad y valor. Los documentos oficiales y sus versiones deben revisarse antes de ampliar el uso de cada servicio.

## Documentación de referencia

- Catastro, [servicios web libres de la Sede Electrónica](https://www.catastro.hacienda.gob.es/ws/Webservices_Libres.pdf), versión 2.62: consulta por referencia, campos devueltos y limitaciones de datos no protegidos.
- Catastro, [ayuda de servicios web](https://www.catastro.hacienda.gob.es/ayuda/servicios_web.htm): documentación de servicios libres e INSPIRE.
- IGN / PNOA, [visualizadores y servicios web](https://pnoa.ign.es/pnoa-imagen/visualizadores-y-servicios-web): servicios de ortofotografía actual e histórica.


## Cartografía contextual validada en diciembre de 2026

| Fuente | Servicio / capa | Cobertura y uso |
|---|---|---|
| IGN/CNIG | PNOA Máxima Actualidad WMS `OI.OrthoimageCoverage` | Ortofotografía actual y base del dossier |
| IGN/CNIG | PNOA histórico WMS `PNOA2004`–`PNOA2024`, SIGPAC y vuelos históricos | Comparación temporal desde el visor |
| IGN | Mapa raster WMS `mtn_rasterizado` | Base cartográfica |
| Dirección General del Catastro | WMS `Catastro` | Cartografía parcelaria superpuesta |
| Sistema de Información Urbana | WMS `OGC_Clases_Suelo` | Contexto de clasificación del suelo nacional |
| Institut Cartogràfic Valencià | WMS `Planeamiento.Clasificacion`, `Planeamiento.Zonificacion` | Provincias de Alicante, Castellón y Valencia |
| IDERM / Región de Murcia | WMS `clases_plu_ze_37mun`, `plu_ze_37_mun_uso_suelo` | Contexto regional de Murcia |

Los servicios de Red Natura, montes y vías pecuarias anotados en el inventario histórico no se han activado: durante la comprobación actual no devolvieron un documento XML WMS válido. Se mantienen pendientes de verificación, no como fuentes operativas.

## Relieve y espacios protegidos (segunda integración)

| Fuente | Servicio / capa | Estado | Límites |
|---|---|---|---|
| IGN / CNIG / IDEE | WCS 2.0.1 `Elevacion4258_5`, `Elevacion4258_25`, `Elevacion4258_200` | Descarga real probada; cálculo de elevación, pendiente y orientación integrado bajo demanda | MDT05 de paso de malla 5 m; las resoluciones 25/200 m se seleccionan para parcelas extensas. La ficha de producto identifica alturas ortométricas y licencia CC BY 4.0. La descripción `DescribeCoverage` del WCS presenta una unidad de rango genérica no coherente con el MDT; se conserva una advertencia explícita en el expediente y PDF. La estadística es sensible a resolución, número de celdas y geometría. |
| MITECO / IEPNB | WFS 2.0.0 `RN2000:rn2000_2024` | GetFeature GeoJSON probado; intersección exacta local con la parcela | Capa de referencia 2024. Un resultado sin intersección solo se informa si la respuesta fue completa y válida. |
| MITECO / IEPNB | WFS 2.0.0 `ENP:enp_2024` | GetFeature GeoJSON probado; intersección exacta local con la parcela | Capa de referencia 2024. No sustituye informe sectorial o certificación administrativa. |
| MITECO / IEPNB | WMS `RN2000:rn2000_2024` y `ENP:enp_2024` | GetMap PNG probado; añadido como overlay del visor | Visualización orientativa, no certifica afección ni ausencia de ella. |
| REDIAM / Junta de Andalucía | WMS/WFS Red Natura 2000 y RENPA | Catálogo oficial identificado; endpoint WMS ensayado devolvió HTML de error MapServer | No se usa en los cálculos mientras no responda correctamente. Se conserva MITECO/IEPNB como fuente interoperable consultada. |

### Reglas del análisis territorial

- El relieve se descarga como ASCII Grid a partir del WCS y se recorta estadísticamente por los centros de celda que caen dentro de la geometría parcelaria. La pendiente se estima mediante diferencias finitas de vecindad 3×3; la orientación se expresa en grados y rumbo cardinal.
- Para evitar solicitudes excesivas, la resolución se selecciona según el tamaño de la parcela y se limita el número de celdas procesadas. Las parcelas con pocas celdas se marcan con muestra reducida.
- Las capas protegidas se consultan mediante BBOX como filtro inicial; después se calcula la intersección geométrica entre polígonos, incluidos huecos interiores. Los resultados truncados o fuentes no disponibles se marcan como parciales y nunca como “sin afecciones”.
- Fuentes oficiales: [WCS MDT en IDEE](https://servicios.idee.es/wcs-inspire/mdt?service=WCS&version=2.0.1&request=GetCapabilities), [ficha del MDT05](https://datos.gob.es/es/catalogo/e00125901-spaignmdt05), [producto MDT del IGN](https://pnoa.ign.es/pnoa-lidar/modelo-digital-del-terreno), [servicios WMS/WFS REDIAM](https://www.juntadeandalucia.es/medioambiente/portal/acceso-rediam/geoportal/servicios-ogc), [Red Natura 2000 Andalucía](https://www.juntadeandalucia.es/medioambiente/portal/landing-page-servicio-ogc/-/asset_publisher/1qlWV3LW9vV6/content/rediam-wms-wfs-red-natura-2000-lic-zec-y-zepa-en-andalucia/20151) y [catálogo WMS Biodiversidad y Bosques MITECO](https://www.miteco.gob.es/es/cartografia-y-sig/ide/directorio_datos_servicios/biodiversidad/wms_bdn.html).

## Afecciones hidráulicas y vías pecuarias (tercera integración)

| Fuente | Servicio / capa | Estado | Límites |
|---|---|---|---|
| MITECO / IEPNB | WFS 2.0.0 `vias_pecuarias:rgvp_2024` | GeoJSON real probado; geometrías lineales intersectadas con la parcela | Red General de Vías Pecuarias 2024, actualización indicada 31/12/2024. El trazado y su estado legal dependen de la información comunicada y armonizada por las comunidades autónomas. |
| MITECO / SNCZI | WFS `agua:DPH_Deslindado` y `agua:DPH_Estimado` | Capabilities y consultas WFS probadas | Se distinguen deslinde y cartografía estimada; no se equiparan sus efectos jurídicos. |
| MITECO / SNCZI | WFS `agua:ZI_Laminas_ZFP` | Capabilities y consultas WFS probadas | Zona de flujo preferente. La ausencia de intersección no sustituye informe del organismo de cuenca. |
| MITECO / SNCZI | WFS `agua:Zi_laminas_q10`, `agua:Zi_laminas_q50`, `agua:Zi_laminas_q100`, `agua:Zi_laminas_q500` | Consultas WFS GeoJSON probadas; cálculo de intersección integrado | Escenarios por periodo de retorno de 10, 50, 100 y 500 años. Se conservan como categorías distintas, no como una probabilidad individual de parcela. |
| MITECO / SNCZI | WMS `agua:DPH_Deslindado`, `agua:DPH_Estimado`, `agua:ZI_Laminas_ZFP`, `agua:Zi_laminas_q10/q50/q100/q500` | GetMap PNG probado; capas incorporadas al visor | Cartografía de apoyo. La información WMS del MITECO es orientativa y no vinculante. |
| MITECO / IEPNB | WMS `vias_pecuarias:rgvp_2024` | GetMap PNG probado; overlay incorporado al visor | Visualización nacional de vías clasificadas. |

### Reglas para afecciones hidráulicas y pecuarias

- Las vías pecuarias se consultan como líneas; se comprueba si el trazado cruza, toca o discurre dentro de la geometría parcelaria.
- DPH, zona de flujo preferente y zonas inundables se consultan por BBOX y se filtran mediante intersección geométrica local. Se admiten polígonos y líneas.
- Cada periodo de retorno se conserva separado. No se convierte una zona inundable en un porcentaje de riesgo anual ni en una conclusión jurídica automática.
- Cada servicio tiene límite de resultados y tiempo. Si la respuesta se trunca, supera el tamaño permitido o falla, se marca parcial/no disponible y no se concluye ausencia de afección.
- Fuentes oficiales: [SNCZI — MITECO](https://www.miteco.gob.es/eu/agua/temas/gestion-de-los-riesgos-de-inundacion/snczi.html), [catálogo WMS Agua](https://www.miteco.gob.es/es/cartografia-y-sig/ide/directorio_datos_servicios/agua/wms-inspire-agua.html), [Red General de Vías Pecuarias](https://www.miteco.gob.es/es/cartografia-y-sig/ide/descargas/biodiversidad/vias_pecuarias.html), [WMS Biodiversidad y Bosques](https://www.miteco.gob.es/es/cartografia-y-sig/ide/directorio_datos_servicios/biodiversidad/wms_bdn.html) y [condiciones de los WMS del MITECO](https://www.miteco.gob.es/es/cartografia-y-sig/ide/directorio_datos_servicios/caracteristicas_wms.html).


## Incendios forestales y erosión — capas de visualización

| Fuente | Servicio / capa | Estado | Límites |
|---|---|---|---|
| MITECO / IEPNB | WMS `frec_incend_1996_2005` y `frec_incend_2006_2015` | GetCapabilities y GetMap PNG probados; añadidos al visor | Son frecuencias históricas por periodos cerrados, no un índice actual de peligro ni una predicción de incendio. |
| MITECO / INES | WMS `ErosionLaminarNiveles`, `ErosionEolica`, `ErosionPotencialNiveles`, `MovimientosMasa`, `carcavas` | GetCapabilities y GetMap PNG probados; añadidos al visor | Capas de visualización. No se declaran intersecciones parcelarias ni valores de riesgo hasta disponer de una consulta vectorial o raster procesable verificada. |

Fuentes oficiales: [Catálogo WMS Biodiversidad y Bosques del MITECO](https://www.miteco.gob.es/es/cartografia-y-sig/ide/directorio_datos_servicios/biodiversidad/wms_bdn.html).
