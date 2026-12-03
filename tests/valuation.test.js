import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateValuation } from '../valuation-engine/calculation.js';

test('comparison uses only verified evidence and applies the explicit percentage adjustment', () => {
  const result = calculateValuation({ surfaceM2: 1000, comparables: [
    { id: 'a', source: 'Escritura contrastada', surfaceM2: 500, priceEur: 100000, adjustmentPct: 10, verified: true },
    { source: 'Anuncio no verificado', surfaceM2: 1000, priceEur: 90000, verified: false },
  ] });
  assert.equal(result.comparison.sampleCount, 1);
  assert.equal(result.comparison.unitValueEurM2, 220);
  assert.equal(result.comparison.indicatedValueEur, 220000);
});

test('income method requires both positive rent and capitalization rate', () => {
  assert.equal(calculateValuation({ annualRentEur: 12000, capitalizationRatePct: 4 }).income.indicatedValueEur, 300000);
  assert.equal(calculateValuation({ annualRentEur: 12000 }).income, null);
});

test('cost method requires an explicit depreciation rate and calculates declared costs only', () => {
  assert.equal(calculateValuation({ replacementCostEur: 200000, improvementsCostEur: 50000, depreciationPct: 20 }).cost.indicatedValueEur, 200000);
  assert.equal(calculateValuation({ replacementCostEur: 200000 }).cost, null);
});

test('empty or unverified market evidence does not produce an invented value', () => {
  const result = calculateValuation({ surfaceM2: 1200, comparables: [{ source: 'Oferta', surfaceM2: 1200, priceEur: 80000, verified: false }] });
  assert.equal(result.comparison, null);
  assert.equal(result.income, null);
  assert.equal(result.cost, null);
});
