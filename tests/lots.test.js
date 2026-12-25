import test from 'node:test';
import assert from 'node:assert/strict';
import { mergePolygonGeometries, selectSigpacLotRecintos } from '../lots.js';

const square = (x1, y1, x2, y2) => ({
  type: 'Polygon',
  coordinates: [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]],
});

test('lot geometry dissolves duplicate/overlapping parcels instead of double-counting area', () => {
  const parcel = square(0, 0, 1, 1);
  const single = mergePolygonGeometries([parcel]);
  const duplicate = mergePolygonGeometries([parcel, parcel]);
  assert.equal(duplicate.geometry.type, 'Polygon');
  assert.equal(duplicate.areaM2, single.areaM2);
});

test('lot geometry combines separated parcels as one MultiPolygon', () => {
  const merged = mergePolygonGeometries([square(0, 0, 1, 1), square(2, 0, 3, 1)]);
  assert.equal(merged.geometry.type, 'MultiPolygon');
  assert.equal(merged.geometry.coordinates.length, 2);
  assert.ok(merged.areaM2 > 0);
});

test('lot geometry calculates union area for intersecting parcels', () => {
  const one = mergePolygonGeometries([square(0, 0, 1, 1)]);
  const overlap = mergePolygonGeometries([square(0, 0, 1, 1), square(0.5, 0, 1.5, 1)]);
  assert.equal(overlap.geometry.type, 'Polygon');
  assert.ok(overlap.areaM2 > one.areaM2);
  assert.ok(overlap.areaM2 < one.areaM2 * 2);
});

test('lot geometry rejects empty or unsupported geometry sets', () => {
  assert.throws(() => mergePolygonGeometries([]), /No hay geometrías/);
  assert.throws(() => mergePolygonGeometries([{ type: 'Point', coordinates: [0, 0] }]), /No hay geometrías/);
});


test('SIGPAC lot excludes huge camino recintos touched only by a residual sliver', () => {
  const camino = {
    sigpacReference: '30/30/0/0/44/9011/1', uso_sigpac: 'CA',
    superficie_recinto_m2: 15345, solape_m2: 1.49, geometry: square(0, 0, 2, 0.01),
  };
  const genuineSmall = {
    sigpacReference: '30/30/0/0/44/47/3', uso_sigpac: 'CA',
    superficie_recinto_m2: 212, solape_m2: 211.37, geometry: square(0, 0, 0.01, 0.01),
  };
  const { selected, excluded } = selectSigpacLotRecintos([camino, genuineSmall]);
  assert.deepEqual(selected.map(item => item.sigpacReference), ['30/30/0/0/44/47/3']);
  assert.deepEqual(excluded.map(item => item.sigpacReference), ['30/30/0/0/44/9011/1']);
});

test('SIGPAC lot aggregates overlaps before excluding: recinto principal de otra parcela se conserva', () => {
  const recinto162 = {
    sigpacReference: '30/30/0/0/45/162/1', superficie_recinto_m2: 24503,
    solape_m2: 3.42, geometry: square(0, 0, 1, 1),
  };
  const recinto162Principal = { ...recinto162, solape_m2: 24495 };
  const { selected, excluded } = selectSigpacLotRecintos([recinto162, recinto162Principal]);
  assert.equal(selected.length, 1);
  assert.equal(excluded.length, 0);
  assert.equal(selected[0].solape_total_lote_m2, 24498.42);
});

test('six separated/adjacent cadastral parcels: union has no artificial corridors or extra area', () => {
  const parcels = [
    square(0, 0, 1, 1), square(1, 0, 2, 1), square(3, 0, 4, 1),
    square(0, 2, 1, 3), square(1, 2, 2, 3), square(4, 2, 5, 3),
  ];
  const singles = parcels.map(parcel => mergePolygonGeometries([parcel]).areaM2);
  const merged = mergePolygonGeometries(parcels);
  assert.equal(merged.geometry.type, 'MultiPolygon');
  assert.equal(merged.geometry.coordinates.length, 4);
  assert.ok(Math.abs(merged.areaM2 - singles.reduce((a, b) => a + b, 0)) < 0.01);
  for (const polygon of merged.geometry.coordinates) {
    for (const ring of polygon) assert.deepEqual(ring[0], ring.at(-1));
  }
});
