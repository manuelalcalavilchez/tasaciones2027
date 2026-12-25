import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import {
  CESIUM_ALLOWED_URL,
  CESIUM_ASSETS,
  cesiumConfigStatus,
  decryptCesiumToken,
  mergePublicConfig,
  sanitizePublicConfig,
  storedCesiumConfig,
  validateCesiumToken,
  withCesiumToken,
  withoutCesiumToken,
} from '../map-config.js';

const require = createRequire(import.meta.url);
require('../frontend/assets/js/relieve3d.js');
const relieve = globalThis.TasacionesRelieve3D;
const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const server = await read('../server.js');
const analisis = await read('../frontend/app/analisis-catastral.html');
const dashboard = await read('../frontend/app/dashboard.html');
const appJs = await read('../frontend/assets/js/app.js');
const relieveJs = await read('../frontend/assets/js/relieve3d.js');
const cadastreJs = await read('../frontend/assets/js/cadastre.js');
const nginx = await read('../infrastructure/nginx.conf');
const dockerApi = await read('../Dockerfile.api');

const SECRET = 'secreto-de-servidor-solo-para-tests-0123456789';
const FAKE_TOKEN = 'token-falso-de-prueba-sin-valor-real-0123456789';

test('token Cesium se guarda cifrado AES-256-GCM y se descifra solo con el secreto del servidor', () => {
  const data = withCesiumToken({ appName: 'Análisis territorial' }, FAKE_TOKEN, SECRET, new Date('2026-12-25T12:00:00Z'));
  const stored = storedCesiumConfig(data);
  assert.equal(stored.algorithm, 'aes-256-gcm');
  assert.equal(stored.updatedAt, '2026-12-25T12:00:00.000Z');
  assert.ok(!JSON.stringify(data).includes(FAKE_TOKEN), 'el JSON guardado no contiene el token en claro');
  assert.equal(decryptCesiumToken(stored, SECRET), FAKE_TOKEN);
  assert.throws(() => decryptCesiumToken(stored, 'otro-secreto-de-servidor-distinto-0123456789'));
  const status = cesiumConfigStatus(data);
  assert.equal(status.configured, true);
  assert.equal(status.masked, '••••••••');
  assert.ok(!JSON.stringify(status).includes(FAKE_TOKEN));
  assert.equal(status.allowedUrl, CESIUM_ALLOWED_URL);
  assert.deepEqual(status.assets, { ...CESIUM_ASSETS });
  assert.equal(cesiumConfigStatus(withoutCesiumToken(data)).configured, false);
});

test('validación de token rechaza vacío, corto y con espacios', () => {
  for (const bad of ['', 'corto', 'token con espacios de prueba 0123456789', null]) {
    assert.throws(() => validateCesiumToken(bad), (error) => error.status === 422);
  }
  assert.equal(validateCesiumToken('  ' + FAKE_TOKEN + '  '), FAKE_TOKEN);
});

