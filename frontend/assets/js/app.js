document.addEventListener('DOMContentLoaded', () => {
  const loginForm = document.querySelector('[data-login-form]');
  if (loginForm) {
    loginForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const message = document.querySelector('[data-login-message]');
      if (message) message.textContent = 'La autenticación real todavía no está implementada. Esta pantalla es una maqueta.';
    });
  }
  const apiStatus = document.querySelector('[data-api-status]');
  if (apiStatus) {
    fetch('/api/health').then(r => {
      if (!r.ok) throw new Error('API error');
      return r.json();
    }).then(data => {
      apiStatus.textContent = data.status === 'ok' ? 'API conectada' : 'API no disponible';
    }).catch(() => { apiStatus.textContent = 'API no disponible'; });
  }
  const summary = document.querySelector('[data-dashboard-summary]');
  if (summary) {
    fetch('/api/dashboard/summary').then(r => {
      if (!r.ok) throw new Error('API error');
      return r.json();
    }).then(data => {
      for (const key of ['expedientes', 'parcelas', 'valoraciones', 'informes']) {
        const node = document.querySelector('[data-stat="' + key + '"]');
        if (node) node.textContent = data[key] ?? '—';
      }
    }).catch(() => {});
  }
});
