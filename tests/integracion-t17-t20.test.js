// Integración T17-T20 + evidencia T02-T13 sobre el cableado entre bloques:
// server(salida) -> análisis (SIGPAC/afecciones/contraste/mapa) -> PDF,
// plantillas por finalidad, archivo inmutable y aceptación fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCadastralPdf } from '../report.js';
import { buildValuationPdf } from '../valuation-engine/report.js';
import { verificarPdf } from '../pdf-texto.js';
import { PLANTILLAS, PLANTILLAS_VERSION, evaluarPlantilla, estadoDocumento } from '../plantillas-informe.js';
import { archivarInforme, leerInformeArchivado, estadoInforme, bloqueFirma, hashPdf } from '../informe-archivo.js';
import { analyzeSigpacFeatures } from '../sigpac.js';
import { buildAfeccionCapa, resumenAfecciones, contrasteSuperficies } from '../territorial.js';
import { dedupeSourceDocuments, isLinkAllowedForTerritory } from '../source-documents.js';
import { generarAceptacion, construirFixtureValoracion } from '../scripts/aceptacion-tasaciones.mjs';

const GENERATED_AT = '2026-12-25T02:36:00.000Z';
// Parcela cuadrada ~40x40 m y recinto que la cubre + vecino que solo toca.
const parcela = { type: 'Polygon', coordinates: [[[-4.2600, 41.5500], [-4.2595, 41.5500], [-4.2595, 41.5504], [-4.2600, 41.5504], [-4.2600, 41.5500]]] };
const recinto561 = { type: 'Feature', properties: { provincia: 47, municipio: 173, agregado: 0, zona: 0, poligono: 19, parcela: 561, recinto: 1, uso_sigpac: 'MB', superficie: 1700, campana: 2026 }, geometry: parcela };
const vecino563 = { type: 'Feature', properties: { provincia: 47, municipio: 173, agregado: 0, zona: 0, poligono: 19, parcela: 563, recinto: 1, uso_sigpac: 'TA', superficie: 9000 }, geometry: { type: 'Polygon', coordinates: [[[-4.2595, 41.5500], [-4.2590, 41.5500], [-4.2590, 41.5504], [-4.2595, 41.5504], [-4.2595, 41.5500]]] } };
const cultivo561 = { type: 'Feature', properties: { provincia: 47, municipio: 173, agregado: 0, zona: 0, poligono: 19, parcela: 561, recinto: 1, parc_producto: 'MB', exp_ano: 2026 }, geometry: parcela };

