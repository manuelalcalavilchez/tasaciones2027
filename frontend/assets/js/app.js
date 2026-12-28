// Sesión caducada (T10/sesión): wrapper global de fetch. Ante un 401 de la
// API en una página privada limpia el estado local y redirige a login con
// aviso; nunca en la propia página de login (sin bucle) ni ante el 401 de
// credenciales de /api/auth/login. Se instala al cargar app.js, antes de
// los scripts de página (cadastre.js, informes.js, valuaciones.js).
(function instalarWrapperSesionCaducada() {
  if (window.__tasacionesFetchWrapper) return;
  window.__tasacionesFetchWrapper = true;
  const originalFetch = window.fetch.bind(window);
  let redirigiendo = false;
  function limpiarEstadoLocal() {
    try { sessionStorage.clear(); } catch {}
    try {
      Object.keys(localStorage)
        .filter((key) => /tasaciones|sesion|session|auth|user/i.test(key))
        .forEach((key) => localStorage.removeItem(key));
    } catch {}
    document.querySelectorAll('[data-user-email]').forEach((node) => { node.textContent = ''; });
  }
  window.fetch = async (...args) => {
    const context=document.documentElement.dataset.practice;
    if(context && typeof args[0]==='string' && args[0].startsWith('/api/')){
      const headers=new Headers(args[1]?.headers);
      headers.set('X-Practice-Context',context);
      args[1]={...args[1],headers};
    }
    const response = await originalFetch(...args);
    const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
    const t10 = window.TasacionesT10;
    const debeRedirigir = t10
      ? t10.debeRedirigirPor401({ status: response.status, url, pathname: window.location.pathname })
      : (response.status === 401
        && window.location.pathname.startsWith('/app/')
        && !window.location.pathname.endsWith('/app/login.html')
        && String(url).includes('/api/')
        && !String(url).includes('/api/auth/login'));
    if (debeRedirigir && !redirigiendo) {
      redirigiendo = true;
      limpiarEstadoLocal();
      window.location.replace(t10 ? t10.urlLoginCaducada() : '/app/login.html?motivo=sesion-caducada');
    }
    return response;
  };
})();

