# SIGPAC / FEGA: campañas, unidades y trazabilidad

## Campañas y distribución

El módulo consulta el catálogo Atom oficial de FEGA y selecciona el año más reciente por conjunto de datos, no la última entrada del XML. La campaña de recintos y la campaña de declaraciones pueden ser distintas. A 6 de diciembre de 2026, el catálogo devuelve recintos 2026 y cultivo declarado 2025. Los metadatos de campaña se cachean durante seis horas para evitar repetir las descargas del catálogo en análisis por lotes.

La campaña del catálogo se informa como referencia de cada conjunto. Cuando el servicio omite el año individual de los recintos, se conserva vacío y se indica una sola vez. Si el catálogo está disponible, esta limitación es informativa. Los fallos de geometría, cobertura o atributos se evalúan por separado. El campo `exp_ano` se interpreta exclusivamente en las declaraciones de cultivo.

La fuente se identifica como Fondo Español de Garantía Agraria (FEGA), licencia CC BY 4.0. Los informes deben mantener la atribución: «Fondo Español de Garantía Agraria (FEGA) — autor y propietario de la información».

## Unidades

Para los atributos OGC API / GeoPackage verificados, DN_SURFACE y PARC_SUPCULT se expresan en m². La conversión a hectáreas es m² / 10.000 y a áreas m² / 100. No se multiplica PARC_SUPCULT por 100 para generar m².

La documentación MVT describe PARC_SUPCULT en áreas. No se deben mezclar valores de MVT con OGC API / GeoPackage sin aplicar la conversión correspondiente al origen. El módulo SIGPAC de este proyecto consume la colección OGC API; la salida FEGA y el GeoPackage municipal sirven para contraste documental.

## Cruce espacial

Los recintos se unen a declaraciones por su clave SIGPAC completa (provincia, municipio, agregado, zona, polígono, parcela y recinto). Los contactos geométricos menores de 100 m² se guardan como coincidencias marginales y no se contabilizan como recintos principales. El umbral es una regla técnica de control de falsos positivos, no una tolerancia oficial del FEGA.

Las intersecciones cuya superficie no pueda medirse y los recintos sin geometría se conservan en colecciones de revisión. Las declaraciones que intersectan la finca pero no coinciden con la clave de un recinto principal quedan sin asignar. Si existen estas incidencias, SIGPAC se marca como parcial; no se ocultan ni se suman al resultado principal.

## Verificación

Las pruebas unitarias cubren unidades, selección de campañas, caché del catálogo, uniones por clave, intersecciones marginales, falta de geometría y ausencia de cobertura. Los GeoPackage municipales de Jaén y Murcia y sus PDF gráficos se contrastan en el laboratorio independiente `lab-documentacion-agraria`.


## Capa MVT y zonas urbanas

La consulta OGC API se complementa con la capa MVT de recintos a zoom 15 para recuperar códigos de uso y atributos territoriales. Se consulta un anillo de tiles alrededor de la geometría y se cachea cada tile durante 24 horas; el catálogo FEGA se cachea seis horas. Los atributos MVT se unen a los recintos OGC por la clave SIGPAC completa.

Los recintos con uso ZU (zona urbana) se conservan en una colección separada y se excluyen del cómputo agrario. Si la capa MVT no permite verificar el uso, el recinto se señala como no clasificado y la respuesta queda en estado parcial. No se convierte una zona urbana en una finca agraria por el mero hecho de que su geometría interseque la parcela catastral.


## Declaraciones de cultivo y contactos marginales

Las declaraciones de cultivo se asignan a un recinto principal solo cuando coincide la clave SIGPAC completa. Las declaraciones de otra clave que intersectan la finca se contrastan con su geometría: contactos de área cero y solapes inferiores a 100 m² se guardan aparte como boundary_contact o marginal_overlap; solo una intersección de al menos 100 m² se considera un mismatch significativo. La superficie PARC_SUPCULT sigue siendo la superficie declarada completa del cultivo y nunca se suma como si fuese el área de intersección con la parcela catastral.
