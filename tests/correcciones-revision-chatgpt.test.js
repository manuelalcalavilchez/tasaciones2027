// Correcciones de la revisión de evidencia (ChatGPT):
// 1) Solape SIGPAC 1.640 vs 1.639: doble redondeo en el contraste
//    (1.639,49 -> 1.639,5 -> 1.640) frente al redondeo directo del resto.
// 2) Fórmula de pesos corrupta en PDF: «Σ» no existe en WinAnsi/Helvetica.
// 3) T13: tabla de testigos homogeneizados también en navegador, misma
//    fuente (calculations.comparacion) que el PDF, excluidos con motivo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { contrasteSuperficies } from '../territorial.js';
import { formatEsNumber } from '../source-metadata.js';
import { buildCadastralPdf } from '../report.js';
import { buildValuationPdf } from '../valuation-engine/report.js';
import { FORMULA_PESO } from '../valuation-engine/comparacion.js';
import { verificarPdf } from '../pdf-texto.js';
import { construirFixtureValoracion } from '../scripts/aceptacion-tasaciones.mjs';

test('corrección 1a: contraste no pre-redondea a 0,1 m² (sin doble redondeo)', () => {
  const r = contrasteSuperficies({
    catastralM2: 1643, geometricaInspireM2: 1643.92,
    sigpacPrincipalM2: 1641.37, sigpacSolapeM2: 1639.49,
  });
  const solape = r.superficies.find((s) => s.clave === 'sigpac_solape');
  assert.equal(solape.superficie_m2, 1639.49);
  // Un único redondeo de presentación desde el valor crudo: 1.639, no 1.640.
  assert.equal(formatEsNumber(solape.superficie_m2), '1.639');
  assert.equal(solape.diferencia_m2, null);
  assert.match(r.nota, /sin redondeo intermedio/);
});

test('corrección 1b: dossier con contraste guardado antiguo lee el mismo solape en todas las secciones', async () => {
  const recinto = {
    sigpacReference: '47/173/0/0/19/561/1', es_principal: true, clasificacion: 'interseccion',
    uso_sigpac: null, useCode: null, useDescription: null,
    cultivo_declarado: null, cropDeclarations: [], campana: null, campana_recinto: null,
    superficie_recinto_m2: 1641.37, superficie_recinto_fuente: 'calculada desde geometría SIGPAC',
    solape_m2: 1639.49, solape_pct: 99.73,
  };
  const analysis = {
    id: 'analisis-correccion-solape', reference_catastral: '47173A01900561',
    parcel_reference: '47173A01900561',
    geometry_geojson: { type: 'Polygon', coordinates: [[[-4.3743, 41.4786], [-4.3739, 41.4786], [-4.3739, 41.479], [-4.3743, 41.479], [-4.3743, 41.4786]]] },
    created_at: '2026-12-20T10:00:00.000Z',
    data: {
      parcelReference: '47173A01900561', dataVersion: 'v-correccion',
      cadastralUnits: [{ referenceCatastral: '47173A019005610000EE', propertyType: 'RU', use: 'Agrario', municipality: 'Torrescarcela', province: 'Valladolid', paraje: 'Cercas', polygon: '19', parcel: '561', surfaceM2: 0 }],
      constructions: [], subparcels: [{ code: '0', crop: 'MB', productiveIntensity: '00', surfaceM2: 1643 }],
      property: { landSurfaceM2: 1643 }, parcel: { areaM2: 1643, superficieGeometricaM2: 1643.92 },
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
        recintos: [recinto], recintosCount: 1, candidatos_count: 1,
        descartados: [], tocantes: [], no_calculables: [], residuales: [],
        recinto_principal: { ...recinto },
        cobertura: { superficie_parcela_geometrica_m2: 1643.92, solape_total_m2: 1639.49, cobertura_pct: 99.73, superficie_no_cubierta_m2: 4.43, metodo: 'área geodésica de la intersección' },
        cropDeclarationsCount: 0, sources: [], warnings: [],
      },
      // Contraste guardado con el defecto antiguo: solape ya redondeado a
      // 0,1 m² (1.639,5), que al presentar daba 1.640.
      contrasteSuperficies: {
        superficies: [
          { clave: 'catastral', nombre: 'Superficie catastral', superficie_m2: 1643, diferencia_m2: null, diferencia_pct_vs_catastral: null, fuente: 'Catastro', metodo: 'Atributo oficial.' },
          { clave: 'geometrica_inspire', nombre: 'Superficie geométrica INSPIRE', superficie_m2: 1643.9, diferencia_m2: 0.9, diferencia_pct_vs_catastral: 0.1, fuente: 'INSPIRE', metodo: 'Área geodésica.' },
          { clave: 'sigpac_principal', nombre: 'Superficie del recinto SIGPAC principal', superficie_m2: 1641.4, diferencia_m2: -1.6, diferencia_pct_vs_catastral: -0.1, fuente: 'SIGPAC', metodo: 'Geometría del recinto.' },
          { clave: 'sigpac_solape', nombre: 'Solape SIGPAC principal ∩ parcela', superficie_m2: 1639.5, diferencia_m2: -3.5, diferencia_pct_vs_catastral: -0.2, fuente: 'Cálculo propio', metodo: 'Intersección geométrica.' },
        ],
        nota: 'Nota guardada antigua.', aviso: null,
      },
      territorial: {
        terrain: { status: 'unavailable', warning: 'Relieve no disponible en el test.' },
        protectedAreas: { status: 'ok', estado: 'correcto', intersections: [], layers: [], afecciones: [] },
      },
      sources: [{ name: 'Catastro', service: 'Consulta', accessedAt: '2026-12-25T00:00:00.000Z', status: 'ok' }],
    },
  };
  const pdf = await buildCadastralPdf(analysis, {
    generatedAt: '2026-12-25T02:36:00.000Z', skipMap: true, informeId: 'INF-CORRECCION-SOLAPE',
  });
  const { text } = verificarPdf(pdf, { etiqueta: 'corrección solape' });
  assert.doesNotMatch(text, /1\.640 m²/, 'ninguna sección puede leer 1.640 m²');
  const lecturas = text.match(/1\.639 m²/g) || [];
  assert.ok(lecturas.length >= 3,
    `resumen/contraste/tabla/conclusión deben leer 1.639 m² (lecturas: ${lecturas.length})`);
  assert.match(text, /Suma de solapes SIGPAC/);
  assert.doesNotMatch(text, /Revisar: Superficie del recinto SIGPAC principal difiere/);
  assert.doesNotMatch(text, /Cobertura SIGPAC calculada/);
});