document.addEventListener('DOMContentLoaded', () => {
  const loginForm = document.querySelector('[data-login-form]');
  const message = document.querySelector('[data-login-message]');

  if (loginForm) {
    if (message && new URLSearchParams(window.location.search).get('motivo') === 'sesion-caducada') {
      message.textContent = window.TasacionesT10?.MENSAJE_SESION_CADUCADA || 'Sesión caducada, vuelve a iniciar sesión';
    }
    fetch('/api/auth/me', { credentials: 'same-origin' }).then((r) => {
      if (r.ok) window.location.replace('/app/analisis-catastral.html');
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
        window.location.replace('/app/analisis-catastral.html');
      } catch (error) {
        if (message) message.textContent = error.message;
        button.disabled = false;
      }
    });
  }

  const logoutButton = document.querySelector('[data-logout-button]');
  const esPaginaPrivada = window.TasacionesT10
    ? window.TasacionesT10.esPaginaPrivada(window.location.pathname)
    : (window.location.pathname.startsWith('/app/') && !window.location.pathname.endsWith('/app/login.html'));
  if (esPaginaPrivada) {
    // Comprobación de sesión al cargar toda página privada: si caducó, el
    // wrapper 401 limpia el estado local y redirige a login con aviso, en
    // vez de pintar la página como conectada con los análisis fallando.
    fetch('/api/auth/me', { credentials: 'same-origin' }).then(async (r) => {
      if (!r.ok) return;
      const user = await r.json().catch(() => ({}));
      const target = document.querySelector('[data-user-email]');
      if (target && user.email) target.textContent = user.email;
      if (location.pathname === '/app/valoraciones.html') {
        if (user.dossierOnly === false) {
          location.replace('/app/valoracion-rural.html' + location.search + location.hash);
          return;
        }
        document.querySelector('[data-valuation-disabled]')?.removeAttribute('hidden');
      }
      if((location.pathname==='/app/mercado-agrario.html' && !user.marketEnabled) ||
         (location.pathname==='/app/valoracion-rural.html' && user.dossierOnly!==false)){
        location.replace('/app/analisis-catastral.html');
        return;
      }
      for(const link of document.querySelectorAll('[data-market-link]')) link.hidden=!user.marketEnabled;
      if(user.role==='admin' && !document.querySelector('[data-access-link]')){
        const link=document.createElement('a');
        link.className='item';
        link.href='/app/accesos.html';
        link.textContent='Histórico de accesos';
        link.dataset.accessLink='';
        document.querySelector('.sidebar')?.append(link);
      }
      if (user.role==='demo') {
        document.documentElement.dataset.practice=user.practiceContext;
        const main=document.querySelector('.app-main');
        const notice=document.createElement('section');
        notice.className='panel';
        const until=new Date(user.expiresAt).toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'});
        notice.textContent='Sesión temporal hasta las '+until+'. Descarga tus informes antes de salir. Los expedientes temporales se eliminan al terminar. Se registran accesos técnicos durante 90 días. Evita datos personales. ';
        const link=document.createElement('a');
        link.href='/app/valoracion-rural.html';
        link.textContent='Valoración rural';
        notice.append(link);
        main?.prepend(notice);
        const loadTransactions=document.querySelector('#load-market-transactions');
        if(loadTransactions) loadTransactions.textContent='Buscar mis compraventas';
        const download=document.querySelector('#download-valuation-report');
        if(download) download.textContent='Descargar valoración PDF';
        setTimeout(()=>location.replace('/app/login.html'),Math.max(0,user.expiresAt-Date.now()));
        window.addEventListener('pageshow',e=>{if(e.persisted) location.reload();});
        if(!['/app/analisis-catastral.html','/app/informes.html','/app/mercado-agrario.html','/app/valoracion-rural.html'].includes(location.pathname))
          location.replace('/app/analisis-catastral.html');
        const form=document.querySelector('#practice-market');
        if(form){
          form.hidden=false;
          document.querySelector('.market-intro')?.remove();
          document.querySelector('.market-panel')?.setAttribute('hidden','');
          document.querySelector('.market-live-status')?.setAttribute('hidden','');
          document.querySelector('#market-transactions-heading').textContent='Compraventas aportadas';
          document.querySelector('.market-page h1').textContent='Mercado agrario';
          document.querySelector('.market-page h1 + p').textContent='Registra tus fuentes y revisa los precios antes de utilizarlos en una valoración.';
          form.addEventListener('submit',async e=>{
            e.preventDefault();
            const btn=form.querySelector('button');
            btn.disabled=true;
            const {kind,...data}=Object.fromEntries(new FormData(form));
            try {
              const r=await fetch('/api/market/'+kind,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
              if(!r.ok) throw Error((await r.json().catch(()=>null))?.detail || 'No se pudo registrar la operación.');
              for(const [id,field] of [['listing-province','provinceName'],['listing-crop','cropGroup']]){
                const select=document.getElementById(id);
                const value=data[field].trim();
                if(!Array.from(select.options).some(o=>o.value===value)) select.add(new Option(value,value));
                select.value='';
              }
              form.reset();
              document.querySelector('#listing-search').click();
              form.querySelector('output').textContent='Operación registrada. Revisa los filtros para verlo.';
            }catch(err){form.querySelector('output').textContent=err.message;}
            finally{btn.disabled=false;}
          });
        }
      } else if(target && !document.querySelector('[data-dashboard-summary]')){
        const account=document.createElement('a');
        account.href='/app/dashboard.html#cuenta';
        account.textContent='Mi cuenta';
        target.after(account);
        if(user.dossierOnly===false){
          const valuation=document.createElement('a');
          valuation.href='/app/valoracion-rural.html';
          valuation.textContent='Valoración rural';
          account.after(valuation);
        }
      }
    }).catch(() => {});
  }
  if (logoutButton) {
    logoutButton.addEventListener('click', async () => {
      logoutButton.disabled = true;
      try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } catch {}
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
      for (const key of ['expedientes', 'parcelas']) {
        const node = document.querySelector('[data-stat="' + key + '"]');
        if (node) node.textContent = data[key] ?? '—';
      }
    }).catch(() => {});
  }


  const adminUsersPanel = document.querySelector('[data-admin-users]');
  if (adminUsersPanel) {
    const userForm = document.querySelector('[data-admin-user-form]');
    const userList = document.querySelector('[data-admin-users-list]');
    const userMessage = document.querySelector('[data-admin-user-message]');
    const escapeAdminHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
    const loadAdminUsers = async () => {
      const response = await fetch('/api/admin/users', { credentials: 'same-origin' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudieron cargar los usuarios.');
      userList.innerHTML = data.length ? data.map(user =>
        '<tr><td><strong>' + escapeAdminHtml(user.email) + '</strong></td><td>' +
        escapeAdminHtml(user.role) + '</td><td>' + (user.active ? 'Activo' : 'Desactivado') +
        '</td><td>' + escapeAdminHtml(new Date(user.createdAt).toLocaleDateString('es-ES')) + '</td></tr>'
      ).join('') : '<tr><td colspan="4">No hay usuarios.</td></tr>';
    };
    fetch('/api/auth/me', { credentials: 'same-origin' }).then(async response => {
      const user = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(user.detail || 'No se pudo verificar la sesión. Vuelve a iniciar sesión.');
      adminUsersPanel.hidden = false;
      if (user.role !== 'admin') {
        if (userForm) userForm.hidden = true;
        if (userList) userList.closest('.table-scroll')?.setAttribute('hidden', '');
        if (userMessage) userMessage.textContent = `Has iniciado sesión como ${user.email || 'usuario'} (${user.role}). Solo una cuenta administradora puede crear usuarios.`;
        return;
      }
      if (userForm) userForm.hidden = false;
      if (userList) userList.closest('.table-scroll')?.removeAttribute('hidden');
      await loadAdminUsers();
    }).catch(error => {
      adminUsersPanel.hidden = false;
      if (userForm) userForm.hidden = true;
      if (userList) userList.closest('.table-scroll')?.setAttribute('hidden', '');
      if (userMessage) userMessage.textContent = error.message;
    });
    if (userForm) {
      userForm.addEventListener('submit', async event => {
        event.preventDefault();
        const submit = userForm.querySelector('button[type="submit"]');
        submit.disabled = true;
        if (userMessage) userMessage.textContent = 'Creando usuario…';
        try {
          const response = await fetch('/api/admin/users', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: userForm.elements.email.value,
              password: userForm.elements.password.value,
              role: userForm.elements.role.value
            })
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.detail || 'No se pudo crear el usuario.');
          userForm.reset();
          if (userMessage) userMessage.textContent = 'Usuario creado correctamente.';
          await loadAdminUsers();
        } catch (error) {
          if (userMessage) userMessage.textContent = error.message;
        } finally {
          submit.disabled = false;
        }
      });
    }
  }

  const adminMapConfigPanel = document.querySelector('[data-admin-map-config]');
  if (adminMapConfigPanel) {
    const mapConfigForm = document.querySelector('[data-map-config-form]');
    const mapConfigStatus = document.querySelector('[data-map-config-status]');
    const mapConfigMessage = document.querySelector('[data-map-config-message]');
    const mapConfigDelete = document.querySelector('[data-map-config-delete]');
    const renderMapConfigStatus = (data) => {
      if (!mapConfigStatus) return;
      mapConfigStatus.textContent = data?.configured
        ? 'Token de Cesium ion configurado' + (data.updatedAt ? ' · actualizado el ' + new Date(data.updatedAt).toLocaleString('es-ES') : '') + '. El valor guardado no se muestra.'
        : 'Token de Cesium ion no configurado. El visor Relieve 3D mostrará el aviso y caerá al relieve MDT/LiDAR en 2D.';
    };
    const loadMapConfigStatus = async () => {
      const response = await fetch('/api/admin/map-config', { credentials: 'same-origin' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo leer la configuración del relieve 3D.');
      renderMapConfigStatus(data);
      return data;
    };
    fetch('/api/auth/me', { credentials: 'same-origin' }).then(async response => {
      const user = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(user.detail || 'No se pudo verificar la sesión. Vuelve a iniciar sesión.');
      if (user.role !== 'admin') return;
      adminMapConfigPanel.hidden = false;
      await loadMapConfigStatus();
    }).catch(error => {
      if (mapConfigMessage) mapConfigMessage.textContent = error.message;
    });
    if (mapConfigForm) {
      mapConfigForm.addEventListener('submit', async event => {
        event.preventDefault();
        const submit = mapConfigForm.querySelector('button[type="submit"]');
        const tokenInput = mapConfigForm.elements.token;
        submit.disabled = true;
        if (mapConfigMessage) mapConfigMessage.textContent = 'Guardando token cifrado…';
        try {
          const response = await fetch('/api/admin/map-config', {
            method: 'PUT', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: tokenInput.value })
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.detail || 'No se pudo guardar el token.');
          tokenInput.value = '';
          renderMapConfigStatus(data);
          if (mapConfigMessage) mapConfigMessage.textContent = 'Token guardado cifrado. Prueba ahora Fincas rústicas → analizar una parcela → Relieve 3D.';
        } catch (error) {
          if (mapConfigMessage) mapConfigMessage.textContent = error.message;
        } finally {
          submit.disabled = false;
        }
      });
    }
    if (mapConfigDelete) {
      mapConfigDelete.addEventListener('click', async () => {
        if (!window.confirm('¿Borrar el token de Cesium ion guardado? El relieve 3D dejará de cargar hasta guardar otro.')) return;
        mapConfigDelete.disabled = true;
        try {
          const response = await fetch('/api/admin/map-config', { method: 'DELETE', credentials: 'same-origin' });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.detail || 'No se pudo borrar el token.');
          renderMapConfigStatus(data);
          if (mapConfigMessage) mapConfigMessage.textContent = 'Token borrado. El visor caerá al relieve MDT/LiDAR en 2D.';
        } catch (error) {
          if (mapConfigMessage) mapConfigMessage.textContent = error.message;
        } finally {
          mapConfigDelete.disabled = false;
        }
      });
    }
  }

  const expedientesPage = document.querySelector('[data-expedientes-page]');
  if (expedientesPage) {
    const listNode = document.querySelector('[data-appraisals-list]');
    const countNode = document.querySelector('[data-expedientes-count]');
    const messageNode = document.querySelector('[data-expedientes-message]');
    const form = document.querySelector('[data-appraisal-form]');
    const createButton = document.querySelector('[data-create-submit]');
    const refreshButton = document.querySelector('[data-refresh-expedientes]');

    const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
    const money = (value) => new Intl.NumberFormat('es-ES', {
      style: 'currency', currency: 'EUR', maximumFractionDigits: 0
    }).format(Number(value || 0));

    const showMessage = (message, isError = false) => {
      if (!messageNode) return;
      messageNode.textContent = message;
      messageNode.style.color = isError ? '#9b3d34' : '';
    };

    const renderRows = (records) => {
      if (!listNode) return;
      if (!records.length) {
        listNode.innerHTML = '<tr><td colspan="6" class="table-empty">Todavía no hay expedientes históricos.</td></tr>';
        return;
      }
      listNode.innerHTML = records.map((item) => {
        const id = escapeHtml(item.id);
        return '<tr>' +
          '<td><strong>' + escapeHtml(item.expediente) + '</strong><br><span class="muted">' + escapeHtml(item.status || 'Pendiente') + '</span></td>' +
          '<td>' + escapeHtml(item.client || item.titular || '—') + '</td>' +
          '<td>' + escapeHtml(item.referenceCatastral || '—') + '</td>' +
          '<td>' + escapeHtml(item.municipality || '—') + '</td>' +
          '<td>' + (item.surfaceArea ? escapeHtml(item.surfaceArea) + ' m²' : '—') + '</td>' +
          '<td><span class="muted">Solo consulta</span></td>' +
        '</tr>';
      }).join('');
    };

    const loadAppraisals = async () => {
      if (countNode) countNode.textContent = 'Consultando PostgreSQL…';
      try {
        const response = await fetch('/api/appraisals', { credentials: 'same-origin' });
        const data = await response.json().catch(() => ({}));
        if (response.status === 401) return; // sesión caducada: redirige el wrapper global con aviso
        if (!response.ok) throw new Error(data.detail || 'No se pudieron cargar los expedientes');
        const records = Array.isArray(data) ? data : [];
        renderRows(records);
        if (countNode) countNode.textContent = records.length + (records.length === 1 ? ' expediente guardado' : ' expedientes guardados');
      } catch (error) {
        if (countNode) countNode.textContent = 'Error de conexión';
        if (listNode) listNode.innerHTML = '<tr><td colspan="6" class="table-empty">No se han podido consultar los datos. ' + escapeHtml(error.message) + '</td></tr>';
      }
    };

    if (form) {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (createButton) createButton.disabled = true;
        showMessage('Guardando expediente…');
        const values = new FormData(form);
        const record = {
          id: window.crypto?.randomUUID ? window.crypto.randomUUID() : 'TAS-' + Date.now(),
          expediente: String(values.get('expediente') || '').trim(),
          client: String(values.get('client') || '').trim(),
          referenceCatastral: String(values.get('referenceCatastral') || '').trim(),
          municipality: String(values.get('municipality') || '').trim(),
          address: String(values.get('address') || '').trim(),
          surfaceArea: values.get('surfaceArea') ? Number(values.get('surfaceArea')) : null,
          valuation: values.get('valuation') ? Number(values.get('valuation')) : 0,
          status: String(values.get('status') || 'Pendiente'),
          date: new Date().toISOString().slice(0, 10)
        };
        try {
          const response = await fetch('/api/appraisals', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(record)
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.detail || 'No se pudo guardar el expediente');
          form.reset();
          showMessage('Expediente guardado correctamente en PostgreSQL.');
          await loadAppraisals();
        } catch (error) {
          showMessage(error.message, true);
        } finally {
          if (createButton) createButton.disabled = false;
        }
      });
    }

    if (listNode) {
      listNode.addEventListener('click', async (event) => {
        const saveButton = event.target.closest('[data-save-valuation]');
        const deleteButton = event.target.closest('[data-delete-appraisal]');

        if (saveButton) {
          const id = saveButton.getAttribute('data-save-valuation');
          const input = Array.from(listNode.querySelectorAll('[data-valuation-id]')).find((node) => node.dataset.valuationId === id);
          const valuation = Number(input?.value);
          if (!Number.isFinite(valuation) || valuation < 0) {
            window.alert('Introduce una valoración válida.');
            return;
          }
          saveButton.disabled = true;
          try {
            const response = await fetch('/api/appraisals/' + encodeURIComponent(id), {
              method: 'PATCH',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ valuation })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.detail || 'No se pudo actualizar la valoración');
            await loadAppraisals();
          } catch (error) {
            window.alert(error.message);
            saveButton.disabled = false;
          }
        }

        if (deleteButton) {
          const id = deleteButton.getAttribute('data-delete-appraisal');
          if (!window.confirm('¿Borrar definitivamente este expediente?')) return;
          deleteButton.disabled = true;
          try {
            const response = await fetch('/api/appraisals/' + encodeURIComponent(id), {
              method: 'DELETE',
              credentials: 'same-origin'
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.detail || 'No se pudo borrar el expediente');
            await loadAppraisals();
          } catch (error) {
            window.alert(error.message);
            deleteButton.disabled = false;
          }
        }
      });
    }

    if (refreshButton) refreshButton.addEventListener('click', loadAppraisals);
    loadAppraisals();
  }
});
