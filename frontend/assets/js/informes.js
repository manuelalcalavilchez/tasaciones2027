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
  let reports = [];
  let sourceDocuments = [];
  let resources = [];

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const formatDate = (value) => {
    if (!value) return 'Fecha no disponible';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Fecha no disponible' : new Intl.DateTimeFormat('es-ES', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Madrid'
    }).format(date);
  };
  const formatBytes = (value) => {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes < 0) return '—';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' KB';
    return (bytes / (1024 * 1024)).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' MB';
  };
  const updateStats = () => {
    page.querySelector('[data-report-stat="total"]').textContent = reports.length;
    page.querySelector('[data-report-stat="cadastral"]').textContent = reports.filter(r => r.reportType === 'cadastral').length;
    page.querySelector('[data-report-stat="lot"]').textContent = reports.filter(r => r.reportType === 'lot').length;
    page.querySelector('[data-report-stat="valuation"]').textContent = reports.filter(r => r.reportType === 'valuation').length;
    page.querySelector('[data-report-stat="latest"]').textContent = reports.length
      ? new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', timeZone: 'Europe/Madrid' }).format(new Date(reports[0].generatedAt))
      : '—';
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
      const label = outOfScope ? 'Histórico fuera del ámbito agrario' : cadastral ? 'Dossier agrario' : isLot ? 'Informe de lote agrario' : 'Hoja de tasación agraria';
      const subtitle = outOfScope ? 'Solo consulta · no se regenera como informe agrario' : cadastral ? 'Análisis de finca rústica' : isLot ? 'Conjunto de parcelas / recintos' : 'Documentación económica';
      const download = outOfScope ? '<span class="muted">Solo consulta</span>' : '<a class="button small-button report-download" href="/api/reports/' + encodeURIComponent(report.id) + '/download">Descargar PDF</a>';
      return '<tr>' +
        '<td><strong>' + escapeHtml(label) + '</strong><small class="report-subtitle">' + escapeHtml(subtitle) + '</small><span class="report-filename">' + escapeHtml(report.fileName) + '</span></td>' +
        '<td>' + escapeHtml(report.referenceCatastral || '—') + '</td>' +
        '<td>' + escapeHtml(report.municipality || '—') + '</td>' +
        '<td>' + escapeHtml(formatDate(report.generatedAt)) + '</td>' +
        '<td>' + escapeHtml(formatBytes(report.byteLength)) + '</td>' +
        '<td>' + download + '</td>' +
        '</tr>';
    }).join('');
  };
  const renderSourceDocuments = () => {
    if (!sourceList) return;
    const term = search.value.trim().toLocaleLowerCase('es');
    const visible = sourceDocuments.filter(item => [
      item.title, item.fileName, item.referenceCatastral, item.parcelReference,
      item.municipality, item.sourceName, item.campaign, item.sha256
    ].join(' ').toLocaleLowerCase('es').includes(term));
    if (!visible.length) {
      sourceList.innerHTML = '<tr><td colspan="6" class="table-empty">No hay extractos conservados para este filtro. Ejecuta el análisis SIGPAC y genera el dossier agrario para registrar el extracto disponible.</td></tr>';
      sourceMessage.textContent = 'No hay documentos de fuente conservados para el filtro actual.';
      return;
    }
    sourceList.innerHTML = visible.map(item => {
      const isOriginal = item.documentKind === 'official_original';
      const kind = isOriginal ? 'Original oficial conservado' : 'Extracto técnico derivado · no es original';
      const source = item.officialUrl
        ? '<a href="' + escapeHtml(item.officialUrl) + '" target="_blank" rel="noopener noreferrer">Portal oficial</a>'
        : escapeHtml(item.sourceUrl || 'Fuente no indicada');
      const hash = item.sha256 ? escapeHtml(item.sha256.slice(0, 16) + '…') : 'Sin hash';
      return '<tr>' +
        '<td><strong>' + escapeHtml(item.title || item.fileName) + '</strong><small class="report-subtitle">' + escapeHtml(kind) + '</small><span class="report-filename">' + escapeHtml(item.fileName) + '</span></td>' +
        '<td>' + escapeHtml(item.referenceCatastral || item.parcelReference || '—') + '<small class="report-subtitle">' + escapeHtml(item.municipality || '') + '</small></td>' +
        '<td>' + escapeHtml(item.sourceName || 'Fuente no indicada') + '<small class="report-subtitle">' + escapeHtml(item.campaign || item.datasetDate || '') + '</small></td>' +
        '<td>' + escapeHtml(formatDate(item.accessedAt || item.createdAt)) + '</td>' +
        '<td><span title="' + escapeHtml(item.sha256 || '') + '">' + hash + '</span><small class="report-subtitle">' + escapeHtml(formatBytes(item.byteLength)) + '</small></td>' +
        '<td><a class="button small-button report-download" href="/api/source-documents/' + encodeURIComponent(item.id) + '/download">Descargar GeoJSON</a><small class="report-subtitle">' + source + '</small></td>' +
        '</tr>';
    }).join('');
    sourceMessage.textContent = visible.length + ' de ' + sourceDocuments.length + ' documentos de fuente · huella SHA-256 registrada.';
  };
  const renderResources = () => {
    if (!sourceResources) return;
    if (!resources.length) {
      sourceResources.innerHTML = '<p class="muted">No se han podido cargar los portales oficiales.</p>';
      return;
    }
    const labels = {
      'official-download': 'Descarga oficial',
      'official-viewer': 'Visor oficial',
      'official-catalogue': 'Catálogo y servicios',
      'official-portal': 'Sede electrónica',
      'official-guidance': 'Ayuda oficial'
    };
    sourceResources.innerHTML = resources.map(item =>
      '<article class="source-entry"><div class="source-entry-heading"><strong>' + escapeHtml(item.category + ' · ' + item.title) + '</strong><span>' + escapeHtml(labels[item.availability] || 'Fuente oficial') + '</span></div>' +
      '<div class="source-entry-details"><small>' + escapeHtml(item.publisher) + ' · Formatos: ' + escapeHtml((item.formats || []).join(', ')) + '</small><small>' + escapeHtml(item.note) + '</small></div>' +
      '<div class="source-actions"><a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer">Abrir sitio oficial</a></div></article>'
    ).join('');
  };
  const load = async () => {
    list.innerHTML = '<tr><td colspan="6" class="table-empty">Cargando documentos…</td></tr>';
    if (sourceList) sourceList.innerHTML = '<tr><td colspan="6" class="table-empty">Cargando documentación de fuentes…</td></tr>';
    message.textContent = 'Actualizando biblioteca documental…';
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
      updateStats();
      render();
      renderSourceDocuments();
      renderResources();
      message.textContent = reports.length
        ? 'Historial actualizado. Los PDF se regeneran desde sus análisis; los extractos conservados se descargan sin modificarlos.'
        : 'Todavía no hay informes registrados. Genera el primero desde Análisis agrario o Valoraciones.';
    } catch (error) {
      reports = [];
      sourceDocuments = [];
      updateStats();
      render();
      renderSourceDocuments();
      list.innerHTML = '<tr><td colspan="6" class="table-empty">' + escapeHtml(error.message) + '</td></tr>';
      count.textContent = 'No se pudo cargar el historial';
      message.textContent = 'Comprueba la conexión y vuelve a actualizar.';
    }
  };
  search.addEventListener('input', () => { render(); renderSourceDocuments(); });
  type.addEventListener('change', render);
  page.querySelector('[data-reports-refresh]').addEventListener('click', load);
  page.querySelector('[data-source-documents-refresh]')?.addEventListener('click', load);
  load();
});
