import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSigpacFeatures, normalizeSigpacFeatures } from '../sigpac.js';
import {
  relacionGeometrica, distanciaMinimaM, longitudDentroParcelaM,
  buildAfeccionCapa, resumenAfecciones, AFECCIONES_NO_COMPROBADAS, GLOSARIO_AFECCIONES,
  contrasteSuperficies, analyzeTerrainGrid,
} from '../territorial.js';
import { obtenerMapaParcela, construirPeticionWmsPnoa, limpiarCacheMapaParcela } from '../mapa-parcela.js';
import { superficieGeometricaInspire, contrasteSuperficiesParcela } from '../cadastre.js';
import { mergePolygonGeometries } from '../lots.js';

// Parcela de control sintética junto a Valladolid: ~83 × 111 m.
const LON = -4.73, LAT = 41.65, W = 0.001, H = 0.001;
const square = (x, y, w = W, h = H) => ({ type: 'Polygon', coordinates: [[[LON + x, LAT + y], [LON + x + w, LAT + y], [LON + x + w, LAT + y + h], [LON + x, LAT + y + h], [LON + x, LAT + y]]] });
const parcela = square(0, 0);
const recintoFeature = (parcelaSigpac, recinto, geometry, extra = {}) => ({
  type: 'Feature', id: `${parcelaSigpac}/${recinto}`,
  properties: { provincia: 47, municipio: 173, agregado: 0, zona: 0, poligono: 19, parcela: parcelaSigpac, recinto, ...extra },
  geometry,
});

// ---------- T05 SIGPAC ----------
test('T05 contención: recinto 561/1 principal con solape ~100 % y vecino de borde tocante, no intersectado', () => {
  const principal = recintoFeature(561, 1, square(-0.0002, -0.0002, 0.0014, 0.0014), { superficie: 15000, uso_sigpac: 'TA' });
  const vecinoBorde = recintoFeature(563, 1, square(W, 0), { superficie: 9000, uso_sigpac: 'TA' });
  const vecinoBbox = recintoFeature(557, 1, square(0.002, 0.002), { superficie: 9000, uso_sigpac: 'TA' });
  const r = analyzeSigpacFeatures([vecinoBbox, vecinoBorde, principal], [], parcela);
  assert.equal(r.recintos.length, 1);
  assert.equal(r.recinto_principal.sigpacReference, '47/173/0/0/19/561/1');
  assert.ok(Math.abs(r.recinto_principal.solape_pct - 100) < 0.5);
  assert.equal(r.recintos[0].es_principal, true);
  assert.equal(r.tocantes.length, 1);
  assert.equal(r.tocantes[0].sigpacReference, '47/173/0/0/19/563/1');
  assert.equal(r.tocantes[0].solape_m2, 0);
  assert.equal(r.descartados.length, 1);
  assert.match(r.descartados[0].detalle_tecnico, /candidato descartado: solape 0/i);
  assert.ok(r.descartados[0].distancia_min_m > 50);
  assert.equal(r.descartados[0].uso_sigpac, undefined, 'el uso del vecino no se presenta');
  assert.ok(Math.abs(r.cobertura.cobertura_pct - 100) < 0.5);
  assert.ok(r.cobertura.superficie_no_cubierta_m2 < 5);
});

test('T05 solape parcial, varios recintos ordenados por solape y cobertura/no cubierta', () => {
  const a = recintoFeature(561, 1, square(0, 0, 0.0006, H), { superficie: 6000, uso_sigpac: 'TA' });
  const b = recintoFeature(561, 2, square(0.0007, 0, 0.0003, H), { superficie: 3000, uso_sigpac: 'FY' });
  const r = analyzeSigpacFeatures([b, a], [], parcela);
  assert.deepEqual(r.recintos.map(x => x.recintoCode), [1, 2]);
  assert.ok(Math.abs(r.recintos[0].solape_pct - 60) < 1);
  assert.ok(Math.abs(r.recintos[1].solape_pct - 30) < 1);
  assert.ok(Math.abs(r.cobertura.cobertura_pct - 90) < 1);
  assert.ok(Math.abs(r.cobertura.superficie_no_cubierta_m2 - r.superficie_parcela_geometrica_m2 * 0.1) < 30);
  // Compatibilidad: normalize devuelve solo intersectados ordenados.
  assert.equal(normalizeSigpacFeatures([b, a], [], parcela).length, 2);
});

