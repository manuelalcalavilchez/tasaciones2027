document.addEventListener('DOMContentLoaded', () => {
  const page = document.querySelector('[data-reports-page]');
  if (!page) return;
  const list = page.querySelector('[data-reports-list]');
  const count = page.querySelector('[data-reports-count]');
  const message = page.querySelector('[data-reports-message]');
  const search = page.querySelector('[data-report-search]');
  const type = page.querySelector('[data-report-type]');
  let reports = [];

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
  const load = async () => {
    list.innerHTML = '<tr><td colspan="6" class="table-empty">Cargando documentos…</td></tr>';
    message.textContent = 'Actualizando biblioteca documental…';
    try {
      const response = await fetch('/api/reports', { credentials: 'same-origin' });
      const data = await response.json().catch(() => []);
      if (!response.ok) throw new Error(data.detail || 'No se pudieron recuperar los informes.');
      reports = Array.isArray(data) ? data : [];
      updateStats();
      render();
      message.textContent = reports.length
        ? 'Historial actualizado. Los documentos se descargan regenerándose desde su fuente.'
        : 'Todavía no hay informes registrados. Genera el primero desde Análisis catastral o Valoraciones.';
    } catch (error) {
      reports = [];
      updateStats();
      list.innerHTML = '<tr><td colspan="6" class="table-empty">' + escapeHtml(error.message) + '</td></tr>';
      count.textContent = 'No se pudo cargar el historial';
      message.textContent = 'Comprueba la conexión y vuelve a actualizar.';
    }
  };
  search.addEventListener('input', render);
  type.addEventListener('change', render);
  page.querySelector('[data-reports-refresh]').addEventListener('click', load);
  load();
});