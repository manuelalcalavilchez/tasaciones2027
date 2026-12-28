import { muestra } from './muestra.js';
import { montarCaptura } from './testigos-captura.js?v=1';
const boton = document.querySelector('#buscar-testigos');
const proceso = document.querySelector('#unified-process');
const sincronizar = () => {
  boton.disabled =
    proceso.disabled ||
    !document.querySelector('#analysis-result:not([hidden]), #lot-result:not([hidden])');
};
new MutationObserver(sincronizar).observe(proceso, { attributes: true, attributeFilter: ['disabled'] });
new MutationObserver(sincronizar).observe(document.querySelector('#map-panel'), {
  attributes: true,
  attributeFilter: ['hidden'],
});
const base = '/api/testigos';
const panel = document.createElement('dialog');
panel.id = 'testigos';
panel.style.cssText =
  'width:min(980px,94vw);max-height:90vh;border:0;border-radius:16px;padding:24px;color:#183d39';
document.body.append(panel);
panel.innerHTML = `<button type="button" class="button" style="float:right">Cerrar</button>
<h2>Testigos de mercado</h2><p>Apoyo profesional · Sin valoración económica. El agua requiere acreditación documental.</p>
<form><label>Radio (km) <input type="number" min="1" max="200" value="10" required></label>
<label>Antigüedad (días) <input type="number" min="1" max="3650" value="365" required></label>
<label><input type="checkbox" checked> Ampliar por etapas hasta estos límites</label>
<button class="button primary">Consultar base propia</button></form>
<p role="status"></p><section></section>`;
const find = (s) => panel.querySelector(s);
const estado = find('[role=status]'),
  salida = find('section');
find('button').onclick = () => panel.close();
let entrada,
  mapa,
  turno = 0;
