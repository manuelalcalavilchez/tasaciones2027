document.addEventListener('DOMContentLoaded', () => {
  const loginForm = document.querySelector('[data-login-form]');
  const message = document.querySelector('[data-login-message]');

  if (loginForm) {
    fetch('/api/auth/me', { credentials: 'same-origin' }).then((r) => {
      if (r.ok) window.location.replace('/app/dashboard.html');
    }).catch(() => {});

    loginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = loginForm.querySelector('button[type="submit"]');
      button.disabled = true;
      if (message) message.textContent = 'Comprobando acceso…';
      try {
        const response = await fetch('/api/auth/login', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: loginForm.elements.email.value,
            password: loginForm.elements.password.value
          })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.detail || 'No se ha podido iniciar sesión.');
        window.location.replace('/app/dashboard.html');
      } catch (error) {
        if (message) message.textContent = error.message;
        button.disabled = false;
      }
    });
  }

  const logoutButton = document.querySelector('[data-logout-button]');
  if (logoutButton) {
    fetch('/api/auth/me', { credentials: 'same-origin' }).then(async (r) => {
      if (!r.ok) { window.location.replace('/app/login.html'); return; }
      const user = await r.json();
      const target = document.querySelector('[data-user-email]');
      if (target) target.textContent = user.email;
    }).catch(() => window.location.replace('/app/login.html'));
    logoutButton.addEventListener('click', async () => {
      logoutButton.disabled = true;
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
      window.location.replace('/app/login.html');
    });
  }

  const passwordForm = document.querySelector('[data-change-password-form]');
  if (passwordForm) {
    passwordForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = passwordForm.querySelector('button[type="submit"]');
      const status = document.querySelector('[data-password-message]');
      const currentPassword = passwordForm.elements.current_password.value;
      const newPassword = passwordForm.elements.new_password.value;
      const confirmation = passwordForm.elements.confirm_password.value;
      if (newPassword.length < 14) {
        if (status) status.textContent = 'La nueva contraseña debe tener al menos 14 caracteres.';
        return;
      }
      if (newPassword !== confirmation) {
        if (status) status.textContent = 'Las nuevas contraseñas no coinciden.';
        return;
      }
      submit.disabled = true;
      if (status) status.textContent = 'Actualizando contraseña…';
      try {
        const response = await fetch('/api/auth/change-password', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ current_password: currentPassword, new_password: newPassword })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.detail || 'No se ha podido cambiar la contraseña.');
        passwordForm.reset();
        if (status) status.textContent = 'Contraseña actualizada. Redirigiendo al acceso…';
        window.setTimeout(() => window.location.replace('/app/login.html'), 1600);
      } catch (error) {
        if (status) status.textContent = error.message;
        submit.disabled = false;
      }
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