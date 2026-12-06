# Centro documental — Producto 2

## Alcance implementado

El área privada de Informes reúne los documentos generados por los módulos existentes:
- Dossier catastral y territorial (cadastral).
- Hoja de valoración económica (valuation).

La biblioteca permite consultar el historial, filtrar por tipo, buscar por referencia/municipio/archivo y descargar cada documento. El listado está limitado a los últimos 250 documentos.

## API

### GET /api/reports
Requiere sesión. Devuelve los informes accesibles para el usuario autenticado. El rol administrador puede consultar todos; los demás usuarios solo los documentos generados por su cuenta.

Campos: id, reportType, entityId, fileName, byteLength, generatedAt, referenceCatastral, parcelReference, municipality.

### GET /api/reports/:id/download
Requiere sesión y comprueba que el documento pertenece al usuario o que el usuario es administrador. Regenera el PDF desde el análisis catastral o la hoja económica original.

## Persistencia y trazabilidad

La tabla generated_reports registra identificador, tipo, entidad de origen, usuario, nombre, tamaño y fecha. Los bytes del PDF no se duplican en PostgreSQL: el documento se regenera con los datos persistidos del expediente. La tabla anterior cadastral_reports se conserva y sus registros históricos se muestran en la biblioteca sin duplicarlos.

La creación de la tabla es idempotente y se ejecuta mediante el mecanismo de migración ya existente, que carga schema.sql al iniciar la API. No requiere borrar ni recrear tablas o volúmenes.

## Flujo de trabajo

1. El usuario crea un análisis catastral y, cuando corresponda, ejecuta el análisis territorial.
2. Desde el resultado genera el dossier PDF.
3. Para documentación económica, abre una hoja de valoración vinculada al análisis y genera su PDF.
4. Ambos documentos quedan registrados en la biblioteca.
5. La biblioteca permite buscar y descargar los documentos registrados.

## Documentación de fuentes oficiales y anexos

El centro documental separa los originales emitidos por organismos públicos de los extractos técnicos derivados por la aplicación. La API ofrece `GET /api/source-documents/resources` para consultar los portales oficiales, `GET /api/source-documents` para listar los ficheros conservados y `GET /api/source-documents/:id/download` para descargar un archivo con control de propiedad.

Cuando un análisis agrario dispone de recintos SIGPAC con geometría, se conserva un GeoJSON de los recintos intersectados y sus declaraciones asociadas. Se etiqueta como `derived_extract`, nunca como original oficial. El archivo se guarda inmutable con UUID, tamaño, campaña/fecha disponible, URL de servicio y SHA-256. La misma huella no se duplica. La descarga devuelve `X-Content-SHA256` para verificar integridad.

SIGPAC distribuye principalmente conjuntos cartográficos (por ejemplo SHP por provincia/municipio/campaña), servicios geográficos y visor. No se presupone que exista un PDF individual oficial por recinto. El centro enlaza a las descargas de la Junta de Andalucía, al visor FEGA y al catálogo nacional. El extracto parcelario de la aplicación facilita trabajar con los elementos intersectados, pero no sustituye al conjunto original de la campaña.

Catastro se enlaza a la Sede Electrónica y a su ayuda oficial para la consulta descriptiva y gráfica PDF. La consulta libre no es una certificación. Las certificaciones protegidas solo pueden obtenerse por el titular o por una persona/administración autorizada mediante los canales oficiales; no se automatizan ni eluden CAPTCHA o controles de acceso. Para MITECO e IGN/CNIG se muestran los catálogos y servicios de datos espaciales disponibles; una capa WMS/SHP/GML no se presenta como informe PDF parcelario.

Los PDF de dossier y lote incluyen un anexo con los documentos conservados, sus hashes y enlaces oficiales. El volumen de API debe persistir en `/app/data/source-documents`; `SOURCE_DOCUMENTS_DIR` permite cambiar esa ruta. Si se pierde el volumen, los metadatos permanecerán en PostgreSQL, pero los archivos pueden quedar inaccesibles.

## Límites conocidos

- La descarga del PDF generado regenera el documento desde el análisis; no conserva una copia binaria exacta de cada versión histórica. Si cambian los datos de origen o el código de la plantilla, una descarga posterior puede diferir del PDF generado originalmente.
- Si el análisis u hoja de origen deja de existir, el PDF ya no puede regenerarse.
- Los documentos siguen siendo informativos/de trabajo: no son certificaciones administrativas ni tasaciones homologadas.
- El catálogo cubre dossiers catastrales y hojas de valoración. La asociación formal de documentos externos, anexos subidos por clientes, firmas, control de versiones inmutables y expedientes documentales con múltiples parcelas quedan como siguientes iteraciones.
