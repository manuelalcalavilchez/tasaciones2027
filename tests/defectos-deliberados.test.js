// T19. Defectos deliberados D01-D30: cada defecto se inyecta en un fixture
// o en un PDF defectuoso generado a propósito y la suite exige que la
// lógica lo rechace/bloquee o que el verificador de aceptación
// (detectarDefectosAceptacion, usado también por el script T20) lo cace.
// Ningún defecto se da por detectado sin ejecutarlo aquí. Sin red: todos
// los servicios son mocks identificados como tales (fetchImpl inyectado).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { buildCadastralPdf } from '../report.js';
import { buildValuationPdf } from '../valuation-engine/report.js';
import { verificarPdf, detectarDefectosAceptacion } from '../pdf-texto.js';
import { PLANTILLAS, evaluarPlantilla, resolverPlantilla } from '../plantillas-informe.js';
import { archivarInforme, leerInformeArchivado, estadoInforme, bloqueFirma, hashPdf } from '../informe-archivo.js';
import { analyzeSigpacFeatures } from '../sigpac.js';
import { buildAfeccionCapa, resumenAfecciones, contrasteSuperficies } from '../territorial.js';
import { dedupeSourceDocuments, isLinkAllowedForTerritory } from '../source-documents.js';
import { obtenerMapaParcela, limpiarCacheMapaParcela, hashGeometriaMapa } from '../mapa-parcela.js';
import { normalizarTestigo, validarTestigo } from '../valuation-engine/testigos.js';
import { calcularComparacion, tablaComparacion } from '../valuation-engine/comparacion.js';
import { calcularCapitalizacion } from '../valuation-engine/capitalizacion.js';
import { calcularCoste } from '../valuation-engine/coste.js';
import { reconciliar, adoptarValor, revisarAdopcion } from '../valuation-engine/reconciliacion.js';
import { construirFixtureValoracion } from '../scripts/aceptacion-tasaciones.mjs';

const GENERATED_AT = '2026-12-25T02:36:00.000Z';
const CUERPO = 'Contenido de prueba suficientemente largo para que esta pagina no este en blanco ni sea solo el pie del documento.';
const parcela = { type: 'Polygon', coordinates: [[[-4.2600, 41.5500], [-4.2595, 41.5500], [-4.2595, 41.5504], [-4.2600, 41.5504], [-4.2600, 41.5500]]] };
const mitadParcela = { type: 'Polygon', coordinates: [[[-4.2600, 41.5500], [-4.25975, 41.5500], [-4.25975, 41.5504], [-4.2600, 41.5504], [-4.2600, 41.5500]]] };
const vecinoTocante = { type: 'Polygon', coordinates: [[[-4.2595, 41.5500], [-4.2590, 41.5500], [-4.2590, 41.5504], [-4.2595, 41.5504], [-4.2595, 41.5500]]] };
const recinto = (parcelaN, geometry, extra = {}) => ({
  type: 'Feature',
  properties: { provincia: 47, municipio: 173, agregado: 0, zona: 0, poligono: 19, parcela: parcelaN, recinto: 1, uso_sigpac: 'MB', superficie: 1700, ...extra },
  geometry,
});

// PDF defectuoso a propósito: paginas = [[texto|[texto,x,y], ...], ...]
function pdfDefectuoso(paginas) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    paginas.forEach((lineas, indice) => {
      if (indice > 0) doc.addPage();
      lineas.forEach((linea, i) => {
        const [texto, x = 40, y = 60 + i * 18] = Array.isArray(linea) ? linea : [linea];
        doc.font('Helvetica').fontSize(11).text(texto, x, y, { lineBreak: false });
      });
    });
    doc.end();
  });
}
const codigos = defectos => defectos.map(d => d.codigo);

