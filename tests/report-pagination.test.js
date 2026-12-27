// T01. Paginación real de los PDF (comportamiento, no cadenas en código):
// pies estampados una vez no crean páginas, numeración completa, sin páginas
// en blanco/solo pie, tablas vacías/100 filas/texto largo/URL larga,
// encabezados no huérfanos, mapa no disponible y posiciones dentro de página.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCadastralPdf } from '../report.js';
import { buildValuationPdf } from '../valuation-engine/report.js';
import { extraerPaginasPdf, verificarPdf } from '../pdf-texto.js';

const GENERATED_AT = '2026-12-25T02:36:00.000Z';
const base = (overrides = {}) => ({
  id: 'pag-1', reference_catastral: '47173A01900561', parcel_reference: '47173A01900561',
  geometry_geojson: { type: 'Polygon', coordinates: [[[-4.26, 41.55], [-4.25, 41.55], [-4.25, 41.56], [-4.26, 41.55]]] },
  data: {
    parcelReference: '47173A01900561',
    cadastralUnits: [{ referenceCatastral: '47173A019005610000EE', propertyType: 'RU', use: 'Agrario', municipality: 'Torrescarcela', province: 'Valladolid', paraje: 'Cercas', polygon: '19', parcel: '561', surfaceM2: 0 }],
    constructions: [], subparcels: [], property: { landSurfaceM2: 1643 }, parcel: { areaM2: 1643 },
    sigpac: { status: 'not_consulted', estado: 'no_comprobado', recintos: [] },
    sources: [{ name: 'Catastro', service: 'Consulta', accessedAt: '2026-12-25T00:00:00.000Z', status: 'ok' }],
    ...overrides,
  },
});

function assertPaginacion(pdf, etiqueta) {
  const verificacion = verificarPdf(pdf, { etiqueta });
  assert.deepEqual(verificacion.fallos, []);
  // Mismo nº de páginas que streams de texto: estampar pies no creó ninguna.
  assert.equal(verificacion.pages.length, verificacion.pageCount);
  const { posiciones } = extraerPaginasPdf(pdf);
  for (const pagina of posiciones) {
    for (const pos of pagina) {
      assert.ok(pos.x >= 40 && pos.x <= 560, `${etiqueta}: texto fuera de márgenes x=${pos.x} «${pos.texto.slice(0, 40)}»`);
      assert.ok(pos.y >= 20 && pos.y <= 830, `${etiqueta}: texto fuera de página y=${pos.y} «${pos.texto.slice(0, 40)}»`);
    }
  }
  // Encabezado no huérfano: ninguna página termina en un título de sección.
  const titulos = ['IDENTIFICACIÓN Y LOCALIZACIÓN', 'INFORMACIÓN AGRARIA Y SIGPAC', 'RELIEVE Y AFECCIONES', 'CONCLUSIÓN DEL DOSSIER', 'EXTRACTOS Y ANEXOS DE FUENTE'];
  verificacion.pages.forEach((page, index) => {
    const sinPie = page.replace(/DOSSIER AGRARIO · DATOS Y FUENTES IDENTIFICADOS( · \S+)?/, '').replace(/Página \d+ de \d+/, '').trim();
    for (const titulo of titulos) {
      assert.ok(!sinPie.endsWith(titulo), `${etiqueta}: encabezado huérfano «${titulo}» en página ${index + 1}`);
    }
  });
  return verificacion;
}

test('T01: tabla vacía y mapa no disponible = estados explícitos, sin negativos inventados', async () => {
  const pdf = await buildCadastralPdf(base(), {
    generatedAt: GENERATED_AT,
    map: { estado: 'no_disponible', motivo: 'fallo forzado de prueba WMS', incompleto: true },
  });
  const { text } = assertPaginacion(pdf, 'vacío+sin mapa');
  assert.match(text, /Mapa incompleto \/ no disponible/);
  assert.match(text, /fallo forzado de prueba WMS/);
  assert.match(text, /BORRADOR \/ INCOMPLETO/);
  assert.match(text, /No hay recintos SIGPAC intersectados|no comprobado/i);
  assert.doesNotMatch(text, /sin aprovechamiento agrícola acreditado|carece de afecciones/i);
});

test('T01: 100 filas conservadas, cabecera repetida y texto largo sin salir de márgenes', async () => {
  const recintos = Array.from({ length: 100 }, (_, i) => ({
    sigpacReference: `47/173/0/0/19/${561 + i}/1`, uso_sigpac: 'TA', useCode: 'TA',
    superficie_recinto_m2: 1643, superficie_recinto_fuente: 'atributo oficial SIGPAC',
    solape_m2: 1643 - i, solape_pct: 99, clasificacion: 'interseccion',
    es_principal: i === 0, campana: '2026', cultivo_declarado: 'TA', cropDeclarations: [],
  }));
  const fixture = base({
    sigpac: { status: 'ok', estado: 'correcto', queriedAt: '2026-12-25T00:00:00.000Z', fecha_consulta: '2026-12-25T00:00:00.000Z', campana: '2026', campana_etiqueta: 'Campaña 2026', recintos, recintosCount: 100, cropDeclarationsCount: 0, recinto_principal: { sigpacReference: '47/173/0/0/19/561/1', solape_m2: 1643, solape_pct: 100, superficie_recinto_m2: 1643 }, sources: [], warnings: [] },
  });
  fixture.data.cadastralUnits[0].address = 'Paraje con un nombre extraordinariamente largo que debe partirse en varias líneas sin salirse del margen ni cortarse por el borde de la página, con más texto todavía para forzar saltos';
  const pdf = await buildCadastralPdf(fixture, { generatedAt: GENERATED_AT, skipMap: true });
  const { text, pageCount } = assertPaginacion(pdf, '100 filas');
  assert.ok(pageCount >= 6);
  assert.ok((text.match(/REFERENCIA SIGPAC/g) || []).length >= 2, 'cabecera repetida');
  for (const i of [0, 50, 99]) assert.match(text, new RegExp(`47/173/0/0/19/${561 + i}/1`));
});

test('T01: valoración con URL larga no rompe paginación ni imprime la URL', async () => {
  const pdf = await buildValuationPdf({
    id: 'v-pag', reference_catastral: '47173A01900561', status: 'draft',
    adopted_value_eur: null, data: { surfaceM2: 1643 }, calculations: {},
    analysis_data: base().data,
  }, [{
    source: 'Portal de prueba', source_url: `https://ejemplo.es/${'ruta-muy-larga/'.repeat(20)}ficha`,
    transaction_date: '2026-01-15', municipality: 'Torrescarcela',
    surface_m2: 2000, price_eur: 3000, adjustment_pct: 0, verified: false,
  }], { generatedAt: GENERATED_AT });
  const verificacion = verificarPdf(pdf, { etiqueta: 'valoración URL larga' });
  assert.deepEqual(verificacion.fallos, []);
  assert.doesNotMatch(verificacion.text, /https?:\/\//);
  assert.match(verificacion.text, /ver en ejemplo\.es/);
});
