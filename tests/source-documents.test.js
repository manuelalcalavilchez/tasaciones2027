import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  OFFICIAL_SOURCE_RESOURCES,
  buildSigpacFeatureCollection,
  persistSigpacExtractDocument,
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

test('official source catalogue distinguishes downloadable datasets, viewers and portals', () => {
  const sigpac = OFFICIAL_SOURCE_RESOURCES.filter(item => item.category === 'SIGPAC');
  assert.ok(sigpac.some(item => item.availability === 'official-download'));
  assert.ok(sigpac.some(item => item.availability === 'official-viewer'));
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
});

test('source document persistence does not silently classify a missing geometry as a downloadable original', async () => {
  assert.equal(buildSigpacFeatureCollection({ id: 'empty', data: { sigpac: { recintos: [{ geometry: null }] } } }), null);
});
