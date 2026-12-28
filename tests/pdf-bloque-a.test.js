import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { buildCadastralPdf } from '../report.js';
import { buildValuationPdf } from '../valuation-engine/report.js';
import {
  dedupeSourceDocuments, isLinkAllowedForTerritory, isSourceDocumentAccessible,
  officialResourcesFor,
} from '../source-documents.js';
import { decodeCodeText, statusLabelEs, territoryFor } from '../source-metadata.js';

// --- Extractor mínimo de texto por página (sin dependencias nuevas) --------
const CP1252 = { 0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡',
  0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’',
  0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š',
  0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ' };
const decodeBytes = (buffer) => [...buffer]
  .map(byte => CP1252[byte] || String.fromCharCode(byte)).join('');

export function extractPdfPages(pdf) {
  const raw = pdf.toString('latin1');
  const pageCount = (raw.match(/\/Type\s*\/Page[^s]/g) || []).length;
  const pages = [];
  // Recorte por /Length exacto: la regex hasta «endstream» se come el
  // último byte comprimido si es \r o \n y la página parecía en blanco.
  const streams = [...raw.matchAll(/\/Length (\d+)[^>]*>>\s*stream\r?\n/g)]
    .map(match => raw.slice(match.index + match[0].length,
      match.index + match[0].length + Number(match[1])));
  const candidatos = streams.length ? streams
    : [...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map(match => match[1]);
  for (const candidato of candidatos) {
    let content;
    try { content = inflateSync(Buffer.from(candidato, 'latin1')).toString('latin1'); }
    catch { continue; }
    if (!content.includes('BT')) continue;
    // Cada operación TJ es una línea/bloque: se unen con espacio; dentro de
    // una TJ los fragmentos hexadecimales forman la misma línea.
    const lines = [];
    for (const tj of content.matchAll(/\[([\s\S]*?)\]\s*TJ/g)) {
      const fragments = [];
      for (const hex of tj[1].matchAll(/<([0-9a-fA-F\s]+)>/g)) {
        const clean = hex[1].replace(/\s/g, '');
        if (clean.length % 2 === 0 && clean.length >= 2) {
          fragments.push(decodeBytes(Buffer.from(clean, 'hex')));
        }
      }
      if (fragments.length) lines.push(fragments.join(''));
    }
    pages.push(lines.join(' ').replace(/\s+/g, ' ').trim());
  }
  const uris = [...raw.matchAll(/\/URI\s*\(([^)]*)\)/g)].map(match => match[1]);
  return { pageCount, pages, uris, text: pages.join('\n'), raw };
}

function assertNoBlankPages(pdf, label) {
  const { pageCount, pages, text } = extractPdfPages(pdf);
  assert.ok(pageCount >= 1, `${label}: sin páginas`);
  assert.equal(pages.length, pageCount,
    `${label}: streams de texto (${pages.length}) != páginas (${pageCount})`);
  pages.forEach((page, index) => {
    assert.match(page, new RegExp(`Página ${index + 1} de ${pageCount}\\b`),
      `${label}: numeración incorrecta en página ${index + 1}: ${page.slice(-120)}`);
    const body = page
      .replace(/DOSSIER AGRARIO · DATOS Y FUENTES IDENTIFICADOS/g, '')
      .replace(/HOJA DE VALORACIÓN AGRARIA · DOCUMENTO DE TRABAJO CON TRAZABILIDAD DE EVIDENCIAS/g, '')
      .replace(/Página \d+ de \d+/g, '');
    assert.ok(body.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]/g, '').length > 40,
      `${label}: página ${index + 1} en blanco o solo con pie: «${page}»`);
  });
  return { pageCount, pages, text };
}

// --- Fixture equivalente a la parcela auditada 47173A01900561 --------------
// Datos de la auditoría; lo desconocido va como no disponible/no comprobado.
// La geometría es un cuadrado de prueba (no se dibuja: skipMap), solo para
// que conste geometría guardada como en el análisis auditado.
const GENERATED_AT = '2026-12-25T02:36:00.000Z'; // 03:36 Europe/Madrid
const CONSULTED_AT = '2026-12-06T10:00:00.000Z';