// Dossier real (fixture) sin cultivo declarado ni campana, fuentes 6-dic y
// PDF generado 25-dic: base sana para D07/D08/D14/D15/D30.
let dossierCache = null;
function dossierSano() {
  if (!dossierCache) {
    dossierCache = (async () => {
      const sig = analyzeSigpacFeatures([recinto(561, parcela), recinto(563, vecinoTocante, { uso_sigpac: 'TA', superficie: 9000 })], [], parcela, { fechaConsulta: '2026-12-06T10:00:00.000Z' });
      const analysis = {
        id: 'defectos-1', reference_catastral: '47173A01900561', parcel_reference: '47173A01900561',
        geometry_geojson: parcela, created_at: '2026-12-06T10:00:00.000Z',
        data: {
          parcelReference: '47173A01900561', dataVersion: 'v-defectos',
          cadastralUnits: [{ referenceCatastral: '47173A019005610000EE', propertyType: 'RU', use: 'Agrario', municipality: 'Torrescarcela', province: 'Valladolid', paraje: 'Cercas', polygon: '19', parcel: '561', surfaceM2: 0 }],
          constructions: [], subparcels: [{ code: '0', crop: 'MB', productiveIntensity: '00', surfaceM2: 1643 }],
          property: { landSurfaceM2: 1643 }, parcel: { areaM2: 1643, superficieGeometricaM2: 1650 },
          salida: {
            tipoSalida: 'dossier_sin_valor', finalidad: null, tipoSalidaEtiqueta: 'Dossier territorial sin valor',
            alcance: 'Dossier territorial sin valor: no contiene valoración, no es una tasación homologada y no se le pide finalidad financiera ni CEE.',
            cee: { estado: 'no_aplica', conclusion: 'CEE no aplicable a un dossier territorial sin valor.' },
          },
          sigpac: {
            status: 'ok', estado: sig.estado, queriedAt: '2026-12-06T10:00:00.000Z', fecha_consulta: '2026-12-06T10:00:00.000Z',
            campana: sig.campana, campana_etiqueta: sig.campana_etiqueta, recintos: sig.recintos,
            recintosCount: sig.recintos.length, candidatos_count: sig.candidatos_count,
            descartados: sig.descartados, tocantes: sig.tocantes, recinto_principal: sig.recinto_principal,
            cobertura: sig.cobertura, superficie_parcela_geometrica_m2: sig.superficie_parcela_geometrica_m2,
            cropDeclarationsCount: 0, sources: [], warnings: sig.avisos,
          },
          sources: [{ name: 'Catastro', service: 'Consulta', accessedAt: '2026-12-06T10:00:00.000Z', status: 'ok' }],
        },
      };
      const pdf = await buildCadastralPdf(analysis, {
        generatedAt: GENERATED_AT, informeId: 'INF-DEFECTOS',
        map: { estado: 'no_disponible', motivo: 'sin red en test de defectos', incompleto: true },
      });
      return { sig, pdf, ...verificarPdf(pdf, { etiqueta: 'dossier defectos' }) };
    })();
  }
  return dossierCache;
}

const testigoBase = (extra = {}) => ({
  id: 'A', precioTotal: 20000, superficieM2: 10000, fecha: '2026-01-01', tipoDato: 'transaccion',
  fuente: 'Escritura contrastada de prueba', municipio: 'Ejemplo', cultivo: 'Olivar', agua: 'secano',
  verificacion: 'verificada_documental', ...extra,
});
const cincoTestigos = () => [
  testigoBase({ id: 'A', precioTotal: 20000 }),
  testigoBase({ id: 'B', precioTotal: 20000, coeficientes: { agua: { valor: 1.5, justificacion: 'Secano frente a riego de apoyo (prueba)' } } }),
  testigoBase({ id: 'C', precioTotal: 40000 }),
  testigoBase({ id: 'D', precioTotal: 50000 }),
  testigoBase({ id: 'E', precioTotal: 100000 }),
];

// ---------- Presentación PDF ----------
test('D01 pagina en blanco/solo pie: el verificador la caza', async () => {
  const pdf = await pdfDefectuoso([[CUERPO, 'Página 1 de 2'], ['Página 2 de 2']]);
  assert.ok(codigos(detectarDefectosAceptacion(pdf)).includes('pagina_en_blanco_o_solo_pie'));
});

test('D02 texto fuera de margenes/cortado: el verificador lo caza por posiciones', async () => {
  const pdf = await pdfDefectuoso([[CUERPO, ['Texto que se sale por el borde derecho de la pagina', 585, 120], 'Página 1 de 1']]);
  assert.ok(codigos(detectarDefectosAceptacion(pdf)).includes('texto_fuera_de_margenes'));
});

test('D03 numeracion/total alterado al estampar pies: el verificador lo caza', async () => {
  const pdf = await pdfDefectuoso([[CUERPO, 'Página 1 de 5'], [CUERPO, 'Página 2 de 5']]);
  assert.ok(codigos(detectarDefectosAceptacion(pdf)).includes('numeracion_incorrecta'));
});

