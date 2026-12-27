import {calculateRuralValuation} from './rural-valuation.js';
import { calcularComparacion } from './comparacion.js';
import { calcularCapitalizacion } from './capitalizacion.js';
import { calcularCoste } from './coste.js';
import { adoptarValor, reconciliar } from './reconciliacion.js';

const finitePositive = (value) => Number.isFinite(Number(value)) && Number(value) > 0;
const finiteNumber = (value) => Number.isFinite(Number(value));
const nonNegativeNumber = (value) => value !== null && value !== undefined && value !== '' && finiteNumber(value) && Number(value) >= 0;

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
  if (comparison) comparison.unitValueEurHa = round(comparison.unitValueEurM2 * 10000);

  const annualRent = Number(input.annualRentEur);
  const capitalizationRatePct = Number(input.capitalizationRatePct);
  const income = finitePositive(annualRent) && finitePositive(capitalizationRatePct)
    ? { annualRentEur: round(annualRent), capitalizationRatePct, indicatedValueEur: round(annualRent / (capitalizationRatePct / 100)) }
    : null;

  const cropBudgets = Array.isArray(input.cropBudgets) ? input.cropBudgets : [];
  const verifiedCrops = cropBudgets.filter(item => item.verified === true
    && String(item.campaign || '').trim()
    && finitePositive(item.areaHa)
    && nonNegativeNumber(item.productionPerHa)
    && nonNegativeNumber(item.priceEurPerUnit)
    && nonNegativeNumber(item.variableCostEurHa)
    && nonNegativeNumber(item.fixedCostEurHa)
    && nonNegativeNumber(item.subsidyEurHa));
  const cropRows = verifiedCrops.map(item => {
    const areaHa = Number(item.areaHa);
    const grossRevenueEur = areaHa * Number(item.productionPerHa) * Number(item.priceEurPerUnit);
    const variableCostsEur = areaHa * Number(item.variableCostEurHa);
    const fixedCostsEur = areaHa * Number(item.fixedCostEurHa);
    const subsidiesEur = areaHa * Number(item.subsidyEurHa);
    return {
      cropName: String(item.cropName || ''),
      campaign: String(item.campaign || ''),
      areaHa: round(areaHa),
      productionPerHa: round(Number(item.productionPerHa)),
      productionUnit: String(item.productionUnit || ''),
      priceEurPerUnit: round(Number(item.priceEurPerUnit)),
      grossRevenueEur: round(grossRevenueEur),
      variableCostsEur: round(variableCostsEur),
      fixedCostsEur: round(fixedCostsEur),
      subsidiesEur: round(subsidiesEur),
      netIncomeEur: round(grossRevenueEur + subsidiesEur - variableCostsEur - fixedCostsEur),
      source: String(item.source || ''),
    };
  });
  const campaignMap = new Map();
  for (const crop of cropRows) {
    const totals = campaignMap.get(crop.campaign) || { campaign: crop.campaign, areaHa: 0, grossRevenueEur: 0, variableCostsEur: 0, fixedCostsEur: 0, subsidiesEur: 0, netAnnualIncomeEur: 0 };
    totals.areaHa += crop.areaHa;
    totals.grossRevenueEur += crop.grossRevenueEur;
    totals.variableCostsEur += crop.variableCostsEur;
    totals.fixedCostsEur += crop.fixedCostsEur;
    totals.subsidiesEur += crop.subsidiesEur;
    totals.netAnnualIncomeEur += crop.netIncomeEur;
    campaignMap.set(crop.campaign, totals);
  }
  const campaignRows = [...campaignMap.values()];
  const campaignAverage = (key) => campaignRows.length ? campaignRows.reduce((sum, item) => sum + item[key], 0) / campaignRows.length : 0;
  const grossCropRevenue = campaignAverage('grossRevenueEur');
  const cropVariableCosts = campaignAverage('variableCostsEur');
  const cropFixedCosts = campaignAverage('fixedCostsEur');
  const cropSubsidies = campaignAverage('subsidiesEur');
  const cropNetIncome = campaignAverage('netAnnualIncomeEur');
  const cropRate = finitePositive(capitalizationRatePct) ? capitalizationRatePct : null;
  const agrarianIncome = cropRows.length ? {
    cropCount: new Set(cropRows.map(item => item.cropName)).size,
    campaignCount: campaignRows.length,
    excludedCropCount: cropBudgets.length - cropRows.length,
    areaHa: round(campaignAverage('areaHa')),
    grossRevenueEur: round(grossCropRevenue),
    variableCostsEur: round(cropVariableCosts),
    fixedCostsEur: round(cropFixedCosts),
    subsidiesEur: round(cropSubsidies),
    netAnnualIncomeEur: round(cropNetIncome),
    capitalizationRatePct: cropRate,
    indicatedValueEur: cropNetIncome > 0 && cropRate ? round(cropNetIncome / (cropRate / 100)) : null,
    crops: cropRows,
    campaigns: campaignRows.map(item => Object.fromEntries(Object.entries(item).map(([key, value]) => [key, typeof value === 'number' ? round(value) : value]))),
    warnings: [
      ...(cropBudgets.length > cropRows.length ? [`${cropBudgets.length - cropRows.length} líneas no verificadas o incompletas se excluyen del cálculo.`] : []),
      ...(campaignRows.length === 1 ? ['Solo hay una campaña verificada; el resultado no representa la variabilidad interanual.'] : []),
      ...(!cropRate ? ['No se indica una tasa de capitalización; se muestra la renta neta anual, pero no se calcula un valor capitalizado.'] : []),
      ...(cropNetIncome <= 0 ? ['La renta neta agraria media no es positiva; no se calcula un valor capitalizado.'] : []),
    ],
  } : null;

  const replacementCost = Number(input.replacementCostEur);
  const improvementsCost = Number(input.improvementsCostEur);
  const depreciationPct = finiteNumber(input.depreciationPct) ? Number(input.depreciationPct) : null;
  const costInputsPresent = finiteNumber(replacementCost) && replacementCost >= 0 || finiteNumber(improvementsCost) && improvementsCost >= 0;
  const grossCost = (finiteNumber(replacementCost) && replacementCost >= 0 ? replacementCost : 0) + (finiteNumber(improvementsCost) && improvementsCost >= 0 ? improvementsCost : 0);
  const cost = costInputsPresent && depreciationPct !== null && depreciationPct >= 0 && depreciationPct <= 100
    ? { replacementCostEur: finiteNumber(replacementCost) && replacementCost >= 0 ? round(replacementCost) : 0, improvementsCostEur: finiteNumber(improvementsCost) && improvementsCost >= 0 ? round(improvementsCost) : 0, depreciationPct, indicatedValueEur: round(grossCost * (1 - depreciationPct / 100)) }
    : null;

  // T11-T16 cableados: solo si el expediente aporta los datos nuevos; el
  // cálculo legacy de arriba no cambia y el valor adoptado sigue manual.
  const nuevos = {};
  const intentar = (clave, fn) => {
    try { nuevos[clave] = fn(); }
    catch (error) { nuevos[clave] = { estado: 'no_disponible', error: error.message }; }
  };
  if (Array.isArray(input.testigos) && input.testigos.length) {
    intentar('comparacion', () => calcularComparacion({
      testigos: input.testigos,
      fechaValoracion: input.fechaValoracion || input.valuationDate || undefined,
      superficieAdoptada: input.superficieAdoptada
        || (finitePositive(surfaceM2)
          ? { m2: surfaceM2, etiqueta: input.etiquetaSuperficie || 'superficie objeto de valoración declarada' }
          : null),
      umbralAtipicoPct: input.umbralAtipicoPct,
    }));
  }
  if (input.capitalizacion && typeof input.capitalizacion === 'object') {
    intentar('capitalizacion', () => calcularCapitalizacion(input.capitalizacion));
  }
  const costeEntrada = input.costeDetallado || (Array.isArray(input.elementosCoste)
    ? { elementos: input.elementosCoste, valorSueloDeclarado: input.valorSueloDeclarado } : null);
  if (costeEntrada) {
    intentar('costeDetallado', () => calcularCoste({
      ...costeEntrada,
      valorComparacionTotal: costeEntrada.valorComparacionTotal
        ?? nuevos.comparacion?.valorTotalIndicativo ?? undefined,
    }));
  }
  if (nuevos.comparacion || nuevos.capitalizacion || nuevos.costeDetallado || input.adopcion || input.reconciliacion) {
    intentar('reconciliacion', () => {
      const metodos = input.reconciliacion?.metodos || {
        comparacion: nuevos.comparacion?.valorTotalIndicativo != null
          ? { estado: 'calculado', valorTotal: nuevos.comparacion.valorTotalIndicativo, superficieM2: finitePositive(surfaceM2) ? surfaceM2 : null, fechaDatos: input.fechaValoracion || input.valuationDate || null, hipotesis: 'Media ponderada de testigos homogeneizados (T12)' }
          : { estado: 'no_aplica', motivo: input.motivoSinComparacion || 'Sin testigos homogeneizados en el expediente' },
        capitalizacion: nuevos.capitalizacion?.valor != null
          ? { estado: nuevos.capitalizacion.estado, valorTotal: nuevos.capitalizacion.valor, superficieM2: finitePositive(surfaceM2) ? surfaceM2 : null, hipotesis: 'Renta neta constante declarada (T14)' }
          : { estado: 'no_aplica', motivo: input.motivoSinCapitalizacion || nuevos.capitalizacion?.motivoSinValor || 'Sin capitalización calculable en el expediente' },
        coste: nuevos.costeDetallado?.valorTotal != null
          ? { estado: nuevos.costeDetallado.estado, valorTotal: nuevos.costeDetallado.valorTotal, superficieM2: finitePositive(surfaceM2) ? surfaceM2 : null, hipotesis: 'Suelo declarado + mejoras depreciadas por elemento (T15)' }
          : { estado: 'no_aplica', motivo: input.motivoSinCoste || 'Sin coste detallado con suelo declarado en el expediente' },
      };
      const adopcion = input.adopcion
        ? adoptarValor({
          ...input.adopcion,
          superficieReferencia: input.adopcion.superficieReferencia
            || (finitePositive(surfaceM2)
              ? { m2: surfaceM2, etiqueta: input.etiquetaSuperficie || 'superficie objeto de valoración declarada' }
              : undefined),
          metodos,
        })
        : (input.reconciliacion?.valorAdoptado || null);
      return reconciliar({ metodos, valorAdoptado: adopcion, umbralDivergenciaPct: input.umbralDivergenciaPct });
    });
  }

  return { surfaceM2: finitePositive(surfaceM2) ? surfaceM2 : null, comparison, income, agrarianIncome, cost, ...nuevos,
    ...(input.ruralProfile || input.landClasses?.length ? {ruralArticle49:calculateRuralValuation(input)} : {}),
    computedAt: new Date().toISOString(), rulesVersion: '1.2.0' };
}

function round(value) { return Math.round((value + Number.EPSILON) * 100) / 100; }

// T11–T16 (valoración defendible): librería de cálculo pura re-exportada.
// El cálculo legacy de arriba no cambia; el valor adoptado sigue siendo manual.
export {
  TIPOS_DATO_TESTIGO, VERIFICACIONES_TESTIGO, AGUAS_TESTIGO,
  normalizarTestigo, validarTestigo, completitudTestigo, mostrarDato,
  congelarTestigo, congelarTestigos, congelarProfundo,
} from './testigos.js';
export {
  FACTORES_HOMOGENEIZACION, FACTOR_VERIFICACION, FORMULA_PESO, METODO_CUARTILES,
  factorTemporal, mesesEntre, estadisticas, calcularComparacion, tablaComparacion,
} from './comparacion.js';
export { normalizarTasa, calcularCapitalizacion } from './capitalizacion.js';
export { calcularCoste } from './coste.js';
export {
  METODOS_RECONCILIACION, firmaEntradas, firmaMetodos,
  adoptarValor, revisarAdopcion, reconciliar,
} from './reconciliacion.js';
