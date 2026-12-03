# Algoritmos y reglas

## Implementados en la primera integración

- Normalización de referencias catastrales de 14, 18 y 20 caracteres.
- Consulta `Consulta_DNPRC` y normalización de bienes, construcciones y subparcelas.
- Lectura de geometría INSPIRE WFS `GetParcel` y conversión a GeoJSON EPSG:4326. Para respuestas geográficas EPSG:4258/4326 se respeta el orden de ejes devuelto por el WFS; para UTM se aplica transformación CRS.
- Cálculo de extensión geográfica (bbox) a partir de la geometría.
- Reproyección EPSG:4326 → EPSG:3857 para encuadrar ortofotografía PNOA.
- Generación de dossier PDF con tablas, mapa y procedencia.

## Pendientes

- Validación topológica avanzada (anillos, huecos, autointersecciones y multipolígonos).
- Métricas derivadas de geometría con precisión y unidades documentadas.
- Pendiente, orientación, altimetría y análisis de accesibilidad.
- Algoritmos de comparación, rentas, coste, ajustes y conciliación.

Cada algoritmo futuro debe incluir fórmula, unidades, CRS, parámetros, versión, casos de prueba, límites de aplicación y referencias.
