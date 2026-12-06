import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeListing, normalizeStatisticsRow } from '../market-data/normalization.js';

test('normalizes official price statistics and preserves geography and base year', () => {
  const row = normalizeStatisticsRow({ datasetYear: 2024, baseYear: 2020, geographyLevel: 'province', provinceCode: '04', provinceName: 'Almería', cropGroup: 'FSS', cropName: 'Frutos secos secano', priceEurHa: 12345 });
  assert.equal(row.datasetYear, 2024);
  assert.equal(row.provinceCode, '04');
  assert.equal(row.cropGroup, 'FSS');
  assert.equal(row.priceEurHa, 12345);
});

test('rejects invalid official statistics instead of silently coercing them', () => {
  assert.throws(() => normalizeStatisticsRow({ datasetYear: 2024, geographyLevel: 'town', cropGroup: 'FSS', cropName: 'Frutos secos', priceEurHa: 10 }), /geográfico/);
  assert.throws(() => normalizeStatisticsRow({ datasetYear: 2024, geographyLevel: 'province', cropGroup: 'FSS', cropName: 'Frutos secos', priceEurHa: -1, provinceCode: '04', provinceName: 'Almería' }), /positivo/);
  assert.throws(() => normalizeStatisticsRow({ datasetYear: 2024, geographyLevel: 'province', cropGroup: 'FSS', cropName: 'Frutos secos', priceEurHa: 100 }), /provincial requiere/);
});

test('normalizes a listing as an asking price, not a verified transaction', () => {
  const row = normalizeListing({ title: 'Finca de almendros', canonicalUrl: 'https://example.test/1', landAreaHa: '4.5', askingPriceEur: '54000', irrigationType: 'dryland' });
  assert.equal(row.landAreaHa, 4.5);
  assert.equal(row.askingPriceEur, 54000);
  assert.equal(row.irrigationType, 'dryland');
});

test('rejects malformed publication dates', () => {
  assert.throws(() => normalizeListing({ title: 'Finca', publishedAt: 'ayer' }), /Fecha de publicación/);
});

test('rejects non-HTTPS listing URLs and invalid irrigation categories', () => {
  assert.throws(() => normalizeListing({ title: 'Finca', canonicalUrl: 'http://example.test/1' }), /HTTPS/);
  assert.throws(() => normalizeListing({ title: 'Finca', irrigationType: 'unknownish' }), /riego/);
});

import { readFile } from 'node:fs/promises';
const mapaData = JSON.parse(await readFile(new URL('../market-data/data/mapa-2024-statistics.json', import.meta.url), 'utf8'));
test('MAPA 2024 official dataset contains provincial and autonomous-community series with provenance', () => {
  assert.equal(mapaData.sourceCode, 'MAPA_TIERRAS');
  assert.ok(mapaData.records.length > 500);
  assert.ok(mapaData.records.some((row) => row.geographyLevel === 'province' && row.provinceName === 'Almería' && row.cropGroup === 'FSS'));
  assert.ok(mapaData.records.some((row) => row.geographyLevel === 'autonomous_community' && row.regionName === 'Andalucía' && row.datasetYear === 2024));
  assert.ok(mapaData.records.every((row) => row.baseYear === 2020 && row.metadata.sourceUrl === mapaData.sourceUrl));
});
test('all imported MAPA rows pass the same API normalization contract', () => {
  for (const row of mapaData.records) assert.doesNotThrow(() => normalizeStatisticsRow(row));
});
