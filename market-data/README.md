# Base de datos paralela de mercado agrario

Este módulo complementa el motor de valoración de `tasaciones2027`. No incorpora IA ni modifica por sí mismo el valor adoptado por una tasación.

## Separación obligatoria de evidencias

1. **Estadísticas oficiales**: valores agregados por año, territorio y agrupación de cultivo. Se almacenan en `market_price_statistics`.
2. **Anuncios**: precios solicitados por vendedores. Se almacenan en `market_listings` y nunca se etiquetan como precio de compraventa.
3. **Histórico de anuncios**: cada observación de precio/estado se guarda en `market_listing_snapshots`; no se sobrescriben los cambios históricos.
4. **Operaciones**: datos de compraventas con fuente y evidencia documental. Se almacenan por separado en `market_transactions`.
5. **Fuentes y permisos**: `market_sources` registra tipo de fuente, condiciones de acceso y si se permite almacenar sus datos.
6. **Importaciones**: `market_import_runs` registra el origen y el resultado de cada carga.

## Primera carga oficial preparada

Se ha preparado el conjunto `market-data/data/mapa-2024-statistics.json` a partir del Excel definitivo MAPA 2024: 965 registros normalizados, con precios provinciales disponibles y series autonómicas 2020–2024. El conversor `market-data/importers/mapa-xlsx-to-json.py` utiliza solo la biblioteca estándar de Python y no rellena celdas vacías. La fuente oficial permite reutilizar el contenido citando la fuente y la fecha de actualización.

## Fuentes iniciales registradas

- MAPA — Precios Medios Anuales de las Tierras de Uso Agrario. Base 2020; resultados definitivos de 2024 y provisionales de 2025 según publicación oficial. Agrupaciones de cultivo (AC) separadas y valores provinciales solo cuando son estadísticamente significativos.
- Junta de Andalucía — Encuesta anual de precios de la tierra. Valores medios provinciales en €/ha y de carácter orientativo.
- Registro manual documentado para evidencias que un usuario autorizado pueda incorporar.

Los valores estadísticos no se deben presentar como comparables individuales ni utilizar como si fueran precios exactos de una parcela concreta. Se debe conservar el año, base metodológica, geografía, categoría y fuente.

## Portales de anuncios

No se habilita extracción automática de ningún portal por defecto. Antes de importar anuncios de un portal se debe verificar y registrar autorización, licencia o condiciones que permitan la extracción y almacenamiento. No se guardan nombres, teléfonos, correos ni otros datos personales de vendedores. Se almacena únicamente la información inmobiliaria necesaria, la URL de origen y los metadatos de procedencia permitidos.

El precio de un anuncio es un **precio de oferta**, no un precio de cierre. No debe convertirse automáticamente en comparable verificado. La verificación de una operación requiere evidencia independiente.

## API

- `GET /api/market/sources`: fuentes activas.
- `GET /api/market/statistics`: estadísticas filtrables por año, provincia, agrupación y nivel territorial.
- `POST /api/market/statistics/import`: importación administrativa de hasta 5.000 filas normalizadas por lote.
- `GET /api/market/listings`: búsqueda de anuncios almacenados y autorizados.
- `POST /api/market/listings`: alta/actualización administrativa y captura de histórico.

Las escrituras requieren una sesión con rol administrador. La lectura está disponible en el piloto público. Las rutas no extraen información de terceros: reciben datos ya obtenidos mediante fuentes autorizadas o carga manual.

## Formato de importación estadística

Cada fila de `POST /api/market/statistics/import` contiene:

- `datasetYear`, `baseYear`
- `geographyLevel`: `national`, `autonomous_community` o `province`
- `regionCode`, `regionName`, `provinceCode`, `provinceName`
- `cropGroup`, `cropName`
- `priceEurHa`, `indexValue`, `variationPct`
- `metadata` opcional

Los campos que no existan en la publicación se dejan nulos. No se deducen ni se interpolan datos provinciales ausentes.

## Estado de carga de estadísticas oficiales

El conjunto definitivo MAPA 2024 se ha cargado en la base de datos `tasaciones2027` el 6 de diciembre de 2026: 965 registros (336 provinciales y 629 autonómicos). La carga queda registrada en `market_import_runs` y es idempotente por fuente, año, ámbito, territorio y agrupación. La pantalla consulta estos datos a través de la API de mercado; requiere desplegar la versión de API que incorpora esas rutas.

La publicación de la Junta de Andalucía de 2024 se ha incorporado con 45 valores de precio medio ponderado total (ocho provincias y Andalucía, 2020–2024), bajo el grupo técnico `TOTAL`. Estos agregados no son una muestra independiente: el informe indica que proceden de Catastro y que MAPA realiza el tratamiento y las agregaciones. Se mantienen separados de los grupos de cultivo y su media simple no se mezcla con la de dichos grupos. Fuente documental: `https://www.juntadeandalucia.es/sites/default/files/inline-files/2026/02/Precios%20Medios%20Anuales%20de%20las%20Tierras%20de%20Uso%20Agrario%20en%20Andaluc%C3%ADa.%20A%C3%B1o%202024.pdf`.

## Próximas fases

- Importar y verificar los cuadros oficiales MAPA 2020–2024 y la publicación provisional 2025.
- Completar la comparación de las series andaluzas por agrupación de cultivo con las categorías MAPA y documentar las ausencias provinciales sin interpolarlas.
- [x] Pantalla de mercado con filtros por año, provincia, agrupación y ámbito; desglose estadístico con procedencia y panel separado de anuncios.
- Implementar conectores solo para portales que autoricen expresamente el acceso y almacenamiento.
- Desarrollar selección de comparables por similitud geográfica y agronómica, sin mezclar precios de oferta y transacciones. La integración con el motor queda pendiente de definir una clasificación de evidencia que impida tratar anuncios como operaciones verificadas.
- Conectar comparables aceptados al motor de valoración con ajustes explícitos y trazables.
