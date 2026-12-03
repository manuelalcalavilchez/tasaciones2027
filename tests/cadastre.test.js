import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseReference, parseParcelGeometry, getPlanningSourceForProvince } from '../cadastre.js';

test('normalises supported cadastral reference lengths', () => {
  assert.equal(normaliseReference(' 2749704yj0624n '), '2749704YJ0624N');
  assert.equal(normaliseReference('2749704YJ0624N0001DI'), '2749704YJ0624N0001DI');
  assert.equal(normaliseReference('2749704YJ0624N0001'), '2749704YJ0624N0001');
});

test('rejects invalid cadastral references', () => {
  assert.throws(() => normaliseReference('12345'), { status: 422 });
  assert.throws(() => normaliseReference('ABCDEFGHIJKLMN'), { status: 422 });
});

test('parses INSPIRE WFS geographic axes into GeoJSON longitude/latitude', () => {
  const xml = `<?xml version="1.0"?><FeatureCollection xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:cp="http://inspire.ec.europa.eu/schemas/cp/4.0"><member><cp:CadastralParcel><cp:areaValue uom="m2">839</cp:areaValue><cp:beginLifespanVersion>2012-06-19T00:00:00</cp:beginLifespanVersion><cp:geometry><gml:MultiSurface srsName="http://www.opengis.net/def/crs/EPSG/0/4258"><gml:surfaceMember><gml:Surface><gml:patches><gml:PolygonPatch><gml:exterior><gml:LinearRing><gml:posList srsDimension="2">39.4 -0.6 39.4 -0.5 39.3 -0.5 39.4 -0.6</gml:posList></gml:LinearRing></gml:exterior></gml:PolygonPatch></gml:patches></gml:Surface></gml:surfaceMember></gml:MultiSurface></cp:geometry><cp:nationalCadastralReference>2749704YJ0624N</cp:nationalCadastralReference></cp:CadastralParcel></member></FeatureCollection>`;
  const result = parseParcelGeometry(xml);
  assert.equal(result.geometry.type, 'MultiPolygon');
  assert.equal(result.areaM2, 839);
  assert.deepEqual(result.geometry.coordinates[0][0][0], [-0.6, 39.4]);
  assert.deepEqual(result.bbox, [-0.6, 39.3, -0.5, 39.4]);
});


test('selects the regional planning WMS according to the cadastral province', () => {
  assert.match(getPlanningSourceForProvince('Valencia').service, /Planeamiento/);
  assert.match(getPlanningSourceForProvince('Alicante').name, /Valencià/);
  assert.match(getPlanningSourceForProvince('Castellón').name, /Valencià/);
  assert.match(getPlanningSourceForProvince('Murcia').name, /Murcia/);
  assert.match(getPlanningSourceForProvince('Almería').name, /Sistema de Información Urbana/);
});
