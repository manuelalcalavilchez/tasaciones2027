// Sólo presentación. Los atributos y superficies oficiales permanecen intactos.
function parcelPlots(geometry, seen) {
  const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates]
    : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
  const result = [];
  for (const polygon of Array.isArray(polygons) ? polygons : []) {
    if (!Array.isArray(polygon) || !polygon.length) continue;
    const keys = [];
    for (const ring of polygon) {
      if (!Array.isArray(ring) || ring.length < 4 ||
          !ring.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])
            && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)) break;
      const [x,y] = ring[0];
      if (ring.at(-1)[0] !== x || ring.at(-1)[1] !== y) break;
      let twiceArea = 0;
      const points = [];
      for (let i=0; i<ring.length-1; i++) {
        const [a,b] = ring[i], [c,d] = ring[i+1];
        twiceArea += (a-x)*(d-y)-(b-y)*(c-x);
        points.push(a+','+b);
      }
      if (!twiceArea || new Set(points).size !== points.length) break;
      const start = points.reduce((best,p,i) => p < points[best] ? i : best, 0);
      const ordered = points.slice(start).concat(points.slice(0,start));
      if (twiceArea < 0) { ordered.reverse(); ordered.unshift(ordered.pop()); }
      keys.push(ordered.join(';'));
    }
    if (keys.length !== polygon.length) continue;
    const key = keys.sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({type:'Polygon', coordinates:polygon});
  }
  return result;
}