test('T05 residual ≤1 m² no es intersectado sustancial y suma de solapes > área avisa sin normalizar', () => {
  const residual = recintoFeature(562, 1, square(W - 5e-8, 0, 0.001, H), { superficie: 9000, uso_sigpac: 'TA' });
  const r1 = analyzeSigpacFeatures([residual], [], parcela);
  assert.equal(r1.recintos.length, 0);
  assert.equal(r1.residuales.length, 1);
  assert.ok(r1.residuales[0].solape_m2 <= 1);
  assert.equal(r1.recinto_principal.es_residual_tolerancia, true);
  assert.match(r1.avisos.join(' '), /residual por tolerancia/);

  const completo1 = recintoFeature(561, 1, parcela, { superficie: 9000, uso_sigpac: 'TA' });
  const completo2 = recintoFeature(561, 2, parcela, { superficie: 9000, uso_sigpac: 'TA' });
  const r2 = analyzeSigpacFeatures([completo1, completo2], [], parcela);
  assert.equal(r2.cobertura.suma_supera_area_parcela, true);
  assert.ok(r2.cobertura.cobertura_pct > 150);
  assert.equal(r2.cobertura.superficie_no_cubierta_m2, null);
  assert.match(r2.avisos.join(' '), /supera la superficie geométrica/);
});

test('T05 multipolígono y hueco: recinto en el hueco no intersecta; cubrir una parte da ~50 %', () => {
  const conHueco = { type: 'Polygon', coordinates: [
    square(0, 0).coordinates[0],
    square(0.0003, 0.0003, 0.0004, 0.0004).coordinates[0],
  ] };
  const enHueco = recintoFeature(558, 1, square(0.0004, 0.0004, 0.0002, 0.0002), { superficie: 1000, uso_sigpac: 'TA' });
  const r = analyzeSigpacFeatures([enHueco], [], conHueco);
  assert.equal(r.recintos.length, 0);
  assert.equal(r.candidatos[0].solape_m2, 0);

  const multi = { type: 'MultiPolygon', coordinates: [square(0, 0).coordinates, square(0.002, 0).coordinates] };
  const unaParte = recintoFeature(561, 1, square(0, 0), { superficie: 9000, uso_sigpac: 'TA' });
  const r2 = analyzeSigpacFeatures([unaParte], [], multi);
  assert.ok(Math.abs(r2.recintos[0].solape_pct - 50) < 1);
});

// ---------- T06 atributos SIGPAC ----------
test('T06 uso SIGPAC y cultivo declarado separados, campaña exacta y fecha de consulta', () => {
  const recinto = recintoFeature(561, 1, square(0, 0), { superficie: 9200, uso_sigpac: 'FY', pendiente_media: 12, altitud: 700 });
  const cultivo = { type: 'Feature', properties: { provincia: 47, municipio: 173, agregado: 0, zona: 0, poligono: 19, parcela: 561, recinto: 1, parc_producto: 'OL', parc_supcult: 90, exp_ano: 2025 }, geometry: square(0, 0) };
  const r = analyzeSigpacFeatures([recinto], [cultivo], parcela, { fechaConsulta: '2026-12-25T00:00:00.000Z' });
  const item = r.recintos[0];
  assert.equal(item.uso_sigpac, 'FY');
  assert.equal(item.cultivo_declarado, 'OL');
  assert.equal(item.campana, null);
  assert.deepEqual(item.campanas_declaradas, ['2025']);
  assert.equal(item.campana_etiqueta, 'campaña no identificada por el servicio');
  assert.equal(item.fecha_consulta, '2026-12-25T00:00:00.000Z');
  assert.equal(item.superficie_recinto_fuente, 'atributo oficial SIGPAC');
  assert.equal(item.estado_atributos, 'parcial');
  // Pendiente/altitud sin unidad confirmada: parcial + detalle técnico, no afirmadas.
  assert.equal(item.pendiente_unidad, null);
  assert.equal(item.pendiente_estado, 'parcial');
  assert.match(item.pendiente_detalle_tecnico, /unidad no confirmada/);
  assert.equal(item.altitud_m, null);
  assert.match(item.altitud_detalle_tecnico, /unidad no confirmada/);
});

test('T06 SIGPAC sin atributos: parcial por atributo, superficie calculada etiquetada, campaña no identificada', () => {
  const recinto = recintoFeature(561, 1, square(0, 0, 0.0005, H), {});
  const r = analyzeSigpacFeatures([recinto], [], parcela);
  const item = r.recintos[0];
  assert.equal(item.uso_sigpac, null);
  assert.equal(item.cultivo_declarado, null, 'no se rellena el cultivo con el uso ni al revés');
  assert.equal(item.superficie_recinto_fuente, 'calculada desde geometría SIGPAC');
  assert.ok(item.superficie_recinto_m2 > 4000);
  assert.equal(item.campana, null);
  assert.equal(item.campana_etiqueta, 'campaña no identificada por el servicio');
  assert.equal(item.estado_atributos, 'parcial');
  assert.equal(item.atributos_estado.uso_sigpac, 'no_disponible');
  assert.equal(item.atributos_estado.campana, 'no_disponible');
  assert.equal(item.pendiente_estado, 'no_disponible');
  assert.equal(r.estado, 'parcial');
});

