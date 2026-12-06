import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { safeDownloadName } from '../download-name.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('document centre exposes a private searchable library and PDF downloads', async () => {
  const [html, script, server] = await Promise.all([
    read('frontend/app/informes.html'),
    read('frontend/assets/js/informes.js'),
    read('server.js'),
  ]);
  assert.match(html, /data-reports-page/);
  assert.match(html, /\/assets\/js\/informes\.js/);
  assert.match(script, /fetch\('\/api\/reports'/);
  assert.match(script, /\/api\/reports\//);
  assert.match(server, /app\.get\('\/api\/reports', requireAuth/);
  assert.match(server, /app\.get\('\/api\/reports\/:id\/download', requireAuth/);
  assert.match(server, /WHERE r\.generated_by = \$1/);
});

test('PDF generation endpoints enforce analysis and valuation ownership', async () => {
  const server = await read('server.js');
  assert.match(server, /app\.get\('\/api\/cadastre\/analyses\/:id\/report\.pdf', requireAuth/);
  assert.match(server, /SELECT \* FROM cadastral_analyses WHERE id = \$1 AND created_by = \$2/);
  assert.match(server, /app\.get\('\/api\/valuations\/:id\/report\.pdf', requireAuth/);
  assert.match(server, /const row = await getValuationCase\(req, req\.params\.id\)/);
});

test('document registry migration is additive and retains legacy report rows', async () => {
  const schema = await read('schema.sql');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS cadastral_reports/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS generated_reports/);
  assert.match(schema, /report_type TEXT NOT NULL CHECK \(report_type IN \('cadastral', 'valuation'\)\)/);
  assert.doesNotMatch(schema, /^\s*(DROP|TRUNCATE|DELETE)\s+/im);
});

test('API image contains the PDF generators and dependency is locked', async () => {
  const [docker, pkg, lock] = await Promise.all([
    read('Dockerfile.api'), read('package.json'), read('package-lock.json'),
  ]);
  assert.match(docker, /server\.js schema\.sql seed-appraisals\.json cadastre\.js report\.js/);
  assert.match(docker, /COPY --chown=node:node valuation-engine \.\/valuation-engine/);
  assert.equal(JSON.parse(pkg).dependencies.pdfkit, '0.17.2');
  assert.equal(JSON.parse(lock).packages['node_modules/pdfkit'].version, '0.17.2');
});

test('document centre is reachable from all full workspace sidebars', async () => {
  for (const page of ['dashboard.html', 'analisis-catastral.html', 'expedientes.html', 'valoraciones.html']) {
    const html = await read(`frontend/app/${page}`);
    assert.match(html, /href="\/app\/informes\.html"/);
  }
});

test('download filenames are safe for HTTP headers', () => {
  const name = safeDownloadName('../bad\r\n\"name.pdf');
  assert.match(name, /^[a-zA-Z0-9._-]+\.pdf$/);
  assert.equal(safeDownloadName(''), 'informe.pdf');
  assert.equal(safeDownloadName('dossier-123'), 'dossier-123.pdf');
});


test('cadastral report action downloads the server PDF and records it in the document centre', async () => {
  const script = await read('frontend/assets/js/cadastre.js');
  assert.match(script, /\/api\/cadastre\/analyses\/\$\{encodeURIComponent\(currentAnalysisId\)\}\/report\.pdf/);
  assert.match(script, /URL\.createObjectURL\(blob\)/);
  assert.match(script, /generate-analysis-report/);
});

test('valuation screen exposes a working server-generated PDF download action', async () => {
  const [html, script] = await Promise.all([read('frontend/app/valoraciones.html'), read('frontend/assets/js/valuaciones.js')]);
  assert.match(html, /id="download-valuation-report"/);
  assert.match(script, /\/api\/valuations\/\$\{encodeURIComponent\(current\.id\)\}\/report\.pdf/);
  assert.match(script, /URL\.createObjectURL\(blob\)/);
});


test('cadastral PDF focuses on agrarian evidence and contains no urban-planning section', async () => {
  const report = await read('report.js');
  assert.match(report, /Información agraria y SIGPAC/);
  assert.match(report, /ALCANCE DE LA INFORMACIÓN AGRARIA/);
  assert.doesNotMatch(report, /Planeamiento y clasificación del suelo|LECTURA URBANÍSTICA|fetchPlanningMap/);
});