function dossierFixture(overrides = {}) {
  const sigpacAnalisis = analyzeSigpacFeatures([recinto561, vecino563], [cultivo561], parcela, { fechaConsulta: '2026-12-25T00:00:00.000Z' });
  return {
    id: 'analisis-1', reference_catastral: '47173A01900561', parcel_reference: '47173A01900561',
    geometry_geojson: parcela, created_at: '2026-12-20T10:00:00.000Z',
    data: {
      parcelReference: '47173A01900561', dataVersion: 'v-datos-7',
      cadastralUnits: [{ referenceCatastral: '47173A019005610000EE', propertyType: 'RU', use: 'Agrario', municipality: 'Torrescarcela', province: 'Valladolid', paraje: 'Cercas', polygon: '19', parcel: '561', surfaceM2: 0 }],
      constructions: [], subparcels: [{ code: '0', crop: 'MB', productiveIntensity: '00', surfaceM2: 1643 }],
      property: { landSurfaceM2: 1643 },
      parcel: { areaM2: 1643, superficieGeometricaM2: 1650 },
      initialAssumptions: { tipoSalida: 'dossier_sin_valor', finalidad: null, estadoConstruccion: 'sin_edificacion', estadoCee: 'no_aplica' },
      salida: {
        tipoSalida: 'dossier_sin_valor', finalidad: null, tipoSalidaEtiqueta: 'Dossier territorial sin valor',
        alcance: 'Dossier territorial sin valor: no contiene valoración, no es una tasación homologada y no se le pide finalidad financiera ni CEE.',
        cee: { estado: 'no_aplica', conclusion: 'CEE no aplicable a un dossier territorial sin valor.' },
      },
      sigpac: {
        status: 'ok', estado: sigpacAnalisis.estado, queriedAt: '2026-12-25T00:00:00.000Z',
        fecha_consulta: '2026-12-25T00:00:00.000Z', campana: sigpacAnalisis.campana,
        campana_etiqueta: sigpacAnalisis.campana_etiqueta, recintos: sigpacAnalisis.recintos,
        recintosCount: sigpacAnalisis.recintos.length, candidatos_count: sigpacAnalisis.candidatos_count,
        descartados: sigpacAnalisis.descartados, tocantes: sigpacAnalisis.tocantes,
        recinto_principal: sigpacAnalisis.recinto_principal, cobertura: sigpacAnalisis.cobertura,
        superficie_parcela_geometrica_m2: sigpacAnalisis.superficie_parcela_geometrica_m2,
        cropDeclarationsCount: 1, sources: [], warnings: sigpacAnalisis.avisos,
      },
      territorial: {
        terrain: { status: 'ok', resolutionM: 5, sampledCells: 66, elevationM: { min: 881, mean: 881.07, max: 881.71 }, slopeDegrees: { mean: 1.19, max: 4.94 }, aspectDirection: 'NW', aspectDegrees: 293.7, samplingMethod: 'celdas cuyo centro cae dentro de la parcela', source: { name: 'IGN MDT', service: 'WCS MDT', accessedAt: '2026-12-25T00:00:00.000Z', status: 'ok' } },
        protectedAreas: {
          status: 'partial', estado: 'parcial', intersections: [],
          afecciones: [
            buildAfeccionCapa({ nombre: 'Red Natura 2000', fuente: 'MITECO WFS', estadoServicio: 'ok', elementos: [{ clasificacion: 'proximo', solape_m2: null, distancia_min_m: 120.4, longitud_m: 0 }], version_capa: 'rn2000_2024', fecha_consulta: '2026-12-25T00:00:00.000Z', areaParcelaM2: 1650 }),
            buildAfeccionCapa({ nombre: 'Dominio público hidráulico (DPH) deslindado', fuente: 'MITECO SNCZI', estadoServicio: 'unavailable', elementos: [], error: 'HTTP 503 de prueba', fecha_consulta: '2026-12-25T00:00:00.000Z', areaParcelaM2: 1650 }),
          ],
          layers: [],
        },
      },
      sources: [{ name: 'Catastro', service: 'Consulta', accessedAt: '2026-12-25T00:00:00.000Z', status: 'ok' }],
      ...overrides,
    },
  };
}
const mapaFalso = () => {
  // PNG 1x1 válido no basta para pdfkit con tamaño: se usa un PNG mínimo real
  // generado por el propio pdfkit en otros tests; aquí basta el estado
  // no_disponible para el camino incompleto y un buffer PNG de 1100x760 no
  // es necesario: el mapa correcto se prueba en aceptación viva.
  return { estado: 'no_disponible', motivo: 'sin red en test', incompleto: true, centroide: { lon: -4.25975, lat: 41.5502, crs: 'EPSG:4326' }, escala_texto: '1:2.000', atribucion: '© IGN/CNIG — Ortofotografía PNOA' };
};

test('T05/T06: principal 561/1 por mayor solape, vecino tocante fuera y sin atributos atribuidos', () => {
  const analisis = analyzeSigpacFeatures([recinto561, vecino563], [cultivo561], parcela, { fechaConsulta: '2026-12-25T00:00:00.000Z' });
  assert.equal(analisis.recinto_principal.sigpacReference, '47/173/0/0/19/561/1');
  assert.ok(analisis.recinto_principal.solape_m2 > 0);
  assert.ok(analisis.recinto_principal.solape_pct > 90);
  assert.equal(analisis.recintos.length, 1);
  assert.equal(analisis.recintos[0].uso_sigpac, 'MB');
  assert.equal(analisis.recintos[0].cultivo_declarado, 'MB');
  assert.equal(analisis.campana, '2026');
  const fuera = [...analisis.tocantes, ...analisis.descartados];
  assert.ok(fuera.some(item => item.sigpacReference.endsWith('/19/563/1')));
  assert.ok(fuera.every(item => !('uso_sigpac' in item) && !('cultivo_declarado' in item)));
  assert.ok(analisis.cobertura.cobertura_pct > 90);
  assert.ok(analisis.cobertura.superficie_no_cubierta_m2 >= 0);
});