function auditFixture(overrides = {}) {
  const layer = (service, matchedCount, category = null) => ({
    status: 'ok', matchedCount, truncated: false, category,
    source: { name: 'MITECO', service, accessedAt: CONSULTED_AT, status: 'ok' },
  });
  return {
    id: null, // sin identificador registrado, como en el PDF auditado
    reference_catastral: '47173A01900561',
    parcel_reference: '47173A01900561',
    geometry_geojson: {
      type: 'Polygon',
      coordinates: [[[-4.26, 41.55], [-4.25, 41.55], [-4.25, 41.56], [-4.26, 41.55]]],
    },
    data: {
      parcelReference: '47173A01900561',
      cadastralUnits: [{
        referenceCatastral: '47173A019005610000EE', propertyType: 'RU', use: 'Agrario',
        municipality: 'Torrescarcela', province: 'Valladolid',
        address: 'CERCAS.TORRESCARCELA', paraje: 'Cercas',
        polygon: '19', parcel: '561', surfaceM2: 0, yearBuilt: null,
      }],
      constructions: [],
      subparcels: [{ code: '0', crop: 'MB', cadastralClassification: null, productiveIntensity: '00', surfaceM2: 1643 }],
      property: { landSurfaceM2: 1643, solarSurfaceM2: 1643 },
      parcel: { areaM2: 1643 },
      initialAssumptions: {
        finalidad: 'Garantía hipotecaria', estadoConstruccion: 'No determinado', estadoCee: 'No aportado',
      },
      sources: [{
        name: 'Dirección General del Catastro', service: 'Consulta descriptiva / INSPIRE',
        accessedAt: CONSULTED_AT, status: 'ok',
      }],
      sigpac: {
        status: 'ok', // estado contradictorio del auditado: sin uso ni superficie
        queriedAt: CONSULTED_AT, recintosCount: 1, cropDeclarationsCount: 0, campaign: null,
        recintos: [{
          sigpacReference: '47/173/0/0/19/561/1', useCode: null, useDescription: null,
          surfaceHa: null, surfaceM2: null, cropDeclarations: [],
        }],
        sources: [{ name: 'FEGA — SIGPAC', service: 'OGC API recintos', accessedAt: CONSULTED_AT, status: 'ok' }],
        warnings: [],
      },
      territorial: {
        terrain: {
          status: 'ok', resolutionM: 5, sampledCells: 88,
          elevationM: { min: 881, mean: 881.07, max: 881.71 },
          slopeDegrees: { mean: 1.19, max: 4.94 },
          aspectDirection: 'NW', aspectDegrees: 293.7,
          source: {
            name: 'IGN / CNIG — Modelo Digital del Terreno', service: 'WCS MDT',
            accessedAt: CONSULTED_AT, status: 'ok',
            metadataWarning: 'unidad genérica no coherente (nota interna)',
          },
        },
        protectedAreas: {
          status: 'ok', intersections: [],
          layers: [
            layer('WFS · Red Natura 2000', 3, 'Red Natura 2000'),
            layer('WFS · Vías pecuarias', 1, 'Vías pecuarias'),
            layer('WFS 2.0.0 · agua:DPH_Deslindado', 0),
            layer('WFS 2.0.0 · agua:ZI_Laminas_ZFP', 0),
            layer('WFS 2.0.0 · agua:Zi_laminas_q10', 0),
            layer('WFS 2.0.0 · agua:Zi_laminas_q50', 0),
            layer('WFS 2.0.0 · agua:Zi_laminas_q100', 0),
            layer('WFS 2.0.0 · agua:Zi_laminas_q500', 0),
          ],
        },
      },
      sourceDocuments: [
        {
          title: 'Extracto técnico SIGPAC de recintos intersectados',
          documentKind: 'derived_extract', sourceName: 'Servicio OGC API SIGPAC consultado',
          fileName: 'sigpac-extract-aaaaaaaa.geojson', byteLength: 1234,
          sha256: 'a'.repeat(64), campaign: '2026', accessedAt: CONSULTED_AT,
          officialUrl: 'https://www.juntadeandalucia.es/organismos/agriculturapescaaguaydesarrollorural/servicios/sigpac/visor/paginas/sigpac-descarga-informacion-geografica-shapes-provincias.html',
          downloadAvailable: false,
        },
        {
          title: 'Extracto técnico SIGPAC de recintos intersectados',
          documentKind: 'derived_extract', sourceName: 'Servicio OGC API SIGPAC consultado',
          fileName: 'sigpac-extract-bbbbbbbb.geojson', byteLength: 2345,
          sha256: 'b'.repeat(64), campaign: '2026', accessedAt: CONSULTED_AT,
          officialUrl: 'https://www.juntadeandalucia.es/organismos/agriculturapescaaguaydesarrollorural/servicios/sigpac/visor/paginas/sigpac-descarga-informacion-geografica-shapes-provincias.html',
          downloadAvailable: false,
        },
      ],
      sourceDocumentWarnings: [],
      ...overrides,
    },
  };
}

