import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { safeDownloadName } from '../download-name.js';
import { buildCadastralPdf, buildLotPdf } from '../report.js';
import { geometryPolygonRings } from '../cadastre.js';
import { buildValuationPdf } from '../valuation-engine/report.js';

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
  assert.match(server, /const isAdmin = req\.session\.user\.role === 'admin' \|\| req\.session\.user\.role === 'guest';[\s\S]{0,180}SELECT \* FROM cadastral_analyses WHERE id = \$1/);
  assert.match(server, /SELECT \* FROM cadastral_analyses WHERE id = \$1 AND created_by = \$2/);
  assert.match(server, /app\.get\('\/api\/valuations\/:id\/report\.pdf', requireAuth/);
  assert.match(server, /const row = await getValuationCase\(req, req\.params\.id\)/);
});

test('API startup serializes concurrent schema migrations with a session advisory lock', async () => {
  const server = await read('server.js');
  assert.match(server, /const migrationClient = await pool\.connect\(\)/);
  assert.match(server, /pg_advisory_lock\(\$1::bigint\)/);
  assert.match(server, /pg_advisory_unlock\(\$1::bigint\)/);
  assert.match(server, /migrationClient\.release\(\)/);
});

test('document registry migration is additive and retains legacy report rows', async () => {
  const schema = await read('schema.sql');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS cadastral_reports/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS generated_reports/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS source_documents/);
  assert.match(schema, /'official_original', 'derived_extract'/);
  assert.match(schema, /report_type TEXT NOT NULL CHECK \(report_type IN \('cadastral', 'valuation', 'lot'\)\)/);
  assert.match(schema, /ADD CONSTRAINT generated_reports_report_type_check CHECK \(report_type IN \('cadastral', 'valuation', 'lot'\)\)/);
  assert.doesNotMatch(schema, /^\s*(DROP TABLE|TRUNCATE|DELETE FROM)\s+/im);
});

test('API image contains the PDF generators and dependency is locked', async () => {
  const [docker, pkg, lock] = await Promise.all([
    read('Dockerfile.api'), read('package.json'), read('package-lock.json'),
  ]);
  assert.match(docker, /server\.js schema\.sql seed-appraisals\.json cadastre\.js[\s\S]*source-metadata\.js source-documents\.js pre-tasar\.js report\.js download-name\.js/);
  assert.match(docker, /COPY --chown=node:node valuation-engine \.\/valuation-engine/);
  assert.equal(JSON.parse(pkg).dependencies.pdfkit, '0.17.2');
  assert.equal(JSON.parse(lock).packages['node_modules/pdfkit'].version, '0.17.2');
});

