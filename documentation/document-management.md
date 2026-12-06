# Centro documental ÔÇö Producto 2

## Alcance implementado

El ├írea privada de Informes re├║ne los documentos generados por los m├│dulos existentes:
- Dossier catastral y territorial (cadastral).
- Hoja de valoraci├│n econ├│mica (valuation).

La biblioteca permite consultar el historial, filtrar por tipo, buscar por referencia/municipio/archivo y descargar cada documento. El listado est├í limitado a los ├║ltimos 250 documentos.

## API

### GET /api/reports
Requiere sesi├│n. Devuelve los informes accesibles para el usuario autenticado. El rol administrador puede consultar todos; los dem├ís usuarios solo los documentos generados por su cuenta.

Campos: id, reportType, entityId, fileName, byteLength, generatedAt, referenceCatastral, parcelReference, municipality.

### GET /api/reports/:id/download
Requiere sesi├│n y comprueba que el documento pertenece al usuario o que el usuario es administrador. Regenera el PDF desde el an├ílisis catastral o la hoja econ├│mica original.

## Persistencia y trazabilidad

La tabla generated_reports registra identificador, tipo, entidad de origen, usuario, nombre, tama├▒o y fecha. Los bytes del PDF no se duplican en PostgreSQL: el documento se regenera con los datos persistidos del expediente. La tabla anterior cadastral_reports se conserva y sus registros hist├│ricos se muestran en la biblioteca sin duplicarlos.

La creaci├│n de la tabla es idempotente y se ejecuta mediante el mecanismo de migraci├│n ya existente, que carga schema.sql al iniciar la API. No requiere borrar ni recrear tablas o vol├║menes.

## Flujo de trabajo

1. El usuario crea un an├ílisis catastral y, cuando corresponda, ejecuta el an├ílisis territorial.
2. Desde el resultado genera el dossier PDF.
3. Para documentaci├│n econ├│mica, abre una hoja de valoraci├│n vinculada al an├ílisis y genera su PDF.
4. Ambos documentos quedan registrados en la biblioteca.
5. La biblioteca permite buscar y descargar los documentos registrados.

## Documentaci├│n de fuentes oficiales y anexos

El centro documental separa los originales emitidos por organismos p├║blicos de los extractos t├®cnicos derivados por la aplicaci├│n. La API ofrece `GET /api/source-documents/resources` para consultar los portales oficiales, `GET /api/source-documents` para listar los ficheros conservados y `GET /api/source-documents/:id/download` para descargar un archivo con control de propiedad.

Cuando un an├ílisis agrario dispone de recintos SIGPAC con geometr├¡a, se conserva un GeoJSON de los recintos intersectados y sus declaraciones asociadas. Se etiqueta como `derived_extract`, nunca como original oficial. El archivo se guarda inmutable con UUID, tama├▒o, campa├▒a/fecha disponible, URL de servicio y SHA-256. La misma huella no se duplica. La descarga devuelve `X-Content-SHA256` para verificar integridad.

SIGPAC distribuye principalmente conjuntos cartogr├íficos (por ejemplo SHP por provincia/municipio/campa├▒a), servicios geogr├íficos y visor. No se presupone que exista un PDF individual oficial por recinto. El centro enlaza a las descargas de la Junta de Andaluc├¡a, al visor FEGA y al cat├ílogo nacional. El extracto parcelario de la aplicaci├│n facilita trabajar con los elementos intersectados, pero no sustituye al conjunto original de la campa├▒a.

Catastro se enlaza a la Sede Electr├│nica y a su ayuda oficial para la consulta descriptiva y gr├ífica PDF. La consulta libre no es una certificaci├│n. Las certificaciones protegidas solo pueden obtenerse por el titular o por una persona/administraci├│n autorizada mediante los canales oficiales; no se automatizan ni eluden CAPTCHA o controles de acceso. Para MITECO e IGN/CNIG se muestran los cat├ílogos y servicios de datos espaciales disponibles; una capa WMS/SHP/GML no se presenta como informe PDF parcelario.

Los PDF de dossier y lote incluyen un anexo con los documentos conservados, sus hashes y enlaces oficiales. El volumen de API debe persistir en `/app/data/source-documents`; `SOURCE_DOCUMENTS_DIR` permite cambiar esa ruta. Si se pierde el volumen, los metadatos permanecer├ín en PostgreSQL, pero los archivos pueden quedar inaccesibles.

## L├¡mites conocidos

- La descarga del PDF generado regenera el documento desde el an├ílisis; no conserva una copia binaria exacta de cada versi├│n hist├│rica. Si cambian los datos de origen o el c├│digo de la plantilla, una descarga posterior puede diferir del PDF generado originalmente.
- Si el an├ílisis u hoja de origen deja de existir, el PDF ya no puede regenerarse.
- Los documentos siguen siendo informativos/de trabajo: no son certificaciones administrativas ni tasaciones homologadas.
- El cat├ílogo cubre dossiers catastrales y hojas de valoraci├│n. La asociaci├│n formal de documentos externos, anexos subidos por clientes, firmas, control de versiones inmutables y expedientes documentales con m├║ltiples parcelas quedan como siguientes iteraciones.


