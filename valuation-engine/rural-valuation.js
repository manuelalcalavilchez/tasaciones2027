const n = value => value !== '' && value !== null && value !== undefined && Number.isFinite(Number(value));
const positive = value => n(value) && Number(value) > 0;
const nonNegative = value => n(value) && Number(value) >= 0;
const round = value => Math.round((value + Number.EPSILON) * 100) / 100;
const text = value => String(value ?? '').trim();

/**
 * ECO/805/2003 rural valuation workbench.
 * Implements the Article 49 aggregation structure; all market evidence and
 * operating forecasts remain attributable inputs, never inferred from GIS.
 * A legal-use result is blocked unless every required component is supported.
 */
export function normalizeRuralValuationInputs(input = {}) {
  const maxRows = (key, max) => {
    const value = input[key] ?? [];
    if (!Array.isArray(value) || value.length > max) { const error = new Error(`${key}: se admite una lista de hasta ${max} elementos.`); error.status = 422; throw error; }
    return value;
  };
  const landClasses = maxRows('landClasses', 30).map((x,i) => ({
    id: text(x.id || `T${i+1}`).slice(0,40), className: text(x.className).slice(0,120), use: text(x.use).slice(0,160),
    areaHa: Number(x.areaHa), irrigationType: ['dryland','irrigated','mixed','unknown'].includes(x.irrigationType) ? x.irrigationType : 'unknown',
  }));
  if (new Set(landClasses.map(x=>x.id)).size !== landClasses.length) { const error = new Error('Los identificadores de las clases de tierra deben ser únicos.'); error.status = 422; throw error; }
  const landComparables = maxRows('landComparables', 300).map(x => ({
    landClassId: text(x.landClassId || x.landClass).slice(0,40), source: text(x.source).slice(0,2000), date: text(x.date).slice(0,10), province: text(x.province).slice(0,120), municipality: text(x.municipality).slice(0,160), reference: text(x.reference).slice(0,100), postalCode: text(x.postalCode).slice(0,12), priceType: ['transaction','firm_offer'].includes(x.priceType) ? x.priceType : '', visitStatus: text(x.visitStatus).slice(0,80), offeredPriceEur: x.offeredPriceEur === '' || x.offeredPriceEur == null ? null : Number(x.offeredPriceEur), negotiationDiscountPct: x.negotiationDiscountPct === '' || x.negotiationDiscountPct == null ? 0 : Number(x.negotiationDiscountPct), brokerageEur: x.brokerageEur === '' || x.brokerageEur == null ? 0 : Number(x.brokerageEur), otherAdjustmentsEur: x.otherAdjustmentsEur === '' || x.otherAdjustmentsEur == null ? 0 : Number(x.otherAdjustmentsEur), adjustmentNotes: text(x.adjustmentNotes).slice(0,2000),
    areaHa: Number(x.areaHa), priceEur: Number(x.priceEur), adjustmentPct: x.adjustmentPct === '' || x.adjustmentPct == null ? 0 : Number(x.adjustmentPct), verified: x.verified === true,
  }));
  for (const x of landComparables) {
    if (x.priceType === 'transaction' && positive(x.offeredPriceEur)) x.priceEur = x.offeredPriceEur;
    if (x.priceType === 'firm_offer' && positive(x.offeredPriceEur) && n(x.negotiationDiscountPct) && nonNegative(x.brokerageEur) && nonNegative(x.otherAdjustmentsEur)) x.priceEur = Number(x.offeredPriceEur) * (1 - Number(x.negotiationDiscountPct)/100) - Number(x.brokerageEur) - Number(x.otherAdjustmentsEur);
  }
  for (const [i,x] of landComparables.entries()) {
    if (x.verified && (!landClasses.some(c=>c.id===x.landClassId) || !x.source || !x.province || !x.municipality || !x.reference || !x.date || !x.priceType || !x.visitStatus || !positive(x.offeredPriceEur) || !positive(x.areaHa) || !positive(x.priceEur) || !n(x.negotiationDiscountPct) || x.negotiationDiscountPct < 0 || x.negotiationDiscountPct > 100 || !nonNegative(x.brokerageEur) || !nonNegative(x.otherAdjustmentsEur) || !x.adjustmentNotes || !n(x.adjustmentPct) || x.adjustmentPct <= -100 || x.adjustmentPct > 500)) { const error = new Error(`El testigo agrario verificado ${i+1} requiere clase existente, fuente, superficie y precio positivos, y ajuste entre -100 % y 500 %.`); error.status = 422; throw error; }
    if (x.date && !/^\d{4}-\d{2}-\d{2}$/.test(x.date)) { const error = new Error(`La fecha del testigo agrario ${i+1} no es válida.`); error.status = 422; throw error; }
  }
  const incomeFlows = maxRows('incomeFlows', 50).map(x => ({
    year: Number(x.year), netProfitAfterTaxEur: Number(x.netProfitAfterTaxEur), amortizationEur: Number(x.amortizationEur), investmentEur: Number(x.investmentEur), workingCapitalChangeEur: Number(x.workingCapitalChangeEur), source: text(x.source).slice(0,2000), verified: x.verified === true,
  }));
  for (const [i,x] of incomeFlows.entries()) if (x.verified && (!Number.isInteger(x.year) || x.year < 1 || x.year > 50 || !n(x.netProfitAfterTaxEur) || !nonNegative(x.amortizationEur) || !nonNegative(x.investmentEur) || !n(x.workingCapitalChangeEur) || !x.source)) { const error = new Error(`El flujo verificado del ejercicio ${i+1} requiere año, beneficio después de impuestos, amortización, inversión, variación del fondo de maniobra y fuente.`); error.status = 422; throw error; }
  if (new Set(incomeFlows.map(x=>x.year)).size !== incomeFlows.length) { const error = new Error('No puede haber ejercicios duplicados en los flujos de caja.'); error.status = 422; throw error; }
  const ruralAssets = maxRows('ruralAssets', 100).map(x => ({
    category: ['linked_agricultural','other_economic','other_building'].includes(x.category) ? x.category : '', name: text(x.name).slice(0,160), use: text(x.use).slice(0,240), areaM2: x.areaM2 === '' || x.areaM2 == null ? null : Number(x.areaM2), constructionDescription: text(x.constructionDescription).slice(0,2000), adequacySufficiency: text(x.adequacySufficiency).slice(0,1000), antiquityYears: x.antiquityYears === '' || x.antiquityYears == null ? null : Number(x.antiquityYears), usefulLifeYears: x.usefulLifeYears === '' || x.usefulLifeYears == null ? null : Number(x.usefulLifeYears), conservationState: text(x.conservationState).slice(0,500), adequacySufficiency: text(x.adequacySufficiency).slice(0,1000),
    nonRemovable: x.nonRemovable === true, necessaryForExploitation: x.necessaryForExploitation === true,
    includedInLandEvidence: text(x.includedInLandEvidence).slice(0,2000), indicatedValueEur: x.indicatedValueEur === '' || x.indicatedValueEur == null ? null : Number(x.indicatedValueEur),
    replacementGrossEur: x.replacementGrossEur === '' || x.replacementGrossEur == null ? null : Number(x.replacementGrossEur), physicalDepreciationEur: x.physicalDepreciationEur === '' || x.physicalDepreciationEur == null ? null : Number(x.physicalDepreciationEur), functionalDepreciationEur: x.functionalDepreciationEur === '' || x.functionalDepreciationEur == null ? null : Number(x.functionalDepreciationEur), replacementNetEur: null, valuationMethod: text(x.valuationMethod).slice(0,500), source: text(x.source).slice(0,2000),
  }));
  for (const [i,x] of ruralAssets.entries()) if ((x.indicatedValueEur !== null && !nonNegative(x.indicatedValueEur)) || (x.replacementGrossEur !== null && !nonNegative(x.replacementGrossEur)) || (x.physicalDepreciationEur !== null && !nonNegative(x.physicalDepreciationEur)) || (x.functionalDepreciationEur !== null && !nonNegative(x.functionalDepreciationEur)) || (x.areaM2 !== null && !positive(x.areaM2)) || (x.antiquityYears !== null && !nonNegative(x.antiquityYears)) || (x.usefulLifeYears !== null && !positive(x.usefulLifeYears))) { const error = new Error(`La construcción/instalación ${i+1} contiene valores negativos o no válidos.`); error.status = 422; throw error; }
  for (const x of ruralAssets) {
    if (nonNegative(x.replacementGrossEur) && nonNegative(x.physicalDepreciationEur) && nonNegative(x.functionalDepreciationEur)) {
      if (x.physicalDepreciationEur + x.functionalDepreciationEur > x.replacementGrossEur) { const error = new Error(`Las depreciaciones de ${x.name || 'una instalación'} superan el coste de reemplazamiento bruto.`); error.status = 422; throw error; }
      x.replacementNetEur = round(x.replacementGrossEur - x.physicalDepreciationEur - x.functionalDepreciationEur);
    }
  }
  const profile = input.ruralProfile && typeof input.ruralProfile === 'object' ? Object.fromEntries(Object.entries(input.ruralProfile).map(([k,v])=>[k,typeof v==='boolean'?v:text(v).slice(0,4000)])) : {};
  return { landClasses, landComparables, incomeFlows, ruralAssets, ruralProfile: profile };
}