test('cableado dossier: salida/CEE, principal destacado, afecciones por capa, no comprobado, glosario y sin adopción', async () => {
  const pdf = await buildCadastralPdf(dossierFixture(), { generatedAt: GENERATED_AT, map: mapaFalso(), informeId: 'INF-PRUEBA-1' });
  const { text, uris, fallos } = verificarPdf(pdf, { etiqueta: 'dossier cableado' });
  assert.deepEqual(fallos, []);
  assert.match(text, /Dossier agrario informativo sin valor/);
  assert.match(text, /Tipo de salida: Dossier territorial sin valor/);
  assert.match(text, /CEE no aplicable a un dossier territorial sin valor/);
  assert.match(text, /RECINTO PRINCIPAL: 47\/173\/0\/0\/19\/561\/1/);
  assert.match(text, /561\/1 \(recinto principal\)/);
  assert.match(text, /Uso SIGPAC:/);
  assert.match(text, /Cultivo declarado:/);
  assert.match(text, /Campaña 2026/);
  assert.match(text, /Suma de solapes SIGPAC/);
  assert.match(text, /no una unión geométrica/);
  assert.match(text, /DETALLE TÉCNICO SIGPAC: CANDIDATOS NO INTERSECTADOS/);
  assert.match(text, /563\/1/); // solo en detalle técnico
  assert.equal((text.match(/563\/1/g) || []).length, 1);
  assert.match(text, /Red Natura 2000/);
  assert.match(text, /120,4 m/); // distancia mínima de la capa próxima
  assert.match(text, /No comprobado por fallo de la capa/);
  assert.match(text, /AFECCIONES NO COMPROBADAS EN ESTE DOSSIER/);
  assert.match(text, /Planeamiento urbanístico/);
  assert.match(text, /DPH: Dominio público hidráulico/);
  assert.match(text, /ZFP: Zona de flujo preferente/);
  assert.match(text, /q100:/);
  assert.match(text, /INF-PRUEBA-1/);
  assert.match(text, /BORRADOR \/ INCOMPLETO/); // mapa no disponible + capa caída
  assert.doesNotMatch(text, /VALOR ADOPTADO/);
  assert.doesNotMatch(text, /andaluc/i);
  assert.ok(uris.every(uri => !/andaluc/i.test(uri)));
  // Relieve redondeado sin centésimas (T09): 1,19° -> 1,2°
  assert.match(text, /1,2°/);
  assert.doesNotMatch(text, /1,19°/);
  // Contraste: principal SIGPAC y solape, no suma de vecinos (1700, no 10700)
  assert.match(text, /Superficie del recinto SIGPAC principal 1\.700 m²/);
  assert.doesNotMatch(text, /10\.700 m²/);
});

test('T08/T09: resumen de afecciones honesto y contraste con umbral sin corregir datos', () => {
  const resumen = resumenAfecciones([
    buildAfeccionCapa({ nombre: 'Red Natura 2000', estadoServicio: 'ok', elementos: [] }),
    buildAfeccionCapa({ nombre: 'DPH', estadoServicio: 'unavailable', elementos: [], error: 'caída' }),
  ]);
  assert.match(resumen.resumen_alcance, /No puede afirmarse ausencia de afección/);
  assert.ok(resumen.no_comprobado.length >= 8);
  const contraste = contrasteSuperficies({ catastralM2: 1643, geometricaInspireM2: 1800, sigpacPrincipalM2: 1641, sigpacSolapeM2: 1640 });
  assert.equal(contraste.aviso_revision, true);
  assert.match(contraste.aviso, /no se declara automáticamente/);
  assert.equal(contraste.superficies[0].superficie_m2, 1643); // catastral intacta
});

