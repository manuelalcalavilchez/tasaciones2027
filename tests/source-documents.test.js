import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  OFFICIAL_SOURCE_RESOURCES,
  buildSigpacFeatureCollection,
  buildSigpacGraphicalPdfUrl,
  persistSigpacExtractDocument,
  persistOfficialSigpacMunicipalityOriginal,
  persistOfficialCadastralGml,
  restoreMissingDerivedSourceDocument,
  resolveSourceDocumentPath,
} from '../source-documents.js';

const polygon = {
  type: 'Polygon',
  coordinates: [[[-2.5, 36.8], [-2.4, 36.8], [-2.4, 36.9], [-2.5, 36.8]]],
};
const analysis = {
  id: 'analysis-123',
  reference_catastral: '04000A00100001',
  parcel_reference: 'PARCEL-1',
  data: {
    sigpac: {
      campaign: 'Campaña 2026',
      queriedAt: '2026-12-05T10:00:00.000Z',
      sources: [{
        name: 'Servicio OGC API SIGPAC consultado',
        url: 'https://sigpac-hubcloud.es/ogcapi/collections/recintos',
        datasetDate: 'Campaña 2026',
        license: 'CC BY 4.0',
        attribution: 'FEGA / SIGPAC',
      }],
      recintos: [
        { sigpacReference: '04/001/0/0/1/1/1', geometry: polygon, useCode: 'OL', cropDeclarations: [{ productCode: 'OL', campaignYear: 2026 }] },
        { sigpacReference: '04/001/0/0/1/1/2', geometry: null, useCode: 'TA' },
      ],
    },
  },
};

test('SIGPAC graphical PDF URLs accept only seven numeric recinto components', () => {
  assert.equal(buildSigpacGraphicalPdfUrl('30/30/0/0/45/9/1'), 'https://sigpac-hubcloud.es/salidasgraficassigpac/?recinto/30/30/0/0/45/9/1');
  assert.equal(buildSigpacGraphicalPdfUrl('30:30:0:0:45:9:1'), 'https://sigpac-hubcloud.es/salidasgraficassigpac/?recinto/30/30/0/0/45/9/1');
  assert.equal(buildSigpacGraphicalPdfUrl('30/30/0/0/45/9'), null);
  assert.equal(buildSigpacGraphicalPdfUrl('30/30/0/0/45/x/1'), null);
  assert.equal(buildSigpacGraphicalPdfUrl('https://evil.example/30/30/0/0/45/9/1'), null);
});

test('official source catalogue distinguishes downloadable datasets, viewers and portals', () => {
  const sigpac = OFFICIAL_SOURCE_RESOURCES.filter(item => item.category === 'SIGPAC');
  assert.ok(sigpac.some(item => item.availability === 'official-download'));
  assert.ok(sigpac.some(item => item.availability === 'official-viewer'));
  assert.ok(sigpac.some(item => item.availability === 'official-pdf-service' && item.formats.includes('PDF')));
  assert.ok(OFFICIAL_SOURCE_RESOURCES.some(item => item.category === 'Catastro' && item.formats.includes('PDF')));
  assert.ok(OFFICIAL_SOURCE_RESOURCES.some(item => item.category === 'Medio ambiente'));
});

test('SIGPAC GeoJSON extract contains only valid parcel geometries and is explicitly not an official original', () => {
  const collection = buildSigpacFeatureCollection(analysis);
  assert.equal(collection.type, 'FeatureCollection');
  assert.equal(collection.features.length, 1);
  assert.equal(collection.features[0].properties.sigpacReference, '04/001/0/0/1/1/1');
  assert.equal(collection.metadata.documentKind, 'derived_extract');
  assert.equal(collection.metadata.isOfficialOriginal, false);
  assert.equal(collection.metadata.campaign, '2026');
  assert.match(collection.metadata.notice, /No es el fichero original/);
  assert.equal(buildSigpacFeatureCollection({ data: { sigpac: { recintos: [] } } }), null);
});

