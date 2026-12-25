document.addEventListener('DOMContentLoaded', () => {
  const $ = (selector) => document.querySelector(selector);
  const status = $('#valuation-status');
  const editor = $('#valuation-editor');
  let current = null;
  let comparables = [];
  let cropBudgets = [];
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
  const fmtN=(value,decimals=2)=>value==null||!Number.isFinite(Number(value))?'—':new Intl.NumberFormat('es-ES',{minimumFractionDigits:decimals,maximumFractionDigits:decimals}).format(Number(value));
  // T13: tabla de testigos homogeneizados en navegador, desde la misma
  // salida del motor (calculations.comparacion.filas) que alimenta el PDF.
  function renderTestigos(calculations) {
    const body=$('#testigos-rows'); if(!body) return;
    const resumen=$('#testigos-resumen'); const justif=$('#testigos-justificaciones');
    const comp=calculations?.comparacion;
    const filas=Array.isArray(comp?.filas)?comp.filas:[];
    if(!comp||comp.error||!filas.length){
      body.innerHTML=`<tr><td colspan="7">${esc(comp?.error?`Comparación no disponible: ${comp.error}`:'Sin testigos homogeneizados en esta hoja: comparación no comprobada, sin testigos inventados.')}</td></tr>`;
      if(resumen) resumen.textContent=''; if(justif) justif.textContent=''; return;
    }
    const ajustesTexto=(fila)=>{
      const partes=Object.entries(fila.coeficientes||{}).filter(([,coef])=>coef?.valor!==1)
        .map(([clave,coef])=>`${clave} ×${fmtN(coef.valor)}`);
      if(fila.factorTemporal!==1) partes.push(`temporal ×${fmtN(fila.factorTemporal)}`);
      return partes.length?partes.join(' · '):'Sin ajustes';
    };
    body.innerHTML=filas.map(fila=>{
      const t=fila.testigo||{};
      const estado=fila.excluido?`Excluido: ${fila.motivoExclusion||'sin motivo consignado'}`
        :(fila.atipico?'Atípico (incluido)':'Incluido');
      return `<tr><td><strong>${esc(fila.id)}</strong></td>`
        +`<td>${esc([t.tipoDato,t.fuente,t.fecha,t.municipio||t.ubicacion].filter(Boolean).join(' · ')||'—')}</td>`
        +`<td>${fmtN(t.superficieM2,0)} m² · ${money(t.precioTotal)}</td>`
        +`<td>${fmtN(fila.precioUnitario)} €/m²</td>`
        +`<td>${esc(ajustesTexto(fila))}</td>`
        +`<td>${fmtN(fila.precioUnitarioAjustado)} €/m²</td>`
        +`<td>${fila.pesoPct==null?'—':`${fmtN(fila.pesoPct,1)} %`} · ${esc(estado)}</td></tr>`;
    }).join('');
    const r=comp.resultados||{};
    if(resumen) resumen.textContent=`Incluidos: ${r.nIncluidos??0} · Excluidos: ${r.nExcluidos??0} · Media ponderada ${fmtN(r.mediaPonderada)} €/m² · Mediana ${fmtN(r.mediana)} €/m² · Q1 ${fmtN(r.q1)} · Q3 ${fmtN(r.q3)} · IQR ${fmtN(r.iqr)} €/m² · Mínimo ${fmtN(r.minimo)} · Máximo ${fmtN(r.maximo)} €/m² · Suma de pesos ${fmtN((r.sumaPesos??0)*100,1)} %. Valor unitario propuesto por el cálculo: ${fmtN(comp.valorUnitarioPropuesto)} €/m²${comp.valorTotalIndicativo!=null?` · Valor total indicativo: ${money(comp.valorTotalIndicativo)} sobre ${fmtN(comp.superficieAdoptada?.m2,0)} m² (${comp.superficieAdoptada?.etiqueta||'superficie adoptada'}).`:' · Sin total indicativo (superficie del sujeto sin elegir/etiquetar).'} Pesos: ${comp.formulaPeso||''}`;
    const justificaciones=filas.flatMap(fila=>Object.entries(fila.coeficientes||{})
      .filter(([,coef])=>coef?.valor!==1)
      .map(([clave,coef])=>`${fila.id} · ${clave} ×${fmtN(coef.valor)}: ${coef.justificacion||'SIN JUSTIFICACIÓN CONSIGNADA (ajuste no defendible tal como consta)'}`));
    if(justif) justif.textContent=justificaciones.length
      ?`Justificación de coeficientes distintos de 1: ${justificaciones.join(' · ')}.`
      :'Sin coeficientes distintos de 1: ningún ajuste de homogeneización requiere justificación.';
  }
  function renderResults(calculations) {
    renderTestigos(calculations);
    const c=calculations||{};
    const cards=[];
    if(c.comparison) cards.push(`<article><span>Comparación · ${c.comparison.sampleCount} comparables verificados</span><strong>${money(c.comparison.indicatedValueEur)}</strong><small>${money(c.comparison.unitValueEurHa ?? (c.comparison.unitValueEurM2==null?null:Number(c.comparison.unitValueEurM2)*10000))} / ha · media simple ajustada</small></article>`);
    if(c.income) cards.push(`<article><span>Capitalización de renta arrendaticia</span><strong>${money(c.income.indicatedValueEur)}</strong><small>${money(c.income.annualRentEur)} anuales · tasa ${c.income.capitalizationRatePct}%</small></article>`);
    if(!c.agrarianIncome && cropBudgets.length) cards.push(`<article><span>Presupuestos agrarios pendientes</span><strong>Sin calcular</strong><small>${cropBudgets.length} líneas no verificadas o incompletas; no intervienen en el valor.</small></article>`);
    if(c.agrarianIncome) cards.push(`<article><span>Renta neta agraria · ${c.agrarianIncome.cropCount} cultivos verificados · ${c.agrarianIncome.campaignCount} campañas</span><strong>${money(c.agrarianIncome.indicatedValueEur)}</strong><small>${money(c.agrarianIncome.netAnnualIncomeEur)} netos/año · ${Number(c.agrarianIncome.areaHa).toLocaleString('es-ES')} ha · ${c.agrarianIncome.capitalizationRatePct==null?'sin capitalizar':`tasa ${c.agrarianIncome.capitalizationRatePct}%`}</small>${(c.agrarianIncome.warnings||[]).map(w=>`<small>${esc(w)}</small>`).join('')}</article>`);
    if(c.cost) cards.push(`<article><span>Coste depreciado</span><strong>${money(c.cost.indicatedValueEur)}</strong><small>Costes declarados menos depreciación ${c.cost.depreciationPct}%</small></article>`);
    $('#valuation-results').innerHTML=cards.length?cards.join(''):'<p class="muted">No hay datos suficientes para calcular un método. Añade comparables verificados o datos de rentas/costes completos.</p>';
  }
  function buildValuationPayload() {
    return {
      surfaceM2:$('#surface-m2').value,
      annualRentEur:$('#annual-rent').value,
      capitalizationRatePct:$('#capitalization-rate').value,
      replacementCostEur:$('#replacement-cost').value,
      improvementsCostEur:$('#improvements-cost').value,
      depreciationPct:$('#depreciation').value,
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
    const outOfScope=Boolean(row.analysisData?.tipo_tasacion && String(row.analysisData.tipo_tasacion).toLowerCase()!=='rural');
    $('#case-reference').textContent=row.referenceCatastral; $('#case-meta').textContent=outOfScope?`Histórico ${row.analysisData.tipo_tasacion} · solo consulta · Hoja ${row.id}`:`Tasación agraria · Parcela ${row.parcelReference||'—'} · Hoja ${row.id}`; $('#case-status').textContent=row.status.toUpperCase();
    const subparcels=row.analysisData?.subparcels||[];
    $('#valuation-subparcels').innerHTML=subparcels.length?subparcels.map(x=>`<tr><td>${esc(x.code)}</td><td>${esc([x.cadastralClassification,x.crop].filter(Boolean).join(' · ')||'—')}</td><td>${esc(x.productiveIntensity||'—')}</td><td>${x.surfaceM2==null?'—':Number(x.surfaceM2).toLocaleString('es-ES')+' m²'}</td></tr>`).join(''):'<tr><td colspan="4">Catastro no ha devuelto subparcelas para este análisis.</td></tr>';
    $('#surface-m2').value=num(row.data?.surfaceM2); $('#annual-rent').value=num(row.data?.annualRentEur); $('#capitalization-rate').value=num(row.data?.capitalizationRatePct); $('#replacement-cost').value=num(row.data?.replacementCostEur); $('#improvements-cost').value=num(row.data?.improvementsCostEur); $('#depreciation').value=num(row.data?.depreciationPct); $('#assumptions').value=row.data?.assumptions||''; $('#cultivation-notes').value=row.data?.cultivationNotes||''; $('#improvements-description').value=row.data?.improvementsDescription||''; $('#reserves-notes').value=row.data?.reservesNotes||''; $('#adopted-value').value=num(row.adoptedValueEur); $('#adopted-method').value=row.adoptedMethod||''; $('#valuation-state').value=row.status==='review'?'review':'draft';
    renderComparables(); renderCropBudgets(); renderResults(row.calculations);
    editor.querySelectorAll('input,textarea,select,button').forEach(control=>{control.disabled=outOfScope;});
    $('#save-status').textContent=outOfScope?'Este expediente histórico está fuera del ámbito agrario y se conserva solo para consulta.':'';
    editor.hidden=false; editor.scrollIntoView({behavior:'smooth',block:'start'});
  }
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
