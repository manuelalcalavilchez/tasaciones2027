document.addEventListener('DOMContentLoaded', () => {
  const page = document.querySelector('[data-reports-page]');
  if (!page) return;
  const list = page.querySelector('[data-reports-list]');
  const count = page.querySelector('[data-reports-count]');
  const message = page.querySelector('[data-reports-message]');
  const search = page.querySelector('[data-report-search]');
  const type = page.querySelector('[data-report-type]');
  const sourceList = page.querySelector('[data-source-documents-list]');
  const sourceMessage = page.querySelector('[data-source-documents-message]');
  const sourceResources = page.querySelector('[data-source-resources]');
  const mapSelect = page.querySelector('[data-map-document]');
  const mapStatus = page.querySelector('[data-source-map-status]');
  let reports = [];
  let sourceDocuments = [];
  let resources = [];
  let map;
  let parcelLayer;
  let pnoaLayer;
  let baseLayer;

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const formatDate = (value) => {
    if (!value) return 'Date unavailable';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Date unavailable' : new Intl.DateTimeFormat('es-ES', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Madrid'
    }).format(date);
  };
  const formatBytes = (value) => {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes < 0) return '-';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' KB';
    return (bytes / (1024 * 1024)).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' MB';
  };
  const isGeoJson = (item) => /\.geojson$|\.json$/i.test(item.fileName || '') ||
    ['application/geo+json', 'application/json'].includes(item.mimeType);

  const initMap = () => {
    const host = page.querySelector('[data-source-map]');
    if (!host || !window.L) {
      mapStatus.textContent = 'Map viewer is not available in this browser.';
      return;
    }
    map = L.map(host, { preferCanvas: true, zoomControl: true });
    baseLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
    });
    pnoaLayer = L.tileLayer.wms('https://www.ign.es/wms-inspire/pnoa-ma', {
      layers: 'OI.OrthoimageCoverage', format: 'image/jpeg', transparent: false,
      version: '1.3.0', attribution: 'Ortofoto PNOA | IGN/CNIG'
    });
    pnoaLayer.addTo(map);
    L.control.layers({ 'Ortofoto PNOA (IGN)': pnoaLayer, 'Mapa base': baseLayer }, {}, { collapsed: false }).addTo(map);
    L.control.scale({ metric: true, imperial: false }).addTo(map);
    map.setView([40.2, -3.7], 5);
    mapStatus.textContent = 'Select a SIGPAC extract to display its recintos over the PNOA orthophoto.';
  };

  const updateStats = () => {
    page.querySelector('[data-report-stat="total"]').textContent = reports.length;
    page.querySelector('[data-report-stat="cadastral"]').textContent = reports.filter(r => r.reportType === 'cadastral').length;
    page.querySelector('[data-report-stat="lot"]').textContent = reports.filter(r => r.reportType === 'lot').length;
    const valuationStat = page.querySelector('[data-report-stat="valuation"]'); if (valuationStat) valuationStat.textContent = reports.filter(r => r.reportType === 'valuation').length;
    page.querySelector('[data-report-stat="latest"]').textContent = reports.length
      ? new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', timeZone: 'Europe/Madrid' }).format(new Date(reports[0].generatedAt))
      : '-';
  };

  const render = () => {
    const term = search.value.trim().toLocaleLowerCase('es');
    const selectedType = type.value;
    const visible = reports.filter(report => {
      const matchesType = selectedType === 'all' || report.reportType === selectedType;
      const haystack = [report.fileName, report.referenceCatastral, report.parcelReference, report.municipality].join(' ').toLocaleLowerCase('es');
      return matchesType && (!term || haystack.includes(term));
    });
    count.textContent = visible.length + ' de ' + reports.length + ' documentos';
    if (!visible.length) {
      list.innerHTML = '<tr><td colspan="6" class="table-empty">No hay documentos que coincidan con el filtro.</td></tr>';
      return;
    }
    list.innerHTML = visible.map(report => {
      const cadastral = report.reportType === 'cadastral';
      const isLot = report.reportType === 'lot';
      const outOfScope = report.outOfScope === true;
      const label = report.publicSession ? 'Estimación rural' : outOfScope ? 'Historico fuera del ambito agrario' : cadastral ? 'Dossier agrario' : isLot ? 'Informe de lote agrario' : 'Hoja de tasacion agraria';
      const subtitle = outOfScope ? 'Solo consulta | no se regenera como informe agrario' : cadastral ? 'Analisis de finca rustica' : isLot ? 'Conjunto de parcelas / recintos' : 'Documentacion economica';
      const download = (outOfScope || (report.reportType === 'valuation' && !report.publicSession)) ? '<span class="muted">No activado en despliegue dossier</span>' : '<a class="button small-button report-download" href="/api/reports/' + encodeURIComponent(report.id) + '/download">Descargar PDF</a>';
      return '<tr><td><strong>' + escapeHtml(label) + '</strong><small class="report-subtitle">' + escapeHtml(subtitle) + '</small><span class="report-filename">' + escapeHtml(report.fileName) + '</span></td>' +
        '<td>' + escapeHtml(report.referenceCatastral || '-') + '</td><td>' + escapeHtml(report.municipality || '-') + '</td>' +
        '<td>' + escapeHtml(formatDate(report.generatedAt)) + '</td><td>' + escapeHtml(formatBytes(report.byteLength)) + '</td><td>' + download + '</td></tr>';
    }).join('');
  };

  const renderMapOptions = () => {
    if (!mapSelect) return;
    const previous = mapSelect.value;
    const items = sourceDocuments.filter(item => isGeoJson(item) && item.downloadAvailable !== false);
    mapSelect.innerHTML = '<option value="">Selecciona un extracto geografico...</option>' + items.map(item =>
      '<option value="' + escapeHtml(item.id) + '">' + escapeHtml((item.referenceCatastral || item.parcelReference || 'Finca sin referencia') + ' | ' + (item.municipality || 'Municipio no indicado') + ' | ' + item.fileName) + '</option>'
    ).join('');
    if (items.some(item => item.id === previous)) mapSelect.value = previous;
    else if (items.length === 1) mapSelect.value = items[0].id;
  };

  const renderSourceDocuments = () => {
    if (!sourceList) return;
    const term = search.value.trim().toLocaleLowerCase('es');
    const visible = sourceDocuments.filter(item => [
      item.title, item.fileName, item.referenceCatastral, item.parcelReference,
      item.municipality, item.sourceName, item.campaign, item.sha256
    ].join(' ').toLocaleLowerCase('es').includes(term));
    if (!visible.length) {
      sourceList.innerHTML = '<tr><td colspan="6" class="table-empty">No hay documentos de fuente para este filtro. Ejecuta el analisis SIGPAC y conserva sus evidencias.</td></tr>';
      sourceMessage.textContent = 'No hay documentos de fuente conservados para el filtro actual.';
      renderMapOptions();
      return;
    }
    sourceList.innerHTML = visible.map(item => {
      const isOriginal = item.documentKind === 'official_original';
      const kind = isOriginal ? 'Original oficial conservado' : 'Extracto tecnico derivado - no es original';
      const provenanceUrl = isOriginal ? item.sourceUrl : item.officialUrl;
      const provenanceLabel = isOriginal ? 'Distribucion original FEGA' : 'Portal oficial';
      const source = provenanceUrl
        ? '<a href="' + escapeHtml(provenanceUrl) + '" target="_blank" rel="noopener noreferrer">' + provenanceLabel + '</a>'
        : escapeHtml(item.sourceUrl || 'Fuente no indicada');
      const hash = item.sha256 ? escapeHtml(item.sha256.slice(0, 16) + '...') : 'Sin hash';
      const extension = (item.fileName || '').split('.').pop().toUpperCase();
      const downloadLabel = isOriginal ? 'Descargar original - ' + extension : 'Descargar extracto - ' + extension;
      const mapAction = isGeoJson(item) && item.downloadAvailable !== false
        ? '<button class="button small-button secondary-button" type="button" data-show-source-map="' + escapeHtml(item.id) + '">Ver en mapa</button>' : '';
      const officialAction = !isOriginal && item.analysisId && /^\d{5}/.test(item.referenceCatastral || '')
        ? '<button class="button small-button secondary-button" type="button" data-save-sigpac-original="' + escapeHtml(item.analysisId) + '">Conservar original FEGA</button>' : '';
      const hasGml = sourceDocuments.some(doc => doc.analysisId === item.analysisId && /\.gml$/i.test(doc.fileName || ''));
      const gmlAction = item.analysisId && /^\d{5}[A-Z]\d{8}/i.test(item.referenceCatastral || '') && !hasGml
        ? '<button class="button small-button secondary-button" type="button" data-save-catastro-gml="' + escapeHtml(item.analysisId) + '">Descargar GML Catastro</button>' : '';
      const catastroPdfAction = item.analysisId && /^\d{5}/.test(item.referenceCatastral || '')
        ? '<a class="button small-button secondary-button" href="https://www.sedecatastro.gob.es/" target="_blank" rel="noopener noreferrer" title="Consulta descriptiva y gráfica pública; no es certificación">PDF consulta Catastro ↗</a>' : '';
      const sigpacPdfActions = (item.sigpacOfficialPdfs || []).map(pdf => '<a class="button small-button secondary-button" href="' + escapeHtml(pdf.url) + '" target="_blank" rel="noopener noreferrer" title="Salida gráfica oficial FEGA por recinto">PDF SIGPAC ' + escapeHtml(pdf.reference) + ' ↗</a>').join('');
      const downloadAction = item.downloadAvailable === false
        ? '<span class="muted">Archivo no conservado en almacenamiento</span>'
        : '<a class="button small-button report-download" href="/api/source-documents/' + encodeURIComponent(item.id) + '/download">' + escapeHtml(downloadLabel) + '</a>';
      return '<tr><td><strong>' + escapeHtml(item.title || item.fileName) + '</strong><small class="report-subtitle">' + escapeHtml(kind) + '</small><span class="report-filename">' + escapeHtml(item.fileName) + '</span></td>' +
        '<td>' + escapeHtml(item.referenceCatastral || item.parcelReference || '-') + '<small class="report-subtitle">' + escapeHtml(item.municipality || '') + '</small></td>' +
        '<td>' + escapeHtml(item.sourceName || 'Fuente no indicada') + '<small class="report-subtitle">' + escapeHtml(item.campaign || item.datasetDate || '') + '</small></td>' +
        '<td>' + escapeHtml(formatDate(item.accessedAt || item.createdAt)) + '</td>' +
        '<td><span title="' + escapeHtml(item.sha256 || '') + '">' + hash + '</span><small class="report-subtitle">' + escapeHtml(formatBytes(item.byteLength)) + '</small></td>' +
        '<td><div class="source-row-actions">' + mapAction + gmlAction + catastroPdfAction + officialAction + sigpacPdfActions + downloadAction + '</div><small class="report-subtitle">' + source + '</small></td></tr>';
    }).join('');
    sourceMessage.textContent = visible.length + ' de ' + sourceDocuments.length + ' documentos de fuente | SHA-256 verificado al descargar.';
    renderMapOptions();
  };

  const showSourceOnMap = async (id) => {
    const item = sourceDocuments.find(doc => doc.id === id);
    if (!item || !isGeoJson(item) || item.downloadAvailable === false) return;
    if (!map) initMap();
    if (!map) return;
    mapStatus.textContent = 'Descargando y validando la geometria del extracto...';
    try {
      const response = await fetch('/api/source-documents/' + encodeURIComponent(id) + '/download', { credentials: 'same-origin' });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.detail || 'No se pudo cargar el extracto geografico.');
      }
      const data = await response.json();
      if (data.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error('El documento no contiene un GeoJSON FeatureCollection valido.');
      if (parcelLayer) map.removeLayer(parcelLayer);
      parcelLayer = L.geoJSON(data, {
        style: () => ({ color: '#f7d154', weight: 2, opacity: 1, fillColor: '#e7a72e', fillOpacity: 0.22 }),
        onEachFeature: (feature, layer) => {
          const props = feature.properties || {};
          const rows = [
            ['Recinto SIGPAC', props.sigpacReference],
            ['Uso', props.useCode],
            ['Superficie declarada', props.areaM2 == null ? null : Number(props.areaM2).toLocaleString('es-ES') + ' m2'],
            ['Pendiente', props.slopePermille == null ? null : props.slopePermille + ' por mil'],
            ['Altitud', props.altitudeM == null ? null : props.altitudeM + ' m'],
          ].filter(([, value]) => value !== null && value !== undefined && value !== '');
          const popup = document.createElement('div');
          const heading = document.createElement('strong');
          heading.textContent = 'Recinto SIGPAC';
          popup.append(heading);
          rows.forEach(([label, value]) => {
            const row = document.createElement('div');
            row.textContent = label + ': ' + value;
            popup.append(row);
          });
          layer.bindPopup(popup);
        }
      }).addTo(map);
      const bounds = parcelLayer.getBounds();
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 18 });
      mapStatus.textContent = (data.features.length || 0) + ' recintos visualizados | ' + (item.referenceCatastral || item.fileName) + ' | Fuente: ' + (item.sourceName || 'SIGPAC');
      mapSelect.value = id;
      map.invalidateSize();
      page.querySelector('[data-source-map-panel]').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      mapStatus.textContent = error.message;
    }
  };

  const renderResources = () => {
    if (!sourceResources) return;
    if (!resources.length) {
      sourceResources.innerHTML = '<p class="muted">No se han podido cargar los portales oficiales.</p>';
      return;
    }
    const labels = { 'official-download': 'Descarga oficial', 'official-viewer': 'Visor oficial', 'official-catalogue': 'Catalogo y servicios', 'official-portal': 'Sede electronica', 'official-guidance': 'Ayuda oficial' };
    sourceResources.innerHTML = resources.map(item =>
      '<article class="source-entry"><div class="source-entry-heading"><strong>' + escapeHtml(item.category + ' | ' + item.title) + '</strong><span>' + escapeHtml(labels[item.availability] || 'Fuente oficial') + '</span></div>' +
      '<div class="source-entry-details"><small>' + escapeHtml(item.publisher) + ' | Formatos: ' + escapeHtml((item.formats || []).join(', ')) + '</small><small>' + escapeHtml(item.note) + '</small></div>' +
      '<div class="source-actions"><a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer">Abrir sitio oficial</a></div></article>'
    ).join('');
  };

  const load = async () => {
    list.innerHTML = '<tr><td colspan="6" class="table-empty">Cargando documentos...</td></tr>';
    if (sourceList) sourceList.innerHTML = '<tr><td colspan="6" class="table-empty">Cargando documentacion de fuentes...</td></tr>';
    message.textContent = 'Actualizando biblioteca documental...';
    try {
      const [reportsResponse, docsResponse, resourcesResponse] = await Promise.all([
        fetch('/api/reports', { credentials: 'same-origin' }),
        fetch('/api/source-documents', { credentials: 'same-origin' }),
        fetch('/api/source-documents/resources', { credentials: 'same-origin' })
      ]);
      const reportsData = await reportsResponse.json().catch(() => []);
      if (!reportsResponse.ok) throw new Error(reportsData.detail || 'No se pudieron recuperar los informes.');
      reports = Array.isArray(reportsData) ? reportsData : [];
      const docsData = await docsResponse.json().catch(() => []);
      sourceDocuments = docsResponse.ok && Array.isArray(docsData) ? docsData : [];
      const resourcesData = await resourcesResponse.json().catch(() => []);
      resources = resourcesResponse.ok && Array.isArray(resourcesData) ? resourcesData : [];
      updateStats(); render(); renderSourceDocuments(); renderResources();
      message.textContent = reports.length
        ? 'Historial actualizado. Los PDF se regeneran desde sus analisis; los documentos de fuente se descargan sin modificarlos.'
        : 'Todavia no hay informes registrados. Genera el primero desde Analisis agrario o Valoraciones.';
    } catch (error) {
      reports = []; sourceDocuments = []; updateStats(); render(); renderSourceDocuments();
      list.innerHTML = '<tr><td colspan="6" class="table-empty">' + escapeHtml(error.message) + '</td></tr>';
      count.textContent = 'No se pudo cargar el historial';
      message.textContent = 'Comprueba la conexion y vuelve a actualizar.';
    }
  };

  search.addEventListener('input', () => { render(); renderSourceDocuments(); });
  type.addEventListener('change', render);
  page.querySelector('[data-reports-refresh]').addEventListener('click', load);
  page.querySelector('[data-source-documents-refresh]')?.addEventListener('click', load);
  sourceList?.addEventListener('click', event => {
    const button = event.target.closest('[data-show-source-map]');
    if (button) void showSourceOnMap(button.dataset.showSourceMap);
  });
  sourceList?.addEventListener('click', async event => {
    const button = event.target.closest('[data-save-catastro-gml]');
    if (!button) return;
    button.disabled = true;
    sourceMessage.textContent = 'Solicitando el GML original al servicio WFS INSPIRE del Catastro...';
    try {
      const response = await fetch('/api/cadastre/analyses/' + encodeURIComponent(button.dataset.saveCatastroGml) + '/source-documents/catastro-gml', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo conservar el GML oficial.');
      sourceMessage.textContent = 'GML oficial conservado: ' + data.fileName + ' | SHA-256 ' + data.sha256;
      await load();
    } catch (error) { sourceMessage.textContent = error.message; }
    finally { button.disabled = false; }
  });
  sourceList?.addEventListener('click', async event => {
    const button = event.target.closest('[data-save-sigpac-original]');
    if (!button) return;
    button.disabled = true;
    sourceMessage.textContent = 'Consultando el catalogo FEGA y conservando el paquete oficial del municipio...';
    try {
      const response = await fetch('/api/cadastre/analyses/' + encodeURIComponent(button.dataset.saveSigpacOriginal) + '/source-documents/sigpac-original', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo conservar el original FEGA.');
      sourceMessage.textContent = 'Original oficial conservado: ' + data.fileName + ' | campana ' + data.campaign + ' | SHA-256 ' + data.sha256;
      await load();
    } catch (error) { sourceMessage.textContent = error.message; }
    finally { button.disabled = false; }
  });
  mapSelect?.addEventListener('change', () => { if (mapSelect.value) void showSourceOnMap(mapSelect.value); });
  initMap();
  load();
});
