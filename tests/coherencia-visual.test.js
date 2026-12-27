// Ronda de corrección visual/coherencia (revisión coordinador 17/17 págs.):
// cada test caza una incoherencia concreta entre secciones del PDF.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { buildCadastralPdf } from '../report.js';
import { buildValuationPdf } from '../valuation-engine/report.js';
import { verificarPdf, detectarDefectosAceptacion } from '../pdf-texto.js';
import { construirFixtureValoracion } from '../scripts/aceptacion-tasaciones.mjs';

const GENERATED_AT = '2026-12-25T02:36:00.000Z';
const parcela = { type: 'Polygon', coordinates: [[[-4.2600, 41.5500], [-4.2595, 41.5500], [-4.2595, 41.5504], [-4.2600, 41.5504], [-4.2600, 41.5500]]] };

// PNG mínimo válido generado en el test (sin red ni fixture binario).
function pngMinimo() {
  const crcTabla = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTabla[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (tipo, datos) => {
    const cuerpo = Buffer.concat([Buffer.from(tipo), datos]);
    const len = Buffer.alloc(4); len.writeUInt32BE(datos.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(cuerpo));
    return Buffer.concat([len, cuerpo, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8 bits, RGB
  const idat = zlib.deflateSync(Buffer.from([0, 200, 220, 200, 200, 220, 200, 0, 200, 220, 200, 200, 220, 200]));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const recintoSinAtributos = {
  sigpacReference: '47/173/0/0/19/561/1', es_principal: true, clasificacion: 'interseccion',
  uso_sigpac: null, useCode: null, useDescription: null,
  cultivo_declarado: null, cropDeclarations: [], campana: null, campana_recinto: null,
  superficie_recinto_m2: 1641, superficie_recinto_fuente: 'calculada desde geometría SIGPAC',
  solape_m2: 1640, solape_pct: 99.7,
};

function dossier(terrain) {
  return {
    id: 'analisis-coherencia', reference_catastral: '47173A01900561', parcel_reference: '47173A01900561',
    geometry_geojson: parcela, created_at: '2026-12-20T10:00:00.000Z',
    data: {
      parcelReference: '47173A01900561', dataVersion: 'v-coherencia',
      cadastralUnits: [{ referenceCatastral: '47173A019005610000EE', propertyType: 'RU', use: 'Agrario', municipality: 'Torrescarcela', province: 'Valladolid', paraje: 'Cercas', polygon: '19', parcel: '561', surfaceM2: 0 }],
      constructions: [], subparcels: [{ code: '0', crop: 'MB', productiveIntensity: '00', surfaceM2: 1643 }],
      property: { landSurfaceM2: 1643 }, parcel: { areaM2: 1643, superficieGeometricaM2: 1644 },
      initialAssumptions: { tipoSalida: 'dossier_sin_valor', finalidad: null, estadoConstruccion: 'sin_edificacion', estadoCee: 'no_aplica' },
      salida: {
        tipoSalida: 'dossier_sin_valor', finalidad: null, tipoSalidaEtiqueta: 'Dossier territorial sin valor',
        alcance: 'Dossier territorial sin valor: no contiene valoración, no es una tasación homologada y no se le pide finalidad financiera ni CEE.',
        cee: { estado: 'no_aplica', conclusion: 'CEE no aplicable a un dossier territorial sin valor.' },
      },
      sigpac: {
        status: 'ok', estado: 'parcial', queriedAt: '2026-12-25T00:00:00.000Z',
        fecha_consulta: '2026-12-25T00:00:00.000Z', campana: null,
        campana_etiqueta: 'campaña no identificada por el servicio',
        recintos: [recintoSinAtributos], recintosCount: 1, candidatos_count: 1,
        descartados: [], tocantes: [], no_calculables: [], residuales: [],
        recinto_principal: { ...recintoSinAtributos },
        cobertura: { superficie_parcela_geometrica_m2: 1644, solape_total_m2: 1640, cobertura_pct: 99.8, superficie_no_cubierta_m2: 4, metodo: 'área geodésica de la intersección' },
        cropDeclarationsCount: 0, sources: [], warnings: [],
      },
      territorial: {
        terrain,
        protectedAreas: { status: 'ok', estado: 'correcto', intersections: [], layers: [], afecciones: [] },
      },
      sources: [{ name: 'Catastro', service: 'Consulta', accessedAt: '2026-12-25T00:00:00.000Z', status: 'ok' }],
    },
  };
}

const mapaConEscala = () => ({
  buffer: pngMinimo(),
  bbox: [-487000, 4598000, -486650, 4598350],
  mapa: {
    bbox: [-487000, 4598000, -486650, 4598350], ancho_terreno_m: 350,
    escala_texto: '1:699', centroide: { lon: -4.374226, lat: 41.47866, crs: 'EPSG:4326' },
    atribucion: '© Instituto Geográfico Nacional (IGN) / Centro Nacional de Información Geográfica (CNIG) — Ortofotografía PNOA',
    fecha_consulta: '2026-12-25T00:00:00.000Z',
  },
});

test('coherencia dossier: motivo SIGPAC real con uso/cultivo/campaña null, escala en m, CRS y relieve completo', async () => {
  const terrain = {
    status: 'ok', resolutionM: 5, sampledCells: 88,
    elevationM: { min: 881, mean: 881.1, mediana: 881.2, max: 881.7 },
    slopeDegrees: { mean: 1.2, mediana: 0.9, p90: 2.4, max: 4.9 },
    aspectDirection: 'NW', aspectDegrees: 294,
    samplingMethod: 'celdas cuyo centro cae dentro de la parcela',
  };
  const pdf = await buildCadastralPdf(dossier(terrain), { generatedAt: GENERATED_AT, map: mapaConEscala(), informeId: 'INF-COHERENCIA-1' });
  const { text, fallos } = verificarPdf(pdf, { etiqueta: 'coherencia dossier' });
  assert.deepEqual(fallos, []);
  // 1. Motivo SIGPAC: geometría/solape calculados, atributos no devueltos.
  assert.doesNotMatch(text, /Recintos con uso o superficie/);
  assert.match(text, /Geometría de recinto y solape calculados/);
  assert.match(text, /el servicio no devolvió uso SIGPAC, cultivo declarado, campaña \(atributos null/);
  assert.match(text, /calculada desde geometría SIGPAC/);
  assert.match(text, /Parcial \(geometría y solape calculados; el servicio no devolvió uso SIGPAC, cultivo declarado, campaña\)/);
  assert.doesNotMatch(text, /campaña campaña no identificada/);
  // 2. Escala gráfica con unidad y centroide con CRS explícito junto a lon/lat.
  assert.match(text, /100 m/);
  assert.match(text, /escala gráfica en metros \(m\)/);
  assert.match(text, /lon -4,374226, lat 41,47866 \(CRS EPSG:4326/);
  // 3. Relieve: mediana de altitud y mediana/p90 de pendiente visibles.
  assert.match(text, /881,2 m \(mediana\)/);
  assert.match(text, /mediana 0,9°/);
  assert.match(text, /p90 2,4°/);
  // 2,1 %: orientación mostrada y marcada poco significativa, regla escrita.
  assert.match(text, /Noroeste/);
  assert.match(text, /poco significativa: pendiente media 2,1 %; se muestra por superar el umbral del 2 %/);
  assert.match(text, /Regla de orientación: con pendiente media < 2 % la orientación se suprime/);
  assert.match(text, /entre 2 % y < 5 % se muestra marcada como poco significativa/);
});

test('coherencia relieve: <2 % suprime orientación y estadísticos ausentes se dicen «no consta»', async () => {
  const terrain = {
    status: 'ok', resolutionM: 5, sampledCells: 88,
    elevationM: { min: 881, mean: 881.1, max: 881.7 },
    slopeDegrees: { mean: 0.5, max: 4.9 },
    aspectDirection: 'NW', aspectDegrees: 294,
    samplingMethod: 'celdas cuyo centro cae dentro de la parcela',
  };
  const pdf = await buildCadastralPdf(dossier(terrain), { generatedAt: GENERATED_AT, map: mapaConEscala(), informeId: 'INF-COHERENCIA-2' });
  const { text } = verificarPdf(pdf, { etiqueta: 'coherencia relieve' });
  assert.match(text, /No se muestra: poco significativa \(pendiente media 0,9 % < 2 %/);
  assert.doesNotMatch(text, /Noroeste · 294°/);
  assert.match(text, /mediana no consta en los datos guardados/);
  assert.match(text, /p90 no consta en los datos guardados/);
  assert.match(text, /no se estiman a partir de la media o la máxima/);
});

test('coherencia valoración fixture: datos de partida, justificación, estado y reglas sin «media simple»', async () => {
  const { row } = construirFixtureValoracion();
  const pdf = await buildValuationPdf(row, [], { generatedAt: GENERATED_AT, informeId: 'INF-COHERENCIA-FIXTURE' });
  const { text, fallos } = verificarPdf(pdf, { etiqueta: 'coherencia fixture' });
  assert.deepEqual(fallos, []);
  // 4. Datos de partida desde los métodos, sin «No disponible» contradictorio.
  assert.match(text, /Renta neta \(capitalización por partidas\)/);
  assert.match(text, /4\.800 € \/ año/);
  assert.match(text, /Tasa de capitalización \(método de capitalización\)/);
  assert.match(text, /Coste total por elementos \(método de coste\)/);
  assert.match(text, /94\.500 €/);
  assert.doesNotMatch(text, /Renta anual arrendaticia[\s\S]{0,40}No disponible/);
  assert.doesNotMatch(text, /Tasa de capitalización[\s\S]{0,40}No disponible/);
  assert.doesNotMatch(text, /Coste de reposición[\s\S]{0,40}No disponible/);
  // 5. Justificación del coeficiente agua ×1,5 visible junto a la tabla.
  assert.match(text, /Justificación de coeficientes distintos de 1: B · agua ×1,5: Fixture: testigo de secano frente a sujeto con riego de apoyo/);
  // 6. Borrador (emisión) ≠ completo según requisitos (completitud).
  assert.match(text, /Estado de la hoja: Borrador \(borrador no emitido\)/);
  assert.match(text, /Completitud de plantilla: COMPLETO según requisitos de plantilla/);
  assert.match(text, /no significa emitido ni final \(esta hoja sigue en borrador, no emitida/);
  // 7. Reglas de cálculo del motor real T12/T14/T15.
  assert.doesNotMatch(text, /media simple/i);
  assert.match(text, /media ponderada homogeneizada/);
  assert.match(text, /atípicos[\s\S]{0,120}se marcan y siguen incluidos/);
  assert.match(text, /valor = renta neta \/ tasa solo como perpetuidad con hipótesis de renta constante declarada/);
  assert.match(text, /Coste por elementos: cada elemento vale cantidad × coste unitario/);
  assert.match(text, /sin suelo declarado no hay total/);
});

test('coherencia dossier: la nota de autenticidad no genera última página casi vacía', async () => {
  const terrain = {
    status: 'ok', resolutionM: 5, sampledCells: 88,
    elevationM: { min: 881, mean: 881.1, mediana: 881, max: 881.7 },
    slopeDegrees: { mean: 1.2, mediana: 0.5, p90: 3.6, max: 4.9 },
    aspectDirection: 'NW', aspectDegrees: 294,
    samplingMethod: 'celdas cuyo centro cae dentro de la parcela',
  };
  const pdf = await buildCadastralPdf(dossier(terrain), { generatedAt: GENERATED_AT, map: mapaConEscala(), informeId: 'INF-COHERENCIA-3' });
  const defectos = detectarDefectosAceptacion(pdf, { provincia: 'Valladolid', dossierSinValor: true });
  assert.ok(!defectos.some(d => d.codigo === 'ultima_pagina_casi_vacia'),
    `última página casi vacía: ${JSON.stringify(defectos)}`);
  const { pages } = verificarPdf(pdf, { etiqueta: 'coherencia cierre' });
  const ultima = pages[pages.length - 1];
  assert.match(ultima, /NOTA SOBRE AUTENTICIDAD Y VALIDEZ/);
  // La nota fluye tras contenido real (portales/enlaces), no va sola.
  assert.ok(ultima.length > 900, `última página con solo ${ultima.length} caracteres`);
});