## Visor PNOA y conservación de originales SIGPAC FEGA

### Clasificación documental

El centro diferencia explícitamente:
- `official_original`: fichero binario conservado sin modificar y publicado por el organismo emisor. Se registra con procedencia, campaña/fecha, URL exacta de descarga y SHA-256.
- `derived_extract`: subconjunto GeoJSON generado por la aplicación a partir de consultas OGC API. No es el fichero original ni una certificación.

La interfaz determina la naturaleza y la acción de descarga a partir de `documentKind`, MIME y extensión. No etiqueta un GeoJSON derivado como original.

### Conservación del original SIGPAC FEGA

Desde cada extracto derivado se puede pulsar **Conservar original FEGA**. El backend:
1. Obtiene el código de municipio de los cinco primeros dígitos de la referencia catastral.
2. Consulta el catálogo ATOM oficial de FEGA y detecta la campaña de recintos publicada más reciente (o la campaña solicitada).
3. Localiza en la distribución oficial el paquete municipal GPKG ZIP, con SHP ZIP como alternativa.
4. Comprueba que el enlace pertenece al dominio oficial FEGA, que el nombre corresponde al municipio/campaña, que la respuesta es ZIP y que no supera 180 MB.
5. Conserva los bytes originales sin descomprimir ni transformar, calcula SHA-256 y registra URL de descarga, catálogo, campaña, fecha del conjunto, licencia y atribución.

La descarga se inicia expresamente por el usuario; no se descargan paquetes municipales automáticamente al ejecutar cada análisis. La deduplicación se realiza por análisis, fuente y hash. El endpoint requiere autenticación y propiedad del análisis. La ruta de almacenamiento admite extensiones documentales controladas y no permite traversal.

FEGA publica paquetes de recintos por municipio y campaña, no un PDF individual oficial por recinto. Por tanto, el original conservado es el conjunto municipal GPKG/SHP, mientras que el GeoJSON sigue siendo el extracto parcelario derivado. No se debe presentar uno como si fuera el otro.

### Visor cartográfico

La biblioteca de informes incluye un visor Leaflet:
- Ortofoto PNOA Máxima Actualidad del IGN como capa inicial (WMS `OI.OrthoimageCoverage`).
- Mapa base OpenStreetMap como alternativa.
- Geometrías GeoJSON cargadas desde el endpoint privado de descarga, que conserva autenticación y verificación SHA-256.
- Ajuste automático a la extensión del documento y ventanas emergentes con referencia SIGPAC, uso, superficie, pendiente y altitud cuando esos atributos existen.

La ortofoto PNOA es una capa de contexto visual. No sustituye a la geometría SIGPAC ni certifica límites parcelarios.

### Informes PDF y trazabilidad

Los anexos de dossier y tasación identifican por separado originales y extractos. Para cada documento incluyen nombre, naturaleza, tamaño, SHA-256, campaña/fecha, licencia/atribución cuando existen y un enlace directo al paquete FEGA original o al portal oficial correspondiente.

### Límites

- La importación automatizada se limita al paquete municipal de recintos SIGPAC FEGA disponible en el catálogo ATOM. Otras fuentes (Catastro, MITECO, IGN y otras capas) conservan sus enlaces oficiales; no se simula la descarga de un original que no se haya obtenido.
- Los paquetes municipales pueden ser grandes; el límite de conservación actual es 180 MB. Si se supera, se mantiene el enlace oficial y el extracto derivado sin etiquetar este último como original.
- El PDF se regenera desde el análisis; no conserva una copia binaria exacta de cada versión histórica. Si cambian datos o plantilla, una descarga posterior puede diferir del documento previo.

El frontend ya empaqueta Leaflet en `frontend/assets/vendor/leaflet`; no se requiere dependencia externa adicional. El backend utiliza el volumen persistente ya documentado. No se añaden migraciones destructivas ni se recrean tablas o volúmenes.

### Recuperacion y persistencia de extractos

El servicio API de EasyPanel monta el volumen persistente `source-documents` en `/app/data/source-documents`. Al abrir la biblioteca, si falta un GeoJSON derivado, se reconstruye desde la geometria y los atributos ya guardados en el analisis PostgreSQL, se vuelve a calcular SHA-256 y se actualizan los metadatos del mismo registro. La naturaleza sigue siendo `derived_extract`. Un original oficial nunca se regenera ni se sustituye por datos derivados: si no existe el binario original, se informa de que no esta disponible.
