import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeStatisticsRow } from '../market-data/normalization.js';

const dataset = JSON.parse(await readFile(new URL('../market-data/data/junta-2024-weighted-totals.json', import.meta.url), 'utf8'));

test('Junta 2024 weighted totals preserve the published province and Andalucía series', () => {
  assert.equal(dataset.sourceCode, 'JUNTA_ANDALUCIA_TIERRAS');
  assert.equal(dataset.records.length, 45);
  assert.ok(dataset.records.every(row => row.cropGroup === 'TOTAL' && row.baseYear === 2020));
  const almeria = dataset.records.find(row => row.datasetYear === 2024 && row.provinceCode === '04');
  const andalucia = dataset.records.find(row => row.datasetYear === 2024 && row.geographyLevel === 'autonomous_community');
  assert.equal(almeria.priceEurHa, 29714);
  assert.equal(almeria.variationPct, 2.06);
  assert.equal(andalucia.priceEurHa, 17064);
  assert.equal(andalucia.variationPct, 3.27);
});

test('Junta weighted totals use the same normalized statistics contract and retain methodological provenance', () => {
  for (const row of dataset.records) assert.doesNotThrow(() => normalizeStatisticsRow(row));
  assert.ok(dataset.records.every(row => row.metadata.sourceUrl === dataset.sourceUrl));
  assert.ok(dataset.records.every(row => row.metadata.aggregation === 'weighted_total'));
  assert.ok(dataset.records.every(row => row.metadata.methodology.toLowerCase().includes('same underlying origin as mapa')));
});
