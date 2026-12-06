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

## Límites conocidos

- La descarga regenera el documento; no conserva una copia binaria exacta de cada versión histórica. Si cambian los datos de origen o el código de la plantilla, una descarga posterior puede diferir del PDF generado originalmente.
- Si el análisis u hoja de origen deja de existir, el PDF ya no puede regenerarse.
- Los documentos siguen siendo informativos/de trabajo: no son certificaciones administrativas ni tasaciones homologadas.
- El catálogo cubre dossiers catastrales y hojas de valoración. La asociación formal de documentos externos, anexos subidos por clientes, firmas, control de versiones inmutables y expedientes documentales con múltiples parcelas quedan como siguientes iteraciones.
