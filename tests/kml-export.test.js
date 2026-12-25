import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { XMLParser } from 'fast-xml-parser';
import turfArea from '@turf/area';

const builderSource = await readFile(new URL('../frontend/assets/js/kml-export.js', import.meta.url), 'utf8');
const context = { console };
vm.runInNewContext(builderSource, context);
const kmlBuilder = context.TasacionesKml;
const cadastreScript = await readFile(new URL('../frontend/assets/js/cadastre.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../frontend/app/analisis-catastral.html', import.meta.url), 'utf8');

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', parseTagValue: false, trimValues: true });
const asList = (value) => value == null ? [] : Array.isArray(value) ? value : [value];

// Rectángulo sintético junto a Murcia con el área oficial indicada. La
// geometría INSPIRE real llega como MultiPolygon de un solo polígono.
function parcelGeometry(lon, lat, areaM2, widthM = 120) {
  const heightM = areaM2 / widthM;
  const dLon = widthM / (111320 * Math.cos(lat * Math.PI / 180));
  const dLat = heightM / 110540;
  return {
    type: 'MultiPolygon',
    coordinates: [[[
      [lon, lat], [lon + dLon, lat], [lon + dLon, lat + dLat], [lon, lat + dLat], [lon, lat],
    ]]],
  };
}

const sixMembers = [
  ['30030A044000470000WD', 17713, -0.8700, 37.8693],
  ['30030A044000480000WX', 9470, -0.8686, 37.8696],
  ['30030A044000660000WG', 10914, -0.8669, 37.8692],
  ['30030A045000070000WY', 102237, -0.8738, 37.8700],
  ['30030A045000080000WG', 6720, -0.8718, 37.8705],
  ['30030A045001620000WZ', 24519, -0.8748, 37.8712],
].map(([referenceCatastral, areaM2, lon, lat]) => ({
  referenceCatastral,
  parcelReference: referenceCatastral.slice(0, 14),
  areaM2,
  geometry: parcelGeometry(lon, lat, areaM2),
}));

function parsePlacemarks(kml) {
  const parsed = parser.parse(kml);
  assert.equal(parsed.kml['@_xmlns'], 'http://www.opengis.net/kml/2.2');
  const documentNode = parsed.kml.Document;
  const folder = documentNode.Folder;
  return { parsed, documentNode, folder, placemarks: asList(folder.Placemark) };
}

function placemarkRing(placemark) {
  const coordinates = placemark.Polygon.outerBoundaryIs.LinearRing.coordinates;
  return String(coordinates).trim().split(/\s+/).map((triple) => triple.split(',').map(Number));
}

test('KML de lote Murcia: seis Placemark INSPIRE cerrados en rojo, sin unión ni caminos SIGPAC', () => {
  const kml = kmlBuilder.buildLotKml({ lotName: 'Lote Murcia seis parcelas', members: sixMembers, lotType: 'lote_sigpac' });
  const { documentNode, folder, placemarks } = parsePlacemarks(kml);

  assert.equal(placemarks.length, 6);
  assert.match(folder.name, /Parcelas catastrales INSPIRE \(6\)/);
  assert.equal(documentNode.Style['@_id'], 'parcela-catastral-roja');
  assert.equal(documentNode.Style.LineStyle.color, 'ff2626dc');
  assert.equal(documentNode.Style.PolyStyle.color, '142626dc');
  assert.doesNotMatch(kml, /9011|9012|9014|9017/);

  let totalArea = 0;
  placemarks.forEach((placemark, index) => {
    const member = sixMembers[index];
    assert.equal(placemark.name, member.referenceCatastral);
    assert.equal(placemark.styleUrl, '#parcela-catastral-roja');
    assert.match(placemark.description, /Catastro INSPIRE WFS GetParcel/);
    assert.ok(placemark.Polygon, 'cada parcela simple se exporta como Polygon, no MultiGeometry fusionado');
    assert.equal(placemark.MultiGeometry, undefined);

    const ring = placemarkRing(placemark);
    assert.ok(ring.length >= 5);
    assert.deepEqual(ring[0], ring.at(-1), 'anillo cerrado primer=último punto');
    for (const [lon, lat, alt] of ring) {
      assert.ok(lon > -1 && lon < -0.8, `lon Murcia, no invertida: ${lon}`);
      assert.ok(lat > 37.8 && lat < 37.95, `lat Murcia, no invertida: ${lat}`);
      assert.equal(alt, 0);
    }
    const area = turfArea({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring.map(([lon, lat]) => [lon, lat])] } });
    assert.ok(Math.abs(area - member.areaM2) / member.areaM2 < 0.02, `${member.referenceCatastral}: ${area} vs ${member.areaM2}`);
    totalArea += area;
  });
  assert.ok(Math.abs(totalArea - 171573) / 171573 < 0.02, `total ${totalArea} vs suma oficial 171573, sin superficie extra de caminos`);
});

