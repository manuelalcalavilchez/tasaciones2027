import { union as turfUnion } from '@turf/union';
import { area as turfArea } from '@turf/area';

export function mergePolygonGeometries(geometries) {
  const features = geometries.flatMap(geometry => {
    if (geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon') {
      return [{ type: 'Feature', properties: {}, geometry }];
    }
    return [];
  });
  if (!features.length) throw new Error('No hay geometrías poligonales válidas para formar el lote.');
  const merged = features.length === 1 ? features[0] : turfUnion({ type: 'FeatureCollection', features });
  if (!merged?.geometry) throw new Error('No se pudo unir la geometría de los elementos seleccionados.');
  return { geometry: merged.geometry, areaM2: Number(turfArea(merged).toFixed(2)) };
}
