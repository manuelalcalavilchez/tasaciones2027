const numberOrNull = (value) => {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

function validationError(message) {
  const error = new Error(message);
  error.status = 422;
  return error;
}

export function normalizeCropBudgets(input, surfaceM2 = null) {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) throw validationError('El presupuesto agrario debe ser una lista de cultivos o aprovechamientos.');
  if (input.length > 50) throw validationError('Máximo 50 líneas de cultivo o aprovechamiento por hoja.');
  const hasVerifiedLine = input.some(item => item?.verified === true);
  if (hasVerifiedLine && !(Number.isFinite(Number(surfaceM2)) && Number(surfaceM2) > 0)) {
    throw validationError('Indica primero la superficie total de la finca para verificar presupuestos de cultivo.');
  }
  const surfaceHa = Number(surfaceM2) / 10000;
  const normalized = input.map((item, index) => {
    const cropName = String(item.cropName || '').trim().slice(0, 120);
    const campaign = String(item.campaign || '').trim().slice(0, 20);
    const productionUnit = String(item.productionUnit || '').trim().slice(0, 16);
    const source = String(item.source || '').trim().slice(0, 2000);
    const areaHa = numberOrNull(item.areaHa);
    const productionPerHa = numberOrNull(item.productionPerHa);
    const priceEurPerUnit = numberOrNull(item.priceEurPerUnit);
    const variableCostEurHa = numberOrNull(item.variableCostEurHa);
    const fixedCostEurHa = numberOrNull(item.fixedCostEurHa);
    const subsidyEurHa = numberOrNull(item.subsidyEurHa);
    const verified = item.verified === true;
    if (!cropName || !productionUnit || !source || areaHa === null || areaHa <= 0 || (verified && !campaign)) {
      throw validationError(`La línea agraria ${index + 1} requiere cultivo/aprovechamiento, campaña (si se verifica), unidad, fuente y superficie positiva.`);
    }
    if (Number.isFinite(surfaceHa) && surfaceHa > 0 && areaHa > surfaceHa + 0.001) {
      throw validationError(`La superficie de la línea agraria ${index + 1} supera la superficie total de la finca.`);
    }
    const numericValues = [productionPerHa, priceEurPerUnit, variableCostEurHa, fixedCostEurHa, subsidyEurHa];
    if (verified && numericValues.some(value => value === null || value < 0)) {
      throw validationError(`La línea agraria ${index + 1} marcada como verificada requiere producción, precio, costes y ayudas no negativos.`);
    }
    if (numericValues.some(value => value !== null && value < 0)) {
      throw validationError(`La línea agraria ${index + 1} no admite importes o cantidades negativos.`);
    }
    return {
      cropName,
      campaign,
      areaHa,
      productionPerHa,
      productionUnit,
      priceEurPerUnit,
      variableCostEurHa,
      fixedCostEurHa,
      subsidyEurHa,
      source,
      verified,
    };
  });
  if (Number.isFinite(surfaceHa) && surfaceHa > 0) {
    const areaByCampaign = new Map();
    for (const row of normalized.filter(item => item.verified)) {
      areaByCampaign.set(row.campaign, (areaByCampaign.get(row.campaign) || 0) + row.areaHa);
    }
    for (const [campaign, areaHa] of areaByCampaign) {
      if (areaHa > surfaceHa + 0.001) throw validationError(`La suma de superficies verificadas de la campaña ${campaign} supera la superficie total de la finca.`);
    }
  }
  return normalized;
}
