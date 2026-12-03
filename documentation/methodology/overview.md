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

WFS de IEPNB/MITECO: Red Natura 2000, ENP, vías pecuarias, DPH deslindado/estimado, zona de flujo preferente y escenarios q10/q50/q100/q500. La BBOX reduce candidatos; la intersección local determina los cruces. Se respetan límites de respuesta. Una capa parcial o no disponible nunca se presenta como «sin afección».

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
