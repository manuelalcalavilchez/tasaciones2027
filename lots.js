import { union as turfUnion } from '@turf/union';
import { area as turfArea } from '@turf/area';

// Un recinto SIGPAC enorme (p. ej. un camino 901x) puede tocar una parcela
// por una astilla de 1-2 m². Incluir su geometría completa en el lote crea
// brazos de kilómetros y falsea superficie y silueta. Se agregan primero los
// solapes del mismo recinto con todas las parcelas del lote y solo se excluye
// el contacto residual: <100 m² y <1 % de la superficie del recinto. Un
// recinto pequeño realmente dentro de la parcela se conserva porque su
// solape es una fracción alta de su propia superficie.
export function selectSigpacLotRecintos(recintos = []) {
  const byReference = new Map();
  for (const item of recintos) {
    if (!item?.geometry) continue;
    const key = item.sigpacReference || String(item.id || JSON.stringify(item.geometry));
    const solape = Number(item.solape_m2 ?? item.overlapM2 ?? item.overlapAreaM2 ?? 0) || 0;
    const superficie = Number(item.superficie_recinto_m2 ?? item.superficie_recinto_oficial_m2 ?? item.surfaceM2 ?? item.areaM2 ?? 0) || null;
    const existing = byReference.get(key);
    if (!existing) {
      byReference.set(key, { ...item, _solapeTotalM2: solape, _superficieRecintoM2: superficie });
    } else {
      existing._solapeTotalM2 += solape;
      if (!existing.uso_sigpac && (item.uso_sigpac || item.useCode)) existing.uso_sigpac = item.uso_sigpac || item.useCode;
      if (superficie != null) existing._superficieRecintoM2 = Math.max(existing._superficieRecintoM2 || 0, superficie);
      if (solape > Number(existing.solape_m2 || 0)) {
        const total = existing._solapeTotalM2;
        const sup = existing._superficieRecintoM2;
        Object.assign(existing, item, { _solapeTotalM2: total, _superficieRecintoM2: sup });
      }
    }
  }
  const selected = [];
  const excluded = [];
  for (const item of byReference.values()) {
    let superficie = item._superficieRecintoM2;
    if (!superficie) {
      try { superficie = Number(turfArea({ type: 'Feature', properties: {}, geometry: item.geometry }).toFixed(2)); } catch { superficie = null; }
    }
    const solapeTotal = Number(item._solapeTotalM2.toFixed(2));
    const residual = superficie > 0 && solapeTotal < 100 && solapeTotal / superficie < 0.01;
    const clean = { ...item, solape_total_lote_m2: solapeTotal };
    delete clean._solapeTotalM2;
    delete clean._superficieRecintoM2;
    if (residual) {
      excluded.push({
        sigpacReference: item.sigpacReference || item.id || null,
        uso_sigpac: item.uso_sigpac || item.useCode || null,
        solape_total_lote_m2: solapeTotal,
        superficie_recinto_m2: superficie,
        motivo: 'Contacto residual con las parcelas del lote (<100 m² y <1 % del recinto); se excluye su geometría completa para no crear corredores artificiales.',
      });
    } else {
      selected.push(clean);
    }
  }
  return { selected, excluded };
}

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