test('T17: solo dossier e informe genérico activados; legales preparadas no activadas (D1)', () => {
  assert.equal(PLANTILLAS.dossier_sin_valor.activada, true);
  assert.equal(PLANTILLAS.informe_valoracion.activada, true);
  for (const clave of ['particular', 'fiscal', 'judicial', 'expropiacion', 'hipotecaria']) {
    assert.equal(PLANTILLAS[clave].activada, false, clave);
    assert.equal(PLANTILLAS[clave].pendienteDecision, 'D1');
    assert.equal(PLANTILLAS[clave].version, PLANTILLAS_VERSION);
  }
  const bloqueado = evaluarPlantilla({ tipoSalida: 'informe_valoracion', plantilla: 'fiscal', contexto: {} });
  assert.equal(bloqueado.esBorrador, true);
  assert.ok(bloqueado.bloqueos.some(b => /no activada \(D1/.test(b)));
  assert.equal(bloqueado.clave, 'informe_valoracion'); // cae a genérica
  const completo = evaluarPlantilla({
    tipoSalida: 'dossier_sin_valor',
    contexto: { identificacion: true, geometria: true, mapa: true, sigpac: true },
  });
  assert.equal(completo.estado, 'completo');
  assert.deepEqual(completo.bloqueos, []);
});

test('T10: estado derivado mapea a tipoSalida sin romperlo; defecto seguro dossier', () => {
  assert.equal(estadoDocumento({}).clave, 'valoracion_pendiente');
  assert.equal(estadoDocumento({ tipoSalida: 'dossier_sin_valor', documento: 'dossier' }).clave, 'dossier_informativo');
  assert.equal(estadoDocumento({ tipoSalida: 'informe_valoracion', documento: 'dossier' }).clave, 'informe_territorial_agrario');
  assert.equal(estadoDocumento({ tipoSalida: 'informe_valoracion', valorAdoptado: 95500, justificacion: 'justificado' }).clave, 'tasacion_con_valor_adoptado');
  assert.equal(estadoDocumento({ tipoSalida: 'informe_valoracion', valorAdoptado: 95500 }).clave, 'valoracion_pendiente');
});

test('T18: archivo inmutable, sobrescritura rechazada, regenerar enlaza y hash antiguo intacto', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'informe-archivo-'));
  const pdf1 = await buildCadastralPdf(dossierFixture(), { generatedAt: GENERATED_AT, map: mapaFalso(), informeId: 'INF-TEST-V1' });
  const registro1 = archivarInforme({
    directorio: dir, pdf: pdf1,
    metadatos: { id: 'INF-TEST-V1', referencia: '47173A01900561', tipoSalida: 'dossier_sin_valor', versionDatos: 'v1', versionPlantilla: PLANTILLAS_VERSION, plantilla: 'dossier_sin_valor', estado: 'emitido' },
    snapshot: { superficie: 1643 },
  });
  assert.equal(registro1.hashSha256, hashPdf(pdf1));
  assert.throws(() => archivarInforme({
    directorio: dir, pdf: pdf1,
    metadatos: { id: 'INF-TEST-V1', estado: 'emitido' },
  }), /EEXIST/);
  // Cambia el expediente y se regenera: versión nueva enlazada, antigua intacta.
  const cambiado = dossierFixture();
  cambiado.data.parcel = { areaM2: 2000 };
  const pdf2 = await buildCadastralPdf(cambiado, { generatedAt: GENERATED_AT, map: mapaFalso(), informeId: 'INF-TEST-V2' });
  archivarInforme({
    directorio: dir, pdf: pdf2,
    metadatos: { id: 'INF-TEST-V2', version: 2, sustituyeA: 'INF-TEST-V1', tipoSalida: 'dossier_sin_valor', versionDatos: 'v2', versionPlantilla: PLANTILLAS_VERSION, plantilla: 'dossier_sin_valor', estado: 'emitido' },
    snapshot: { superficie: 2000 },
  });
  const antiguo = leerInformeArchivado(dir, 'INF-TEST-V1');
  assert.equal(antiguo.hashSha256, registro1.hashSha256);
  assert.ok(antiguo.pdf.equals(pdf1));
  assert.equal(estadoInforme(dir, 'INF-TEST-V1').estadoEfectivo, 'sustituido');
  assert.equal(estadoInforme(dir, 'INF-TEST-V2').estadoEfectivo, 'emitido');
  // Firma: sin configurar líneas en blanco; con colegiado solo si se configura.
  assert.ok(bloqueFirma(null).lineas.some(l => /^Nombre: _+$/.test(l)));
  assert.ok(!bloqueFirma({ nombre: 'Persona de prueba' }).lineas.some(l => /colegiado/i.test(l)));
  assert.ok(bloqueFirma({ nombre: 'Persona de prueba', colegiado: '0000' }).lineas.some(l => /N\.º de colegiado: 0000/.test(l)));
  assert.match(bloqueFirma(null).nota, /no es firma digital/);
});

test('T02/T03: fechas separadas sin inventar y enlaces por territorio/dedupe', async () => {
  const fixture = dossierFixture();
  fixture.data.sources = [{ name: 'Catastro', service: 'Consulta', accessedAt: '2026-12-06T10:00:00.000Z', status: 'ok' }];
  fixture.data.sigpac.queriedAt = '2026-12-06T10:00:00.000Z';
  fixture.data.sigpac.fecha_consulta = '2026-12-06T10:00:00.000Z';
  const pdf = await buildCadastralPdf(fixture, { generatedAt: GENERATED_AT, map: mapaFalso() });
  const { text } = verificarPdf(pdf);
  assert.match(text, /PDF generado el 25 de diciembre de 2026/);
  assert.match(text, /Versión de datos: v-datos-7/);
  assert.match(text, /FECHA DE VALORACIÓN No consta \(este dossier no contiene valoración\)/);
  assert.equal(isLinkAllowedForTerritory('https://www.juntadeandalucia.es/x', { province: 'Valladolid' }), false);
  assert.equal(isLinkAllowedForTerritory('https://www.juntadeandalucia.es/x', { province: 'Almería' }), true);
  const doc = { title: 'Extracto', documentKind: 'derived_extract', sourceName: 'SIGPAC', accessedAt: '2026-12-06T10:00:00.000Z', campaign: '2026', sha256: 'a'.repeat(64), fileName: 'uno.geojson' };
  const dedupe = dedupeSourceDocuments([doc, { ...doc, fileName: 'otro-nombre.geojson' }, { ...doc, sha256: 'b'.repeat(64), title: 'Extracto distinto' }]);
  assert.equal(dedupe.documents.length, 2);
  assert.equal(dedupe.duplicates.length, 1);
});

