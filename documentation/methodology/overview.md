# Metodología de análisis — versión desplegada

La explicación pública completa se mantiene en `frontend/pages/metodologia.html`; este documento recoge el flujo técnico implementado.

## 1. Identificación catastral

1. Normalizar referencia (mayúsculas, sin espacios ni guiones).
2. Aceptar longitudes 14, 18 o 20 y caracteres alfanuméricos.
3. Consultar Catastro `Consulta_DNPRC` para datos no protegidos.
4. Consultar Catastro INSPIRE WFS `GetParcel` con la referencia de parcela de 14 caracteres.
5. Interpretar la geometría y normalizarla a GeoJSON EPSG:4326.

## 2. Contexto territorial

- Leaflet representa cartografía base y overlays WMS.
- BBOX se utiliza como filtro inicial para solicitudes espaciales.
- Las capas WFS devuelven entidades vectoriales y se cruzan localmente con la parcela.
- WMS se utiliza para visualización; no se atribuye intersección exacta a una imagen WMS.

## 3. Relieve

- WCS 2.0.1 del IGN/IDEE, coberturas de 5, 25 o 200 m.
- Selección de resolución en función de extensión y límite de celdas.
- Lectura ASCII Grid y selección de centros de celda dentro de la geometría.
- Estadísticas de elevación; pendiente por diferencias finitas 3×3 y orientación en grados/rumbo.
- Se informa resolución y número de celdas; se conservan advertencias de metadatos.

## 4. Afecciones

WFS de IEPNB/MITECO: Red Natura 2000, ENP, vías pecuarias, DPH deslindado/estimado, zona de flujo preferente y escenarios q10/q50/q100/q500. La BBOX reduce candidatos y las geometrías devueltas se recortan a esa BBOX antes de la intersección local exacta; el recorte conserva la geometría dentro de la parcela y evita procesar partes multiparte ajenas. Se respetan límites de respuesta (8 MiB general; 16 MiB para q500 por sus entidades extensas). Una capa parcial o no disponible nunca se presenta como «sin afección».

## 5. SIGPAC

Se consultan las colecciones OGC API Features `recintos` y `cultivo_declarado`. Los recintos se intersectan con la parcela y las declaraciones se asocian mediante la clave SIGPAC compuesta. Paginación y tamaño limitados; se informa estado parcial cuando procede.

## 6. Valoración económica

Los métodos se calculan sobre datos introducidos por el usuario:

- Comparación: media simple de los precios unitarios ajustados de comparables marcados como verificados.
- Capitalización: renta anual / tasa de capitalización expresada como fracción.
- Coste: (reposición + mejoras) × (1 − depreciación).

No se importan automáticamente comparables ni precios. El valor adoptado es manual y requiere justificación.

## 7. Principios de transparencia

Cada servicio debe identificar proveedor, nombre del servicio, URL, fecha de acceso y estado cuando estén disponibles. La fecha de acceso no implica actualización del dataset. Se diferencian fuente original, transformación del software, resultado calculado e interpretación profesional. Los valores ausentes no se inventan.


### Fase F — contexto de incendios y erosión

Se incorporan al visor las capas WMS de frecuencia histórica de incendios (1996–2005 y 2006–2015) y las capas INES de erosión laminar, eólica, potencial, movimientos en masa y cárcavas. Se mantienen como visualización contextual; no se generan alertas actuales ni se declaran intersecciones o niveles de riesgo parcelario sin una fuente de consulta y un método de cálculo verificables.

## 8. Lotes catastrales y lotes SIGPAC

La aplicación permite crear dos clases de unidad conjunta a partir de análisis guardados:

- **Lote catastral:** agrupa las geometrías de varias parcelas catastrales seleccionadas.
- **Lote SIGPAC:** reúne los recintos SIGPAC recuperados para las parcelas seleccionadas. Si un análisis antiguo no conserva geometrías SIGPAC, se vuelve a consultar FEGA antes de construir el lote.

Las geometrías Polygon y MultiPolygon se combinan mediante una operación geométrica de unión (dissolve). El resultado puede ser un Polygon o un MultiPolygon cuando los elementos están separados. La superficie del lote se calcula sobre la geometría unificada, por lo que las zonas solapadas no se cuentan dos veces. Es una superficie geométrica calculada sobre las coordenadas GeoJSON; se conserva separada de las superficies descriptivas oficiales de Catastro y de las superficies oficiales publicadas por SIGPAC.

Los análisis originales no se sustituyen ni se borran. El lote guarda los identificadores y referencias de los análisis que lo componen, así como la geometría conjunta. El análisis territorial del lote utiliza esa geometría completa como una sola unidad espacial. Los recintos SIGPAC se deduplican por su clave SIGPAC compuesta antes de unirlos.

## 9. Repeticiones e histórico

Una consulta repetida de la misma referencia constituye una nueva ejecución y genera un identificador y una fecha propios. El procesamiento por lotes conserva también las referencias repetidas introducidas en el mismo envío; no las descarta como duplicados. En el historial, las ejecuciones de la misma parcela se agrupan consecutivamente, con las repeticiones debajo de su primera entrada, para facilitar su comparación temporal.