const buildAuditPdf = (overrides) => buildCadastralPdf(auditFixture(overrides),
  { generatedAt: GENERATED_AT, skipMap: true });

test('T01/T02/T04: parcela auditada sin páginas en blanco, con aviso de fechas e informe incompleto', async () => {
  const pdf = await buildAuditPdf();
  const { pageCount, text } = assertNoBlankPages(pdf, 'dossier auditado');
  assert.ok(pageCount >= 4 && pageCount <= 10, `páginas razonables, no 21: ${pageCount}`);
  assert.match(pdf.toString('latin1'), /\/Outlines/, 'marcadores PDF presentes');
  // Fechas separadas y aviso de antigüedad (consultas 6-dic, PDF 25-dic).
  assert.match(text, /Datos consultados el 6 de diciembre de 2026; PDF generado el 25 de diciembre de 2026/);
  assert.match(text, /03:36/);
  assert.match(text, /Identificador del análisis: no registrado/);
  assert.match(text, /Versión de datos: no registrada/);
  assert.match(text, /Informe incompleto/);
  assert.match(text, /Mapa \/ ortofoto No disponible/);
  assert.match(text, /SIGPAC Parcial/);
  // Estados en español, nunca «ok» a secas.
  assert.doesNotMatch(text, /\bok\b/i);
  assert.match(text, /Correcto/);
  // Superficies etiquetadas y formato español.
  assert.match(text, /1\.643 m²/);
  assert.match(text, /Superficie construida catastral 0 m² \(sin edificación catastral; no es la superficie de la parcela\)/i);
  assert.match(text, /SUP\. CONSTRUIDA CATASTRAL/);
  assert.match(text, /Geométrica INSPIRE No disponible/);
  // Códigos decodificados y antigüedad no aplica.
  assert.match(text, /Rústico \(RU\)/);
  assert.match(text, /Monte bajo \(MB\)/);
  assert.match(text, /Sin intensidad productiva consignada \(00\)/);
  assert.match(text, /No aplica \(sin edificación catastral\)/);
  assert.match(text, /Dominio público hidráulico/);
  assert.match(text, /Zona de flujo preferente \(ZFP\)/);
  assert.match(text, /periodo de retorno de 100 años \(q100\)/);
  assert.match(text, /Noroeste \(NW\)/);
  assert.match(text, /1 candidato\b/);
  assert.match(text, /3 candidatos/);
  assert.doesNotMatch(text, /1 candidatos/);
  // Dirección normalizada y acentos.
  assert.match(text, /CERCAS\. TORRESCARCELA/);
  assert.match(text, /Campaña: 2026/);
  // Con un solo candidato sin medición no hay principal verificable.
  assert.match(text, /47\/173\/0\/0\/19\/561\/1/);
  assert.doesNotMatch(text, /\(recinto principal\)/);
  assert.match(text, /No se ha identificado recinto principal por mayor solape/);
  assert.match(text, /No cuantificado/);
  assert.match(text, /Sin intersección detectada en estas capas concretas/);
  // Conclusión e inspección.
  assert.match(text, /CONCLUSIÓN DEL DOSSIER/);
  assert.match(text, /CONFIRMADO POR FUENTE OFICIAL/);
  assert.match(text, /No consta inspección/);
  assert.match(text, /COMPROBACIONES PENDIENTES ANTES DE USARLO/);
  assert.match(text, /CEE: no aplica según los datos catastrales/);
});

