import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeTasacionInputs } from '../pre-tasar.js';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const server = await read('../server.js');
const bloqueT10 = server.slice(server.indexOf('const DOSSIER_ONLY'), server.indexOf('\nfunction normalizedUsername'));
const servidor = new Function('normalizeTasacionInputs',
  bloqueT10 + '\nreturn { DOSSIER_ONLY, DOSSIER_ONLY_MESSAGE, normalizeAssumptionsWithSalida, buildSalidaPayload };'
)(normalizeTasacionInputs);

test('gate activo por defecto y mensaje claro sin prometer homologación', () => {
  assert.match(server, /process\.env\.TASACIONES_DOSSIER_ONLY \?\? '1'/);
  assert.match(servidor.DOSSIER_ONLY_MESSAGE, /solo dossier territorial/);
  assert.match(servidor.DOSSIER_ONLY_MESSAGE, /no están activados/);
  assert.match(servidor.DOSSIER_ONLY_MESSAGE, /históricos se conservan/);
});

test('gate rechaza informe_valoracion y finalidades hipotecaria/ECO/otra con 422', () => {
  for (const initialAssumptions of [
    { tipoSalida: 'informe_valoracion', finalidad: 'hipotecaria' },
    { tipoSalida: 'informe_valoracion', finalidad: 'eco805' },
    { finalidad: 'hipotecaria' },
    { finalidad: 'eco805' },
    { finalidad: 'otra' },
  ]) {
    assert.throws(
      () => servidor.normalizeAssumptionsWithSalida({ initialAssumptions }, true),
      (error) => error.status === 422 && /solo dossier territorial/.test(error.message),
      JSON.stringify(initialAssumptions));
  }
  const ok = servidor.normalizeAssumptionsWithSalida(
    { initialAssumptions: { tipoSalida: 'dossier_sin_valor', estadoConstruccion: 'desconocido' } }, true);
  assert.equal(ok.initialAssumptions.tipoSalida, 'dossier_sin_valor');
  assert.equal(ok.initialAssumptions.finalidad, null);
  assert.equal(ok.initialAssumptions.estadoCee, 'no_aplica');
});

test('gate presenta análisis histórico de informe como dossier sin mutar datos', () => {
  const data = { constructions: [], initialAssumptions: { tipoSalida: 'informe_valoracion', finalidad: 'hipotecaria', estadoCee: 'registrado' } };
  const salida = servidor.buildSalidaPayload(data, true);
  assert.equal(salida.tipoSalida, 'dossier_sin_valor');
  assert.equal(salida.finalidad, null);
  assert.equal(salida.cee.estado, 'no_aplica');
  assert.equal(salida.cee.pedirCee, false);
  // El dato histórico de origen no se toca.
  assert.equal(data.initialAssumptions.tipoSalida, 'informe_valoracion');
  // Con gate desactivado (despliegue futuro) la lógica T10 sigue viva.
  assert.equal(servidor.buildSalidaPayload(data, false).tipoSalida, 'informe_valoracion');
});

test('rutas de valoración y expedientes bloqueadas; lectura histórica conservada', () => {
  for (const route of [
    /app\.post\('\/api\/valuations', requireAuth, dossierOnlyBlock/,
    /app\.put\('\/api\/valuations\/:id', requireAuth, dossierOnlyBlock/,
    /app\.get\('\/api\/valuations\/:id\/report\.pdf', requireAuth, dossierOnlyBlock/,
    /app\.post\('\/api\/appraisals', requireAuth, dossierOnlyBlock/,
    /app\.patch\('\/api\/appraisals\/:id', requireAuth, dossierOnlyBlock/,
    /app\.delete\('\/api\/appraisals\/:id', requireAuth, requireAdmin, dossierOnlyBlock/,
  ]) assert.match(server, route);
  assert.match(server, /DOSSIER_ONLY && report\.report_type === 'valuation'/);
  assert.match(server, /result\.rows\.filter\(row => row\.reportType !== 'valuation'\)/);
  assert.match(server, /valoraciones: DOSSIER_ONLY \? 0 :/);
  assert.match(server, /dossierOnly: DOSSIER_ONLY/);
  // GET histórico sigue existiendo (solo consulta autenticada).
  assert.match(server, /app\.get\('\/api\/valuations', requireAuth, async/);
  assert.match(server, /app\.get\('\/api\/appraisals', requireAuth, async/);
});

test('UI desplegada sin enlaces ni selectores de valoración/finalidad/CEE', async () => {
  const [dashboard, analisis, expedientes, informes, valoraciones] = await Promise.all([
    read('../frontend/app/dashboard.html'), read('../frontend/app/analisis-catastral.html'),
    read('../frontend/app/expedientes.html'), read('../frontend/app/informes.html'),
    read('../frontend/app/valoraciones.html'),
  ]);
  for (const html of [dashboard, analisis, expedientes, informes]) {
    assert.doesNotMatch(html, /href="\/app\/valoraciones\.html"/);
  }
  assert.doesNotMatch(dashboard, /data-stat="valoraciones"/);
  assert.doesNotMatch(analisis, /value="informe_valoracion"|value="hipotecaria"|value="eco805"|<select id="tasacion-finalidad"|<select id="tasacion-cee"/);
  assert.match(analisis, /type="hidden" id="tasacion-tipo-salida"[^>]*value="dossier_sin_valor"/);
  assert.doesNotMatch(informes, /option value="valuation"|data-report-stat="valuation"|Ir a valoraciones/);
  assert.doesNotMatch(expedientes, /name="valuation"|Valoración inicial|data-appraisal-form/);
  assert.match(valoraciones, /Valoración no activada/);
  assert.doesNotMatch(valoraciones, /valuaciones\.js/);
});

test('Dockerfile.api incluye módulos del dossier y gate por defecto, sin secretos', async () => {
  const dockerfile = await read('../Dockerfile.api');
  assert.match(dockerfile, /TASACIONES_DOSSIER_ONLY=1/);
  for (const mod of ['mapa-parcela.js', 'plantillas-informe.js', 'informe-archivo.js']) {
    assert.match(dockerfile, new RegExp(mod.replace('.', '\\.')));
  }
  assert.ok(dockerfile.indexOf('COPY --chown=node:node valuation-engine') < dockerfile.indexOf('CMD ['),
    'valuation-engine debe copiarse antes de CMD');
  assert.doesNotMatch(dockerfile, /COPY[^\n]*\.env/);
});