test('T06 pendiente con unidad confirmada por el servicio se afirma con su unidad', () => {
  const recinto = recintoFeature(561, 1, square(0, 0), { superficie: 9200, uso_sigpac: 'TA', pendiente_media: 3.5, pendiente_unidad: '%', altitud: 701, altitud_unidad: 'm' });
  const cultivo = { type: 'Feature', properties: { provincia: 47, municipio: 173, agregado: 0, zona: 0, poligono: 19, parcela: 561, recinto: 1, parc_producto: 'TA', exp_ano: 2026 }, geometry: square(0, 0) };
  const item = analyzeSigpacFeatures([recinto], [cultivo], parcela).recintos[0];
  assert.equal(item.pendiente_estado, 'correcto');
  assert.equal(item.pendiente_unidad, '%');
  assert.equal(item.altitud_m, 701);
});

// ---------- T07 mapa PNOA ----------
const pngValido = () => { const b = Buffer.alloc(4096); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b); for (let i = 8; i < b.length; i++) b[i] = i % 251; return b; };
const respuesta = (buffer, { ok = true, status = 200, ct = 'image/png' } = {}) => ({
  ok, status, headers: { get: () => ct }, arrayBuffer: async () => buffer,
});

test('T07 petición WMS PNOA con bbox con margen, centroide y escala; imagen válida aceptada', async () => {
  limpiarCacheMapaParcela();
  const peticion = construirPeticionWmsPnoa(parcela, { ancho: 1100, alto: 760 });
  assert.match(peticion.url, /^https:\/\/www\.ign\.es\/wms-inspire\/pnoa-ma\?/);
  assert.match(peticion.url, /LAYERS=OI\.OrthoimageCoverage/);
  assert.ok(peticion.bbox_lonlat[0] < LON && peticion.bbox_lonlat[2] > LON + W, 'bbox con margen');
  assert.ok(Math.abs(peticion.centroide.lon - (LON + W / 2)) < 0.0002);
  assert.ok(peticion.escalaAprox > 100 && peticion.escalaAprox < 100000);

  let llamadas = 0;
  const mapa = await obtenerMapaParcela(parcela, { fetchImpl: async () => { llamadas++; return respuesta(pngValido()); } });
  assert.equal(mapa.estado, 'correcto');
  assert.ok(Buffer.isBuffer(mapa.buffer) && mapa.base64.length > 1000);
  assert.match(mapa.atribucion, /Instituto Geográfico Nacional/);
  assert.equal(llamadas, 1);
  // Caché: misma geometría no vuelve a pedir; geometría distinta invalida.
  const cacheado = await obtenerMapaParcela(parcela, { fetchImpl: async () => { llamadas++; return respuesta(pngValido()); } });
  assert.equal(cacheado.desde_cache, true);
  assert.equal(llamadas, 1);
  const otra = await obtenerMapaParcela(square(0.01, 0), { fetchImpl: async () => { llamadas++; return respuesta(pngValido()); } });
  assert.equal(otra.desde_cache, false);
  assert.equal(llamadas, 2);
});

test('T07 error HTTP, HTML disfrazado y timeout: no_disponible tras máx. 2 reintentos', async () => {
  limpiarCacheMapaParcela();
  let llamadas = 0;
  const http = await obtenerMapaParcela(parcela, { fetchImpl: async () => { llamadas++; return respuesta(Buffer.from('error'), { ok: false, status: 500, ct: 'text/plain' }); } });
  assert.equal(http.estado, 'no_disponible');
  assert.equal(http.incompleto, true);
  assert.match(http.motivo, /HTTP 500/);
  assert.equal(llamadas, 3, '1 intento + 2 reintentos');

  limpiarCacheMapaParcela();
  const html = await obtenerMapaParcela(parcela, { fetchImpl: async () => respuesta(Buffer.from('<html><body>error</body></html>'.repeat(100)), { ct: 'image/png' }) });
  assert.equal(html.estado, 'no_disponible');
  assert.match(html.motivo, /no es PNG ni JPEG/);

  limpiarCacheMapaParcela();
  const timeout = await obtenerMapaParcela(parcela, {
    timeoutMs: 20,
    fetchImpl: (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('abortado')))),
  });
  assert.equal(timeout.estado, 'no_disponible');
  assert.match(timeout.motivo, /timeout/);
  assert.ok(timeout.bbox && timeout.centroide, 'conserva encuadre para explicar el hueco');
});