panel.onclose = () => {
  turno++;
  salida.replaceChildren();
  mapa?.remove();
  mapa = null;
};
function nodo(parent, tag, text) {
  const e = document.createElement(tag);
  e.textContent = text;
  parent.append(e);
  return e;
}
async function pedir(path, data, callback) {
  const token = ++turno;
  estado.textContent = 'Consultando…';
  try {
    const res = await fetch(base + '/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok)
      throw Error(
        'No se pudo completar la operación. Verifique permisos, datos y vigencia. HTTP ' + res.status,
      );
    const value = path.endsWith('/pdf') ? await res.blob() : await res.json();
    if (token !== turno) return;
    estado.textContent = '';
    callback(value);
  } catch (e) {
    if (token === turno) estado.textContent = e.message;
  }
}
function pintar(p, i = 0, orden = 'similitud') {
  mapa?.remove();
  mapa = null;
  salida.replaceChildren();
  const { km, dias, fuente, metodo } = p.parametros;
  nodo(salida, 'h3', p.modo + ' · ' + fuente + ' · ' + km + ' km / ' + dias + ' días');
  nodo(salida, 'p', p.fecha_analisis_iso + ' · ' + metodo);
  for (const x of p.calidad_global.alertas) nodo(salida, 'p', x);
  const selector = nodo(salida, 'select', '');
  selector.style.maxWidth = '100%';
  selector.setAttribute('aria-label', 'Unidad homogénea');
  p.unidades_homogeneas.forEach((u) => nodo(selector, 'option', u.id_uhv + ' · ' + u.etiqueta));
  selector.selectedIndex = i;
  selector.onchange = () => pintar(p, selector.selectedIndex);
  const u = p.unidades_homogeneas[i];
  if (!u) return;
  const { lista, resumen, avisos } = muestra(u, p.decisiones);
  nodo(salida, 'p', u.origen + ' · ' + (u.superficie_total_ha ?? 'Sin dato') + ' ha · ' + resumen);
  nodo(
    salida,
    'p',
    'Etapas · ' +
      u.etapas.map((e) => e.km + ' km / ' + e.dias + ' días (' + e.aptos + ' aptos)').join(' → '),
  );
  nodo(salida, 'strong', avisos.join(' · '));
  const contexto = nodo(salida, 'details', '');
  nodo(contexto, 'summary', 'Contraste territorial y SIGPAC');
  const parcela = p.parcelas.find((x) => x.referencia_catastral === u.ref);
  nodo(
    contexto,
    'pre',
    JSON.stringify(
      { recintos: parcela.recintos, territorial: parcela.territorial || p.territorial_lote },
      null,
      2,
    ),
  ).style.whiteSpace = 'pre-wrap';
  const exportar = nodo(salida, 'button', 'Descargar anexo PDF');
  exportar.className = 'button primary';
  exportar.style.margin = '12px';
  exportar.onclick = () =>
    pedir(p.sesion + '/pdf', {}, (blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'testigos-' + p.sesion + '.pdf';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    });
  let capturaMapa;
  if (window.L && u.centro) {
    const el = nodo(salida, 'div', '');
    el.style.cssText = 'height:240px;background:#edf3ee;margin:12px 0';
    // El proceso unificado intercepta L.map para el visor principal. Este mapa es independiente.
    mapa = new L.Map(el);
    const grupo = L.featureGroup().addTo(mapa);
    for (const x of p.parcelas)
      if (x.geometria_geojson) L.geoJSON(x.geometria_geojson, { color: '#006c58' }).addTo(grupo);
    for (const c of lista)
      L.circleMarker([c.lat, c.lon], { color: c.revision?.accion === 'Aceptar' ? 'green' : '#ac4e18' })
        .addTo(grupo)
        .bindTooltip(
          document.createTextNode(
            c.id + ' · ' + (c.revision?.accion || 'Pendiente') + ' · ' + Math.round(c.metros) + ' m',
          ).textContent,
        );
    if (grupo.getBounds().isValid()) mapa.fitBounds(grupo.getBounds(), { padding: [15, 15], maxZoom: 17 });
    else mapa.setView([u.centro[1], u.centro[0]], 14);
    L.control.scale({ imperial: false }).addTo(mapa);
    capturaMapa = L.layerGroup().addTo(mapa);
  }
  montarCaptura(salida, p, u, capturaMapa);
  if (!lista.length) {
    nodo(
      salida,
      'p',
      'Sin registros en este ámbito. Amplíe el radio o el plazo solo si el mercado es comparable.',
    );
    return;
  }
  const table = nodo(salida, 'table', '');
  const head = table.insertRow();
  for (const [key, label] of Object.entries({
    similitud: 'Similitud',
    eurHa: '€/ha',
    tipo: 'Tipo',
    metros: 'Distancia',
    estado: 'Ficha y revisión',
  })) {
    const th = nodo(head, 'th', '');
    if (key === 'estado') th.textContent = label;
    else nodo(th, 'button', label).onclick = () => pintar(p, i, key);
  }
  lista.sort((a, b) =>
    orden === 'tipo'
      ? a.tipo.localeCompare(b.tipo)
      : orden === 'metros'
        ? a.metros - b.metros
        : b[orden] - a[orden],
  );
  for (const c of lista) {
    const tr = table.insertRow();
    for (const x of [c.similitud + '%', c.eurHa.toFixed(2), c.tipo, Math.round(c.metros) + ' m'])
      nodo(tr, 'td', x);
    const ficha = nodo(tr.insertCell(), 'details', '');
    nodo(ficha, 'summary', c.id + ' · ' + c.fuente + ' · ' + (c.revision?.accion || 'Pendiente'));
    nodo(ficha, 'p', c.motivos.join(' / ') || 'Apto para revisión');
    const pre = nodo(ficha, 'pre', JSON.stringify(c, null, 2));
    pre.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;max-width:340px';
    const motivo = nodo(ficha, 'textarea', '');
    motivo.placeholder = 'Motivo obligatorio. Al sustituir, indique el nuevo ID.';
    motivo.maxLength = 1000;
    const propuesto = nodo(ficha, 'select', '');
    nodo(propuesto, 'option', 'Proponer sustituto').value = '';
    for (const x of lista.filter((x) => x.id !== c.id && !x.motivos.length))
      nodo(propuesto, 'option', 'ID ' + x.id).value = x.id;
    for (const decision of ['Aceptar', 'Rechazar', 'Sustituir', 'Solicitar verificación']) {
      const b = nodo(ficha, 'button', decision);
      b.disabled = decision === 'Aceptar' && c.motivos.length > 0;
      b.onclick = () => {
        if (!motivo.value.trim()) {
          motivo.focus();
          return;
        }
        pedir(
          p.sesion + '/revisar',
          { unidad: u.id_uhv, dato: c.id, motivo: motivo.value, decision, sustituto: propuesto.value },
          (v) => pintar(v, i, orden),
        );
      };
    }
  }
}
find('form').onsubmit = (e) => {
  e.preventDefault();
  const [km, dias] = panel.querySelectorAll('input');
  salida.replaceChildren();
  pedir(
    'buscar',
    { ...entrada, km: +km.value, dias: +dias.value, progresiva: find('input[type=checkbox]').checked },
    (p) => pintar(p),
  );
};
document.addEventListener('testigos:buscar', (e) => {
  entrada = e.detail;
  panel.showModal();
  find('form').requestSubmit();
});
fetch(base)
  .then((r) => (r.ok ? r.json() : {}))
  .then((x) => {
    boton.hidden = !x.activo;
  })
  .catch(() => {});