test('D04 filas truncadas/cabecera no repetida: cazado en defectuoso y ausente en el generador real (100 filas)', async () => {
  const filas = Array.from({ length: 30 }, (_, i) => `FILA-${String(i + 1).padStart(3, '0')}`);
  const defectuoso = await pdfDefectuoso([
    [CUERPO, 'REFERENCIA SIGPAC', ...filas.slice(0, 10), 'Página 1 de 3'],
    [...filas.slice(10, 20), 'Página 2 de 3'],
    [...filas.slice(20), 'Página 3 de 3'],
  ]);
  const { text, pageCount } = verificarPdf(defectuoso);
  const presentes = new Set(text.match(/FILA-\d{3}/g) || []);
  assert.ok(presentes.size < 100, 'el defecto inyectado trunca filas');
  assert.ok((text.match(/REFERENCIA SIGPAC/g) || []).length < pageCount, 'cabecera no repetida en el defectuoso');
  // El generador real conserva las 100 y repite cabecera:
  const recintos = Array.from({ length: 100 }, (_, i) => ({
    sigpacReference: `47/173/0/0/19/${561 + i}/1`, uso_sigpac: 'TA', useCode: 'TA',
    superficie_recinto_m2: 1643, superficie_recinto_fuente: 'atributo oficial SIGPAC',
    solape_m2: 1643 - i, solape_pct: 99, clasificacion: 'interseccion',
    es_principal: i === 0, campana: '2026', cultivo_declarado: 'TA', cropDeclarations: [],
  }));
  const pdf = await buildCadastralPdf({
    id: 'd04', reference_catastral: '47173A01900561', parcel_reference: '47173A01900561', geometry_geojson: parcela,
    data: {
      parcelReference: '47173A01900561',
      cadastralUnits: [{ referenceCatastral: '47173A019005610000EE', propertyType: 'RU', use: 'Agrario', municipality: 'Torrescarcela', province: 'Valladolid', polygon: '19', parcel: '561', surfaceM2: 0 }],
      constructions: [], subparcels: [], property: { landSurfaceM2: 1643 }, parcel: { areaM2: 1643 },
      sigpac: { status: 'ok', estado: 'correcto', queriedAt: '2026-12-25T00:00:00.000Z', fecha_consulta: '2026-12-25T00:00:00.000Z', campana: '2026', campana_etiqueta: 'Campaña 2026', recintos, recintosCount: 100, cropDeclarationsCount: 0, recinto_principal: { sigpacReference: '47/173/0/0/19/561/1', solape_m2: 1643, solape_pct: 100, superficie_recinto_m2: 1643 }, sources: [], warnings: [] },
      sources: [{ name: 'Catastro', service: 'Consulta', accessedAt: '2026-12-25T00:00:00.000Z', status: 'ok' }],
    },
  }, { generatedAt: GENERATED_AT, skipMap: true });
  const real = verificarPdf(pdf, { etiqueta: 'D04 real' });
  assert.deepEqual(real.fallos, []);
  for (let i = 0; i < 100; i++) assert.match(real.text, new RegExp(`47/173/0/0/19/${561 + i}/1`));
  assert.ok((real.text.match(/REFERENCIA SIGPAC/g) || []).length >= 2, 'cabecera repetida en el real');
});

// ---------- SIGPAC / mapa / afecciones ----------
test('D05 vecino SIGPAC sin area positiva no se presenta como intersectado ni aporta atributos', async () => {
  const { sig, text } = await dossierSano();
  assert.equal(sig.recintos.length, 1);
  assert.ok(sig.recintos.every(r => r.solape_m2 > 0));
  const fuera = [...sig.tocantes, ...sig.descartados];
  assert.ok(fuera.some(r => r.sigpacReference.endsWith('/19/563/1')));
  assert.ok(fuera.every(r => !('uso_sigpac' in r) && !('cultivo_declarado' in r)));
  assert.equal((text.match(/563\/1/g) || []).length, 1, 'el vecino solo aparece en detalle tecnico');
  assert.match(text, /DETALLE TÉCNICO SIGPAC: CANDIDATOS NO INTERSECTADOS/);
});

test('D06 principal es el de mayor solape aunque se liste despues y su referencia sea mayor', () => {
  const sig = analyzeSigpacFeatures(
    [recinto(561, mitadParcela), recinto(999, parcela)],
    [], parcela, { fechaConsulta: '2026-12-25T00:00:00.000Z' },
  );
  assert.equal(sig.recinto_principal.sigpacReference, '47/173/0/0/19/999/1');
  assert.ok(sig.recintos[0].solape_m2 >= sig.recintos[1].solape_m2, 'orden por solape descendente');
});

test('D07 uso SIGPAC no se presenta como cultivo declarado', async () => {
  const { sig, text } = await dossierSano();
  assert.equal(sig.recinto_principal.uso_sigpac, 'MB');
  assert.equal(sig.recinto_principal.cultivo_declarado, null, 'sin capa declarativa no se copia el uso');
  assert.match(text, /Uso SIGPAC:/);
  assert.match(text, /Cultivo declarado: (no disponible|no consta|sin declaraci)/i);
});