export function calculateRuralValuation(input = {}) {
  const blockers = [];
  const warnings = [];
  const classes = Array.isArray(input.landClasses) ? input.landClasses : [];
  const comps = Array.isArray(input.landComparables) ? input.landComparables : [];
  const assets = Array.isArray(input.ruralAssets) ? input.ruralAssets : [];
  const profile = input.ruralProfile || {};
  const flows = Array.isArray(input.incomeFlows) ? input.incomeFlows : [];
  const purpose = text(input.purpose || 'hipotecaria');
  if (purpose === 'otra') blockers.push('La finalidad indicada está fuera del ámbito de aplicación de la Orden ECO/805/2003; no se puede presentar el resultado como tasación conforme a dicha Orden.');

  if (!classes.length) blockers.push('Define las clases de tierra y la superficie de cada una.');
  const totalClassHa = classes.reduce((sum, item) => sum + (positive(item.areaHa) ? Number(item.areaHa) : 0), 0);
  if (!positive(totalClassHa)) blockers.push('La superficie clasificada debe ser positiva.');
  if (positive(input.surfaceM2) && totalClassHa > Number(input.surfaceM2) / 10000 + 0.001) blockers.push('La superficie de las clases de tierra supera la superficie total de la finca.');
  if (positive(profile.surfaceCheckedM2) && totalClassHa > Number(profile.surfaceCheckedM2) / 10000 + 0.001) blockers.push('La superficie de las clases supera la superficie comprobada por el técnico.');
  if (positive(profile.surfaceCheckedM2) && totalClassHa > 0 && Math.abs(totalClassHa - Number(profile.surfaceCheckedM2)/10000) / (Number(profile.surfaceCheckedM2)/10000) > 0.01) warnings.push('La superficie clasificada difiere más del 1 % de la superficie comprobada; explica superficies no agrarias, improductivas o diferencias de medición.');

  const classRows = classes.map((landClass, index) => {
    const id = text(landClass.id || landClass.className || `clase-${index + 1}`);
    const rows = comps.filter(c => text(c.landClassId || c.landClass) === id && c.verified === true && positive(c.areaHa) && positive(c.priceEur));
    const comparableValues = rows.map(c => {
      const rawEurHa = Number(c.priceEur) / Number(c.areaHa);
      const adjustmentPct = n(c.adjustmentPct) ? Number(c.adjustmentPct) : 0;
      return { source: text(c.source), date: text(c.date), province: text(c.province), municipality: text(c.municipality), reference: text(c.reference), postalCode: text(c.postalCode), priceType: text(c.priceType), visitStatus: text(c.visitStatus), offeredPriceEur: Number(c.offeredPriceEur), negotiationDiscountPct: Number(c.negotiationDiscountPct || 0), brokerageEur: Number(c.brokerageEur || 0), otherAdjustmentsEur: Number(c.otherAdjustmentsEur || 0), adjustmentNotes: text(c.adjustmentNotes), areaHa: Number(c.areaHa), priceEur: Number(c.priceEur), rawEurHa: round(rawEurHa), adjustmentPct, adjustedEurHa: round(rawEurHa * (1 + adjustmentPct / 100)) };
    });
    const enough = comparableValues.length >= 6;
    if (!text(landClass.className) || !positive(landClass.areaHa) || !text(landClass.use)) blockers.push(`Completa la clase de tierra ${index + 1}: denominación, aprovechamiento y hectáreas.`);
    if (!enough) blockers.push(`La clase «${text(landClass.className) || id}» necesita al menos seis comparables de mercado verificados para aplicar el método de comparación; actualmente tiene ${comparableValues.length}.`);
    const unitValueEurHa = enough ? round(comparableValues.reduce((sum, item) => sum + item.adjustedEurHa, 0) / comparableValues.length) : null;
    return { id, className: text(landClass.className), use: text(landClass.use), irrigationType: text(landClass.irrigationType), areaHa: positive(landClass.areaHa) ? Number(landClass.areaHa) : null, comparableCount: comparableValues.length, unitValueEurHa, indicatedValueEur: unitValueEurHa == null ? null : round(unitValueEurHa * Number(landClass.areaHa)), comparables: comparableValues };
  });
  const comparisonValue = classRows.length && classRows.every(item => item.indicatedValueEur !== null)
    ? round(classRows.reduce((sum, item) => sum + item.indicatedValueEur, 0)) : null;
  if (comparisonValue !== null && !positive(comparisonValue)) blockers.push('El valor por comparación por clases no resulta positivo; revisa testigos y homogeneización.');

  const waterRequired = classes.some(item => ['irrigated','mixed'].includes(text(item.irrigationType)));
  if (text(profile.urbanisticLevel) !== 'II') blockers.push('La finca debe acreditar el nivel urbanístico II definido para finca rústica en el artículo 4 de la Orden; si no lo cumple, no procede este flujo.');
  if (!text(profile.exploitationRegime)) blockers.push('Indica el régimen de explotación: directa, arrendamiento, aparcería, mixta, abandonada o en proyecto.');
  if (!text(profile.irrigationType)) blockers.push('Indica el régimen hídrico general de la finca.');
  if (waterRequired && !text(profile.waterSource)) blockers.push('Para las superficies de regadío o mixtas, indica la procedencia del agua.');
  if (waterRequired && (!text(profile.waterRightDocument) || !text(profile.documentsWaterRight))) blockers.push('Aporta o identifica la documentación del derecho de riego, concesión o dotación cuando exista.');
  if (waterRequired && !text(profile.waterFlow)) blockers.push('Indica el caudal o dotación de agua disponible y su unidad.');
  for (const [key, label] of [['soilTexture','textura'],['soilDepth','profundidad'],['stoniness','pedregosidad'],['salinity','salinidad'],['slope','pendiente'],['agrologicalClass','clase agrológica']]) {
    if (!text(profile[key])) blockers.push(`Documenta el factor de suelo ${label} (art. 70.3.d), aunque se indique expresamente que no resulta significativo.`);
  }
  if (!text(profile.infrastructure)) blockers.push('Describe las infraestructuras interiores (agua, caminos, energía y distribución), aunque se indique que no existen.');
  if (!text(profile.environmentDescription)) blockers.push('Describe la localidad y el entorno rural, las explotaciones características, servicios e infraestructuras (art. 69).');
  if (!text(profile.rotationSystem)) blockers.push('Indica las alternativas y rotaciones de cultivo, o justifica que no proceden (art. 70.3.g).');
  if (!text(profile.specialCharacteristics)) blockers.push('Indica las características especiales que influyen en el valor o declara que no se aprecian (art. 70.3.f).');
  if (!text(profile.marketAnalysis)) blockers.push('Describe el segmento de mercado, oferta, demanda, intervalos de precios y expectativas (art. 74).');
  if (profile.assetsInventoryConfirmed !== true) blockers.push('Confirma el inventario de edificios e instalaciones, incluso cuando no existan.');
  if (!text(profile.exploitationDocuments)) blockers.push('Identifica la documentación del régimen de explotación y del rendimiento de la finca (cuadernos, cuentas, facturas, declaraciones o ratios sectoriales).');
  if (!positive(profile.surfaceCheckedM2) || !text(profile.surfaceCheckMethod)) blockers.push('Indica la superficie comprobada por el técnico y el procedimiento de comprobación.');
  if (!positive(profile.registrySurfaceM2) || !positive(profile.cadastreSurfaceM2)) blockers.push('Documenta por separado la superficie registral y la superficie catastral para compararlas con la superficie comprobada.');
  if (!text(profile.placeAndRegistryName)) blockers.push('Indica el paraje y el nombre de la finca en el Registro y, si difiere, su nombre habitual.');
  if (!text(profile.accountsLast3Years)) blockers.push('Identifica el balance y la cuenta de resultados de los tres últimos años, o justifica documentalmente por qué no existen/no resultan aplicables.');
  if (!text(profile.documentsRegistry)) blockers.push('Identifica la documentación registral de titularidad, cargas y descripción de la finca.');
  if (!text(profile.documentsCadastre)) blockers.push('Identifica el documento catastral descriptivo y gráfico oficial utilizado.');
  const recentDocument = value => { if (!/^\d{4}-\d{2}-\d{2}$/.test(text(value))) return false; const date = new Date(`${value}T00:00:00Z`); const now = new Date(); const age = now.getTime() - date.getTime(); return Number.isFinite(date.getTime()) && age >= 0 && age <= 92 * 24 * 60 * 60 * 1000; };
  if (!recentDocument(profile.documentsRegistryDate)) blockers.push('La certificación registral/nota simple debe estar expedida dentro de los tres meses anteriores a la valoración (art. 8.1).');
  if (!recentDocument(profile.documentsCadastreDate)) blockers.push('El documento catastral descriptivo y gráfico debe proceder de la Sede del Catastro y tener una antigüedad máxima de tres meses (art. 8.1).');
  if (!text(profile.documentsCadastralGraphic)) blockers.push('Identifica el documento gráfico catastral oficial que se incorpora como anexo (art. 78).');
  if (!text(profile.scaledPlanOrSketch)) blockers.push('Identifica el plano a escala o croquis acotado del inmueble (art. 78).');
  if (!text(profile.documentsYield)) blockers.push('Identifica la documentación del rendimiento de la finca.');
  if (!text(profile.comparisonHomogenizationMethod) || !text(profile.comparisonHomogenizationJustification)) blockers.push('Explica el procedimiento de homogeneización, variables, métricas y justificación de los ajustes aplicados a los testigos (arts. 22 y 75).');
  if (purpose === 'hipotecaria' && (!text(profile.marketTrendEvidence) || !text(profile.marketCycleAnalysis))) blockers.push('Para finalidad hipotecaria, documenta la evolución del mercado local de comparables y el análisis del ciclo/precios de los dos años anteriores.');
  if (!text(profile.landClassification)) blockers.push('Indica la clasificación urbanística del suelo rústico y su régimen de protección.');
  if (!text(profile.occupancyStatus)) blockers.push('Indica el estado de ocupación y tenencia de la finca.');
  for (const [key,label] of [['clientName','cliente/solicitante'],['inspectionDate','fecha de visita o inspección'],['inspectorName','técnico que realiza la inspección'],['inspectorQualification','titulación/cualificación del inspector'],['signatoryName','responsable que suscribe'],['signatoryQualification','titulación/cargo de quien suscribe'],['expiryDate','fecha de caducidad o criterio de vigencia']]) if (!text(profile[key])) blockers.push(`Identifica ${label} para completar los apartados formales del informe.`);

  const validFlows = flows.filter(f => Number.isInteger(Number(f.year)) && positive(f.year) && f.verified === true && text(f.source) && n(f.netProfitAfterTaxEur) && nonNegative(f.amortizationEur) && nonNegative(f.investmentEur) && n(f.workingCapitalChangeEur));
  if (validFlows.length < 3) blockers.push('La actualización de la explotación requiere al menos tres ejercicios/proyecciones anuales completos, contrastados y con beneficio después de impuestos, amortizaciones, inversiones y variación del fondo de maniobra.');
  const nominalRate = input.nominalDiscountRatePct === '' || input.nominalDiscountRatePct == null ? NaN : Number(input.nominalDiscountRatePct);
  const cashFlowBasis = text(input.cashFlowBasis);
  const inflationRate = input.expectedInflationPct === '' || input.expectedInflationPct == null ? NaN : Number(input.expectedInflationPct);
  const riskFreeRate = input.riskFreeRatePct === '' || input.riskFreeRatePct == null ? NaN : Number(input.riskFreeRatePct);
  const riskFreeMaturityYears = Number(input.riskFreeRateMaturityYears);
  const riskFreePeriodMonths = Number(input.riskFreeRatePeriodMonths);
  const derivedRealRate = n(nominalRate) && n(inflationRate) && nominalRate > -100 && inflationRate > -100 ? (((1 + nominalRate / 100) / (1 + inflationRate / 100)) - 1) * 100 : null;
  if (!['real','nominal'].includes(cashFlowBasis)) blockers.push('Indica si los flujos están expresados en moneda constante (tipo real) o en moneda corriente (tipo nominal).');
  if (!positive(nominalRate) || nominalRate >= 100 || (cashFlowBasis === 'real' && (!n(inflationRate) || inflationRate <= -100)) || !n(riskFreeRate) || riskFreeRate <= -100 || !positive(riskFreeMaturityYears) || !Number.isInteger(riskFreePeriodMonths) || riskFreePeriodMonths < 3 || riskFreePeriodMonths > 12 || !text(input.riskFreeRateSource)) blockers.push('Aporta tipo nominal, inflación esperada y referencia pública del tipo libre de riesgo (Deuda del Estado) con plazo y fecha.');
  if (positive(riskFreeMaturityYears) && riskFreeMaturityYears <= 2) blockers.push('La referencia de Deuda del Estado debe tener vencimiento superior a dos años; para finalidad hipotecaria, igual o superior a cinco años (art. 32).');
  if (purpose === 'hipotecaria' && positive(riskFreeMaturityYears) && riskFreeMaturityYears < 5) blockers.push('Para finalidad hipotecaria, la referencia de Deuda del Estado debe tener vencimiento igual o superior a cinco años (art. 32).');
  if (n(nominalRate) && n(riskFreeRate) && nominalRate <= riskFreeRate) blockers.push('El tipo nominal debe superar la referencia media de Deuda del Estado y justificar un diferencial positivo (art. 32).');
  if (cashFlowBasis === 'real' && (!positive(derivedRealRate) || derivedRealRate >= 100)) blockers.push('El tipo real derivado de nominal e inflación debe ser positivo y válido.');
  if (!text(input.discountRateSource)) blockers.push('Justifica documentalmente el tipo de actualización y su diferencial/riesgo.');
  if (!text(input.reversionJustification)) blockers.push('Justifica el valor de reversión, su método, fuente y horizonte temporal.');
  if (!nonNegative(input.reversionValueEur)) blockers.push('Indica y justifica el valor de reversión al final del horizonte de explotación (puede ser cero si se justifica).');
  const orderedFlows = [...validFlows].sort((a,b) => Number(a.year) - Number(b.year));
  if (orderedFlows.some((flow,index) => Number(flow.year) !== index + 1)) blockers.push('Los flujos deben utilizar periodos consecutivos 1, 2, 3… desde la fecha de valoración, sin saltos ni años naturales.');
  const cashFlows = orderedFlows.map(f => ({ year: Number(f.year), netOperatingCashFlowEur: round(Number(f.netProfitAfterTaxEur) + Number(f.amortizationEur) - Number(f.investmentEur) - Number(f.workingCapitalChangeEur)), source: text(f.source) }));
  const selectedDiscountRate = cashFlowBasis === 'nominal' ? nominalRate : derivedRealRate;
  const rateFactor = positive(selectedDiscountRate) ? selectedDiscountRate / 100 : null;
  const pvFlows = rateFactor && cashFlows.length ? cashFlows.reduce((sum, f) => sum + f.netOperatingCashFlowEur / ((1 + rateFactor) ** f.year), 0) : null;
  const reversion = nonNegative(input.reversionValueEur) && rateFactor && cashFlows.length ? Number(input.reversionValueEur) / ((1 + rateFactor) ** cashFlows[cashFlows.length - 1].year) : null;
  const incomeValue = pvFlows !== null && reversion !== null ? round(pvFlows + reversion) : null;
  if (incomeValue !== null && !positive(incomeValue)) blockers.push('El valor actualizado de la explotación no resulta positivo; revisa hipótesis, flujos y valor de reversión.');
  const landValue = comparisonValue !== null && incomeValue !== null ? Math.min(comparisonValue, incomeValue) : null;

  let otherEconomicBuildings = 0;
  let otherBuildings = 0;
  const assetRows = assets.map((asset, index) => {
    const grossReplacement = Number(asset.replacementGrossEur);
    const physicalDepreciation = Number(asset.physicalDepreciationEur);
    const functionalDepreciation = Number(asset.functionalDepreciationEur);
    const computedReplacementNet = nonNegative(grossReplacement) && nonNegative(physicalDepreciation) && nonNegative(functionalDepreciation) && physicalDepreciation + functionalDepreciation <= grossReplacement ? round(grossReplacement - physicalDepreciation - functionalDepreciation) : null;
    asset.replacementNetEur = computedReplacementNet;
    const category = text(asset.category);
    const linked = category === 'linked_agricultural';
    const otherEconomic = category === 'other_economic';
    const other = category === 'other_building';
    if (!text(asset.name) || !text(asset.use) || !text(asset.source)) blockers.push(`Completa el uso, identificación y fuente documental de la construcción/instalación ${index + 1}.`);
    if (!positive(asset.areaM2) || !text(asset.constructionDescription) || !positive(asset.antiquityYears) || !positive(asset.usefulLifeYears) || !text(asset.conservationState) || !text(asset.adequacySufficiency)) blockers.push(`La construcción/instalación «${text(asset.name)}» requiere superficie, descripción constructiva, antigüedad, vida útil y estado de conservación (art. 71).`);
    if (linked) {
      if (asset.nonRemovable !== true || asset.necessaryForExploitation !== true) blockers.push(`La instalación vinculada «${text(asset.name)}» debe justificar su carácter no desmontable y necesario para la explotación, o clasificarse en otro apartado.`);
      if (!text(asset.includedInLandEvidence)) blockers.push(`Indica cómo se ha considerado «${text(asset.name)}» en los comparables y en los flujos de la tierra para evitar duplicidades.`);
      return { ...asset, treatment: 'Incluida en el componente tierra; no se suma de nuevo', adoptedValueEur: 0 };
    }
    if (otherEconomic) {
      if (!positive(asset.indicatedValueEur) || !nonNegative(asset.replacementNetEur) || !nonNegative(asset.replacementGrossEur) || !nonNegative(asset.physicalDepreciationEur) || !nonNegative(asset.functionalDepreciationEur) || asset.physicalDepreciationEur + asset.functionalDepreciationEur > asset.replacementGrossEur || asset.valuationMethod !== 'coste_explotacion' || !text(asset.source)) blockers.push(`La instalación económica no agraria «${text(asset.name)}» requiere valor indicado, coste de reemplazamiento bruto, depreciación física y funcional, método y fuente; el VRN se calcula como VRB menos ambas depreciaciones.`);
      const adopted = positive(asset.indicatedValueEur) && nonNegative(asset.replacementNetEur) ? Math.min(Number(asset.indicatedValueEur), Number(asset.replacementNetEur)) : null;
      if (adopted !== null) otherEconomicBuildings += adopted;
      return { ...asset, treatment: 'Artículo 49.b · limitado al valor de reemplazamiento neto', adoptedValueEur: adopted };
    }
    if (other) {
      const permittedMethods = purpose === 'hipotecaria' ? ['art45'] : ['art45','art46','art47'];
      if (!positive(asset.indicatedValueEur) || !permittedMethods.includes(text(asset.valuationMethod)) || !text(asset.source)) blockers.push(`El edificio «${text(asset.name)}» (residencial/recreativo u otro) requiere valoración separada conforme al artículo ${purpose === 'hipotecaria' ? '45' : '45, 46 o 47 según la finalidad'} y fuente.`);
      if (positive(asset.indicatedValueEur)) otherBuildings += Number(asset.indicatedValueEur);
      return { ...asset, treatment: `Artículo 49.c · método declarado: ${text(asset.valuationMethod)}`, adoptedValueEur: positive(asset.indicatedValueEur) ? Number(asset.indicatedValueEur) : null };
    }
    blockers.push(`Clasifica la construcción/instalación «${text(asset.name)}» como vinculada agraria, otra explotación económica u otro edificio.`);
    return { ...asset, treatment: 'Pendiente de clasificación', adoptedValueEur: null };
  });
  const article49Total = landValue !== null && !blockers.length
    ? round(landValue + otherEconomicBuildings + otherBuildings) : null;
  if (classes.some(item => ['irrigated','mixed'].includes(text(item.irrigationType))) && !waterRequired) warnings.push('Revisar derechos de agua.');
  if (purpose === 'hipotecaria' && validFlows.length && validFlows.some(f => f.ordinaryIncome === false)) warnings.push('Para finalidad hipotecaria, revisa que los flujos operativos utilizados sean ordinarios y sostenibles.');
  return {
    method: 'ECO/805/2003 · artículos 8, 21–23, 24–33, 48–49',
    rulesVersion: '2.0.0',
    status: article49Total === null ? 'incomplete' : 'calculated_pending_professional_review',
    blockers: [...new Set(blockers)], warnings: [...new Set(warnings)],
    land: { classes: classRows, comparisonValueEur: comparisonValue, updatedExploitationValueEur: incomeValue, cashFlows, presentValueOfFlowsEur: pvFlows === null ? null : round(pvFlows), presentValueOfReversionEur: reversion === null ? null : round(reversion), discountRatePct: positive(selectedDiscountRate) ? round(selectedDiscountRate) : null, discountRateType: cashFlowBasis, derivedRealRatePct: positive(derivedRealRate) ? round(derivedRealRate) : null, nominalDiscountRatePct: n(nominalRate) ? nominalRate : null, expectedInflationPct: n(inflationRate) ? inflationRate : null, riskFreeRatePct: n(riskFreeRate) ? riskFreeRate : null, riskFreeRateSource: text(input.riskFreeRateSource), riskFreeRateMaturityYears: positive(riskFreeMaturityYears) ? riskFreeMaturityYears : null, riskFreeRatePeriodMonths: Number.isInteger(riskFreePeriodMonths) ? riskFreePeriodMonths : null, adoptedValueEur: landValue },
    buildings: { assets: assetRows, otherEconomicBuildingsValueEur: round(otherEconomicBuildings), otherBuildingsValueEur: round(otherBuildings) },
    article49: { landValueEur: landValue, otherEconomicBuildingsValueEur: round(otherEconomicBuildings), otherBuildingsValueEur: round(otherBuildings), totalValueEur: article49Total },
    documentation: { exploitationRegime: text(profile.exploitationRegime), irrigationType: text(profile.irrigationType), waterSource: text(profile.waterSource), waterRightDocument: text(profile.waterRightDocument), waterFlow: text(profile.waterFlow), waterQuality: text(profile.waterQuality), extractionAndDistribution: text(profile.extractionAndDistribution), soilTexture: text(profile.soilTexture), soilDepth: text(profile.soilDepth), stoniness: text(profile.stoniness), salinity: text(profile.salinity), slope: text(profile.slope), agrologicalClass: text(profile.agrologicalClass), infrastructure: text(profile.infrastructure), exploitationDocuments: text(profile.exploitationDocuments) },
    computedAt: new Date().toISOString(),
  };
}
