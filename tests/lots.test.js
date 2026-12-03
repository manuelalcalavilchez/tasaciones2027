import test from 'node:test';
import assert from 'node:assert/strict';
import { mergePolygonGeometries } from '../lots.js';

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