test('persists immutable SIGPAC extract with a verifiable SHA-256 and deduplicates identical content', async () => {
  const storageDir = await mkdtemp(path.join(os.tmpdir(), 'tasaciones-source-docs-'));
  const calls = [];
  let stored = null;
  const pool = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('SELECT id, analysis_id')) {
        return stored ? { rowCount: 1, rows: [stored] } : { rowCount: 0, rows: [] };
      }
      if (sql.includes('INSERT INTO source_documents')) {
        stored = {
          id: params[0], analysisId: params[1], title: params[4], documentKind: 'derived_extract',
          fileName: params[8], mimeType: 'application/geo+json', byteLength: params[10],
          sha256: params[11], campaign: params[12], datasetDate: params[13],
          accessedAt: params[14], sourceUrl: params[6], officialUrl: params[7],
          license: params[15], attribution: params[16],
        };
        return { rowCount: 1, rows: [stored] };
      }
      throw new Error('Unexpected SQL in test double');
    },
  };
  try {
    const first = await persistSigpacExtractDocument({ analysis, userId: 7, pool, storageDir });
    assert.equal(first.documentKind, 'derived_extract');
    assert.match(first.sha256, /^[a-f0-9]{64}$/);
    const file = resolveSourceDocumentPath(storageDir, calls[1].params[9]);
    const bytes = await readFile(file);
    assert.equal(bytes.length, first.byteLength);
    assert.match(bytes.toString('utf8'), /"isOfficialOriginal": false/);
    const second = await persistSigpacExtractDocument({ analysis, userId: 7, pool, storageDir });
    assert.equal(second.id, first.id);
    assert.equal(calls.filter(call => call.sql.includes('INSERT INTO source_documents')).length, 1);
  } finally {
    await rm(storageDir, { recursive: true, force: true });
  }
});

test('source document path resolver rejects traversal and malformed storage keys', () => {
  assert.equal(resolveSourceDocumentPath('C:/safe/docs', '../secret.geojson'), null);
  assert.equal(resolveSourceDocumentPath('C:/safe/docs', 'not-a-uuid.geojson'), null);
  assert.match(resolveSourceDocumentPath('C:/safe/docs', '123e4567-e89b-12d3-a456-426614174000.geojson'), /123e4567-e89b-12d3-a456-426614174000\.geojson$/);
  assert.match(resolveSourceDocumentPath('C:/safe/docs', '123e4567-e89b-12d3-a456-426614174000.zip'), /123e4567-e89b-12d3-a456-426614174000\.zip$/);
  assert.equal(resolveSourceDocumentPath('C:/safe/docs', '123e4567-e89b-12d3-a456-426614174000.exe'), null);
});

test('source document persistence does not silently classify a missing geometry as a downloadable original', async () => {
  assert.equal(buildSigpacFeatureCollection({ id: 'empty', data: { sigpac: { recintos: [{ geometry: null }] } } }), null);
});


test('preserves the official FEGA municipal GeoPackage ZIP as an immutable original', async () => {
  const storageDir = await mkdtemp(path.join(os.tmpdir(), 'tasaciones-fega-original-'));
  const urls = [];
  const archive = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01]);
  const fetchImpl = async (input) => {
    const url = String(input); urls.push(url);
    if (url === 'https://www.fega.gob.es/atom/es.fega.sigpac.xml') return new Response('<feed><entry><title>Recintos SIGPAC de 2026</title><link rel="alternate" href="https://www.fega.gob.es/atom/es.fega.sigpac.rec.2026.xml" /></entry></feed>', { status: 200 });
    if (url === 'https://www.fega.gob.es/atom/es.fega.sigpac.rec.2026.xml') return new Response('<feed><entry><title>Descargas de Recintos SIGPAC de 2026 con formato GPKG</title><link rel="enclosure" href="https://www.fega.gob.es/atom/2026/rec_2026" /></entry></feed>', { status: 200 });
    if (url === 'https://www.fega.gob.es/atom/2026/rec_2026/') return new Response('<a href="30%20-%20MURCIA/">30 - MURCIA/</a>', { status: 200 });
    if (url === 'https://www.fega.gob.es/atom/2026/rec_2026/30%20-%20MURCIA/') return new Response('<a href="30030_rec_2026_20251215_gpkg.zip">30030_rec_2026_20251215_gpkg.zip</a>', { status: 200 });
    if (url === 'https://www.fega.gob.es/atom/2026/rec_2026/30%20-%20MURCIA/30030_rec_2026_20251215_gpkg.zip') return new Response(archive, { status: 200, headers: { 'content-type': 'application/zip', 'content-length': String(archive.length) } });
    throw new Error('Unexpected FEGA URL: ' + url);
  };
  let inserted;
  const pool = { async query(sql, params) {
    if (sql.includes('SELECT id, analysis_id')) return { rowCount: 0, rows: [] };
    if (sql.includes('INSERT INTO source_documents')) {
      inserted = params;
      return { rowCount: 1, rows: [{ id: params[0], analysisId: params[1], documentKind: 'official_original', fileName: params[8], mimeType: 'application/zip', byteLength: params[10], sha256: params[11], campaign: params[12], datasetDate: params[13], sourceUrl: params[6], officialUrl: params[7] }] };
    }
    throw new Error('Unexpected SQL');
  } };
  try {
    const result = await persistOfficialSigpacMunicipalityOriginal({
      analysis: { id: 'analysis-murcia', reference_catastral: '30030A044000480000WX' },
      userId: 7, pool, storageDir, fetchImpl,
    });
    assert.equal(result.documentKind, 'official_original');
    assert.equal(result.fileName, '30030_rec_2026_20251215_gpkg.zip');
    assert.equal(result.campaign, '2026');
    assert.equal(result.datasetDate, '20251215');
    assert.match(result.sha256, /^[a-f0-9]{64}$/);
    const file = resolveSourceDocumentPath(storageDir, inserted[9]);
    assert.deepEqual(await readFile(file), archive);
    assert.equal(urls.length, 5);
  } finally {
    await rm(storageDir, { recursive: true, force: true });
  }
});


