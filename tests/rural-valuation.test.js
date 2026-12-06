import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { calculateRuralValuation, normalizeRuralValuationInputs } from '../valuation-engine/rural-valuation.js';
import { buildValuationPdf } from '../valuation-engine/report.js';

function completeInput(overrides = {}) {
  const landClasses = [{ id: 'T1', className: 'Tierra de labor de primera', use: 'Olivar', areaHa: 1, irrigationType: 'dryland' }];
  const landComparables = Array.from({ length: 6 }, (_, i) => ({ landClassId: 'T1', source: `Escritura contrastada ${i+1}`, date: `2025-0${i+1}-15`, province: 'Almería', municipality: 'Almería', reference: `RC-${i+1}`, priceType: 'transaction', visitStatus: 'Documentación contrastada', offeredPriceEur: 100000 + i * 1000, negotiationDiscountPct: 0, brokerageEur: 0, otherAdjustmentsEur: 0, adjustmentNotes: 'Ajuste por clase y situación', areaHa: 1, priceEur: 100000 + i * 1000, adjustmentPct: 0, verified: true }));
  const incomeFlows = [1,2,3].map(year => ({ year, netProfitAfterTaxEur: 10000, amortizationEur: 0, investmentEur: 0, workingCapitalChangeEur: 0, source: `Cuenta de explotación ${year}`, verified: true }));
  return {
    purpose: 'hipotecaria', cashFlowBasis:'real', surfaceM2: 10000, landClasses, landComparables, incomeFlows,
    nominalDiscountRatePct: 6, riskFreeRatePct: 3, riskFreeRateMaturityYears: 5, riskFreeRatePeriodMonths: 6, expectedInflationPct: 2, riskFreeRateSource: 'Deuda del Estado a cinco años, referencia fechada', discountRateSource: 'Prima de riesgo y tipo nominal justificados con mercado comparable',
    reversionValueEur: 50000, reversionJustification: 'Valor de reversión estimado por método comparativo y documentado',
    ruralProfile: { urbanisticLevel:'II', exploitationRegime: 'directa', irrigationType: 'dryland', assetsInventoryConfirmed: true, exploitationDocuments: 'Cuaderno de explotación y cuentas de los tres últimos ejercicios', surfaceCheckedM2: 10000, surfaceCheckMethod: 'Comprobación de campo y cartografía', registrySurfaceM2: 10000, cadastreSurfaceM2: 10000, placeAndRegistryName: 'Paraje X, finca registral 123', accountsLast3Years: 'Balances y cuentas 2023-2025', documentsRegistry: 'Certificación registral vigente y cargas', documentsRegistryDate:'2026-12-01', documentsCadastreDate:'2026-12-01', documentsCadastre: 'Certificación descriptiva y gráfica oficial', documentsCadastralGraphic:'Certificación gráfica catastral adjunta', scaledPlanOrSketch:'Plano acotado adjunto', documentsYield: 'Cuaderno, facturas y rendimientos de tres campañas', landClassification: 'Suelo no urbanizable nivel II', occupancyStatus: 'Libre', marketTrendEvidence: 'Serie local de transacciones y ofertas de 2023 a 2025', marketCycleAnalysis: 'Análisis de evolución y ciclo de precios 2023-2025', soilTexture:'Franco-arenosa', soilDepth:'Media', stoniness:'Baja', salinity:'No salina', slope:'3 %', agrologicalClass:'Clase III', infrastructure:'Caminos, red eléctrica y riego', environmentDescription:'Entorno agrario olivarero con servicios', rotationSystem:'Olivar permanente', specialCharacteristics:'No se aprecian otras características', marketAnalysis:'Mercado de olivar en el entorno local', comparisonHomogenizationMethod:'Ajuste unitario porcentual', comparisonHomogenizationJustification:'Se ajustan riego, acceso, clase de tierra y distancia; coeficientes individualizados documentados', clientName:'Solicitante de prueba', inspectionDate:'2026-12-01', inspectorName:'Técnico de prueba', inspectorQualification:'Titulación técnica', signatoryName:'Responsable de prueba', signatoryQualification:'Técnico competente', expiryDate:'2027-06-01' },
    ruralAssets: [
      { category: 'other_economic', name: 'Nave de actividad industrial independiente', use: 'Almacén industrial no agrario', areaM2: 200, constructionDescription: 'Estructura metálica y cubierta', antiquityYears: 10, usefulLifeYears: 35, conservationState: 'Bueno', adequacySufficiency: 'Adecuada y suficiente', indicatedValueEur: 30000, replacementGrossEur: 40000, physicalDepreciationEur: 10000, functionalDepreciationEur: 5000, valuationMethod: 'coste_explotacion', source: 'Informe técnico y presupuesto' },
      { category: 'other_building', name: 'Vivienda', use: 'Residencial', areaM2: 100, constructionDescription: 'Fábrica tradicional', antiquityYears: 20, usefulLifeYears: 100, conservationState: 'Bueno', adequacySufficiency: 'Adecuada y suficiente', indicatedValueEur: 20000, valuationMethod: 'art45', source: 'Informe técnico' },
    ],
    ...overrides,
  };
}

