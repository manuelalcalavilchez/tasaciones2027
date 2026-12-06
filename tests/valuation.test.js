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
  assert.equal(result.comparison.unitValueEurHa, 2200000);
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


test('agrarian income capitalizes only verified crop budgets with declared production, price, costs and aid', () => {
  const result = calculateValuation({ capitalizationRatePct: 5, cropBudgets: [
    { cropName: 'Olivar', campaign: '2025/26', areaHa: 5, productionPerHa: 4000, productionUnit: 'kg', priceEurPerUnit: 0.8, variableCostEurHa: 1800, fixedCostEurHa: 500, subsidyEurHa: 200, source: 'Cuaderno de explotación 2025', verified: true },
    { cropName: 'Almendro', campaign: '2025/26', areaHa: 2, productionPerHa: 1500, productionUnit: 'kg', priceEurPerUnit: 3, variableCostEurHa: 2000, fixedCostEurHa: 300, subsidyEurHa: 150, source: 'Facturas y cuaderno 2025', verified: true },
    { cropName: 'Cereal', campaign: '2025/26', areaHa: 1, productionPerHa: 3000, productionUnit: 'kg', priceEurPerUnit: 0.25, variableCostEurHa: 700, fixedCostEurHa: 100, subsidyEurHa: 80, source: 'Estimación sin verificar', verified: false },
  ] });
  assert.equal(result.agrarianIncome.cropCount, 2);
  assert.equal(result.agrarianIncome.excludedCropCount, 1);
  assert.equal(result.agrarianIncome.areaHa, 7);
  assert.equal(result.agrarianIncome.grossRevenueEur, 25000);
  assert.equal(result.agrarianIncome.subsidiesEur, 1300);
  assert.equal(result.agrarianIncome.variableCostsEur, 13000);
  assert.equal(result.agrarianIncome.fixedCostsEur, 3100);
  assert.equal(result.agrarianIncome.netAnnualIncomeEur, 10200);
  assert.equal(result.agrarianIncome.indicatedValueEur, 204000);
  assert.equal(result.rulesVersion, '2.0.0');
});

test('agrarian income reports net annual income but does not capitalize without a declared rate', () => {
  const result = calculateValuation({ cropBudgets: [{ cropName: 'Olivar', campaign: '2025', areaHa: 1, productionPerHa: 1000, productionUnit: 'kg', priceEurPerUnit: 1, variableCostEurHa: 400, fixedCostEurHa: 100, subsidyEurHa: 0, source: 'Facturas', verified: true }] });
  assert.equal(result.agrarianIncome.netAnnualIncomeEur, 500);
  assert.equal(result.agrarianIncome.indicatedValueEur, null);
  assert.match(result.agrarianIncome.warnings.join(' '), /tasa de capitalización/);
});

test('unverified or incomplete crop budgets do not produce an agrarian income value', () => {
  const result = calculateValuation({ capitalizationRatePct: 4, cropBudgets: [{ cropName: 'Almendro', areaHa: 1, productionUnit: 'kg', source: 'Borrador', verified: false }] });
  assert.equal(result.agrarianIncome, null);
});


test('multi-year crop budgets are averaged by campaign instead of summed as simultaneous crops', () => {
  const result = calculateValuation({ capitalizationRatePct: 5, cropBudgets: [
    { cropName: 'Olivar', campaign: '2024', areaHa: 1, productionPerHa: 1000, productionUnit: 'kg', priceEurPerUnit: 1, variableCostEurHa: 400, fixedCostEurHa: 100, subsidyEurHa: 0, source: 'Cuaderno 2024', verified: true },
    { cropName: 'Olivar', campaign: '2025', areaHa: 1, productionPerHa: 1200, productionUnit: 'kg', priceEurPerUnit: 1, variableCostEurHa: 400, fixedCostEurHa: 100, subsidyEurHa: 0, source: 'Cuaderno 2025', verified: true },
  ] });
  assert.equal(result.agrarianIncome.campaignCount, 2);
  assert.equal(result.agrarianIncome.netAnnualIncomeEur, 600);
  assert.equal(result.agrarianIncome.indicatedValueEur, 12000);
});


test('direct calculation also excludes verified crop lines with missing numeric evidence', () => {
  const result = calculateValuation({ capitalizationRatePct: 5, cropBudgets: [{ cropName: 'Olivar', campaign: '2025', areaHa: 1, productionPerHa: null, productionUnit: 'kg', priceEurPerUnit: 1, variableCostEurHa: 0, fixedCostEurHa: 0, subsidyEurHa: 0, source: 'Cuaderno', verified: true }] });
  assert.equal(result.agrarianIncome, null);
});
