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
  const areaM2 = Number(turfArea(merged).toFixed(2));
  return {
    geometry: merged.geometry,
    areaM2,
    // T09: misma superficie, etiquetada para el contraste de superficies.
    superficie_geometrica_m2: areaM2,
    metodo_superficie: 'Área geodésica calculada (@turf/area, WGS84) sobre la unión geométrica de las parcelas del lote.',
    num_geometrias: features.length,
  };
}