test('/api/config genérico no filtra la clave privada ni permite sobrescribirla', () => {
  const data = withCesiumToken({ appName: 'X', contactPhone: '600000000' }, FAKE_TOKEN, SECRET);
  const publicConfig = sanitizePublicConfig(data);
  assert.deepEqual(publicConfig, { appName: 'X', contactPhone: '600000000' });
  assert.ok(!JSON.stringify(publicConfig).includes('ciphertext'));
  const merged = mergePublicConfig(data, {
    appName: 'Y',
    __privateMapConfig: { cesiumIon: { ciphertext: 'inyectado' } },
    cesiumToken: FAKE_TOKEN,
    apiKey: 'no-debe-entrar',
  });
  assert.equal(merged.appName, 'Y');
  assert.equal(decryptCesiumToken(storedCesiumConfig(merged), SECRET), FAKE_TOKEN);
  assert.ok(!('cesiumToken' in merged));
  assert.ok(!('apiKey' in merged));
  assert.match(server, /app\.get\('\/api\/config', requireAuth/);
  assert.match(server, /res\.json\(sanitizePublicConfig\(await readAppConfig\(\)\)\)/);
  assert.match(server, /mergePublicConfig\(await readAppConfig\(\), req\.body/);
});

test('endpoints map-config: lectura con sesión, administración solo admin y sin devolver el valor', () => {
  assert.match(server, /app\.get\('\/api\/map-config', requireAuth/);
  assert.match(server, /app\.get\('\/api\/admin\/map-config', requireAuth, requireAdmin/);
  assert.match(server, /app\.put\('\/api\/admin\/map-config', requireAuth, requireAdmin/);
  assert.match(server, /app\.delete\('\/api\/admin\/map-config', requireAuth, requireAdmin/);
  assert.match(server, /Cache-Control', 'private, no-store/);
  assert.match(server, /cesiumConfigStatus\(saved\)/);
  assert.ok(!/console\.log\([^)]*token/i.test(server), 'sin token en logs');
  assert.match(dockerApi, /map-config\.js/);
});

test('UI: botón Relieve 3D, fallback MDT/LiDAR, carga perezosa CDN oficial fijada y campo admin write-only', () => {
  assert.match(analisis, /id="show-relief-3d"[^>]*>Relieve 3D</);
  assert.match(analisis, /id="show-map-2d"[^>]*>Mapa 2D</);
  assert.match(analisis, /id="cesium-container"/);
  assert.match(analisis, /relieve3d\.js/);
  assert.ok(!analisis.includes('cesium.com/downloads'), 'CesiumJS no se carga en el HTML inicial');
  assert.match(relieveJs, /fetch\('\/api\/map-config'/);
  assert.match(relieveJs, /createGooglePhotorealistic3DTileset/);
  assert.match(relieveJs, /Terrain\.fromWorldTerrain\(\)/);
  assert.match(relieveJs, /relieve MDT\/LiDAR en 2D/);
  assert.match(relieveJs, /sha384-/);
  assert.ok(!relieveJs.includes(FAKE_TOKEN));
  assert.match(dashboard, /data-admin-map-config/);
  assert.match(dashboard, /id="cesium-ion-token"[^>]*type="password"/);
  assert.match(dashboard, /https:\/\/tasaciones\.tecnologiaalcala\.com/);
  assert.match(dashboard, /assets:read/);
  assert.match(dashboard, /2275207/);
  assert.match(appJs, /\/api\/admin\/map-config/);
  assert.match(appJs, /tokenInput\.value = ''/);
  assert.match(nginx, /Referrer-Policy "strict-origin-when-cross-origin"/);
});

test('geometría de parcela: bounds lon/lat correctos en Polygon y MultiPolygon, inválida sin bounds', () => {
  const polygon = { type: 'Polygon', coordinates: [[[-4.8, 37.2], [-4.79, 37.2], [-4.79, 37.21], [-4.8, 37.2]]] };
  const bounds = relieve.geometryBounds(polygon);
  assert.equal(bounds.west, -4.8);
  assert.equal(bounds.east, -4.79);
  assert.equal(bounds.south, 37.2);
  assert.equal(bounds.north, 37.21);
  assert.ok(Math.abs(bounds.centerLon - -4.795) < 1e-9);
  const multi = { type: 'MultiPolygon', coordinates: [polygon.coordinates, [[[-4.7, 37.3], [-4.69, 37.3], [-4.7, 37.31], [-4.7, 37.3]]]] };
  assert.equal(relieve.geometryBounds(multi).east, -4.69);
  assert.equal(relieve.geometryBounds(null), null);
  assert.equal(relieve.geometryBounds({ type: 'Polygon', coordinates: [[[999, 999]]] }), null);
});

test('gate dossier-only sigue presente junto al visor 3D', () => {
  assert.match(server, /const DOSSIER_ONLY =/);
  assert.match(server, /app\.post\('\/api\/valuations', requireAuth, dossierOnlyBlock/);
  assert.ok(!analisis.includes('informe_valoracion'));
});


test('Relieve 3D de lote usa las seis parcelas INSPIRE del KML, no la unión SIGPAC', () => {
  const refs = [
    ['30030A044000470000WD', 17713], ['30030A044000480000WX', 9470],
    ['30030A044000660000WG', 10914], ['30030A045000070000WY', 102237],
    ['30030A045000080000WG', 6720], ['30030A045001620000WZ', 24519],
  ];
  const memberGeometries = refs.map(([referenceCatastral, areaM2], i) => ({
    referenceCatastral,
    parcelReference: referenceCatastral.slice(0, 14),
    areaM2,
    geometry: {
      type: 'MultiPolygon',
      coordinates: [[[[-0.87 + i * 0.002, 37.87], [-0.869 + i * 0.002, 37.87],
        [-0.869 + i * 0.002, 37.871], [-0.87 + i * 0.002, 37.871]]]],
    },
  }));
  // Unión deliberadamente distinta y mucho mayor: no debe aparecer en 3D.
  const union = { type: 'Polygon', coordinates: [[[-1, 37], [-0.8, 37], [-0.8, 38], [-1, 37]]] };
  const collection = relieve.normalizeParcelFeatures({
    geometry: union, reference: 'Lote Murcia', memberGeometries,
  });
  assert.equal(collection.type, 'FeatureCollection');
  assert.equal(collection.features.length, 6);
  assert.deepEqual(
    collection.features.map((f) => f.properties.referenceCatastral),
    refs.map(([ref]) => ref),
  );
  assert.deepEqual(collection.features.map((f) => f.properties.areaM2), refs.map(([, area]) => area));
  assert.ok(collection.features.every((f) => f.geometry.type === 'MultiPolygon'));
  const rings = relieve.parcelRings(collection);
  assert.equal(rings.length, 6, 'un contorno exterior cerrado por parcela');
  assert.ok(rings.every((ring) => !ring.hole));
  assert.ok(rings.every((ring) => JSON.stringify(ring.coordinates[0]) === JSON.stringify(ring.coordinates.at(-1))));
  assert.deepEqual(rings.map((ring) => ring.reference), refs.map(([ref]) => ref));
  assert.equal(relieve.PARCEL_STYLE.stroke, '#dc2626');
  assert.equal(relieve.PARCEL_STYLE.clampToGround, true);
  assert.equal(relieve.PARCEL_STYLE.classification, 'BOTH');
  assert.ok(relieve.PARCEL_STYLE.outlineWidth >= 4);
  const bounds = relieve.featureCollectionBounds(collection);
  assert.equal(bounds.west, -0.87);
  assert.ok(bounds.east < -0.85, 'encuadre de las parcelas, no de la unión');
});

test('Relieve 3D parcela individual y huecos: fallback compatible y contorno por anillo', () => {
  const single = relieve.normalizeParcelFeatures({
    geometry: { type: 'Polygon', coordinates: [[[-0.87, 37.87], [-0.869, 37.87], [-0.869, 37.871], [-0.87, 37.871]]] },
    reference: '30030A044000470000WD', areaM2: 17713,
  });
  assert.equal(single.features.length, 1);
  assert.equal(single.features[0].properties.label, '47');
  assert.equal(relieve.parcelRings(single).length, 1);

  const withHole = relieve.normalizeParcelFeatures({ parcelFeatures: [{
    type: 'Feature',
    properties: { referenceCatastral: '30030A044000470000WD', areaM2: 17713 },
    geometry: { type: 'Polygon', coordinates: [
      [[-0.87, 37.87], [-0.868, 37.87], [-0.868, 37.872], [-0.87, 37.872], [-0.87, 37.87]],
      [[-0.8695, 37.8705], [-0.8685, 37.8705], [-0.8685, 37.8715], [-0.8695, 37.8715]],
    ] },
  }] });
  const rings = relieve.parcelRings(withHole);
  assert.equal(rings.length, 2);
  assert.deepEqual(rings.map((ring) => ring.hole), [false, true]);
  assert.ok(rings.every((ring) => JSON.stringify(ring.coordinates[0]) === JSON.stringify(ring.coordinates.at(-1))));
});

test('contrato 2D→3D y dibujo Cesium: memberGeometries, polilíneas ground rojas BOTH, sin teal', () => {
  assert.match(cadastreJs, /dispatchEvent\(new CustomEvent\('tasaciones:geometry', \{[\s\S]*memberGeometries,[\s\S]*parcelFeatures,/);
  assert.match(relieveJs, /currentParcelCollection = normalizeParcelFeatures\(event\.detail/);
  assert.match(relieveJs, /GeoJsonDataSource\.load\(collection, \{[\s\S]*clampToGround: true/);
  assert.match(relieveJs, /entity\.polygon\.classificationType = classification/);
  assert.match(relieveJs, /parcelRings\(collection\)\.forEach/);
  assert.match(relieveJs, /polyline: polyline/);
  assert.match(relieveJs, /clampToGround: true,\s*zIndex: 10/);
  assert.match(relieveJs, /ClassificationType\.BOTH/);
  assert.match(relieveJs, /#dc2626/);
  assert.doesNotMatch(relieveJs, /#0f766e|#14b8a6/);
  assert.match(analisis, /cadastre\.js\?v=mapa-rojo-lote-kml-3d-v3/);
  assert.match(analisis, /relieve3d\.js\?v=parcelas-rojas-3d-v3/);
  assert.match(relieveJs, /fullscreenchange[\s\S]*viewer\.resize\(\)/);
});
