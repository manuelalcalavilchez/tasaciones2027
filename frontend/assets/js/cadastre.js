document.addEventListener('DOMContentLoaded', () => {
  const form = document.querySelector('#cadastral-form');
  if (!form) return;
  const status = document.querySelector('#analysis-status');
  const button = document.querySelector('#analyse-button');
  const result = document.querySelector('#analysis-result');
  const number = (value) => value == null ? '—' : new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(Number(value));
  const esc = (value) => String(value ?? '—').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));

  function renderAnalysis(payload) {
    const data = payload.data || payload;
    const units = Array.isArray(data.cadastralUnits) ? data.cadastralUnits : [];
    const constructions = Array.isArray(data.constructions) ? data.constructions : [];
    const subparcels = Array.isArray(data.subparcels) ? data.subparcels : [];
    const primary = units[0] || {};
    const property = data.property || {};
    const parcel = data.parcel || {};
    document.querySelector('#result-reference').textContent = payload.referenceCatastral || data.referenceInput || '—';
    document.querySelector('#result-location').textContent = [primary.address || property.address, primary.municipality, primary.province].filter(Boolean).join(' · ') || 'Localización no disponible';
    document.querySelector('#result-area').textContent = number(parcel.areaM2 ?? property.landSurfaceM2);
    document.querySelector('#result-units').textContent = units.length;
    document.querySelector('#result-buildings').textContent = constructions.length;
    document.querySelector('#result-subparcels').textContent = subparcels.length;
    const details = [
      ['Naturaleza', primary.propertyType === 'UR' ? 'Urbana' : primary.propertyType === 'RU' ? 'Rústica' : primary.propertyType],
      ['Uso principal', primary.use], ['Superficie finca / solar', property.landSurfaceM2 ?? property.solarSurfaceM2 ? `${number(property.landSurfaceM2 ?? property.solarSurfaceM2)} m²` : null],
      ['Año de construcción', primary.yearBuilt], ['Código postal', primary.postalCode], ['Paraje', primary.paraje],
      ['Polígono / parcela', [primary.polygon, primary.parcel].filter(Boolean).join(' / ')],
    ];
    document.querySelector('#property-details').innerHTML = details.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value || 'No disponible')}</dd></div>`).join('');
    document.querySelector('#source-list').innerHTML = (data.sources || []).map((source) => `<article><strong>${esc(source.name)}</strong><span>${esc(source.service)} · ${esc(source.status || 'consultado')}</span></article>`).join('') || '<p class="muted">No hay fuentes registradas.</p>';
    document.querySelector('#construction-rows').innerHTML = constructions.length ? constructions.map((item) => `<tr><td>${esc(item.use)}</td><td>${esc(item.typology)}</td><td>${item.surfaceM2 == null ? '—' : `${number(item.surfaceM2)} m²`}</td></tr>`).join('') : '<tr><td colspan="3">Sin unidades constructivas devueltas por Catastro.</td></tr>';
    document.querySelector('#subparcel-rows').innerHTML = subparcels.length ? subparcels.map((item) => `<tr><td>${esc(item.code)}</td><td>${esc([item.cadastralClassification, item.crop].filter(Boolean).join(' · '))}</td><td>${esc(item.productiveIntensity)}</td><td>${item.surfaceM2 == null ? '—' : `${number(item.surfaceM2)} m²`}</td></tr>`).join('') : '<tr><td colspan="4">Sin subparcelas devueltas por Catastro.</td></tr>';
    const warnings = document.querySelector('#analysis-warnings');
    if (data.warnings?.length) { warnings.hidden = false; warnings.textContent = data.warnings.join(' '); } else { warnings.hidden = true; }
    const pdf = document.querySelector('#pdf-link');
    pdf.href = `/api/cadastre/analyses/${encodeURIComponent(payload.id)}/report.pdf`;
    result.hidden = false;
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function loadRecent() {
    const body = document.querySelector('#recent-analyses');
    try {
      const response = await fetch('/api/cadastre/analyses', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('No se pudo cargar el historial.');
      const rows = await response.json();
      body.innerHTML = rows.length ? rows.map((row) => `<tr><td><strong>${esc(row.referenceCatastral)}</strong></td><td>${esc([row.municipality, row.province].filter(Boolean).join(' · '))}</td><td>${row.areaM2 == null ? '—' : `${number(row.areaM2)} m²`}</td><td>${new Date(row.createdAt).toLocaleDateString('es-ES')}</td><td><button class="button small-button" type="button" data-open-analysis="${esc(row.id)}">Abrir</button></td></tr>`).join('') : '<tr><td colspan="5">Todavía no hay análisis guardados.</td></tr>';
    } catch (error) { body.innerHTML = `<tr><td colspan="5">${esc(error.message)}</td></tr>`; }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    button.disabled = true;
    result.hidden = true;
    status.textContent = 'Consultando Catastro y cartografía INSPIRE…';
    status.className = 'analysis-status';
    try {
      const response = await fetch('/api/cadastre/analyses', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ referenceCatastral: form.elements.referenceCatastral.value }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo completar el análisis.');
      status.textContent = 'Análisis guardado. Ya puedes generar el dossier PDF.';
      status.className = 'analysis-status success';
      renderAnalysis(data);
      await loadRecent();
    } catch (error) {
      status.textContent = error.message;
      status.className = 'analysis-status error';
    } finally { button.disabled = false; }
  });

  document.querySelector('#recent-analyses').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-open-analysis]');
    if (!button) return;
    button.disabled = true;
    try {
      const response = await fetch(`/api/cadastre/analyses/${encodeURIComponent(button.dataset.openAnalysis)}`, { credentials: 'same-origin' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo abrir el análisis.');
      renderAnalysis({ id: data.id, referenceCatastral: data.referenceCatastral, data: data.data });
    } catch (error) { status.textContent = error.message; status.className = 'analysis-status error'; }
    finally { button.disabled = false; }
  });

  loadRecent();
});
