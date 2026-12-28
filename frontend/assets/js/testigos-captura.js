const api = '/api/v1/testigos';
const euros = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const estados = {
  pendiente_revision_tasador: 'Pendiente',
  aceptado: 'Aceptado para revisión',
  rechazado: 'Rechazado',
  apto_con_reservas: 'Con reservas',
  descartado: 'Descartado',
};

function elem(parent, tag, content = '') {
  const node = document.createElement(tag);
  node.textContent = content;
  parent.append(node);
  return node;
}

async function pedir(path, method = 'GET', body) {
  const options = { method };
  if (body instanceof FormData) options.body = body;
  else if (body != null) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(api + path, options);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || 'La captura asistida no está disponible.');
  return result;
}

export function montarCaptura(parent, perfil, unidad, mapa) {
  const contexto = { sesion: perfil.sesion, id_analisis: perfil.id_analisis, id_uhv: unidad.id_uhv };
  const section = elem(parent, 'section');
  section.className = 'panel';
  elem(section, 'h3', 'Búsqueda asistida de testigos');
  const criterios = elem(section, 'p');
  const enlaces = elem(section, 'ul');
  const rango = elem(section, 'form');
  const rangeControls = [['min', 'Desde (m²)'], ['max', 'Hasta (m²)']].map(([name,label]) => {
    const control = elem(elem(rango, 'label', label), 'input');
    Object.assign(control, { name, type: 'number', min: 1, step: 1, required: true });
    return control;
  });
  elem(rango, 'button', 'Actualizar rango orientativo').className = 'button';
  const estado = elem(section, 'p');
  estado.setAttribute('role','status');

  const detalle = elem(section, 'details');
  elem(detalle, 'summary', 'Importar candidato desde anuncio');
  const form = elem(detalle, 'form');
  form.className = 'app-form-grid';
  form.innerHTML = `
    <label>Portal<select name="nombre_portal" required><option value="">Selecciona un portal</option></select></label>
    <label>URL del anuncio<input name="url_anuncio" type="url" required maxlength="2000"></label>
    <label>Fecha de consulta<input name="fecha_consulta_iso" type="date" required></label>
    <label>Precio solicitado (€)<input name="precio_eur" type="number" min="0.01" step="0.01" required></label>
    <label>Superficie declarada<input name="superficie_valor" type="number" min="0.000001" step="any" required></label>
    <label>Unidad<select name="unidad_superficie_original"><option value="m2">m²</option><option value="ha">ha</option></select></label>
    <label>Municipio del anuncio<input name="municipio" required maxlength="128"></label>
    <label>Provincia del anuncio<input name="provincia" required maxlength="128"></label>
    <details class="wide"><summary>Ubicación, cultivo y evidencia</summary><div class="app-form-grid">
      <label>Fecha de publicación<input name="fecha_publicacion" type="date"></label>
      <label>Título o resumen propio<input name="titulo_o_resumen" maxlength="200"></label>
      <label>Latitud<input name="lat" type="number" min="-90" max="90" step="any"></label>
      <label>Longitud<input name="lon" type="number" min="-180" max="180" step="any"></label>
      <label>Paraje o zona<input name="paraje_o_zona" maxlength="255"></label>
      <label>Referencia catastral<input name="referencia_catastral_si_consta" maxlength="32"></label>
      <label>Cultivo declarado<input name="cultivo_declarado" maxlength="128"></label>
      <label>Régimen hídrico declarado<select name="regimen_hidrico_declarado"><option value="desconocido">Sin determinar</option><option value="secano">Secano</option><option value="regadio">Regadío</option><option value="mixto">Mixto</option></select></label>
      <label>Mejoras o construcciones, una por línea<textarea name="mejoras" maxlength="1200"></textarea></label>
      <label>Observaciones del tasador<textarea name="observaciones_tasador" maxlength="1500"></textarea></label>
      <label>Evidencia autorizada (PDF, PNG o JPEG, hasta 4 MB)<input name="evidencia_archivo" type="file" accept="application/pdf,image/png,image/jpeg"></label>
    </div></details>
    <label>Conservar durante (días)<input name="dias_conservacion" type="number" min="1" max="30" value="30" required></label>
    <label class="wide"><span><input name="confirmacion_acceso_legitimo" type="checkbox" required> Confirmo el acceso legítimo y el uso como anuncio de oferta sujeto a revisión profesional.</span></label>
    <label class="wide"><span><input name="permite_conservar_expediente" type="checkbox" required> Puedo conservar estos datos y la evidencia durante el plazo indicado.</span></label>
    <label class="wide"><span><input name="permite_pdf" type="checkbox"> Puedo citar los datos de este anuncio en el anexo PDF.</span></label>
    <button class="button primary">Guardar anuncio</button>`;
  form.elements.fecha_consulta_iso.value = new Date().toISOString().slice(0,10);
  const resumen = elem(section, 'p');
  resumen.setAttribute('role','status');
  const lista = elem(section, 'div');
  lista.className = 'table-scroll';
  const urlResumen = `/resumen-suficiencia/${encodeURIComponent(contexto.id_analisis)}/${encodeURIComponent(contexto.id_uhv)}?sesion=${encodeURIComponent(contexto.sesion)}`;

  async function cargarEnlaces(rangoActual) {
    const response = await pedir('/generar-enlaces-busqueda','POST',{ ...contexto, rango_superficie_m2: rangoActual });
    const c = response.criterios;
    criterios.textContent = [c.municipio,c.provincia,c.cultivo_objetivo,c.regimen_hidrico,
      c.superficie_uhv_ha ? c.superficie_uhv_ha + ' ha' : 'Superficie sin confirmar'].filter(Boolean).join(' · ');
    const current = form.elements.nombre_portal.value;
    form.elements.nombre_portal.length = 1;
    enlaces.replaceChildren();
    for (const e of response.enlaces) {
      form.elements.nombre_portal.add(new Option(e.etiqueta,e.portal));
      const row = elem(enlaces,'li');
      const a = elem(row,'a',e.etiqueta + (e.tipo_enlace === 'busqueda_web' ? ' · búsqueda web ↗' : ' ↗'));
      Object.assign(a,{ href:e.url,target:'_blank',rel:'noopener noreferrer' });
      elem(row,'small', ' · Aplicado: ' + e.filtros_efectivos_en_url.join(', ') + '. Ajusta manualmente: ' + e.filtros_no_aplicados_en_url.join(', ') + '.');
    }
    form.elements.nombre_portal.value = current;
    const selected = response.rango_superficie_m2;
    rangeControls[0].value = selected?.min ?? '';
    rangeControls[1].value = selected?.max ?? '';
  }

  async function recargar() {
    const r = await pedir(urlResumen);
    resumen.textContent = `${r.aceptados}/${r.umbral} aceptados · ${r.registros_unicos} anuncios únicos. ${r.alertas.join(' ')}`;
    lista.replaceChildren();
    mapa?.clearLayers();
    if (!r.candidatos.length) return;
    const table = elem(lista,'table');
    table.className = 'data-table';
    const header = table.createTHead().insertRow();
    for (const name of ['Anuncio','€/ha','Distancia','Similitud','Revisión']) elem(header,'th',name);
    const tbody = table.createTBody();
    for (const c of r.candidatos) {
      const row = tbody.insertRow();
      const cell = row.insertCell();
      const a = elem(cell,'a',`OFERTA / ANUNCIO · ${c.portal}`);
      Object.assign(a,{ href:c.url,target:'_blank',rel:'noopener noreferrer' });
      elem(cell,'p', [c.ficha.municipio,c.ficha.provincia, ...c.alertas].join(' · '));
      if (c.hash_sha256) elem(cell,'small','Evidencia SHA-256 ' + c.hash_sha256);
      elem(row,'td',euros.format(c.precio_eur_ha));
      elem(row,'td',c.distancia_km == null ? 'Sin comprobar' : euros.format(c.distancia_km) + ' km');
      const score = row.insertCell();
      elem(score,'p',c.puntuacion == null ? 'Sin datos' : c.puntuacion + ' %');
      const breakdown = elem(score,'details');
      elem(breakdown,'summary','Desglose');
      for (const [k,v] of Object.entries(c.desglose)) elem(breakdown,'p',`${k}: ${v.porcentaje ?? 'sin dato'} · peso ${v.peso}`);
      if (mapa && c.lon != null && c.lat != null) {
        L.circleMarker([c.lat,c.lon],{color:'#86612a',radius:6}).addTo(mapa)
          .bindTooltip(document.createTextNode('Anuncio · ' + c.portal));
      }
      const revision = elem(row.insertCell(),'form');
      elem(revision,'p',estados[c.estado] || c.estado);
      if (c.motivo) elem(revision,'p',c.motivo);
      const selector = elem(elem(revision,'label','Decisión'),'select');
      for (const key of ['aceptado','rechazado','apto_con_reservas','descartado']) {
        if (key !== 'aceptado' || !c.es_duplicado) selector.add(new Option(estados[key],key));
      }
      const motivo = elem(elem(revision,'label','Motivo'),'textarea');
      motivo.required = true;
      motivo.maxLength = 1000;
      const button = elem(revision,'button','Guardar revisión');
      revision.onsubmit = async event => {
        event.preventDefault();
        button.disabled = true;
        try {
          await pedir(`/candidatos/${c.id_candidato}/revision`,'PATCH',{ ...contexto, estado_revision:selector.value, motivo_decision:motivo.value });
          await recargar();
          estado.textContent = 'Revisión guardada.';
        } catch (e) { estado.textContent = e.message; }
        finally { button.disabled = false; }
      };
    }
  }

  rango.onsubmit = async event => {
    event.preventDefault();
    try { await cargarEnlaces({ min:Number(rangeControls[0].value),max:Number(rangeControls[1].value) }); }
    catch (e) { estado.textContent = e.message; }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = form.querySelector('button');
    const fields = new FormData(form);
    const values = Object.fromEntries([...fields].filter(([,v])=>typeof v==='string'));
    const file = fields.get('evidencia_archivo');
    if (file?.size > 4194304) { estado.textContent = 'La evidencia debe ocupar como máximo 4 MB.'; return; }
    const payload = {
      ...values, ...contexto,
      coordenadas_wgs84: values.lat || values.lon ? {lat:values.lat,lon:values.lon} : null,
      construcciones_o_mejoras_resumen: values.mejoras.split('\n'),
      confirmacion_acceso_legitimo: fields.has('confirmacion_acceso_legitimo'),
      permite_conservar_expediente: fields.has('permite_conservar_expediente'),
      permite_pdf: fields.has('permite_pdf'),
    };
    let body = payload;
    if (file?.size) {
      body = new FormData();
      body.append('datos',JSON.stringify(payload));
      body.append('evidencia_archivo',file);
    }
    submit.disabled = true;
    try {
      const result = await pedir('/importar-anuncio','POST',body);
      form.elements.url_anuncio.value = '';
      form.elements.evidencia_archivo.value = '';
      await recargar();
      estado.textContent = result.es_duplicado ? 'Anuncio guardado como posible duplicado.' : 'Anuncio guardado para revisión.';
    } catch (e) { estado.textContent = e.message; }
    finally { submit.disabled = false; }
  };
  Promise.all([cargarEnlaces(),recargar()]).catch(e => { estado.textContent = e.message; });
}