test('Article 49 adds land (lower of class comparison and exploitation update), other economic buildings capped at NRV, and other buildings', () => {
  const result = calculateRuralValuation(completeInput());
  assert.equal(result.status, 'calculated_pending_professional_review');
  assert.equal(result.land.comparisonValueEur, 102500);
  assert.ok(result.land.updatedExploitationValueEur < result.land.comparisonValueEur);
  assert.equal(result.land.adoptedValueEur, result.land.updatedExploitationValueEur);
  assert.equal(result.buildings.otherEconomicBuildingsValueEur, 25000);
  assert.equal(result.buildings.assets[0].replacementNetEur, 25000);
  assert.equal(result.buildings.otherBuildingsValueEur, 20000);
  assert.equal(result.article49.totalValueEur, result.land.adoptedValueEur + 45000);
});

test('comparison is blocked if a land class lacks six verified comparables', () => {
  const input = completeInput({ landComparables: completeInput().landComparables.slice(0,5) });
  const result = calculateRuralValuation(input);
  assert.equal(result.status, 'incomplete');
  assert.equal(result.land.comparisonValueEur, null);
  assert.equal(result.article49.totalValueEur, null);
  assert.match(result.blockers.join(' '), /seis comparables/);
});

test('irrigated land requires source, water-right evidence and flow documentation', () => {
  const input = completeInput({ landClasses: [{ id:'T1', className:'Regadío', use:'Hortalizas', areaHa:1, irrigationType:'irrigated' }] });
  const result = calculateRuralValuation(input);
  assert.match(result.blockers.join(' '), /procedencia del agua/);
  assert.match(result.blockers.join(' '), /derecho de riego/);
  assert.match(result.blockers.join(' '), /caudal o dotación/);
});

test('agricultural installations are included in land, never added twice', () => {
  const input = completeInput({ ruralAssets: [{ category:'linked_agricultural', name:'Balsa de riego', use:'Almacenamiento de agua', nonRemovable:true, necessaryForExploitation:true, areaM2:100, constructionDescription:'Balsa hormigonada', antiquityYears:5, usefulLifeYears:30, conservationState:'Bueno', adequacySufficiency:'Adecuada', includedInLandEvidence:'Incluida en la comparación y flujos', source:'Proyecto y visita técnica' }] });
  const result = calculateRuralValuation(input);
  assert.equal(result.buildings.assets[0].adoptedValueEur, 0);
  assert.equal(result.buildings.otherEconomicBuildingsValueEur, 0);
});

test('normalizer accepts incomplete drafts but rejects invalid verified market evidence and duplicate classes', () => {
  assert.equal(normalizeRuralValuationInputs({ landClasses:[{id:'T1'}], landComparables:[{landClassId:'T1',verified:false}] }).landClasses.length, 1);
  assert.throws(() => normalizeRuralValuationInputs({ landClasses:[{id:'T1'},{id:'T1'}] }), { status:422 });
  assert.throws(() => normalizeRuralValuationInputs({ landClasses:[{id:'T1'}], landComparables:[{landClassId:'T1',verified:true}] }), { status:422 });
});