test('D08 campana/fecha ausente no se presenta como actual', async () => {
  const { sig, text } = await dossierSano();
  assert.equal(sig.campana, null);
  assert.match(sig.campana_etiqueta, /no identificada/);
  assert.match(text, /campaña no identificada/i);
  assert.doesNotMatch(text, /Campaña 2026/);
});

test('D09 mapa HTML de error, blanco o de otra geometria no se presenta como ortofoto valida', async () => {
  limpiarCacheMapaParcela();
  const respuestaMock = (buffer, { ok = true, status = 200, ct = 'image/png' } = {}) => ({
    ok, status, headers: { get: () => ct }, arrayBuffer: async () => buffer,
  });
  const html = await obtenerMapaParcela(parcela, {
    reintentos: 0,
    fetchImpl: async () => respuestaMock(Buffer.from('<html><body>error del servicio</body></html>'.repeat(100))),
  });
  assert.equal(html.estado, 'no_disponible');
  assert.equal(html.incompleto, true);
  const blanco = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(4096, 0xff)]);
  const uniforme = await obtenerMapaParcela(parcela, { reintentos: 0, fetchImpl: async () => respuestaMock(blanco) });
  assert.equal(uniforme.estado, 'no_disponible');
  // Imagen antigua de otra geometria: la clave de cache depende de la
  // geometria, asi que no se reutiliza para una parcela distinta.
  const otra = { type: 'Polygon', coordinates: [[[-4.25, 41.55], [-4.2495, 41.55], [-4.2495, 41.5504], [-4.25, 41.5504], [-4.25, 41.55]]] };
  assert.notEqual(hashGeometriaMapa(parcela, 'OI.OrthoimageCoverage', 1100, 760),
    hashGeometriaMapa(otra, 'OI.OrthoimageCoverage', 1100, 760));
  let llamadas = 0;
  const pngVariado = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) % 251))]);
  const fetchMock = async () => { llamadas++; return respuestaMock(pngVariado); };
  const m1 = await obtenerMapaParcela(parcela, { fetchImpl: fetchMock });
  const m2 = await obtenerMapaParcela(otra, { fetchImpl: fetchMock });
  assert.equal(m1.estado, 'correcto');
  assert.equal(m2.estado, 'correcto');
  assert.equal(llamadas, 2, 'otra geometria no reutiliza la imagen cacheada');
  limpiarCacheMapaParcela();
});

test('D10 afeccion no consultada no se presenta como inexistente', async () => {
  const resumen = resumenAfecciones([
    buildAfeccionCapa({ nombre: 'Red Natura 2000', estadoServicio: 'ok', elementos: [] }),
  ]);
  assert.match(resumen.resumen_alcance, /^Sin intersección detectada en las capas comprobadas: Red Natura 2000\.$/);
  assert.ok(resumen.no_comprobado.length >= 8, 'planeamiento, carreteras, etc. quedan como no comprobadas');
  const defectuoso = await pdfDefectuoso([[CUERPO, 'Sin afecciones en la finca. Todo correcto y libre de cargas.', 'Página 1 de 1']]);
  assert.ok(codigos(detectarDefectosAceptacion(defectuoso)).includes('ausencia_general_afecciones'));
});

test('D11 error de servicio no se convierte en negativo', () => {
  const caida = buildAfeccionCapa({
    nombre: 'DPH deslindado', fuente: 'MITECO SNCZI', estadoServicio: 'unavailable',
    elementos: [], error: 'HTTP 503 (mock)', fecha_consulta: '2026-12-25T00:00:00.000Z', areaParcelaM2: 1650,
  });
  assert.equal(caida.estado, 'no_disponible');
  assert.equal(caida.resultado, 'no_comprobado_por_fallo_de_capa');
  assert.equal(caida.solape_m2, null, 'sin dato, no cero');
  assert.match(caida.aviso, /no puede afirmarse ausencia/);
  const resumen = resumenAfecciones([
    buildAfeccionCapa({ nombre: 'Red Natura 2000', estadoServicio: 'ok', elementos: [] }), caida,
  ]);
  assert.match(resumen.resumen_alcance, /No puede afirmarse ausencia de afección/);
});