// ---------- T08 afecciones ----------
test('T08 elemento próximo sin intersección: distancia sobre geometría real y solape 0', () => {
  const proximo = square(W + 0.0002, 0); // hueco ≈16,6 m
  const rel = relacionGeometrica(parcela, proximo);
  assert.equal(rel.clasificacion, 'proximo');
  assert.equal(rel.solape_m2, 0);
  assert.ok(rel.distancia_min_m > 10 && rel.distancia_min_m < 25, `distancia ${rel.distancia_min_m}`);
  assert.equal(distanciaMinimaM(parcela, square(W, 0)), 0, 'tocante: distancia 0');
  const capa = buildAfeccionCapa({ nombre: 'Red Natura 2000', fuente: 'MITECO IEPNB', elementos: [{ clasificacion: rel.clasificacion, solape_m2: 0, longitud_m: null, distancia_min_m: rel.distancia_min_m }], version_capa: 'rn2000_2024', fecha_consulta: '2026-12-25T00:00:00.000Z', areaParcelaM2: 9200 });
  assert.equal(capa.resultado, 'elemento_proximo_sin_interseccion');
  assert.equal(capa.solape_m2, 0);
  assert.ok(capa.distancia_min_m > 10);
  assert.equal(capa.version_capa, 'rn2000_2024');
});

test('T08 elemento lineal que cruza la parcela: longitud dentro, sin área inventada', () => {
  const via = { type: 'LineString', coordinates: [[LON - 0.001, LAT + H / 2], [LON + W + 0.001, LAT + H / 2]] };
  const rel = relacionGeometrica(parcela, via);
  assert.equal(rel.clasificacion, 'interseccion');
  assert.equal(rel.solape_m2, null);
  assert.ok(rel.longitud_m > 70 && rel.longitud_m < 95, `longitud ${rel.longitud_m}`);
  assert.ok(Math.abs(longitudDentroParcelaM(parcela, via) - rel.longitud_m) < 0.2);
  const borde = { type: 'LineString', coordinates: [[LON, LAT], [LON + W, LAT]] };
  assert.equal(relacionGeometrica(parcela, borde).clasificacion, 'tocante_borde');
});

test('T08 capa caída = no disponible, nunca «sin afección»; alcance exacto y no comprobado', () => {
  const caida = buildAfeccionCapa({ nombre: 'Zona inundable q100 (periodo de retorno 100 años)', fuente: 'MITECO SNCZI', estadoServicio: 'unavailable', elementos: [], error: 'Servicio externo HTTP 503', fecha_consulta: '2026-12-25T00:00:00.000Z' });
  assert.equal(caida.estado, 'no_disponible');
  assert.equal(caida.resultado, 'no_comprobado_por_fallo_de_capa');
  assert.equal(caida.solape_m2, null);
  assert.match(caida.aviso, /no puede afirmarse ausencia/);

  const limpia = buildAfeccionCapa({ nombre: 'Red Natura 2000', fuente: 'MITECO IEPNB', elementos: [], version_capa: 'rn2000_2024', fecha_consulta: '2026-12-25T00:00:00.000Z', areaParcelaM2: 9200 });
  const resumen = resumenAfecciones([limpia, caida]);
  assert.match(resumen.resumen_alcance, /No puede afirmarse ausencia de afección/);
  assert.ok(resumen.no_comprobado.some(x => /Planeamiento/.test(x)));
  assert.ok(resumen.no_comprobado.some(x => /ferrocarril/i.test(x)));
  assert.equal(AFECCIONES_NO_COMPROBADAS.length, 8);
  assert.match(GLOSARIO_AFECCIONES.q100, /1 % en cada año/);
  assert.match(GLOSARIO_AFECCIONES.DPH, /Dominio público hidráulico/);

  const todoLimpio = resumenAfecciones([limpia]);
  assert.equal(todoLimpio.resumen_alcance, 'Sin intersección detectada en las capas comprobadas: Red Natura 2000.');
});