test('corrección 2: fórmula de normalización de pesos legible y completa en el PDF', async () => {
  assert.match(FORMULA_PESO,
    /peso normalizado = peso bruto \/ suma de pesos brutos de los testigos incluidos/);
  assert.doesNotMatch(FORMULA_PESO, /Σ|peso_bruto/);
  const { row } = construirFixtureValoracion();
  const pdf = await buildValuationPdf(row, [], {
    generatedAt: '2026-12-25T02:36:00.000Z', informeId: 'INF-CORRECCION-FORMULA',
  });
  const { text } = verificarPdf(pdf, { etiqueta: 'corrección fórmula' });
  assert.match(text,
    /peso normalizado = peso bruto \/ suma de pesos brutos de los testigos incluidos/);
  assert.doesNotMatch(text, /Σ|peso_bruto/);
});

test('corrección 3: T13 tabla de testigos en navegador desde la misma fuente que el PDF', async () => {
  const [html, script] = await Promise.all([
    readFile(new URL('../frontend/app/valoraciones.html', import.meta.url), 'utf8'),
    readFile(new URL('../frontend/assets/js/valuaciones.js', import.meta.url), 'utf8'),
  ]);
  // Gate dossier-only: la página desplegada es aviso de no activado y no
  // carga la tabla; renderTestigos queda dormido en valuaciones.js y el
  // fixture sigue probando la misma fuente que el PDF.
  assert.match(html, /Valoración no activada/);
  assert.doesNotMatch(html, /id="testigos-rows"|valuaciones\.js/);
  assert.match(script, /function renderTestigos\(calculations\)/);
  assert.match(script, /calculations\?\.comparacion/);
  assert.match(script, /Excluido: \$\{fila\.motivoExclusion/);
  assert.match(script, /Atípico \(incluido\)/);
  // Fixture PRUEBA: 5 incluidos (cifras intactas) + 1 excluido con motivo.
  const { calculations } = construirFixtureValoracion();
  assert.equal(calculations.comparacion.resultados.nIncluidos, 5);
  assert.equal(calculations.comparacion.resultados.nExcluidos, 1);
  assert.equal(calculations.comparacion.valorTotalIndicativo, 96000);
  const excluido = calculations.comparacion.filas.find((f) => f.excluido);
  assert.equal(excluido.id, 'F');
  assert.match(excluido.motivoExclusion, /Duplicado del testigo A/);
  assert.equal(excluido.pesoPct, 0);
});