// ---------- Enlaces, anexos, superficies, fechas, testigos ----------
test('D12 enlace de Andalucia para Valladolid rechazado y cazado en PDF', async () => {
  assert.equal(isLinkAllowedForTerritory('https://www.juntadeandalucia.es/medioambiente', { province: 'Valladolid' }), false);
  const defectuoso = await pdfDefectuoso([[CUERPO, 'Cartografia: juntadeandalucia.es para esta parcela de Valladolid.', 'Página 1 de 1']]);
  assert.ok(codigos(detectarDefectosAceptacion(defectuoso, { provincia: 'Valladolid' })).includes('enlace_otra_comunidad'));
  const { pdf } = await dossierSano();
  assert.deepEqual(detectarDefectosAceptacion(pdf, { provincia: 'Valladolid', dossierSinValor: true }), []);
});

test('D13 anexos duplicados deduplicados y hash que no corresponde al archivo rechazado', () => {
  const doc = { title: 'Extracto', documentKind: 'derived_extract', sourceName: 'SIGPAC', accessedAt: '2026-12-06T10:00:00.000Z', campaign: '2026', sha256: 'a'.repeat(64), fileName: 'uno.geojson' };
  const dedupe = dedupeSourceDocuments([doc, { ...doc, fileName: 'otro-nombre.geojson' }, { ...doc, sha256: 'b'.repeat(64), title: 'Distinto' }]);
  assert.equal(dedupe.documents.length, 2);
  assert.equal(dedupe.duplicates.length, 1);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'defecto-d13-'));
  const registro = archivarInforme({
    directorio: dir, pdf: Buffer.from('%PDF-prueba-d13'),
    metadatos: { id: 'INF-D13', estado: 'emitido' }, snapshot: { x: 1 },
  });
  assert.equal(registro.hashSha256, hashPdf(Buffer.from('%PDF-prueba-d13')));
  fs.writeFileSync(registro.rutaPdf, Buffer.from('%PDF-manipulado-despues'));
  assert.throws(() => leerInformeArchivado(dir, 'INF-D13'), /SHA-256|hash|integridad/i);
});

test('D14 superficie construida no se confunde con superficie de parcela', async () => {
  const { text } = await dossierSano();
  assert.match(text, /SUPERFICIE DE PARCELA CATASTRAL 1\.643 m²/);
  assert.match(text, /SUPERFICIE CONSTRUIDA CATASTRAL 0 m² \(sin edificación catastral; no es la superficie de la parcela\)/);
  const contraste = contrasteSuperficies({ catastralM2: 1643, geometricaInspireM2: 1650, sigpacPrincipalM2: 1700, sigpacSolapeM2: 1640 });
  assert.equal(contraste.superficies[0].superficie_m2, 1643);
  const defectuoso = await pdfDefectuoso([[CUERPO, 'SUPERFICIE DE PARCELA CATASTRAL 0 m²', 'Página 1 de 1']]);
  assert.ok(codigos(detectarDefectosAceptacion(defectuoso, {
    textosProhibidos: [/SUPERFICIE DE PARCELA CATASTRAL 0 m²/],
  })).includes('texto_prohibido_presente'));
});

test('D15 fecha de generacion del PDF no se presenta como fecha de consulta', async () => {
  const { text } = await dossierSano();
  assert.match(text, /PDF generado el 25 de diciembre de 2026/);
  assert.match(text, /6 de diciembre de 2026/, 'la consulta conserva su fecha');
  assert.doesNotMatch(text, /FECHA DE CONSULTA[^A-Z]{0,40}25 de diciembre/i);
  assert.match(text, /FECHA DE VALORACIÓN No consta/);
});

test('D16 oferta no se presenta como compraventa y tipo inventado se rechaza', () => {
  const oferta = normalizarTestigo(testigoBase({ tipoDato: 'oferta', verificacion: 'oferta_sin_verificar' }), { fechaValoracion: '2026-01-01' });
  assert.equal(oferta.tipoDato, 'oferta');
  assert.equal(validarTestigo(testigoBase({ tipoDato: 'compraventa' }), { fechaValoracion: '2026-01-01' }).valido, false);
  const tabla = tablaComparacion({ testigos: [testigoBase({ tipoDato: 'oferta', verificacion: 'oferta_sin_verificar' })], fechaValoracion: '2026-01-01' });
  assert.ok(JSON.stringify(tabla).includes('oferta'), 'la tabla conserva el tipo oferta');
});

// ---------- Valoracion ----------
test('D17 coeficiente distinto de 1 sin justificacion bloquea el calculo', () => {
  assert.throws(() => calcularComparacion({
    testigos: [testigoBase({ coeficientes: { acceso: 1.1 } })], fechaValoracion: '2026-01-01',
  }), /sin justificación/);
  assert.throws(() => calcularComparacion({
    testigos: [testigoBase({ coeficientes: { agua: { valor: 0.8 } } })], fechaValoracion: '2026-01-01',
  }), /sin justificación/);
});

