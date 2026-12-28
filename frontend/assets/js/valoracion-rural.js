document.addEventListener('DOMContentLoaded', () => {
  const $ = (selector) => document.querySelector(selector);
  const status = $('#valuation-status');
  const editor = $('#valuation-editor');
  let current = null;
  let comparables = [];
  let cropBudgets = [];
  let landClasses = [];
  let landComparables = [];
  let incomeFlows = [];
  let ruralAssets = [];
  let ruralProfile = {};
  let marketTransactions = [];
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = (value) => value == null ? '—' : new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:2}).format(Number(value));
  const num = (value) => value == null ? '' : String(value);
  async function api(url, options={}) { const response=await fetch(url,{credentials:'same-origin',...options,headers:{'Content-Type':'application/json',...(options.headers||{})}}); const data=await response.json().catch(()=>({})); if(!response.ok) { const error=new Error(data.detail||'Error de comunicación con la API.'); error.validation=data.validation; throw error; } return data; }

  async function loadAnalyses() {
    const select=$('#analysis-select');
    const rows=await api('/api/cadastre/analyses');
    const agrarianRows=rows.filter(r=>!r.tipoTasacion || String(r.tipoTasacion).toLowerCase()==='rural');
    select.innerHTML='<option value="">Selecciona una finca rústica…</option>'+agrarianRows.map(r=>`<option value="${esc(r.id)}">${esc(r.referenceCatastral)} · ${'Agrario'} · ${esc([r.municipality,r.province].filter(Boolean).join(', '))} · ${r.areaM2==null?'superficie s/d':Number(r.areaM2).toLocaleString('es-ES')+' m²'}</option>`).join('');
  }
  async function loadList() {
    const rows=await api('/api/valuations');
    $('#valuation-list').innerHTML=rows.length?rows.map(r=>`<tr><td><strong>${esc(r.referenceCatastral)}</strong></td><td>${r.tipoTasacion && String(r.tipoTasacion).toLowerCase()!=='rural'?'Histórico fuera del ámbito agrario':'Agrario'}</td><td>${esc(r.municipality||'—')}</td><td>${esc(r.status)}</td><td>${money(r.adoptedValueEur)}</td><td>${new Date(r.updatedAt).toLocaleDateString('es-ES')}</td><td><button class="button small-button" data-open-case="${esc(r.id)}" type="button">Abrir</button></td></tr>`).join(''):'<tr><td colspan="7">Todavía no hay hojas de valoración.</td></tr>';
  }
  function renderComparables() {
    $('#comparable-rows').innerHTML=comparables.length?comparables.map((c,i)=>`<tr data-comparable="${i}"><td><input data-field="source" aria-label="Fuente" value="${esc(c.source)}" placeholder="Fuente y referencia" /></td><td><input data-field="sourceUrl" aria-label="URL" value="${esc(c.sourceUrl)}" placeholder="https://…" /></td><td><input data-field="transactionDate" aria-label="Fecha" type="date" value="${esc(c.transactionDate?String(c.transactionDate).slice(0,10):'')}" /></td><td><input data-field="municipality" aria-label="Municipio" value="${esc(c.municipality)}" /></td><td><input data-field="surfaceM2" aria-label="Superficie" type="number" min="0" step="0.01" value="${esc(num(c.surfaceM2))}" /></td><td><input data-field="priceEur" aria-label="Precio" type="number" min="0" step="0.01" value="${esc(num(c.priceEur))}" /></td><td><input data-field="adjustmentPct" aria-label="Ajuste porcentual" type="number" min="-100" max="500" step="0.01" value="${esc(num(c.adjustmentPct??0))}" /></td><td><input data-field="verified" aria-label="Verificado" type="checkbox" ${c.verified?'checked':''} /></td><td><button class="button small-button" type="button" data-remove-comparable="${i}">Quitar</button></td></tr>`).join(''):'<tr><td colspan="9">No hay comparables añadidos.</td></tr>';
  }
  function renderCropBudgets() {
    const cropNum = value => value === null || value === undefined || value === '' ? '' : num(value);
    $('#crop-budget-rows').innerHTML=cropBudgets.length?cropBudgets.map((c,i)=>`<tr data-crop-budget="${i}"><td><input data-field="cropName" aria-label="Cultivo" value="${esc(c.cropName)}" placeholder="Olivar, almendro…"></td><td><input data-field="campaign" aria-label="Campaña" value="${esc(c.campaign)}" placeholder="2025/26"></td><td><input data-field="areaHa" aria-label="Superficie ha" type="number" min="0" step="0.0001" value="${esc(cropNum(c.areaHa))}"></td><td><input data-field="productionPerHa" aria-label="Producción por hectárea" type="number" min="0" step="0.01" value="${esc(cropNum(c.productionPerHa))}"></td><td><input data-field="productionUnit" aria-label="Unidad de producción" value="${esc(c.productionUnit||'kg')}" placeholder="kg, t, l…"></td><td><input data-field="priceEurPerUnit" aria-label="Precio por unidad" type="number" min="0" step="0.0001" value="${esc(cropNum(c.priceEurPerUnit))}"></td><td><input data-field="variableCostEurHa" aria-label="Coste variable por hectárea" type="number" min="0" step="0.01" value="${esc(cropNum(c.variableCostEurHa))}"></td><td><input data-field="fixedCostEurHa" aria-label="Coste fijo por hectárea" type="number" min="0" step="0.01" value="${esc(cropNum(c.fixedCostEurHa))}"></td><td><input data-field="subsidyEurHa" aria-label="Ayuda por hectárea" type="number" min="0" step="0.01" value="${esc(cropNum(c.subsidyEurHa))}"></td><td><input data-field="source" aria-label="Fuente del presupuesto" value="${esc(c.source)}" placeholder="Cuaderno, factura, estudio…"></td><td><input data-field="verified" aria-label="Verificado" type="checkbox" ${c.verified?'checked':''}></td><td><button class="button small-button" type="button" data-remove-crop-budget="${i}">Quitar</button></td></tr>`).join(''):'<tr><td colspan="12">No hay presupuestos de cultivo introducidos.</td></tr>';
  }
  function renderLandClasses() {
    $('#land-class-rows').innerHTML=landClasses.map((x,i)=>`<tr data-land-class="${i}"><td><input data-field="id" value="${esc(x.id||`T${i+1}`)}" aria-label="ID clase" readonly></td><td><input data-field="className" value="${esc(x.className)}" placeholder="Clase agrológica / calidad" aria-label="Clase"></td><td><input data-field="use" value="${esc(x.use)}" placeholder="Olivar, almendro, pastos…" aria-label="Aprovechamiento"></td><td><input data-field="areaHa" type="number" min="0" step="0.0001" value="${esc(num(x.areaHa))}" aria-label="Superficie ha"></td><td><select data-field="irrigationType"><option value="unknown" ${x.irrigationType==='unknown'?'selected':''}>Sin determinar</option><option value="dryland" ${x.irrigationType==='dryland'?'selected':''}>Secano</option><option value="irrigated" ${x.irrigationType==='irrigated'?'selected':''}>Regadío</option><option value="mixed" ${x.irrigationType==='mixed'?'selected':''}>Mixto</option></select></td><td><button class="button small-button" type="button" data-remove-land-class="${i}">Quitar</button></td></tr>`).join('')||'<tr><td colspan="6">Añade las clases de tierra de la finca.</td></tr>';
  }
  function renderLandComparables() {
    $('#land-comparable-rows').innerHTML=landComparables.map((x,i)=>`<tr data-land-comparable="${i}"><td><select data-field="landClassId">${landClasses.map((c,j)=>`<option value="${esc(c.id||`T${j+1}`)}" ${(x.landClassId||x.landClass)===(c.id||`T${j+1}`)?'selected':''}>${esc(c.id||`T${j+1}`)} · ${esc(c.className||c.use||'Clase')}</option>`).join('')}</select></td><td><input data-field="source" value="${esc(x.source)}" placeholder="Escritura / oferta / fuente"></td><td><input data-field="date" type="date" value="${esc(x.date||'')}"></td><td><input data-field="province" value="${esc(x.province)}"></td><td><input data-field="municipality" value="${esc(x.municipality)}"></td><td><input data-field="reference" value="${esc(x.reference)}"></td><td><select data-field="priceType"><option value="">Tipo…</option><option value="transaction" ${x.priceType==='transaction'?'selected':''}>Transacción</option><option value="firm_offer" ${x.priceType==='firm_offer'?'selected':''}>Oferta firme</option></select></td><td><input data-field="visitStatus" value="${esc(x.visitStatus)}" placeholder="Visitado / contrastado"></td><td><input data-field="areaHa" type="number" min="0" step="0.0001" value="${esc(num(x.areaHa))}"></td><td><input data-field="offeredPriceEur" type="number" min="0" step="0.01" value="${esc(num(x.offeredPriceEur))}"></td><td><input data-field="negotiationDiscountPct" type="number" min="0" max="100" step="0.01" value="${esc(num(x.negotiationDiscountPct??0))}"></td><td><input data-field="brokerageEur" type="number" min="0" step="0.01" value="${esc(num(x.brokerageEur??0))}"></td><td><input data-field="otherAdjustmentsEur" type="number" min="0" step="0.01" value="${esc(num(x.otherAdjustmentsEur??0))}"></td><td><output>${x.priceEur==null?'—':money(x.priceEur)}</output></td><td><input data-field="adjustmentPct" type="number" min="-100" max="500" step="0.01" value="${esc(num(x.adjustmentPct??0))}"></td><td><input data-field="adjustmentNotes" value="${esc(x.adjustmentNotes)}" placeholder="Variables y coeficientes"></td><td><input data-field="verified" type="checkbox" ${x.verified?'checked':''} aria-label="Verificado"></td><td><button class="button small-button" type="button" data-remove-land-comparable="${i}">Quitar</button></td></tr>`).join('')||'<tr><td colspan="18">Añade testigos de mercado por clase.</td></tr>';
  }
  function renderIncomeFlows() {
    $('#income-flow-rows').innerHTML=incomeFlows.map((x,i)=>`<tr data-income-flow="${i}"><td><input data-field="year" type="number" min="1" max="100" value="${esc(num(x.year))}"></td><td><input data-field="netProfitAfterTaxEur" type="number" step="0.01" value="${esc(num(x.netProfitAfterTaxEur))}"></td><td><input data-field="amortizationEur" type="number" min="0" step="0.01" value="${esc(num(x.amortizationEur))}"></td><td><input data-field="investmentEur" type="number" min="0" step="0.01" value="${esc(num(x.investmentEur))}"></td><td><input data-field="workingCapitalChangeEur" type="number" step="0.01" value="${esc(num(x.workingCapitalChangeEur))}"></td><td><input data-field="source" value="${esc(x.source)}" placeholder="Cuenta / estudio / ratio"></td><td><input data-field="verified" type="checkbox" ${x.verified?'checked':''}></td><td><button class="button small-button" type="button" data-remove-income-flow="${i}">Quitar</button></td></tr>`).join('')||'<tr><td colspan="8">Añade al menos tres ejercicios/proyecciones documentados.</td></tr>';
  }
  function renderRuralAssets() {
    $('#rural-asset-rows').innerHTML=ruralAssets.map((x,i)=>`<tr data-rural-asset="${i}"><td><select data-field="category"><option value="linked_agricultural" ${x.category==='linked_agricultural'?'selected':''}>Vinculada agraria · 49.a</option><option value="other_economic" ${x.category==='other_economic'?'selected':''}>Otra explotación · 49.b</option><option value="other_building" ${x.category==='other_building'?'selected':''}>Residencial / otra · 49.c</option></select></td><td><input data-field="name" value="${esc(x.name)}" placeholder="Nave, balsa, vivienda…"></td><td><input data-field="use" value="${esc(x.use)}" placeholder="Uso real"></td><td><input data-field="areaM2" type="number" min="0" value="${esc(num(x.areaM2))}"></td><td><input data-field="constructionDescription" value="${esc(x.constructionDescription)}" placeholder="Estructura, cubierta, instalaciones…"></td><td><input data-field="adequacySufficiency" value="${esc(x.adequacySufficiency)}" placeholder="Adecuada / suficiente…"></td><td><input data-field="antiquityYears" type="number" min="0" value="${esc(num(x.antiquityYears))}"></td><td><input data-field="usefulLifeYears" type="number" min="0" value="${esc(num(x.usefulLifeYears))}"></td><td><input data-field="conservationState" value="${esc(x.conservationState)}"></td><td><input data-field="nonRemovable" type="checkbox" ${x.nonRemovable?'checked':''}></td><td><input data-field="necessaryForExploitation" type="checkbox" ${x.necessaryForExploitation?'checked':''}></td><td><input data-field="includedInLandEvidence" value="${esc(x.includedInLandEvidence)}" placeholder="Cómo se integra en 49.a"></td><td><select data-field="valuationMethod"><option value="">Método…</option><option value="art45" ${x.valuationMethod==='art45'?'selected':''}>Artículo 45 · hipotecaria</option><option value="art46" ${x.valuationMethod==='art46'?'selected':''}>Artículo 46 · aseguradoras</option><option value="art47" ${x.valuationMethod==='art47'?'selected':''}>Artículo 47 · IIC inmobiliaria</option><option value="coste_explotacion" ${x.valuationMethod==='coste_explotacion'?'selected':''}>Coste / explotación · 49.b</option></select></td><td><input data-field="indicatedValueEur" type="number" min="0" step="0.01" value="${esc(num(x.indicatedValueEur))}"></td><td><input data-field="replacementGrossEur" type="number" min="0" step="0.01" value="${esc(num(x.replacementGrossEur))}"></td><td><input data-field="physicalDepreciationEur" type="number" min="0" step="0.01" value="${esc(num(x.physicalDepreciationEur))}"></td><td><input data-field="functionalDepreciationEur" type="number" min="0" step="0.01" value="${esc(num(x.functionalDepreciationEur))}"></td><td><output>${x.replacementNetEur==null?'—':money(x.replacementNetEur)}</output></td><td><input data-field="source" value="${esc(x.source)}" placeholder="Proyecto / peritación"></td><td><button class="button small-button" type="button" data-remove-rural-asset="${i}">Quitar</button></td></tr>`).join('')||'<tr><td colspan="20">Añade las construcciones e instalaciones de la finca, o deja vacío si no existen.</td></tr>';
  }
  function bindProfile() { document.querySelectorAll('[data-profile]').forEach(el=>{if(el.type==='checkbox')el.checked=ruralProfile[el.dataset.profile]===true;else el.value=ruralProfile[el.dataset.profile]||'';}); }
  function renderRuralValidation(calc) {
    const r=calc?.ruralArticle49;
    const node=$('#article49-validation');
    if(!r){node.textContent='Guarda la hoja para obtener la comprobación del artículo 49.';return;}
    const total=r.article49?.totalValueEur;
    node.innerHTML=`<strong>${r.status==='incomplete'?'Valoración incompleta · no emitir como valor ECO/805':'Cálculo artículo 49 · pendiente de revisión profesional'}</strong><p>${total==null?'No se calcula un valor total por faltar requisitos.':`Valor resultante calculado: ${money(total)}`}</p><p>Tierra: comparación ${money(r.land.comparisonValueEur)} · actualización ${money(r.land.updatedExploitationValueEur)} · adoptado (menor): ${money(r.land.adoptedValueEur)}</p><p>Otras explotaciones económicas 49.b: ${money(r.buildings.otherEconomicBuildingsValueEur)} · otros edificios 49.c: ${money(r.buildings.otherBuildingsValueEur)}</p>${r.blockers.length?'<h4>Bloqueos</h4><ul>'+r.blockers.map(x=>`<li>${esc(x)}</li>`).join('')+'</ul>':''}${r.warnings.length?'<h4>Advertencias</h4><ul>'+r.warnings.map(x=>`<li>${esc(x)}</li>`).join('')+'</ul>':''}`;
  }
  function renderResults(calculations) {
    const c=calculations||{};
    const cards=[];
    if(c.comparison) cards.push(`<article><span>Indicador de comparación complementario · ${c.comparison.sampleCount} comparables</span><strong>${money(c.comparison.indicatedValueEur)}</strong><small>${money(c.comparison.unitValueEurHa ?? (c.comparison.unitValueEurM2==null?null:Number(c.comparison.unitValueEurM2)*10000))} / ha · media simple ajustada</small></article>`);
    if(c.income) cards.push(`<article><span>Capitalización de renta arrendaticia</span><strong>${money(c.income.indicatedValueEur)}</strong><small>${money(c.income.annualRentEur)} anuales · tasa ${c.income.capitalizationRatePct}%</small></article>`);
    if(!c.agrarianIncome && cropBudgets.length) cards.push(`<article><span>Presupuestos agrarios pendientes</span><strong>Sin calcular</strong><small>${cropBudgets.length} líneas no verificadas o incompletas; no intervienen en el valor.</small></article>`);
    if(c.agrarianIncome) cards.push(`<article><span>Renta neta agraria complementaria · ${c.agrarianIncome.cropCount} cultivos verificados · ${c.agrarianIncome.campaignCount} campañas</span><strong>${money(c.agrarianIncome.indicatedValueEur)}</strong><small>${money(c.agrarianIncome.netAnnualIncomeEur)} netos/año · ${Number(c.agrarianIncome.areaHa).toLocaleString('es-ES')} ha · ${c.agrarianIncome.capitalizationRatePct==null?'sin capitalizar':`tasa ${c.agrarianIncome.capitalizationRatePct}%`}</small>${(c.agrarianIncome.warnings||[]).map(w=>`<small>${esc(w)}</small>`).join('')}</article>`);
    if(c.cost) cards.push(`<article><span>Indicador de coste complementario · no integrado en artículo 49</span><strong>${money(c.cost.indicatedValueEur)}</strong><small>Costes declarados menos depreciación ${c.cost.depreciationPct}%</small></article>`);
    if(c.comparisonNotice) cards.push('<article>'+esc(c.comparisonNotice)+'</article>');
    const rural=c.ruralArticle49;
    if(rural) cards.push(`<article class="rural-result-card"><span>Artículo 49 · ${rural.status==='incomplete'?'Incompleto':'Pendiente de revisión profesional'}</span><strong>${money(rural.article49.totalValueEur)}</strong><small>Tierra: menor entre comparación y actualización · Componentes 49.b y 49.c separados</small></article>`);
    $('#valuation-results').innerHTML=cards.length?cards.join(''):'<p class="muted">No hay datos suficientes para calcular un método.</p>';
    renderRuralValidation(c);
  }
  function buildValuationPayload() {
    return {
      surfaceM2:$('#surface-m2').value,
      annualRentEur:$('#annual-rent').value,
      capitalizationRatePct:$('#capitalization-rate').value,
      replacementCostEur:$('#replacement-cost').value,
      improvementsCostEur:$('#improvements-cost').value,
      depreciationPct:$('#depreciation').value,
      cashFlowBasis:$('#cash-flow-basis').value,
      nominalDiscountRatePct:$('#nominal-discount-rate').value,
      riskFreeRatePct:$('#risk-free-rate').value,
      riskFreeRateMaturityYears:$('#risk-free-maturity').value,
      riskFreeRatePeriodMonths:$('#risk-free-period').value,
      expectedInflationPct:$('#expected-inflation').value,
      riskFreeRateSource:$('#risk-free-source').value,
      discountRateSource:$('#discount-rate-source').value,
      reversionValueEur:$('#reversion-value').value,
      reversionJustification:$('#reversion-justification').value,
      ruralProfile, landClasses, landComparables, incomeFlows, ruralAssets,
      assumptions:$('#assumptions').value,
      cultivationNotes:$('#cultivation-notes').value,
      improvementsDescription:$('#improvements-description').value,
      reservesNotes:$('#reserves-notes').value,
      cropBudgets,
      comparables,
      adoptedValueEur:$('#adopted-value').value,
      adoptedMethod:$('#adopted-method').value,
      status:$('#valuation-state').value,
    };
  }
  async function saveCurrentValuation() {
    if (!current) throw new Error('Abre primero una hoja de valoración.');
    await api(`/api/valuations/${encodeURIComponent(current.id)}`, {
      method:'PUT', body:JSON.stringify(buildValuationPayload()),
    });
    await openCase(current.id);
    await loadList();
  }

  async function openCase(id) {
    const row=await api(`/api/valuations/${encodeURIComponent(id)}`); current=row; comparables=(row.comparables||[]).map(c=>({...c})); cropBudgets=(row.data?.cropBudgets||[]).map(c=>({...c}));
    marketTransactions = [];
    $('#market-transaction-select').length = 1;
    $('#market-transaction-status').textContent = '';
    const outOfScope=Boolean(row.analysisData?.tipo_tasacion && String(row.analysisData.tipo_tasacion).toLowerCase()!=='rural');
    $('#case-reference').textContent=row.referenceCatastral; $('#case-meta').textContent=outOfScope?`Histórico ${row.analysisData.tipo_tasacion} · solo consulta · Hoja ${row.id}`:`Tasación agraria · Parcela ${row.parcelReference||'—'} · Hoja ${row.id}`; $('#case-status').textContent=row.status.toUpperCase();
    const subparcels=row.analysisData?.subparcels||[];
    $('#valuation-subparcels').innerHTML=subparcels.length?subparcels.map(x=>`<tr><td>${esc(x.code)}</td><td>${esc([x.cadastralClassification,x.crop].filter(Boolean).join(' · ')||'—')}</td><td>${esc(x.productiveIntensity||'—')}</td><td>${x.surfaceM2==null?'—':Number(x.surfaceM2).toLocaleString('es-ES')+' m²'}</td></tr>`).join(''):'<tr><td colspan="4">Catastro no ha devuelto subparcelas para este análisis.</td></tr>';
    ruralProfile={...(row.data?.ruralProfile||{})}; landClasses=(row.data?.landClasses||[]).map(x=>({...x})); landComparables=(row.data?.landComparables||[]).map(x=>({...x})); incomeFlows=(row.data?.incomeFlows||[]).map(x=>({...x})); ruralAssets=(row.data?.ruralAssets||[]).map(x=>({...x}));
    bindProfile(); renderLandClasses(); renderLandComparables(); renderIncomeFlows(); renderRuralAssets();
    $('#cash-flow-basis').value=row.data?.cashFlowBasis||''; $('#nominal-discount-rate').value=num(row.data?.nominalDiscountRatePct); $('#risk-free-rate').value=num(row.data?.riskFreeRatePct); $('#risk-free-maturity').value=num(row.data?.riskFreeRateMaturityYears); $('#risk-free-period').value=num(row.data?.riskFreeRatePeriodMonths); $('#expected-inflation').value=num(row.data?.expectedInflationPct); $('#risk-free-source').value=row.data?.riskFreeRateSource||''; $('#discount-rate-source').value=row.data?.discountRateSource||''; $('#reversion-value').value=num(row.data?.reversionValueEur); $('#reversion-justification').value=row.data?.reversionJustification||'';
    $('#surface-m2').value=num(row.data?.surfaceM2); $('#annual-rent').value=num(row.data?.annualRentEur); $('#capitalization-rate').value=num(row.data?.capitalizationRatePct); $('#replacement-cost').value=num(row.data?.replacementCostEur); $('#improvements-cost').value=num(row.data?.improvementsCostEur); $('#depreciation').value=num(row.data?.depreciationPct); $('#assumptions').value=row.data?.assumptions||''; $('#cultivation-notes').value=row.data?.cultivationNotes||''; $('#improvements-description').value=row.data?.improvementsDescription||''; $('#reserves-notes').value=row.data?.reservesNotes||''; $('#adopted-value').value=num(row.adoptedValueEur); $('#adopted-method').value=row.adoptedMethod||''; $('#valuation-state').value=row.status==='review'?'review':'draft';
    renderComparables(); renderCropBudgets(); renderResults(row.calculations);
    editor.querySelectorAll('input,textarea,select,button').forEach(control=>{control.disabled=outOfScope;});
    $('#save-status').textContent=outOfScope?'Este expediente histórico está fuera del ámbito agrario y se conserva solo para consulta.':'';
    editor.hidden=false; editor.scrollIntoView({behavior:'smooth',block:'start'});
  }
  $('#load-market-transactions').addEventListener('click', async () => {
    const activeCase = current;
    const button = $('#load-market-transactions');
    const select = $('#market-transaction-select');
    const message = $('#market-transaction-status');
    button.disabled = true;
    select.length = 1;
    marketTransactions = [];
    message.textContent = 'Consultando el registro de mercado.';
    try {
      const rows = await api('/api/market/transactions');
      if (current !== activeCase) return;
      marketTransactions = rows;
      for (const row of rows) {
        const label = [row.transactionDate, row.municipalityName || row.provinceName, money(row.priceEur), row.sourceReference || row.id].filter(Boolean).join(' · ');
        select.add(new Option(label, row.id));
      }
      message.textContent = rows.length ? 'Selecciona la compraventa y revisa la clase, la visita y la homogeneización.' : 'El registro no contiene compraventas documentadas.';
    } catch (error) {
      if (current === activeCase) message.textContent = error.message;
    } finally {
      if (current === activeCase) button.disabled = false;
    }
  });
  $('#add-market-transaction').addEventListener('click', () => {
    const message = $('#market-transaction-status');
    const row = marketTransactions.find(item => item.id === $('#market-transaction-select').value);
    if (!row || !landClasses.length) {
      message.textContent = 'Añade una clase de tierra y selecciona una compraventa.';
      return;
    }
    const reference = String(row.sourceReference || row.id).slice(0, 100);
    if (landComparables.some(item => item.reference === reference && item.source === row.sourceName)) {
      message.textContent = 'La compraventa ya está incorporada en esta hoja.';
      return;
    }
    landComparables.push({
      landClassId: landClasses[0].id, source: row.sourceName, reference, date: row.transactionDate || '',
      province: row.provinceName || '', municipality: row.municipalityName || '', priceType: 'transaction',
      areaHa: row.landAreaHa, offeredPriceEur: row.priceEur, verified: false,
    });
    renderLandComparables();
    message.textContent = 'Compraventa añadida como testigo pendiente de revisión.';
  });
  document.querySelectorAll('[data-profile]').forEach(el=>{const save=()=>{ruralProfile[el.dataset.profile]=el.type==='checkbox'?el.checked:el.value;};el.addEventListener('input',save);el.addEventListener('change',save);});
  $('#add-land-class').addEventListener('click',()=>{landClasses.push({id:`T${landClasses.length+1}`,className:'',use:'',areaHa:'',irrigationType:'unknown'});renderLandClasses();renderLandComparables();});
  $('#land-class-rows').addEventListener('input',e=>{const tr=e.target.closest('[data-land-class]');if(!tr)return;const x=landClasses[Number(tr.dataset.landClass)];if(e.target.dataset.field)x[e.target.dataset.field]=e.target.value;});
  $('#land-class-rows').addEventListener('change',e=>{const tr=e.target.closest('[data-land-class]');if(!tr)return;const x=landClasses[Number(tr.dataset.landClass)];if(e.target.dataset.field)x[e.target.dataset.field]=e.target.value;});
  $('#land-class-rows').addEventListener('click',e=>{const b=e.target.closest('[data-remove-land-class]');if(!b)return;landClasses.splice(Number(b.dataset.removeLandClass),1);renderLandClasses();renderLandComparables();});
  $('#add-land-comparable').addEventListener('click',()=>{landComparables.push({landClassId:landClasses[0]?.id||'T1',source:'',date:'',province:'',municipality:'',reference:'',priceType:'',visitStatus:'',areaHa:'',offeredPriceEur:'',negotiationDiscountPct:0,brokerageEur:0,otherAdjustmentsEur:0,priceEur:'',adjustmentPct:0,adjustmentNotes:'',verified:false});renderLandComparables();});
  $('#land-comparable-rows').addEventListener('input',e=>{const tr=e.target.closest('[data-land-comparable]');if(!tr)return;const x=landComparables[Number(tr.dataset.landComparable)];if(e.target.dataset.field)x[e.target.dataset.field]=e.target.value;});
  $('#land-comparable-rows').addEventListener('change',e=>{const tr=e.target.closest('[data-land-comparable]');if(!tr)return;const x=landComparables[Number(tr.dataset.landComparable)];if(e.target.dataset.field)x[e.target.dataset.field]=e.target.type==='checkbox'?e.target.checked:e.target.value;});
  $('#land-comparable-rows').addEventListener('click',e=>{const b=e.target.closest('[data-remove-land-comparable]');if(!b)return;landComparables.splice(Number(b.dataset.removeLandComparable),1);renderLandComparables();});
  $('#add-income-flow').addEventListener('click',()=>{incomeFlows.push({year:incomeFlows.length+1,netProfitAfterTaxEur:'',amortizationEur:'',investmentEur:'',workingCapitalChangeEur:0,source:'',verified:false});renderIncomeFlows();});
  $('#income-flow-rows').addEventListener('input',e=>{const tr=e.target.closest('[data-income-flow]');if(!tr)return;const x=incomeFlows[Number(tr.dataset.incomeFlow)];if(e.target.dataset.field)x[e.target.dataset.field]=e.target.value;});
  $('#income-flow-rows').addEventListener('change',e=>{const tr=e.target.closest('[data-income-flow]');if(!tr)return;const x=incomeFlows[Number(tr.dataset.incomeFlow)];if(e.target.dataset.field)x[e.target.dataset.field]=e.target.type==='checkbox'?e.target.checked:e.target.value;});
  $('#income-flow-rows').addEventListener('click',e=>{const b=e.target.closest('[data-remove-income-flow]');if(!b)return;incomeFlows.splice(Number(b.dataset.removeIncomeFlow),1);renderIncomeFlows();});
  $('#add-rural-asset').addEventListener('click',()=>{ruralAssets.push({category:'linked_agricultural',name:'',use:'',areaM2:'',constructionDescription:'',antiquityYears:'',usefulLifeYears:'',conservationState:'',adequacySufficiency:'',nonRemovable:false,necessaryForExploitation:false,includedInLandEvidence:'',indicatedValueEur:'',replacementGrossEur:'',physicalDepreciationEur:'',functionalDepreciationEur:'',replacementNetEur:null,valuationMethod:'',source:''});renderRuralAssets();});
  $('#rural-asset-rows').addEventListener('input',e=>{const tr=e.target.closest('[data-rural-asset]');if(!tr)return;const x=ruralAssets[Number(tr.dataset.ruralAsset)];if(e.target.dataset.field)x[e.target.dataset.field]=e.target.value;});
  $('#rural-asset-rows').addEventListener('change',e=>{const tr=e.target.closest('[data-rural-asset]');if(!tr)return;const x=ruralAssets[Number(tr.dataset.ruralAsset)];if(e.target.dataset.field)x[e.target.dataset.field]=e.target.type==='checkbox'?e.target.checked:e.target.value;});
  $('#rural-asset-rows').addEventListener('click',e=>{const b=e.target.closest('[data-remove-rural-asset]');if(!b)return;ruralAssets.splice(Number(b.dataset.removeRuralAsset),1);renderRuralAssets();});

  $('#create-valuation').addEventListener('click',async()=>{const analysisId=$('#analysis-select').value;if(!analysisId){status.textContent='Selecciona primero un análisis catastral.';return;}try{const row=await api('/api/valuations',{method:'POST',body:JSON.stringify({analysisId})});status.textContent='Hoja creada.';await loadList();await openCase(row.id);}catch(e){if(e.message.includes('ya tiene')){const all=await api('/api/valuations');const found=all.find(x=>x.analysisId===$('#analysis-select').value);if(found)await openCase(found.id);else status.textContent=e.message;}else status.textContent=e.validation?.blocked?.length ? e.message+' '+e.validation.blocked.join(' ') : e.message;}});
  $('#valuation-list').addEventListener('click',async e=>{const b=e.target.closest('[data-open-case]');if(!b)return;b.disabled=true;try{await openCase(b.dataset.openCase);}catch(err){status.textContent=err.message;}finally{b.disabled=false;}});
  $('#add-crop-budget').addEventListener('click',()=>{cropBudgets.push({cropName:'',campaign:'',areaHa:'',productionPerHa:'',productionUnit:'kg',priceEurPerUnit:'',variableCostEurHa:'',fixedCostEurHa:'',subsidyEurHa:'',source:'',verified:false});renderCropBudgets();});
  $('#crop-budget-rows').addEventListener('input',e=>{const tr=e.target.closest('[data-crop-budget]');if(!tr)return;const crop=cropBudgets[Number(tr.dataset.cropBudget)];const key=e.target.dataset.field;if(!key||e.target.type==='checkbox')return;crop[key]=e.target.value;});
  $('#crop-budget-rows').addEventListener('change',e=>{const tr=e.target.closest('[data-crop-budget]');if(!tr)return;const crop=cropBudgets[Number(tr.dataset.cropBudget)];if(e.target.dataset.field==='verified')crop.verified=e.target.checked;});
  $('#crop-budget-rows').addEventListener('click',e=>{const b=e.target.closest('[data-remove-crop-budget]');if(!b)return;cropBudgets.splice(Number(b.dataset.removeCropBudget),1);renderCropBudgets();});
  $('#add-comparable').addEventListener('click',()=>{comparables.push({source:'',municipality:'',surfaceM2:'',priceEur:'',adjustmentPct:0,verified:false});renderComparables();});
  $('#comparable-rows').addEventListener('input',e=>{const tr=e.target.closest('[data-comparable]');if(!tr)return;const c=comparables[Number(tr.dataset.comparable)];const key=e.target.dataset.field;if(!key)return;c[key]=e.target.type==='checkbox'?e.target.checked:e.target.value;});
  $('#comparable-rows').addEventListener('change',e=>{const tr=e.target.closest('[data-comparable]');if(!tr)return;const c=comparables[Number(tr.dataset.comparable)];if(e.target.dataset.field==='verified')c.verified=e.target.checked;});
  $('#comparable-rows').addEventListener('click',e=>{const b=e.target.closest('[data-remove-comparable]');if(!b)return;comparables.splice(Number(b.dataset.removeComparable),1);renderComparables();});
  $('#download-valuation-report').addEventListener('click', async () => {
    if (!current) { status.textContent = 'Abre primero una hoja de valoración.'; return; }
    const button = $('#download-valuation-report');
    button.disabled = true;
    try {
      $('#save-status').textContent = 'Guardando cambios antes de generar el PDF…';
      await saveCurrentValuation();
      const response = await fetch(`/api/valuations/${encodeURIComponent(current.id)}/report.pdf`, { credentials: 'same-origin' });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.detail || 'No se pudo generar el informe PDF.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `valoracion-agraria-${String(current.referenceCatastral || current.id).replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      $('#save-status').textContent = 'Informe PDF generado y registrado en la biblioteca documental.';
    } catch (error) {
      $('#save-status').textContent = error.message;
    } finally { button.disabled = false; }
  });
  $('#save-valuation').addEventListener('click',async()=>{if(!current)return;const b=$('#save-valuation');b.disabled=true;$('#save-status').textContent='Guardando y calculando…';try{await saveCurrentValuation();$('#save-status').textContent='Guardado correctamente.';}catch(e){$('#save-status').textContent=e.validation?.blocked?.length ? e.message+' '+e.validation.blocked.join(' ') : e.message;}finally{b.disabled=false;}});
  Promise.all([loadAnalyses(),loadList()]).catch(e=>{status.textContent=e.message;});
});