test('T20 fixture: cifras coherentes con cálculo independiente y PDF completo etiquetado PRUEBA', async () => {
  const { row, calculations } = construirFixtureValoracion();
  // Cálculo independiente a mano:
  assert.equal(calculations.comparacion.valorTotalIndicativo, ((2 + 3 + 4 + 5 + 10) / 5) * 20000);
  assert.equal(calculations.capitalizacion.valor, (6000 - 50 * 12 - 600) / 0.05);
  assert.deepEqual(calculations.capitalizacion.sensibilidad.map(s => s.tasaPct), [4, 4.5, 5, 5.5, 6]);
  assert.equal(calculations.costeDetallado.valorTotal, (20000 * (1 - 10 / 50) + 1000) + (2 * 5000 * (1 - 5 / 20)) + 70000);
  assert.equal(calculations.reconciliacion.valorAdoptado.importe, 95500);
  assert.equal(calculations.reconciliacion.puedeCerrar, true);
  const pdf = await buildValuationPdf(row, [], { generatedAt: GENERATED_AT, informeId: 'INF-FIXTURE-TEST' });
  const { text, fallos } = verificarPdf(pdf, { etiqueta: 'fixture' });
  assert.deepEqual(fallos, []);
  assert.match(text, /PRUEBA/);
  assert.match(text, /96\.000/);
  assert.match(text, /94\.500/);
  assert.match(text, /95\.500/);
  assert.match(text, /Atípico \(incluido/);
  assert.match(text, /Otra finalidad \(fixture sintético de prueba\)/);
  assert.match(text, /no implica conformidad con la Orden ECO\/805\/2003/i);
  assert.match(text, /BLOQUE DE FIRMA/);
  assert.match(text, /Nombre: _+/);
  assert.doesNotMatch(text, /BORRADOR \/ INCOMPLETO/);
});

test('T19/T20 aceptación sin red: genera ambos PDF verificados en directorio temporal', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aceptacion-'));
  const resultado = await generarAceptacion({ directorioSalida: dir, vivo: false });
  assert.deepEqual(resultado.fallos, []);
  assert.ok(resultado.dossier.paginas > 0 && resultado.fixture.paginas > 0);
  assert.ok(fs.existsSync(resultado.dossier.rutaPdf) && fs.existsSync(resultado.dossier.rutaTxt));
  assert.ok(fs.existsSync(resultado.fixture.rutaPdf) && fs.existsSync(resultado.fixture.rutaTxt));
  assert.match(fs.readFileSync(resultado.fixture.rutaTxt, 'utf8'), /SHA-256: [0-9a-f]{64}/);
  // Sin red el dossier declara parcial/no comprobado, nunca un negativo.
  const textoDossier = fs.readFileSync(resultado.dossier.rutaTxt, 'utf8');
  assert.match(textoDossier, /BORRADOR \/ INCOMPLETO/);
});

test('T14/T15: duplicado de partida deja capitalización provisional; coste sin elementos no genera valor', async () => {
  const { calcularCapitalizacion } = await import('../valuation-engine/capitalizacion.js');
  const { calcularCoste } = await import('../valuation-engine/coste.js');
  const dup = calcularCapitalizacion({
    partidas: [
      { concepto: 'Arrendamiento', tipo: 'ingreso', importe: 6000, procedencia: 'Contrato de prueba' },
      { concepto: 'Arrendamiento', tipo: 'ingreso', importe: 6000, procedencia: 'Contrato de prueba' },
    ],
    tasa: { porcentaje: 5, fuente: 'Fuente de prueba' }, hipotesisRentaConstanteDeclarada: true,
  });
  assert.equal(dup.estado, 'provisional');
  assert.ok(dup.faltas.some(f => /duplicada detectada/i.test(f)));
  const sinElementos = calcularCoste({ elementos: [] });
  assert.equal(sinElementos.estado, 'no_disponible');
  assert.equal(sinElementos.valorTotal, null);
  assert.equal(sinElementos.valorMejorasDepreciado, null);
});