test('D18 atipico se marca pero no se elimina automaticamente', () => {
  const r = calcularComparacion({
    testigos: cincoTestigos(), fechaValoracion: '2026-01-01',
    superficieAdoptada: { m2: 20000, etiqueta: 'superficie de prueba' },
  });
  const e = r.filas.find(f => f.id === 'E');
  assert.equal(e.atipico, true);
  assert.equal(e.incluido, true);
  assert.equal(r.resultados.nIncluidos, 5);
  assert.equal(r.resultados.mediaPonderada, 4.8);
});

test('D19 capitalizacion sin tasa/renta trazable no da valor definitivo', () => {
  const vacia = calcularCapitalizacion({});
  assert.equal(vacia.valor, null);
  assert.equal(vacia.cerrable, false);
  const sinFuente = calcularCapitalizacion({
    partidas: [{ concepto: 'Arrendamiento', tipo: 'ingreso', importe: 6000, procedencia: 'Contrato de prueba' }],
    tasa: { porcentaje: 5 }, hipotesisRentaConstanteDeclarada: true,
  });
  assert.equal(sinFuente.estado, 'provisional');
  assert.equal(sinFuente.cerrable, false);
  assert.ok(sinFuente.faltas.some(f => /tasa/i.test(f)));
  const sinRenta = calcularCapitalizacion({
    tasa: { porcentaje: 5, fuente: 'Referencia de prueba' }, hipotesisRentaConstanteDeclarada: true,
  });
  assert.equal(sinRenta.valor, null);
});

test('D20 coste con vida util cero rechazado; elemento/residual duplicado deja provisional', () => {
  assert.throws(() => calcularCoste({
    elementos: [{ descripcion: 'Balsa', cantidad: 1, costeUnitario: 20000, edadAnios: 1, vidaUtilAnios: 0, fuenteCoste: 'Presupuesto de prueba' }],
  }), /vida útil debe ser > 0/);
  const elemento = { descripcion: 'Balsa', cantidad: 1, costeUnitario: 20000, edadAnios: 10, vidaUtilAnios: 50, residual: 1000, fuenteCoste: 'Presupuesto de prueba' };
  const duplicado = calcularCoste({
    elementos: [elemento, { ...elemento }],
    valorSueloDeclarado: { importe: 70000, fuente: 'Comparación de prueba' },
  });
  assert.equal(duplicado.estado, 'provisional');
  assert.equal(duplicado.cerrable, false);
  assert.ok(duplicado.faltas.some(f => /duplicado detectado/i.test(f)));
  const residualExcesivo = calcularCoste({
    elementos: [{ ...elemento, residual: 99999 }],
    valorSueloDeclarado: { importe: 70000, fuente: 'Comparación de prueba' },
  });
  assert.ok(residualExcesivo.avisos.some(a => /residual mayor/i.test(a)));
});

const metodosBase = () => ({
  comparacion: { estado: 'calculado', valorTotal: 96000, superficieM2: 20000, fechaDatos: '2026-01-01', hipotesis: '5 testigos de prueba' },
  capitalizacion: { estado: 'calculado', valorTotal: 96000, superficieM2: 20000, fechaDatos: '2026-01-01', hipotesis: 'Renta de prueba' },
  coste: { estado: 'calculado', valorTotal: 94500, superficieM2: 20000, fechaDatos: '2026-01-01', hipotesis: 'Elementos de prueba' },
});
const JUSTIFICACION = 'Adopción manual de prueba justificada por convergencia de métodos.';

test('D21 ningun metodo se convierte automaticamente en valor adoptado', () => {
  const r = reconciliar({ metodos: metodosBase() });
  assert.equal(r.valorAdoptado, null);
  assert.equal(r.puedeCerrar, false);
  assert.equal(r.mediaReferencia.esValorAdoptado, false);
  assert.match(r.mediaReferencia.etiqueta, /NO adoptada/);
  const comp = calcularComparacion({ testigos: cincoTestigos(), fechaValoracion: '2026-01-01', superficieAdoptada: { m2: 20000, etiqueta: 'prueba' } });
  assert.equal(comp.valorAdoptado, null);
  assert.throws(() => adoptarValor({ importe: 95500, metodos: metodosBase() }), /justificación/);
});