// ---------- T09 superficies y relieve ----------
test('T09 contraste de superficies: diferencia abs/% vs catastral y aviso >2 % o >50 m²', () => {
  const r = contrasteSuperficies({ catastralM2: 1643, geometricaInspireM2: 1641, sigpacPrincipalM2: 1200, sigpacSolapeM2: 1640, fechaConsulta: '2026-12-25T00:00:00.000Z' });
  const geo = r.superficies.find(s => s.clave === 'geometrica_inspire');
  assert.equal(geo.diferencia_m2, -2);
  assert.equal(geo.diferencia_abs_m2, 2);
  assert.equal(geo.diferencia_pct_vs_catastral, -0.12); // modelo sin pre-redondeo; presentación a 1 decimal: -0,1 %
  assert.equal(geo.aviso_revision, false);
  assert.ok(geo.fuente && geo.metodo);
  const sig = r.superficies.find(s => s.clave === 'sigpac_principal');
  assert.equal(sig.aviso_revision, true);
  assert.equal(r.aviso_revision, true);
  assert.match(r.aviso, /no se declara automáticamente/);
  // Umbral OR: 60 m² sobre 10.000 (0,6 %) también avisa.
  const r2 = contrasteSuperficies({ catastralM2: 10000, geometricaInspireM2: 10060 });
  assert.equal(r2.superficies[1].aviso_revision, true);
  assert.equal(r2.superficies[2].estado, 'no_disponible');

  const integrada = contrasteSuperficiesParcela({ superficieCatastralM2: 9200, geometry: parcela, sigpac: { recinto_principal: { superficie_recinto_m2: 9200, solape_m2: 9190 }, fecha_consulta: '2026-12-25T00:00:00.000Z' } });
  assert.ok(integrada.superficie_geometrica.superficie_m2 > 8500);
  assert.equal(integrada.superficies.length, 4);
  assert.equal(superficieGeometricaInspire(null).estado, 'no_disponible');
  const lote = mergePolygonGeometries([parcela]);
  assert.equal(lote.superficie_geometrica_m2, lote.areaM2);
  assert.match(lote.metodo_superficie, /geodésica/);
});

const rejilla = (valor) => {
  const values = [];
  for (let row = 0; row < 5; row++) for (let col = 0; col < 5; col++) values.push(valor(row, col));
  return { ncols: 5, nrows: 5, xllcorner: 0, yllcorner: 0, cellsize: 0.0001, noData: -9999, values };
};
const parcelaRejilla = { type: 'Polygon', coordinates: [[[0, 0], [0.0005, 0], [0.0005, 0.0005], [0, 0.0005], [0, 0]]] };

test('T09 parcela casi llana: orientación poco significativa, redondeo 0,1 y muestreo documentado', () => {
  const r = analyzeTerrainGrid(rejilla((row, col) => 700.123456 + row * 0.01 + col * 0.01), parcelaRejilla);
  assert.equal(r.status, 'ok');
  assert.equal(r.celdas_usadas, 25);
  assert.match(r.muestreo.regla_seleccion, /centro cae dentro/);
  assert.ok(r.pendiente_pct.media < 2);
  assert.equal(r.orientacion.etiqueta, 'poco significativa');
  assert.equal(r.orientacion.significativa, false);
  assert.equal(r.aspectDegrees, null);
  for (const v of [r.altitud_m.min, r.altitud_m.media, r.altitud_m.mediana, r.altitud_m.max, r.pendiente_grados.media, r.pendiente_pct.media]) {
    assert.ok(Number.isInteger(Math.round(v * 10)) && Math.abs(v * 10 - Math.round(v * 10)) < 1e-9, `sin centésimas: ${v}`);
  }
  assert.equal(r.estado_altitud, 'parcial');
  assert.match(r.limitacion_altitud, /no confirma la unidad/);
});

test('T09 pendiente clara: % = 100·tan(grados), mediana/p90 y orientación en español', () => {
  const r = analyzeTerrainGrid(rejilla((row, col) => 700 + col * 5), parcelaRejilla);
  assert.ok(r.pendiente_grados.media > 10);
  const esperado = 100 * Math.tan(r.pendiente_grados.media * Math.PI / 180);
  assert.ok(Math.abs(r.pendiente_pct.media - esperado) < 0.6, `${r.pendiente_pct.media} vs ${esperado}`);
  assert.ok(r.pendiente_grados.mediana != null && r.pendiente_grados.p90 >= r.pendiente_grados.mediana);
  assert.equal(r.orientacion.direccion, 'oeste', 'sube hacia el este, vierte al oeste');
  assert.equal(r.orientacion.significativa, true);
  assert.ok(r.altitud_m.mediana >= r.altitud_m.min && r.altitud_m.mediana <= r.altitud_m.max);
});
