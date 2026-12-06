# Centro documental y visor SIGPAC

## Clasificación documental

El centro diferencia explícitamente:
- `official_original`: fichero binario conservado sin modificar y publicado por el organismo emisor. Se registra con procedencia, campaña/fecha, URL exacta de descarga y SHA-256.
- `derived_extract`: subconjunto GeoJSON generado por la aplicación a partir de consultas OGC API. No es el fichero original ni una certificación.

La interfaz determina la naturaleza y la acción de descarga a partir de `documentKind`, MIME y extensión. No etiqueta un GeoJSON derivado como original.

## Conservación del original SIGPAC FEGA

Desde cada extracto derivado se puede pulsar **Conservar original FEGA**. El backend:
1. Obtiene el código de municipio de los cinco primeros dígitos de la referencia catastral.
2. Consulta el catálogo ATOM oficial de FEGA y detecta la campaña de recintos publicada más reciente (o la campaña solicitada).
3. Localiza en la distribución oficial el paquete municipal GPKG ZIP, con SHP ZIP como alternativa.
4. Comprueba que el enlace pertenece al dominio oficial FEGA, que el nombre corresponde al municipio/campaña, que la respuesta es ZIP y que no supera 180 MB.
5. Conserva los bytes originales sin descomprimir ni transformar, calcula SHA-256 y registra URL de descarga, catálogo, campaña, fecha del conjunto, licencia y atribución.

La descarga se inicia expresamente por el usuario; no se descargan paquetes municipales automáticamente al ejecutar cada análisis. La deduplicación se realiza por análisis, fuente y hash. El endpoint requiere autenticación y propiedad del análisis. La ruta de almacenamiento admite extensiones documentales controladas y no permite traversal.

FEGA publica paquetes de recintos por municipio y campaña, no un PDF individual oficial por recinto. Por tanto, el original conservado es el conjunto municipal GPKG/SHP, mientras que el GeoJSON sigue siendo el extracto parcelario derivado. No se debe presentar uno como si fuera el otro.

## Visor cartográfico

La biblioteca de informes incluye un visor Leaflet:
- Ortofoto PNOA Máxima Actualidad del IGN como capa inicial (WMS `OI.OrthoimageCoverage`).
- Mapa base OpenStreetMap como alternativa.
- Geometrías GeoJSON cargadas desde el endpoint privado de descarga, que conserva autenticación y verificación SHA-256.
- Ajuste automático a la extensión del documento y ventanas emergentes con referencia SIGPAC, uso, superficie, pendiente y altitud cuando esos atributos existen.

La ortofoto PNOA es una capa de contexto visual. No sustituye a la geometría SIGPAC ni certifica límites parcelarios.

## Informes PDF y trazabilidad

Los anexos de dossier y tasación identifican por separado originales y extractos. Para cada documento incluyen nombre, naturaleza, tamaño, SHA-256, campaña/fecha, licencia/atribución cuando existen y un enlace directo al paquete FEGA original o al portal oficial correspondiente.

## Persistencia y seguridad

Los documentos se sirven desde `GET /api/source-documents/:id/download`, con control de propiedad, lectura desde el volumen persistente, verificación de tamaño y SHA-256, y cabeceras de integridad. El mapa utiliza este mismo endpoint; no publica rutas físicas ni URLs de almacenamiento.

El almacenamiento debe permanecer en el volumen persistente `/app/data/source-documents`. No se deben eliminar documentos históricos al actualizar el código.

## Límites

- La importación automatizada se limita al paquete municipal de recintos SIGPAC FEGA disponible en el catálogo ATOM. Otras fuentes (Catastro, MITECO, IGN y otras capas) conservan sus enlaces oficiales; no se simula la descarga de un original que no se haya obtenido.
- Los paquetes municipales pueden ser grandes; el límite de conservación actual es 180 MB. Si se supera, se mantiene el enlace oficial y el extracto derivado sin etiquetar este último como original.
- El PDF se regenera desde el análisis; no conserva una copia binaria exacta de cada versión histórica. Si cambian datos o plantilla, una descarga posterior puede diferir del documento previo.
- Los documentos siguen siendo informativos/de trabajo: no son certificaciones administrativas ni tasaciones homologadas.

## Despliegue

El frontend ya empaqueta Leaflet en `frontend/assets/vendor/leaflet`; no se requiere dependencia externa adicional. El backend utiliza el volumen persistente ya documentado. No se añaden migraciones destructivas ni se recrean tablas o volúmenes.