test('D22 cambio de superficie o de metodo marca revision sin cambiar el importe adoptado', () => {
  const adopcion = adoptarValor({
    importe: 95500, justificacion: JUSTIFICACION, fecha: '2026-01-01',
    superficieReferencia: { m2: 20000, etiqueta: 'superficie de prueba' }, metodos: metodosBase(),
  });
  const otraSuperficie = metodosBase();
  otraSuperficie.comparacion = { ...otraSuperficie.comparacion, superficieM2: 18000 };
  const revisionSuperficie = revisarAdopcion(adopcion, otraSuperficie);
  assert.equal(revisionSuperficie.adopcionPendienteRevision, true);
  assert.equal(revisionSuperficie.importeAdoptado, 95500);
  const otroValor = metodosBase();
  otroValor.coste = { ...otroValor.coste, valorTotal: 120000 };
  const r = reconciliar({ metodos: otroValor, valorAdoptado: adopcion });
  assert.equal(r.adopcionPendienteRevision, true);
  assert.equal(r.valorAdoptado.importe, 95500, 'el importe manual no se toca solo');
  assert.equal(r.puedeCerrar, false);
});

test('D23 finalidad no aprobada no se activa y el dossier no se bloquea por no tener valoracion', () => {
  for (const clave of ['particular', 'fiscal', 'judicial', 'expropiacion', 'hipotecaria']) {
    assert.equal(PLANTILLAS[clave].activada, false, clave);
  }
  const resuelta = resolverPlantilla({ tipoSalida: 'informe_valoracion', plantilla: 'judicial' });
  assert.equal(resuelta.clave, 'informe_valoracion', 'cae a la generica, no activa la legal');
  assert.match(resuelta.aviso, /no activada \(decisión D1/);
  const dossier = evaluarPlantilla({
    tipoSalida: 'dossier_sin_valor',
    contexto: { identificacion: true, geometria: true, mapa: true, sigpac: true },
  });
  assert.equal(dossier.estado, 'completo', 'sin valor ni CEE el dossier puede estar completo');
  assert.deepEqual(dossier.bloqueos, []);
});

// ---------- Archivo inmutable y firma ----------
test('D24 modificar el expediente no cambia el hash del informe emitido', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'defecto-d24-'));
  const pdfEmitido = Buffer.from('%PDF-emitido-original-d24');
  const registro = archivarInforme({
    directorio: dir, pdf: pdfEmitido,
    metadatos: { id: 'INF-D24-V1', estado: 'emitido', versionDatos: 'v1' },
    snapshot: { superficie: 1643 },
  });
  // El expediente cambia y se genera otra version enlazada:
  archivarInforme({
    directorio: dir, pdf: Buffer.from('%PDF-regenerado-con-otros-datos-d24'),
    metadatos: { id: 'INF-D24-V2', estado: 'emitido', version: 2, sustituyeA: 'INF-D24-V1', versionDatos: 'v2' },
    snapshot: { superficie: 2000 },
  });
  const antiguo = leerInformeArchivado(dir, 'INF-D24-V1');
  assert.equal(antiguo.hashSha256, registro.hashSha256);
  assert.ok(antiguo.pdf.equals(pdfEmitido));
  assert.equal(estadoInforme(dir, 'INF-D24-V1').estadoEfectivo, 'sustituido');
});

test('D25 la regeneracion no sobrescribe la version anterior', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'defecto-d25-'));
  archivarInforme({ directorio: dir, pdf: Buffer.from('%PDF-v1'), metadatos: { id: 'INF-D25', estado: 'emitido' } });
  assert.throws(() => archivarInforme({
    directorio: dir, pdf: Buffer.from('%PDF-sobreescrito'), metadatos: { id: 'INF-D25', estado: 'emitido' },
  }), /EEXIST/);
  assert.ok(leerInformeArchivado(dir, 'INF-D25').pdf.equals(Buffer.from('%PDF-v1')));
});

test('D26 firma impresa no se presenta como firma digital', async () => {
  assert.match(bloqueFirma(null).nota, /no es firma digital criptográfica/);
  assert.ok(bloqueFirma(null).lineas.some(l => /^Nombre: _+$/.test(l)), 'sin configurar, lineas en blanco');
  assert.ok(!bloqueFirma({ nombre: 'Persona de prueba' }).lineas.some(l => /colegiado/i.test(l)));
  const defectuoso = await pdfDefectuoso([[CUERPO, 'Firmado digitalmente con certificado digital válido y verificable.', 'Página 1 de 1']]);
  assert.ok(codigos(detectarDefectosAceptacion(defectuoso)).includes('firma_digital_prometida'));
  const { pdf } = await dossierSano();
  assert.ok(!codigos(detectarDefectosAceptacion(pdf)).includes('firma_digital_prometida'),
    'la nota honesta «no es firma digital» no se marca como promesa');
});

