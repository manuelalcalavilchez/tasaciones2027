import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../frontend/app/analisis-catastral.html', import.meta.url), 'utf8');
const cadastreScript = await readFile(new URL('../frontend/assets/js/cadastre.js', import.meta.url), 'utf8');
const valuationScript = await readFile(new URL('../frontend/assets/js/valuaciones.js', import.meta.url), 'utf8');
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const apiDockerfile = await readFile(new URL('../Dockerfile.api', import.meta.url), 'utf8');

test('analysis form is fixed to rural/agrarian valuation and exposes the initial document assumptions', () => {
  assert.match(html, /type="hidden"[^>]*id="tasacion-tipo"[^>]*value="rural"/);
  assert.doesNotMatch(html, /Urbano|urbano|residencial|terciario/);
  assert.match(html, /id="tasacion-finalidad"/);
  assert.match(html, /id="tasacion-estado-construccion"/);
  assert.match(html, /id="tasacion-cee"/);
  assert.match(html, /id="tasacion-cee-fecha"/);
  assert.match(html, /id="tasacion-cee-calificacion-energia"/);
  assert.match(html, /id="tasacion-cee-calificacion-emisiones"/);
});

test('analysis save persists type and initial assumptions, then automatically requests pre-valuation validation', () => {
  assert.match(cadastreScript, /tipo_tasacion: 'rural'/);
  assert.match(cadastreScript, /initialAssumptions:[\s\S]*?finalidad:[\s\S]*?estadoConstruccion:[\s\S]*?estadoCee:[\s\S]*?ceeFechaRegistro:[\s\S]*?ceeCalificacionEnergia:[\s\S]*?ceeCalificacionEmisiones:/);
  assert.match(cadastreScript, /\/api\/validations\/pre-tasar\?analysisId=/);
  assert.match(cadastreScript, /loadPreTasacion\(currentAnalysisId/);
  assert.match(cadastreScript, /pre-tasar-blocked-notice/);
  assert.match(html, /id="save-tasacion-assumptions"/);
  assert.match(html, /id="tasacion-assumptions-summary"/);
  assert.match(cadastreScript, /renderTasacionAssumptionsSummary/);
  assert.match(cadastreScript, /\/api\/cadastre\/analyses\/\$\{encodeURIComponent\(currentAnalysisId\)\}\/assumptions/);
});

test('server validates ownership and enforces the same gate before creating a valuation case', () => {
  assert.match(server, /app\.put\('\/api\/cadastre\/analyses\/:id\/assumptions'[\s\S]*?existing\.data\?\.tipo_tasacion[\s\S]*?fuera del ámbito agrario[\s\S]*?jsonb_set\(jsonb_set\(COALESCE\(data/);
  assert.match(server, /app\.get\('\/api\/validations\/pre-tasar'[\s\S]*?getOwnedAnalysis\(req, analysisId\)[\s\S]*?validatePreTasacion/);
  assert.match(server, /app\.post\('\/api\/valuations'[\s\S]*?validatePreTasacion\(analysis\.data \|\| \{\}\)[\s\S]*?if \(!validation\.ok\) return res\.status\(422\)/);
  assert.match(server, /app\.put\('\/api\/valuations\/:id'[\s\S]*?validatePreTasacion\(row\.analysis_data \|\| \{\}\)[\s\S]*?if \(!validation\.ok\) return res\.status\(422\)/);
});

test('valuation screen shows the specific CEE/document blockers returned by the API', () => {
  assert.match(valuationScript, /error\.validation=data\.validation/);
  assert.match(valuationScript, /e\.validation\?\.blocked\?\.length/);
});

test('API Docker image copies the new pre-valuation validation module', () => {
  assert.match(apiDockerfile, /source-metadata\.js pre-tasar\.js/);
});


test('legacy urban records are clearly read-only and excluded from agrarian valuation selection', () => {
  assert.match(cadastreScript, /Histórico fuera del ámbito agrario · solo consulta/);
  assert.match(cadastreScript, /const outOfScope = Boolean\(row\.tipoTasacion && String\(row\.tipoTasacion\)\.toLowerCase\(\) !== 'rural'\)/);
  assert.match(valuationScript, /rows\.filter\(r=>!r\.tipoTasacion \|\| String\(r\.tipoTasacion\)\.toLowerCase\(\)==='rural'\)/);
  assert.match(valuationScript, /editor\.querySelectorAll\('input,textarea,select,button'\).*control\.disabled=outOfScope/);
});