test('KML de parcela individual: cierra el anillo aunque la entrada venga abierta', () => {
  const geometry = {
    type: 'Polygon',
    coordinates: [[[-0.87, 37.87], [-0.869, 37.87], [-0.869, 37.871], [-0.87, 37.871]]],
  };
  const kml = kmlBuilder.buildParcelKml({
    reference: '30030A044000470000WD', parcelReference: '30030A04400047', areaM2: 17713, geometry, place: 'Murcia',
  });
  const { placemarks } = parsePlacemarks(kml);
  assert.equal(placemarks.length, 1);
  const ring = placemarkRing(placemarks[0]);
  assert.deepEqual(ring[0], ring.at(-1));
  assert.match(placemarks[0].description, /Superficie oficial Catastro INSPIRE: 17\.713 m²/);
});

test('KML conserva MultiPolygon real y huecos sin concatenar anillos de parcelas distintas', () => {
  const geometry = {
    type: 'MultiPolygon',
    coordinates: [
      [
        [[-0.87, 37.87], [-0.868, 37.87], [-0.868, 37.872], [-0.87, 37.872], [-0.87, 37.87]],
        [[-0.8695, 37.8705], [-0.8685, 37.8705], [-0.8685, 37.8715], [-0.8695, 37.8715], [-0.8695, 37.8705]],
      ],
      [
        [[-0.866, 37.87], [-0.865, 37.87], [-0.865, 37.871], [-0.866, 37.871], [-0.866, 37.87]],
      ],
    ],
  };
  const kml = kmlBuilder.buildParcelKml({ reference: 'A&B <prueba>', areaM2: null, geometry });
  assert.match(kml, /A&amp;B &lt;prueba&gt;/);
  const { placemarks } = parsePlacemarks(kml);
  assert.equal(placemarks.length, 1);
  const polygons = asList(placemarks[0].MultiGeometry.Polygon);
  assert.equal(polygons.length, 2);
  assert.ok(polygons[0].innerBoundaryIs.LinearRing.coordinates);
  assert.equal(polygons[1].innerBoundaryIs, undefined);
});

test('la descarga de lote usa memberGeometries individuales y nunca currentGeometry (unión)', () => {
  assert.match(cadastreScript, /currentMemberGeometries = memberGeometries/);
  assert.match(cadastreScript, /buildLotKml\(\{ lotName: currentReference, members: currentMemberGeometries/);
  assert.match(cadastreScript, /features: currentMemberGeometries\.map/);
  assert.doesNotMatch(cadastreScript, /geometryToKml\(currentGeometry/);
  assert.doesNotMatch(cadastreScript, /function geometryToKml/);
  assert.match(html, /kml-export\.js\?v=kml-parcelas-v1[\s\S]*cadastre\.js\?v=mapa-rojo-lote-kml-3d-v3/);
  assert.match(html, /una parcela catastral INSPIRE cerrada por Placemark/);
});