test('restores a missing derived GeoJSON from its stored analysis without relabeling it as original', async () => {
  const storageDir = await mkdtemp(path.join(os.tmpdir(), 'tasaciones-restore-derived-'));
  const document = {
    id: 'document-restore-1',
    document_kind: 'derived_extract',
    file_name: 'sigpac-extract-old.geojson',
    storage_key: '123e4567-e89b-12d3-a456-426614174000.geojson',
  };
  let updateParams;
  const pool = { async query(sql, params) {
    assert.match(sql, /UPDATE source_documents SET sha256/);
    updateParams = params;
    return { rowCount: 1, rows: [{ id: document.id, documentKind: 'derived_extract', fileName: params[2], sha256: params[0], byteLength: params[1] }] };
  } };
  try {
    const restored = await restoreMissingDerivedSourceDocument({
      document,
      analysis: { id: 'analysis-restore', reference_catastral: '04000A00100001', data: { sigpac: { recintos: [{ geometry: polygon, sigpacReference: '04000000001' }] } } },
      pool,
      storageDir,
    });
    assert.equal(restored.documentKind, 'derived_extract');
    assert.match(restored.fileName, /^sigpac-extract-[a-f0-9]{16}\.geojson$/);
    assert.match(restored.sha256, /^[a-f0-9]{64}$/);
    const file = resolveSourceDocumentPath(storageDir, document.storage_key);
    const data = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(data.metadata.documentKind, 'derived_extract');
    assert.equal(data.metadata.isOfficialOriginal, false);
    assert.equal(data.features.length, 1);
    assert.equal(updateParams[3], document.id);
  } finally {
    await rm(storageDir, { recursive: true, force: true });
  }
});


test('preserves the exact official Catastro INSPIRE WFS GML response with provenance and hash', async () => {
  const storageDir = await mkdtemp(path.join(os.tmpdir(), 'tasaciones-catastro-gml-'));
  const gml = '<?xml version="1.0"?><wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0"><wfs:member><cp:CadastralParcel xmlns:cp="http://inspire.ec.europa.eu/schemas/cp/4.0"><cp:nationalCadastralReference>04000A00100001</cp:nationalCadastralReference></cp:CadastralParcel></wfs:member></wfs:FeatureCollection>';
  const bytes = Buffer.from(gml);
  let inserted;
  const pool = { async query(sql, params) {
    if (sql.includes('SELECT id, analysis_id')) return { rowCount: 0, rows: [] };
    if (sql.includes('INSERT INTO source_documents')) {
      inserted = params;
      return { rowCount: 1, rows: [{ id: params[0], analysisId: params[1], documentKind: 'official_original', fileName: params[8], mimeType: 'application/gml+xml', byteLength: params[10], sha256: params[11] }] };
    }
    throw new Error('Unexpected SQL');
  } };
  try {
    const result = await persistOfficialCadastralGml({
      analysis: { id: 'analysis-catastro', reference_catastral: '04000A00100001' }, userId: 7, pool, storageDir,
      fetchImpl: async (url) => {
        const parsed = new URL(url);
        assert.equal(parsed.hostname, 'ovc.catastro.meh.es');
        assert.equal(parsed.searchParams.get('STOREDQUERY_ID'), 'GetParcel');
        assert.equal(parsed.searchParams.get('refcat'), '04000A00100001');
        return new Response(bytes, { status: 200, headers: { 'content-type': 'application/gml+xml', 'content-length': String(bytes.length) } });
      },
    });
    assert.equal(result.documentKind, 'official_original');
    assert.equal(result.fileName, '04000A00100001.gml');
    assert.match(result.sha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(await readFile(resolveSourceDocumentPath(storageDir, inserted[9])), bytes);
  } finally { await rm(storageDir, { recursive: true, force: true }); }
});