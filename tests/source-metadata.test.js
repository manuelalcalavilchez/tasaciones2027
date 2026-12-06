import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { aggregateSourceRecords, collectLotSourceRecords, collectSourceRecords, publicAnalysisData } from '../source-metadata.js';

const source = (overrides = {}) => ({
  name: 'Catastro', service: 'INSPIRE WFS', url: 'https://example.test/wfs', status: 'ok',
  accessedAt: '2026-12-01T10:00:00.000Z', license: 'DGC INSPIRE', attribution: 'Dirección General del Catastro',
  ...overrides,
});

test('collects Catastro, SIGPAC, terrain and protected-area source records', () => {
  const data = {
    sources: [source()],
    sigpac: { sources: [source({ name: 'FEGA', service: 'SIGPAC OGC API', url: 'https://example.test/sigpac' })] },
    territorial: {
      terrain: { source: source({ name: 'IGN', service: 'MDT WCS', url: 'https://example.test/mdt' }) },
      protectedAreas: { layers: [{ source: source({ name: 'MITECO', service: 'SNCZI WFS', url: 'https://example.test/sn' }) }] },
    },
  };
  assert.equal(collectSourceRecords(data).length, 4);
  assert.equal(collectSourceRecords(data.territorial).length, 2);
  const partial = collectSourceRecords({ territorial: { protectedAreas: { layers: [{ status: 'partial', warning: 'Respuesta truncada', source: source({ status: 'ok' }) }] } } });
  assert.equal(partial[0].status, 'partial');
  assert.match(partial[0].warning, /Respuesta truncada/);
});

test('aggregates duplicate source access events while preserving the full date range and warnings', () => {
  const result = aggregateSourceRecords([
    source(),
    source({ accessedAt: '2026-12-02T10:00:00.000Z' }),
    source({ accessedAt: '2026-12-02T10:00:00.000Z' }),
    source({ accessedAt: '2026-12-03T10:00:00.000Z', status: 'partial', warning: 'Respuesta incompleta' }),
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].accessCount, 3);
  assert.equal(result[0].accessedFrom, '2026-12-01T10:00:00.000Z');
  assert.equal(result[0].accessedTo, '2026-12-03T10:00:00.000Z');
  assert.equal(result[0].status, 'partial');
  assert.match(result[0].warning, /Respuesta incompleta/);
});

test('removes original Catastro response payloads from public API data without changing stored data', () => {
  const data = { reference: '00000000000000', geometry: { type: 'Polygon', coordinates: [] }, raw: { catastro: { protectedData: false } } };
  const safe = publicAnalysisData(data);
  assert.equal(safe.reference, data.reference);
  assert.equal(safe.geometry, data.geometry);
  assert.equal('raw' in safe, false);
  assert.equal(data.raw.catastro.protectedData, false);
});

test('prefers verified legal metadata when older access records did not store it', () => {
  const result = aggregateSourceRecords([
    source({ license: 'Condiciones antiguas', licenseStatus: 'conditions', licenseUrl: 'https://example.test/old-terms', attribution: 'Atribución antigua', accessedAt: '2026-11-30T10:00:00.000Z' }),
    source({ license: 'CC BY 4.0', licenseStatus: 'verified', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/deed.es', attribution: 'Atribución actual', accessedAt: '2026-12-01T10:00:00.000Z' }),
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].license, 'CC BY 4.0');
  assert.equal(result[0].licenseStatus, 'verified');
  assert.equal(result[0].licenseUrl, 'https://creativecommons.org/licenses/by/4.0/deed.es');
  assert.equal(result[0].attribution, 'Atribución actual');
  assert.equal(result[0].accessCount, 2);
});

test('groups parcel-specific service requests by endpoint while preserving access history', () => {
  const result = aggregateSourceRecords([
    source({ url: 'https://example.test/wfs?ref=PARCEL_A', accessedAt: '2026-12-01T10:00:00.000Z' }),
    source({ url: 'https://example.test/wfs?ref=PARCEL_B', accessedAt: '2026-12-02T10:00:00.000Z' }),
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].accessCount, 2);
  assert.equal(result[0].url, 'https://example.test/wfs');
  assert.equal(result[0].sampleRequestUrl, 'https://example.test/wfs?ref=PARCEL_A');
});

test('keeps a source unavailable when every recorded access failed', () => {
  const result = aggregateSourceRecords([source({ status: 'unavailable' })]);
  assert.equal(result[0].status, 'unavailable');
});

test('builds a lot source snapshot from member analyses and the lot territorial analysis', () => {
  const memberRows = [{ data: { sources: [source()] } }, { data: { sigpac: { sources: [source({ name: 'FEGA', service: 'SIGPAC', url: 'https://example.test/sigpac' })] } } }];
  const lotData = { territorial: { terrain: { source: source({ name: 'IGN', service: 'MDT', url: 'https://example.test/mdt' }) } } };
  const result = collectLotSourceRecords(memberRows, lotData);
  assert.deepEqual(result.map(item => item.name).sort(), ['Catastro', 'FEGA', 'IGN']);
});

test('API image includes the source metadata helper required by server.js', () => {
  const dockerfile = fs.readFileSync(new URL('../Dockerfile.api', import.meta.url), 'utf8');
  assert.match(dockerfile, /source-metadata\.js/);
});