test('T03: Valladolid sin enlaces de Andalucía, anexo deduplicado y hash sin pretensión de evidencia', async () => {
  const pdf = await buildAuditPdf();
  const { text, uris } = extractPdfPages(pdf);
  assert.doesNotMatch(text, /andaluc/i);
  assert.ok(uris.length > 0, 'hay enlaces anotados');
  assert.ok(uris.every(uri => !/andaluc/i.test(uri)), `URI sin Andalucía: ${uris.join(', ')}`);
  assert.ok(uris.every(uri => uri.startsWith('https://')), 'todas las URI son https');
  assert.ok(uris.some(uri => uri.includes('sigpac-hubcloud.es/salidasgraficassigpac')),
    'salida gráfica del candidato enlazada para cotejo');
  // Destino anunciado = destino real: portales genéricos dichos como tales y
  // ninguna URL larga impresa como texto.
  assert.match(text, /portal genérico/);
  assert.doesNotMatch(text, /https?:\/\//);
  // Duplicado retirado: el título aparece una sola vez y se declara.
  assert.equal((text.match(/Extracto técnico SIGPAC de recintos intersectados/g) || []).length, 1);
  assert.match(text, /Se ha retirado 1 anexo duplicado/);
  // Hash no accesible: no se imprime ni se presenta como evidencia.
  assert.doesNotMatch(text, /a{20,}|b{20,}/);
  assert.match(text, /Huella no citada como evidencia/);
  assert.match(text, /Enlace de fuente omitido/);
  assert.match(text, /Castilla y León/);
});

test('T03: una parcela andaluza sí recibe el recurso de Andalucía', async () => {
  const fixture = auditFixture();
  fixture.reference_catastral = '04000A00100001';
  fixture.data.cadastralUnits[0].province = 'Almería';
  fixture.data.cadastralUnits[0].municipality = 'Municipio de prueba';
  const pdf = await buildCadastralPdf(fixture, { generatedAt: GENERATED_AT, skipMap: true });
  const { text, uris } = extractPdfPages(pdf);
  assert.match(text, /Andalucía/);
  assert.ok(uris.some(uri => uri.includes('juntadeandalucia.es')));
  assertNoBlankPages(pdf, 'dossier andaluz');
});

test('T01: fixture largo con tabla de 100 filas repite cabecera y no deja páginas en blanco', async () => {
  const recintos = Array.from({ length: 100 }, (_, i) => ({
    sigpacReference: `47/173/0/0/19/${561 + i}/1`,
    useCode: 'TA', useDescription: null, surfaceHa: 0.1643, surfaceM2: null,
    cropDeclarations: [{ cropCode: 'TA', campaignYear: 2026 }],
  }));
  const pdf = await buildAuditPdf({
    sigpac: {
      status: 'ok', queriedAt: CONSULTED_AT, recintosCount: 100,
      cropDeclarationsCount: 100, campaign: '2026', recintos, sources: [], warnings: [],
    },
    cadastralUnits: [{
      referenceCatastral: '47173A019005610000EE', propertyType: 'RU', use: 'Agrario',
      municipality: 'Torrescarcela', province: 'Valladolid',
      address: 'Paraje con un nombre extraordinariamente largo que debe partirse en varias líneas sin salirse del margen ni cortarse por el borde de la página',
      paraje: 'Cercas del camino viejo de la fuente del monte bajo y las eras altas',
      polygon: '19', parcel: '561', surfaceM2: 0, yearBuilt: null,
    }],
  });
  const { pageCount, text } = assertNoBlankPages(pdf, 'fixture largo');
  assert.ok(pageCount >= 6, `100 filas fuerzan varias páginas: ${pageCount}`);
  assert.ok((text.match(/REFERENCIA SIGPAC/g) || []).length >= 2,
    'cabecera de tabla repetida al partirse');
  assert.match(text, /47\/173\/0\/0\/19\/660\/1/);
  assert.match(text, /Tierras arables \(TA\)/);
});

test('T01/T02: fixture vacío (tablas de 0 filas) sigue siendo un PDF honesto sin páginas en blanco', async () => {
  const pdf = await buildCadastralPdf(
    { id: null, reference_catastral: '47173A01900561', parcel_reference: '47173A01900561', geometry_geojson: null, data: {} },
    { generatedAt: GENERATED_AT, skipMap: true },
  );
  const { text } = assertNoBlankPages(pdf, 'fixture vacío');
  assert.match(text, /Informe incompleto/);
  assert.match(text, /no consta la fecha de consulta/i);
  assert.match(text, /No consta inspección/);
  assert.match(text, /CONCLUSIÓN DEL DOSSIER/);
  assert.doesNotMatch(text, /andaluc/i);
});

test('T01-T04: hoja de valoración sin páginas en blanco, numerada y sin enlaces de otra comunidad', async () => {
  const pdf = await buildValuationPdf({
    id: 'hoja-1', analysis_id: null, reference_catastral: '47173A01900561',
    parcel_reference: '47173A01900561', status: 'draft',
    adopted_value_eur: null, adopted_method: null,
    data: { surfaceM2: 1643 },
    calculations: {},
    analysis_data: auditFixture().data,
  }, [{
    source: 'Portal de prueba', source_url: 'https://www.juntadeandalucia.es/ejemplo/muy/largo',
    transaction_date: '2026-01-15', municipality: 'Torrescarcela',
    surface_m2: 2000, price_eur: 3000, adjustment_pct: 0, verified: false,
  }], { generatedAt: GENERATED_AT });
  const { text } = assertNoBlankPages(pdf, 'valoración');
  const { uris } = extractPdfPages(pdf);
  assert.match(text, /Informe incompleto/);
  assert.match(text, /Datos consultados el 6 de diciembre de 2026; PDF generado el 25 de diciembre de 2026/);
  assert.match(text, /No consta inspección/);
  assert.match(text, /Monte bajo \(MB\)/);
  assert.doesNotMatch(text, /andaluc/i);
  assert.ok(uris.every(uri => !/andaluc/i.test(uri)));
  assert.equal((text.match(/Extracto técnico SIGPAC de recintos intersectados/g) || []).length, 1);
});

test('T03/T04: unidades de territorio, enlaces, deduplicación, estados y códigos', () => {
  assert.deepEqual(territoryFor({ province: 'Valladolid' }),
    { provinceCode: '47', province: 'Valladolid', community: 'Castilla y León' });
  assert.equal(territoryFor({ reference: '47173A01900561' }).community, 'Castilla y León');
  assert.equal(territoryFor({ reference: '04000A00100001' }).community, 'Andalucía');
  assert.equal(territoryFor({}).community, null);

  const valladolid = officialResourcesFor({ province: 'Valladolid' });
  assert.ok(valladolid.length > 0);
  assert.ok(valladolid.every(resource => resource.community !== 'Andalucía'));
  assert.ok(officialResourcesFor({ province: 'Almería' })
    .some(resource => resource.community === 'Andalucía'));
  assert.ok(officialResourcesFor({})
    .every(resource => resource.scope !== 'autonomic'),
  'sin provincia solo recursos nacionales');

  assert.equal(isLinkAllowedForTerritory(
    'https://www.juntadeandalucia.es/x', { province: 'Valladolid' }), false);
  assert.equal(isLinkAllowedForTerritory(
    'https://www.juntadeandalucia.es/x', { province: 'Almería' }), true);
  assert.equal(isLinkAllowedForTerritory('http://sigpac.mapa.gob.es/fega/visor/',
    { province: 'Valladolid' }), false);
  assert.equal(isLinkAllowedForTerritory('https://ejemplo.es/x?token=abc',
    { province: 'Valladolid' }), false);
  assert.equal(isLinkAllowedForTerritory('https://sigpac.mapa.gob.es/fega/visor/',
    { province: 'Valladolid' }), true);

  const duplicate = {
    title: 'Extracto', documentKind: 'derived_extract', sourceName: 'SIGPAC',
    accessedAt: CONSULTED_AT, campaign: '2026', sha256: 'c'.repeat(64),
  };
  const { documents, duplicates } = dedupeSourceDocuments([
    duplicate,
    { ...duplicate, sha256: 'd'.repeat(64), fileName: 'otro.geojson' },
    { ...duplicate, title: 'Otro extracto', sha256: 'e'.repeat(64), accessedAt: '2026-12-07T10:00:00.000Z' },
  ]);
  assert.equal(documents.length, 2);
  assert.equal(duplicates.length, 1);
  assert.match(duplicates[0].reason, /distinta huella/);
  assert.equal(isSourceDocumentAccessible({ id: 'x', downloadAvailable: false }), false);
  assert.equal(isSourceDocumentAccessible({ id: 'x' }), true);
  assert.equal(isSourceDocumentAccessible({ sha256: 'c'.repeat(64) }), false);

  assert.equal(statusLabelEs('ok'), 'Correcto');
  assert.equal(statusLabelEs('partial'), 'Parcial');
  assert.equal(statusLabelEs('unavailable'), 'No disponible');
  assert.equal(statusLabelEs('not_consulted'), 'No comprobado');
  assert.equal(statusLabelEs('not_applicable'), 'No aplica');
  assert.equal(decodeCodeText('nature', 'RU'), 'Rústico (RU)');
  assert.equal(decodeCodeText('sigpacUse', 'MB'), 'Monte bajo (MB)');
  assert.equal(decodeCodeText('intensity', '00'), 'Sin intensidad productiva consignada (00)');
  assert.equal(decodeCodeText('sigpacUse', 'ZZ'), 'ZZ (significado no catalogado)');
  assert.equal(decodeCodeText('layer', 'DPH'), 'Dominio público hidráulico (DPH)');
});
