const finitePositive = (value) => Number.isFinite(Number(value)) && Number(value) > 0;
const finiteNumber = (value) => Number.isFinite(Number(value));

export function calculateValuation(input = {}) {
  const surfaceM2 = Number(input.surfaceM2);
  const comparables = Array.isArray(input.comparables) ? input.comparables : [];
  const eligible = comparables.filter((item) => item.verified === true && finitePositive(item.surfaceM2) && finitePositive(item.priceEur));
  const comparableRows = eligible.map((item) => {
    const rawUnitPrice = Number(item.priceEur) / Number(item.surfaceM2);
    const adjustmentPct = finiteNumber(item.adjustmentPct) ? Number(item.adjustmentPct) : 0;
    const adjustedUnitPrice = rawUnitPrice * (1 + adjustmentPct / 100);
    return {
      id: item.id || null,
      source: String(item.source || ''),
      rawUnitPrice: round(rawUnitPrice),
      adjustmentPct,
      adjustedUnitPrice: round(adjustedUnitPrice),
      indicatedValue: finitePositive(surfaceM2) ? round(adjustedUnitPrice * surfaceM2) : null,
    };
  });
  const comparison = comparableRows.length && finitePositive(surfaceM2)
    ? { sampleCount: comparableRows.length, unitValueEurM2: round(comparableRows.reduce((sum, item) => sum + item.adjustedUnitPrice, 0) / comparableRows.length), indicatedValueEur: round(comparableRows.reduce((sum, item) => sum + item.adjustedUnitPrice, 0) / comparableRows.length * surfaceM2), comparables: comparableRows }
    : null;

  const annualRent = Number(input.annualRentEur);
  const capitalizationRatePct = Number(input.capitalizationRatePct);
  const income = finitePositive(annualRent) && finitePositive(capitalizationRatePct)
    ? { annualRentEur: round(annualRent), capitalizationRatePct, indicatedValueEur: round(annualRent / (capitalizationRatePct / 100)) }
    : null;

  const replacementCost = Number(input.replacementCostEur);
  const improvementsCost = Number(input.improvementsCostEur);
  const depreciationPct = finiteNumber(input.depreciationPct) ? Number(input.depreciationPct) : null;
  const costInputsPresent = finiteNumber(replacementCost) && replacementCost >= 0 || finiteNumber(improvementsCost) && improvementsCost >= 0;
  const grossCost = (finiteNumber(replacementCost) && replacementCost >= 0 ? replacementCost : 0) + (finiteNumber(improvementsCost) && improvementsCost >= 0 ? improvementsCost : 0);
  const cost = costInputsPresent && depreciationPct !== null && depreciationPct >= 0 && depreciationPct <= 100
    ? { replacementCostEur: finiteNumber(replacementCost) && replacementCost >= 0 ? round(replacementCost) : 0, improvementsCostEur: finiteNumber(improvementsCost) && improvementsCost >= 0 ? round(improvementsCost) : 0, depreciationPct, indicatedValueEur: round(grossCost * (1 - depreciationPct / 100)) }
    : null;

  return { surfaceM2: finitePositive(surfaceM2) ? surfaceM2 : null, comparison, income, cost, computedAt: new Date().toISOString(), rulesVersion: '1.0.0' };
}

function round(value) { return Math.round((value + Number.EPSILON) * 100) / 100; }