test('source document API is authenticated, owner-scoped and exposes official resources', async () => {
  const server = await read('server.js');
  assert.match(server, /app\.get\('\/api\/source-documents\/resources', requireAuth/);
  assert.match(server, /app\.get\('\/api\/source-documents', requireAuth/);
  assert.match(server, /app\.post\('\/api\/cadastre\/analyses\/:id\/source-documents\/sigpac', requireAuth/);
  assert.match(server, /app\.get\('\/api\/source-documents\/:id\/download', requireAuth/);
  assert.match(server, /app\.post\('\/api\/cadastre\/analyses\/:id\/source-documents\/sigpac-original', requireAuth/);
  assert.match(server, /app\.post\('\/api\/cadastre\/analyses\/:id\/source-documents\/catastro-gml', requireAuth/);
  assert.match(server, /restoreMissingDerivedSourceDocument/);
  assert.match(server, /item.downloadAvailable = true/);
  assert.match(server, /attachSourceDocuments\(\{ id: row\.analysis_id, created_by: row\.analysis_created_by/);
  assert.match(server, /sd\.created_by = \$1 AND ca\.created_by = \$1/);
  assert.match(server, /resolveSourceDocumentPath\(SOURCE_DOCUMENTS_DIR, document\.storage_key\)/);
  assert.match(server, /actualHash !== document\.sha256/);
});

test('document centre exposes source evidence and original publisher links', async () => {
  const [html, script, docker, compose, guide] = await Promise.all([
    read('frontend/app/informes.html'), read('frontend/assets/js/informes.js'),
    read('Dockerfile.api'), read('docker-compose.yml'), read('EASYPANEL.md'),
  ]);
  assert.match(html, /data-source-documents-list/);
  assert.match(html, /data-source-resources/);
  assert.match(script, /\/api\/source-documents/);
  assert.match(script, /Descargar GML Catastro/);
  assert.match(script, /PDF consulta Catastro/);
  assert.match(script, /PDF SIGPAC/);
  assert.match(script, /Descargar extracto/);
  assert.match(script, /Conservar original FEGA/);
  assert.match(script, /data-save-sigpac-original/);
  assert.match(script, /downloadAvailable !== false/);
  assert.match(script, /Archivo no conservado en almacenamiento/);
  assert.match(script, /Descargar original/);
  assert.match(script, /data-show-source-map/);
  assert.match(script, /OI.OrthoimageCoverage/);
  assert.match(html, /data-source-map/);
  assert.match(html, /leaflet.js/);
  assert.match(docker, /source-documents\.js/);
  assert.match(compose, /source_documents:\/app\/data\/source-documents/);
  assert.match(guide, /SOURCE_DOCUMENTS_DIR/);
  assert.match(guide, /volumen persistente independiente/);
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
  assert.match(script, /\/api\/cadastre\/analyses\/\$\{encodeURIComponent\(entityId\)\}\/report\.pdf/);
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


test('agrarian lot PDFs are generated from owned member analyses and registered for the document library', async () => {
  const [server, report, html, script] = await Promise.all([
    read('server.js'), read('report.js'), read('frontend/app/informes.html'), read('frontend/assets/js/informes.js'),
  ]);
  assert.match(server, /app\.get\('\/api\/cadastre\/lots\/:id\/report\.pdf', requireAuth/);
  assert.match(server, /buildLotPdf\(lot, documentedMembers\)/);
  assert.match(server, /members\.map\(member => attachSourceDocuments\(member, req\.session\.user\.id\)\)/);
  assert.match(server, /\[reportId, 'lot', lot\.id/);
  assert.match(server, /LEFT JOIN cadastral_lots l ON r\.report_type = 'lot'/);
  assert.match(report, /export async function buildLotPdf/);
  assert.match(report, /Composición del lote agrario/);
  assert.match(report, /Documentación original y anexos de fuente/);
  assert.match(report, /EXTRACTO TÉCNICO DERIVADO/);
  assert.match(report, /PORTALES Y DESCARGAS OFICIALES/);
  assert.match(report, /SALIDAS GRÁFICAS OFICIALES SIGPAC \(PDF\)/);
  assert.match(report, /Generar \/ descargar salida gráfica oficial en PDF/);
  assert.match(report, /Descargar original oficial FEGA/);
  assert.match(report, /item.documentKind === 'official_original' \? item.sourceUrl : item.officialUrl/);
  const valuationReport = await read('valuation-engine/report.js');
  assert.match(valuationReport, /Descargar original oficial FEGA/);
  assert.match(valuationReport, /Documentación original y fuentes oficiales/);
  assert.match(valuationReport, /EXTRACTO TÉCNICO DERIVADO/);
  assert.match(valuationReport, /SALIDAS GRÁFICAS OFICIALES SIGPAC \(PDF\)/);
  assert.match(valuationReport, /Presupuestos agrarios por cultivo y campaña/);
  assert.match(valuationReport, /Renta neta media por campaña/);
  assert.match(valuationReport, /unitValueEurHa/);
  assert.match(html, /option value="lot"/);
  assert.match(html, /data-report-stat="lot"/);
  assert.match(script, /Informe de lote agrario/);
});

test('lot report button downloads the server-generated PDF instead of printing a browser-only page', async () => {
  const script = await read('frontend/assets/js/cadastre.js');
  assert.match(script, /\/api\/cadastre\/lots\/\$\{encodeURIComponent\(entityId\)\}\/report\.pdf/);
  assert.match(script, /generate-lot-report/);
});


test('agrarian dossier, lot and valuation PDF generators return valid PDF documents', async () => {
  const members = [
    { id: 'a', reference_catastral: 'RC-A', parcel_reference: 'P-A', data: { cadastralUnits: [{ propertyType: 'RU', municipality: 'Campo', province: 'Almería' }], subparcels: [{ code: 'A', crop: 'Olivar', surfaceM2: 4000 }] } },
    { id: 'b', reference_catastral: 'RC-B', parcel_reference: 'P-B', data: { cadastralUnits: [{ propertyType: 'RU', municipality: 'Campo', province: 'Almería' }], subparcels: [{ code: 'B', crop: 'Almendro', surfaceM2: 6000 }] } },
  ];
  const [cadastral, lot, valuation] = await Promise.all([
    buildCadastralPdf({ id: 'a', reference_catastral: 'RC-A', parcel_reference: 'P-A', data: { cadastralUnits: [], sources: [], sigpac: { recintos: [{ sigpacReference: '30/30/0/0/45/9/1' }] } }, geometry_geojson: null }),
    buildLotPdf({ id: 'lot', lot_type: 'cadastral', name: 'Lote agrario', area_m2: 10000, geometry_geojson: null, data: {} }, members),
    buildValuationPdf({ id: 'v', reference_catastral: 'RC-A', status: 'draft', analysis_data: { initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'sin_edificacion', estadoCee: 'no_aplica' }, cadastralUnits: [], subparcels: [], sigpac: { recintos: [{ sigpacReference: '30/30/0/0/45/9/1' }] } }, data: { surfaceM2: 4000 }, calculations: {} }, []),
  ]);
  for (const pdf of [cadastral, lot, valuation]) assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.match(cadastral.toString('latin1'), /sigpac-hubcloud\.es\/salidasgraficassigpac/);
  assert.match(valuation.toString('latin1'), /sigpac-hubcloud\.es\/salidasgraficassigpac/);
});


test('valuation PDF generation persists current editor fields before requesting the PDF', async () => {
  const script = await read('frontend/assets/js/valuaciones.js');
  assert.match(script, /function buildValuationPayload\(\)/);
  assert.match(script, /cropBudgets,\s*comparables,/);
  assert.match(script, /async function saveCurrentValuation\(\)/);
  const saveIndex = script.indexOf('await saveCurrentValuation();', script.indexOf("$('#download-valuation-report')"));
  const pdfIndex = script.indexOf('/api/valuations/${encodeURIComponent(current.id)}/report.pdf');
  assert.ok(saveIndex >= 0 && pdfIndex > saveIndex, 'save must complete before the PDF endpoint is requested');
});


test('legacy urban records remain readable but cannot be grouped into lots or exported as agrarian PDFs', async () => {
  const server = await read('server.js');
  assert.match(server, /function isAgrarianAnalysisData\(data = \{\}\)/);
  assert.match(server, /rows\.some\(row => !isAgrarianAnalysisData\(row\.data\)\).*nuevo lote/);
  assert.match(server, /if \(!isAgrarianAnalysisData\(row\.data\)\) return res\.status\(409\)/);
  assert.match(server, /app\.get\('\/api\/valuations\/:id\/report\.pdf'[\s\S]*?isAgrarianAnalysisData\(row\.analysis_data\)/);
  const valuationReadRoute = server.slice(server.indexOf("app.get('/api/valuations/:id'"), server.indexOf("app.get('/api/valuations/:id/report.pdf'"));
  assert.doesNotMatch(valuationReadRoute, /isAgrarianAnalysisData/);
  assert.match(server, /members\.some\(member => !isAgrarianAnalysisData\(member\.data\)\)/);
});


test('document library labels historical out-of-scope records as read-only and hides agrarian PDF downloads', async () => {
  const [server, script] = await Promise.all([read('server.js'), read('frontend/assets/js/informes.js')]);
  assert.match(server, /AS "outOfScope"/);
  assert.match(script, /report\.outOfScope === true/);
  assert.match(script, /Solo consulta | no se regenera como informe agrario/);
  assert.match(script, /const download = outOfScope \? '<span class=/);
});


test('lot map overlay normalizes Polygon and MultiPolygon GeoJSON coordinate nesting', () => {
  const ring = [[-2.5, 36.8], [-2.4, 36.8], [-2.4, 36.9], [-2.5, 36.8]];
  const polygon = { type: 'Polygon', coordinates: [ring] };
  const multiPolygon = { type: 'MultiPolygon', coordinates: [[ring], [ring]] };
  assert.deepEqual(geometryPolygonRings(polygon), [[ring]]);
  assert.deepEqual(geometryPolygonRings(multiPolygon), [[ring], [ring]]);
  for (const polygonRings of geometryPolygonRings(polygon)) {
    assert.ok(polygonRings[0].every(point => Array.isArray(point) && point.length === 2));
  }
});