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
