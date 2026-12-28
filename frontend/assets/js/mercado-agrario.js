document.addEventListener('DOMContentLoaded', () => {
  const $ = (selector) => document.querySelector(selector);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = (value, digits=0) => value == null ? '—' : new Intl.NumberFormat('es-ES',{minimumFractionDigits:digits,maximumFractionDigits:digits}).format(Number(value));
  const euroHa = value => value == null ? '—' : money(value,2) + ' €/ha';
  const date = value => value ? new Date(value).toLocaleDateString('es-ES') : '—';
  const sourceUrl = 'https://www.mapa.gob.es/es/estadistica/temas/estadisticas-agrarias/economia/tierra-precios';
  let stats = [];
  let listings = [];
  let sources = [];
  let statsRequest=0, listingsRequest=0;
  let latestTransactionsRequest = 0;

  async function api(url) {
    const response = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || 'No se pudo consultar el servicio de mercado.');
    return data;
  }
  function setStatus(message, error=false) {
    const node = $('#market-status');
    node.textContent = message;
    node.classList.toggle('is-error', error);
  }
  function queryString(values) {
    const params = new URLSearchParams();
    Object.entries(values).forEach(([key,value]) => { if (value !== '' && value != null) params.set(key,value); });
    return params.toString();
  }
  function populateOptions(rows, select, key, label) {
    const current = select.value;
    const values = [...new Map(rows.filter(r => r[key]).map(r => [r[key], r[label] || r[key]])).entries()]
      .sort((a,b) => String(a[1]).localeCompare(String(b[1]),'es'));
    select.innerHTML = '<option value="">Todas las agrupaciones</option>' + values.map(([value,name]) => '<option value="' + esc(value) + '">' + esc(name) + '</option>').join('');
    if (values.some(([value]) => value === current)) select.value = current;
  }
  function renderStats(rows) {
    stats = rows;
    const body = $('#market-stat-rows');
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="7" class="table-empty">No hay registros para esta combinación. Comprueba el ámbito, año y provincia. No se estiman valores ausentes.</td></tr>';
      $('#market-stat-count').textContent = '0 registros';
      $('#market-kpis').innerHTML = '<article><span>Registros disponibles</span><strong>0</strong><small>Para los filtros seleccionados</small></article><article><span>Media simple de grupos</span><strong>—</strong><small>No se calcula sin datos</small></article><article><span>Unidad</span><strong>€/ha</strong><small>Euros por hectárea</small></article>';
      return;
    }
    const prices = rows.filter(r => r.cropGroup !== 'TOTAL').map(r => Number(r.priceEurHa)).filter(v => Number.isFinite(v) && v > 0);
    const average = prices.length ? prices.reduce((a,b)=>a+b,0)/prices.length : null;
    $('#market-kpis').innerHTML = '<article><span>Registros disponibles</span><strong>' + rows.length + '</strong><small>Filas devueltas por la fuente</small></article><article><span>Media simple de grupos</span><strong>' + (average == null ? '—' : money(average,0) + ' €/ha') + '</strong><small>Excluye el total ponderado; no es un índice oficial</small></article><article><span>Unidad</span><strong>€/ha</strong><small>Euros por hectárea</small></article>';
    $('#market-stat-count').textContent = rows.length + ' registros';
    body.innerHTML = rows.map(r => {
      const source = sources.find(s => s.code === r.sourceCode);
      const url = [source?.documentUrl,source?.baseUrl,sourceUrl].find(value=>/^https:\/\//i.test(value||''));
      return '<tr><td><strong>' + esc(r.cropName || 'Sin denominación') + '</strong><br><span class="muted">' + esc(r.provinceName || r.regionName || 'España') + '</span></td><td>' + esc(r.cropGroup) + '</td><td class="market-price">' + euroHa(r.priceEurHa) + '</td><td>' + (r.indexValue == null ? '-' : money(r.indexValue,2)) + '</td><td>' + (r.variationPct == null ? '-' : money(r.variationPct,2) + ' %') + '</td><td>' + esc(r.datasetYear) + ' / ' + esc(r.baseYear ?? '-') + '</td><td><a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(r.sourceName || r.sourceCode || 'Fuente') + ' ↗</a></td></tr>';
    }).join('');
  }
  async function loadStats() {
    const request=++statsRequest;
    const year = $('#market-year').value;
    const provinceCode = $('#market-geography').value === 'province' ? $('#market-province').value : '';
    const geographyLevel = $('#market-geography').value;
    const cropGroup = $('#market-crop').value;
    setStatus('Consultando estadísticas oficiales…');
    try {
      const rows = await api('/api/market/statistics?' + queryString({year,provinceCode,geographyLevel,cropGroup,limit:500}));
      if(request!==statsRequest) return;
      renderStats(rows);
      setStatus(rows.length + ' registros estadísticos');
    } catch (error) {
      if(request!==statsRequest) return;
      renderStats([]);
      $('#market-stat-rows').innerHTML = '<tr><td colspan="7" class="table-empty">' + esc(error.message) + '</td></tr>';
      setStatus(error.message, true);
    }
  }
  function renderListings(rows) {
    listings = rows;
    $('#listing-summary').textContent = rows.length ? rows.length + ' anuncios encontrados · ordenados por última observación' : 'No hay anuncios registrados con estos filtros.';
    const target = $('#market-listings');
    if (!rows.length) {
      target.innerHTML = '<div class="market-empty-state"><span>—</span><strong>Sin anuncios disponibles</strong><p>La base está preparada, pero todavía no contiene anuncios importados de fuentes autorizadas. No se realizan búsquedas ni scraping automático de portales.</p></div>';
      return;
    }
    target.innerHTML = rows.map(row => {
      const perHa = row.askingPriceEurHa == null ? null : Number(row.askingPriceEurHa);
      const area = row.landAreaHa == null ? 'Superficie no indicada' : money(row.landAreaHa,3) + ' ha';
      const source = row.sourceName || row.sourceCode || 'Fuente registrada';
      const link = row.canonicalUrl && /^https:\/\//i.test(row.canonicalUrl) ? '<a href="' + esc(row.canonicalUrl) + '" target="_blank" rel="noopener noreferrer">Ver anuncio original ↗</a>' : '<span class="muted">Sin URL pública</span>';
      const crop = row.cropDescription || row.cropGroup || 'Cultivo sin especificar';
      const irrigation = ({irrigated:'Regadío',dryland:'Secano',mixed:'Mixto',unknown:'Riego sin determinar'})[row.irrigationType] || 'Riego sin determinar';
      return '<article class="market-listing-card"><div class="market-listing-top"><span class="market-tag market-tag-offer">OFERTA · NO CIERRE</span><span class="market-listing-state">' + esc(row.listingStatus || '—') + '</span></div><h3>' + esc(row.title || 'Parcela rústica') + '</h3><p class="market-location">' + esc([row.municipalityName,row.provinceName].filter(Boolean).join(', ') || 'Ubicación no detallada') + '</p><div class="market-listing-price">' + money(row.askingPriceEur,0) + ' €</div><div class="market-listing-details"><span><small>Superficie</small><b>' + esc(area) + '</b></span><span><small>Precio solicitado / ha</small><b>' + euroHa(perHa) + '</b></span><span><small>Aprovechamiento</small><b>' + esc(crop) + '</b></span><span><small>Régimen</small><b>' + esc(irrigation) + '</b></span></div><div class="market-listing-bottom"><span>' + esc(source) + ' · visto ' + date(row.lastSeenAt) + '</span>' + link + '</div></article>';
    }).join('');
  }
  async function loadListings() {
    const request=++listingsRequest;
    const values = {
      provinceCode: $('#listing-province').value,
      cropGroup: $('#listing-crop').value,
      irrigationType: $('#listing-irrigation').value,
      status: $('#listing-status').value,
      limit: 100
    };
    $('#listing-summary').textContent = 'Buscando en el registro local…';
    try {
      const rows = await api('/api/market/listings?' + queryString(values));
      if(request!==listingsRequest) return;
      renderListings(rows);
    } catch (error) {
      if(request!==listingsRequest) return;
      $('#listing-summary').textContent = error.message;
      $('#market-listings').innerHTML = '<p class="market-empty">' + esc(error.message) + '</p>';
    }
  }
  async function loadTransactions() {
    const request = ++latestTransactionsRequest;
    const status = $('#market-transactions-status');
    const table = $('#market-transactions');
    status.textContent = 'Consultando compraventas documentadas.';
    table.replaceChildren();
    try {
      const filters = { provinceCode: $('#listing-province').value, cropGroup: $('#listing-crop').value };
      const rows = await api('/api/market/transactions?' + queryString(filters));
      if (request !== latestTransactionsRequest) return;
      table.innerHTML = rows.map(row => `<tr><td>${esc(row.transactionDate || '—')}</td><td>${esc([row.municipalityName, row.provinceName].filter(Boolean).join(', ') || '—')}</td><td>${esc(row.cropGroup || '—')}</td><td>${money(row.landAreaHa, 3)}</td><td>${money(row.priceEur, 2)}</td><td>${euroHa(row.priceEurHa)}</td><td>${esc(row.sourceName)} · ${esc(row.sourceReference || row.id)}</td></tr>`).join('');
      status.textContent = rows.length ? `${rows.length} compraventas registradas` : 'Sin compraventas para estos filtros.';
    } catch (error) {
      if (request === latestTransactionsRequest) status.textContent = error.message;
    }
  }
  async function init() {
    const [catalog,options] = await Promise.allSettled([
      api('/api/market/sources'),
      api('/api/market/statistics?year=2024&geographyLevel=province&limit=500')
    ]);
    sources = catalog.value || [];
    const provinceStats = options.value || [];
    const notices = [];
    if (catalog.status==='rejected') notices.push('No se pudo cargar el catálogo de fuentes.');
    if (options.status==='rejected') notices.push('Filtros provinciales incompletos.');
    $('#market-notices').textContent=notices.join(' ');
    const provinces = [...new Map(provinceStats.filter(r=>r.provinceCode).map(r=>[r.provinceCode,r.provinceName])).entries()];
    const guest = document.querySelector('#practice-market')?.hidden===false || (await api('/api/auth/me').catch(()=>({}))).role==='demo';
    const own=guest?(await Promise.allSettled([api('/api/market/listings'),api('/api/market/transactions')])).flatMap(r=>r.value||[]):[];
    const provinceOptions = guest ? [...new Map(own.map(r=>[r.provinceCode,r.provinceName]))] : provinces.length ? provinces : [['04','Almería']];
    for (const id of ['market-province','listing-province']) {
      const select = $('#' + id);
      const first = '<option value="">Todas</option>';
      select.innerHTML = first + provinceOptions.map(([code,name])=>'<option value="' + esc(code) + '">' + esc(name) + '</option>').join('');
      if (!guest && provinceOptions.some(([code])=>code==='04')) select.value='04';
    }
    populateOptions(provinceStats, $('#market-crop'), 'cropGroup', 'cropName');
    if(guest) populateOptions(own.map(r=>({...r,cropName:r.cropGroup})), $('#listing-crop'), 'cropGroup', 'cropName');
    else populateOptions(provinceStats, $('#listing-crop'), 'cropGroup', 'cropName');
    await Promise.all([loadStats(),loadListings(),loadTransactions()]);
  }
  $('#market-province').addEventListener('change', loadStats);
  $('#market-search').addEventListener('click', loadStats);
  $('#market-year').addEventListener('change', loadStats);
  $('#market-geography').addEventListener('change', () => {
    const province = $('#market-province');
    province.disabled = $('#market-geography').value !== 'province';
    loadStats();
  });
  $('#market-crop').addEventListener('change', loadStats);
  $('#listing-search').addEventListener('click', () => {
    void loadListings();
    void loadTransactions();
  });
  init();
});