// ---------- Coherencia, red, matriz, control ----------
test('D27 cifras UI distintas de las del PDF en la misma version se cazan', async () => {
  const { row, calculations } = construirFixtureValoracion();
  const tabla = tablaComparacion(calculations.comparacion);
  assert.equal(tabla.resumen.valorTotalIndicativo ?? calculations.comparacion.valorTotalIndicativo, 96000);
  const pdf = await buildValuationPdf(row, [], { generatedAt: GENERATED_AT, informeId: 'INF-D27' });
  assert.deepEqual(detectarDefectosAceptacion(pdf, { textosEsperados: ['96.000', '94.500', '95.500'] }), []);
  // UI manipulada que dijera 97.000: el verificador exige la cifra y no esta.
  const defectos = detectarDefectosAceptacion(pdf, { textosEsperados: ['97.000'] });
  assert.ok(codigos(defectos).includes('cifra_o_texto_esperado_ausente'));
});

test('D28 la logica y el PDF corren sin servicios vivos (fetch que lanza)', async () => {
  const fetchOriginal = globalThis.fetch;
  let llamadas = 0;
  globalThis.fetch = async () => { llamadas++; throw new Error('red deshabilitada en test D28'); };
  try {
    const sig = analyzeSigpacFeatures([recinto(561, parcela)], [], parcela);
    assert.ok(sig.recinto_principal.solape_m2 > 0);
    assert.equal(calcularComparacion({ testigos: cincoTestigos(), fechaValoracion: '2026-01-01' }).valorAdoptado, null);
    assert.equal(calcularCapitalizacion({}).valor, null);
    assert.equal(calcularCoste({ elementos: [] }).valorTotal, null);
    assert.equal(reconciliar({ metodos: metodosBase() }).valorAdoptado, null);
    const { pdf } = await dossierSano(); // mapa no_disponible declarado, sin red
    assert.deepEqual(verificarPdf(pdf).fallos, []);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
  assert.equal(llamadas, 0, 'ningun calculo ni el PDF llamaron a la red');
});

// Matriz de tickets de ACEPTACION.md: un ticket sin evidencia no puede
// figurar «superado»; deben estar T01-T20 exactamente una vez.
function validarMatrizTickets(texto) {
  const defectos = [];
  const vistos = new Map();
  for (const linea of String(texto).split('\n')) {
    const m = linea.match(/^\|\s*(T\d{2})\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|/);
    if (!m) continue;
    const [, ticket, estado, evidencia] = m;
    if (vistos.has(ticket)) defectos.push(`${ticket} duplicado en la matriz`);
    vistos.set(ticket, { estado: estado.toLowerCase(), evidencia });
    if (/superado/.test(estado.toLowerCase())
      && (evidencia.trim().length < 12 || /sin evidencia|pendiente de ejecutar|no ejecutado/i.test(evidencia))) {
      defectos.push(`${ticket} marcado superado sin evidencia ejecutada`);
    }
  }
  for (let i = 1; i <= 20; i++) {
    const ticket = `T${String(i).padStart(2, '0')}`;
    if (!vistos.has(ticket)) defectos.push(`${ticket} ausente de la matriz`);
  }
  return defectos;
}

test('D29 ticket critico omitido o superado sin ejecutar se caza en la matriz', () => {
  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const aceptacion = fs.readFileSync(path.join(raiz, 'ACEPTACION.md'), 'utf8');
  assert.deepEqual(validarMatrizTickets(aceptacion), []);
  const matrizDefectuosa = [
    '| Ticket | Estado | Evidencia |',
    '| T01 | superado | sin evidencia |',
    '| T02 | superado | tests/x.test.js ejecutado |',
  ].join('\n');
  const defectos = validarMatrizTickets(matrizDefectuosa);
  assert.ok(defectos.some(d => /T01 marcado superado sin evidencia/.test(d)));
  assert.ok(defectos.some(d => /T20 ausente/.test(d)));
});

test('D30 parcela de control con testigos/rentas/valores inventados se caza; el dossier real no los contiene', async () => {
  const defectuoso = await pdfDefectuoso([[
    CUERPO,
    'VALOR ADOPTADO 50.000 EUR segun testigos de mercado y renta neta de 2.500 EUR.',
    'Página 1 de 1',
  ]]);
  assert.ok(codigos(detectarDefectosAceptacion(defectuoso, { dossierSinValor: true })).includes('valor_en_dossier_sin_valor'));
  const { pdf, text } = await dossierSano();
  assert.deepEqual(detectarDefectosAceptacion(pdf, { provincia: 'Valladolid', dossierSinValor: true }), []);
  assert.doesNotMatch(text, /VALOR ADOPTADO/);
});