test('valuation PDF prints the Article 49 calculation, evidence, blockers and an index', async () => {
  const input = completeInput();
  const calc = { ruralArticle49: calculateRuralValuation(input) };
  const pdf = await buildValuationPdf({ reference_catastral:'TEST-RURAL', status:'draft', analysis_data:{ cadastralUnits:[{municipality:'Almería',province:'Almería'}], initialAssumptions:{finalidad:'hipotecaria'}, subparcels:[] }, data:{ ...input, ruralProfile:input.ruralProfile }, calculations:calc, adopted_value_eur:null }, []);
  assert.equal(pdf.subarray(0,5).toString(), '%PDF-');
  const reportSource = await readFile(new URL('../valuation-engine/report.js', import.meta.url), 'utf8');
  assert.match(reportSource, /Artículo 49/);
  assert.match(reportSource, /Testigos de mercado/);
  assert.match(reportSource, /Índice del informe/);
  assert.match(reportSource, /CÁLCULO REALIZADO/);
});

test('mortgage discount rate must respect the five-year government debt floor and nominal rate floor', () => {
  const short = calculateRuralValuation(completeInput({ riskFreeRateMaturityYears: 3 }));
  assert.match(short.blockers.join(' '), /cinco años/);
  const below = calculateRuralValuation(completeInput({ nominalDiscountRatePct: 2, riskFreeRatePct: 3 }));
  assert.match(below.blockers.join(' '), /diferencial positivo/);
  const tooShort = calculateRuralValuation(completeInput({ riskFreeRateMaturityYears: 2 }));
  assert.match(tooShort.blockers.join(' '), /superior a dos años/);
});

test('Article 49(c) does not accept a wrong building valuation article for mortgage purpose', () => {
  const input = completeInput({ ruralAssets: [{ category:'other_building', name:'Vivienda', use:'Residencial', areaM2:100, constructionDescription:'Fábrica tradicional', antiquityYears:20, usefulLifeYears:100, conservationState:'Bueno', adequacySufficiency:'Adecuada', indicatedValueEur:20000, valuationMethod:'art46', source:'Informe técnico' }] });
  const result = calculateRuralValuation(input);
  assert.match(result.blockers.join(' '), /artículo 45/);
  assert.equal(result.article49.totalValueEur, null);
});

test('firm offers are converted to cash price after declared negotiation discount and costs', () => {
  const base = completeInput();
  const normalized = normalizeRuralValuationInputs({ landClasses:base.landClasses, landComparables:[{ ...base.landComparables[0], priceType:'firm_offer', offeredPriceEur:100000, negotiationDiscountPct:10, brokerageEur:2000, otherAdjustmentsEur:1000 }] });
  assert.equal(normalized.landComparables[0].priceEur, 87000);
});

test('Article 49(b) cannot be valued without gross replacement cost and physical/functional depreciation', () => {
  const input = completeInput({ ruralAssets: [{ category:'other_economic', name:'Nave', use:'Almacén industrial', areaM2:200, constructionDescription:'Estructura metálica', antiquityYears:10, usefulLifeYears:35, conservationState:'Bueno', adequacySufficiency:'Adecuada', indicatedValueEur:30000, valuationMethod:'coste_explotacion', source:'Informe técnico' }] });
  const result = calculateRuralValuation(input);
  assert.match(result.blockers.join(' '), /reemplazamiento bruto/);
  assert.equal(result.article49.totalValueEur, null);
});

test('discounted exploitation cash flows must use consecutive periods from the valuation date', () => {
  const input = completeInput({ incomeFlows: completeInput().incomeFlows.map((x,i)=>({...x,year:i===1?3:x.year})) });
  const result = calculateRuralValuation(input);
  assert.match(result.blockers.join(' '), /periodos consecutivos/);
  assert.equal(result.article49.totalValueEur, null);
});

test('nominal cash flows use the nominal discount rate without requiring an inflation conversion', () => {
  const input = completeInput({ cashFlowBasis:'nominal', expectedInflationPct:'' });
  const result = calculateRuralValuation(input);
  assert.equal(result.land.discountRateType, 'nominal');
  assert.equal(result.land.discountRatePct, 6);
  assert.equal(result.land.derivedRealRatePct, null);
  assert.equal(result.status, 'calculated_pending_professional_review');
});
