import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCropBudgets } from '../valuation-engine/agrarian-income.js';

test('normalizes crop budgets and keeps source provenance and verification state', () => {
  const rows = normalizeCropBudgets([{ cropName: ' Olivar ', campaign: '2025/26', areaHa: '5', productionPerHa: '4000', productionUnit: 'kg', priceEurPerUnit: '0.8', variableCostEurHa: '1800', fixedCostEurHa: '500', subsidyEurHa: '200', source: 'Cuaderno 2025', verified: true }], 100000);
  assert.equal(rows[0].cropName, 'Olivar');
  assert.equal(rows[0].areaHa, 5);
  assert.equal(rows[0].verified, true);
  assert.equal(rows[0].source, 'Cuaderno 2025');
});

test('allows incomplete unverified budgets but does not allow them to be marked verified', () => {
  const [row] = normalizeCropBudgets([{ cropName: 'Almendro', areaHa: 1, productionUnit: 'kg', source: 'Pendiente', verified: false }], 10000);
  assert.equal(row.productionPerHa, null);
  assert.equal(row.verified, false);
  assert.throws(() => normalizeCropBudgets([{ cropName: 'Almendro', areaHa: 1, productionUnit: 'kg', source: 'Pendiente', verified: true }], 10000), { status: 422 });
});

test('rejects invalid area, negative costs, missing sources and crop areas larger than the parcel', () => {
  assert.throws(() => normalizeCropBudgets([{ cropName: 'Olivar', areaHa: 0, productionUnit: 'kg', source: 'Cuaderno' }], 10000), { status: 422 });
  assert.throws(() => normalizeCropBudgets([{ cropName: 'Olivar', areaHa: 1, productionPerHa: 1, productionUnit: 'kg', priceEurPerUnit: 1, variableCostEurHa: -1, fixedCostEurHa: 0, subsidyEurHa: 0, source: 'Cuaderno', verified: true }], 10000), { status: 422 });
  assert.throws(() => normalizeCropBudgets([{ cropName: 'Olivar', areaHa: 1, productionUnit: 'kg' }], 10000), { status: 422 });
  assert.throws(() => normalizeCropBudgets([{ cropName: 'Olivar', areaHa: 2, productionUnit: 'kg', source: 'Cuaderno' }], 10000), { status: 422 });
  assert.throws(() => normalizeCropBudgets([{ cropName: 'Olivar', campaign: '2025', areaHa: 1, productionPerHa: 1, productionUnit: 'kg', priceEurPerUnit: 1, variableCostEurHa: 0, fixedCostEurHa: 0, subsidyEurHa: 0, source: 'Cuaderno', verified: true }], null), { status: 422 });
  assert.throws(() => normalizeCropBudgets([{ cropName: 'Olivar', campaign: '2025', areaHa: 0.7, productionPerHa: 1, productionUnit: 'kg', priceEurPerUnit: 1, variableCostEurHa: 0, fixedCostEurHa: 0, subsidyEurHa: 0, source: 'Cuaderno', verified: true }, { cropName: 'Almendro', campaign: '2025', areaHa: 0.7, productionPerHa: 1, productionUnit: 'kg', priceEurPerUnit: 1, variableCostEurHa: 0, fixedCostEurHa: 0, subsidyEurHa: 0, source: 'Cuaderno', verified: true }], 10000), { status: 422 });
});

test('caps crop budget line count to 50', () => {
  const rows = Array.from({length: 51}, (_, index) => ({ cropName: `Cultivo ${index}`, areaHa: 0.01, productionUnit: 'kg', source: 'Cuaderno' }));
  assert.throws(() => normalizeCropBudgets(rows, 1000000), { status: 422 });
});
