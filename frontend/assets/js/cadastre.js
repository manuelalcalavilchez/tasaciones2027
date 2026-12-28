const fincaTasks = {};
document.addEventListener('DOMContentLoaded', () => {
  const form = document.querySelector('#cadastral-form');
  if (!form) return;
  const status = document.querySelector('#analysis-status');
  const button = document.querySelector('#analyse-button');
  const result = document.querySelector('#analysis-result');
  const mapPanel = document.querySelector('#map-panel');
  const historySelect = document.querySelector('#pnoa-historical');
  let mapInstance = null;
  let parcelLayer = null;
  let historicalLayer = null;
  let currentGeometry = null;
  let currentReference = null;
  let currentArea = null;
  let currentPlace = null;
  let currentGeometrySource = 'Catastro INSPIRE WFS GetParcel';
  let currentGeometryKind = 'parcela_catastral';
  let currentMemberAnalysisIds = [];
  let currentMemberGeometries = [];
  let currentAnalysisId = null;
  let preTasacionRequest = 0;
  let currentLotId = null;
  document.querySelector('#buscar-testigos')?.addEventListener('click', () => {
    const id = currentLotId || currentAnalysisId;
    if (!id || mapPanel.hidden || document.querySelector('#unified-process')?.disabled) return;
    const detail = { id, modo: currentLotId ? 'lote' : 'finca' };
    document.dispatchEvent(new CustomEvent('testigos:buscar', { detail }));
  });
  document.querySelector('#tb-open')?.addEventListener('click', async () => {
    const el = name => document.getElementById('tb-' + name);
    const dialog = el('panel'), form = el('form'), select = el('query'), key = el('key');
    const status = el('status'), results = el('results'), button = el('go');
    const context = {id:currentLotId || currentAnalysisId, lot:Boolean(currentLotId)};
    const controller = new AbortController();
    const send = async payload => {
      const response = await fetch('/api/thunderbit', {
        method:'POST', headers:{'Content-Type':'application/json'}, redirect:'error',
        signal:controller.signal, body:JSON.stringify({...context,...payload})
      });
      const data = await response.json().catch(()=>null);
      if (!response.ok || !data) throw new Error(data?.detail || 'Consulta no disponible. Comprueba tu sesión o vuelve a intentarlo más tarde.');
      return data;
    };
    key.oninput = () => {
      key.value=key.value.trim().replace(/^Bearer\s+/i,'');
      key.setCustomValidity(!key.value || /^tb_[a-fA-F0-9]{32}$/.test(key.value) ? '' : 'Comprueba la clave completa, sin comillas ni texto adicional.');
    };
    key.setCustomValidity('');
    dialog.onclose = () => { controller.abort(); key.value=''; results.replaceChildren(); form.onsubmit=null; };
    el('close').onclick = () => dialog.close();
    select.disabled=false; select.replaceChildren(); results.replaceChildren(); el('note').textContent='';
    key.value=''; button.disabled=true; form.hidden=true;
    dialog.showModal();
    if (!context.id || mapPanel.hidden || document.querySelector('#unified-process').disabled) {
      status.textContent='Primero analiza una finca o un lote, o abre un análisis guardado.';
      return;
    }
    status.textContent='Consultando el análisis…';
    try {
      const {options,missing} = await send({preview:true});
      if (controller.signal.aborted) return;
      if (!options.length) {status.textContent='El análisis no indica la provincia. Revisa los datos catastrales.';return;}
      if (missing) el('note').textContent=missing+' finca(s) sin provincia excluidas.';
      for (const q of options) select.add(new Option(q,q));
      status.textContent=''; form.hidden=false; button.disabled=false;
      select.onchange=()=>{results.replaceChildren();status.textContent='';};
    } catch (e) {if (!controller.signal.aborted) status.textContent=e.message; return;}
    form.onsubmit=async event=>{
      event.preventDefault();
      if (button.disabled) return;
      button.disabled=true; select.disabled=true; results.replaceChildren();
      status.textContent='Buscando ofertas…';
      try {
        const pending=send({query:select.value,key:key.value});
        key.value='';
        const data=await pending;
        if(controller.signal.aborted) return;
        status.textContent=(data.results.length ? 'Candidatos sin verificar. Comprueba ubicación, precio y vigencia. No acreditan una compraventa.' : 'Sin resultados. Prueba otra consulta.')+
          ' · '+new Date(data.date).toLocaleString('es-ES')+(Number.isFinite(data.credits)?' · Créditos: '+data.credits:'');
        for(const item of data.results){
          const li=document.createElement('li'), a=document.createElement('a'), p=document.createElement('p');
          a.href=item.url; a.target='_blank'; a.rel='noopener noreferrer'; a.textContent=item.title;
          p.textContent=new URL(item.url).hostname+' · '+(item.read?'':'Solo índice de búsqueda · ')+item.text;
          li.append(a,p); results.append(li);
        }
      } catch(e){if(!controller.signal.aborted) status.textContent=e.message;}
      finally {if(!controller.signal.aborted){button.disabled=false;select.disabled=false;}}
    };
  });
  let currentConstructionsCount = null;
  let currentBuiltSurfaceM2 = null;
  const selectedAnalysisIds = new Set();

  const number = (value) => value == null ? '—' : new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(Number(value));
  const esc = (value) => String(value ?? '—').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));

  function sourceDocHref(source = {}) {
    const name = String(source.name || '').toLowerCase();
    const service = String(source.service || '').toLowerCase();
    if (name.includes('sigpac') || name.includes('fega')) return '/pages/fuentes-datos.html#sigpac';
    if (service.includes('wcs') || name.includes('modelo digital')) return '/pages/fuentes-datos.html#mdt';
    if (service.includes('getparcel') || (name.includes('catastro') && service.includes('wfs'))) return '/pages/fuentes-datos.html#inspire';
    if (name.includes('catastro')) return '/pages/fuentes-datos.html#catastro';
    if (service.includes('vias_pecuarias') || name.includes('pecuaria')) return '/pages/fuentes-datos.html#vias-pecuarias';
    if (service.includes('agua:') || name.includes('snczi') || name.includes('cartografía de zonas inundables')) return '/pages/fuentes-datos.html#snczi';
    if (name.includes('iepnb') || service.includes('rn2000') || service.includes('enp:')) return '/pages/fuentes-datos.html#miteco-natura';
    if (name.includes('ines') || service.includes('incend') || service.includes('erosion')) return '/pages/fuentes-datos.html#incendios-erosion';
    return '/pages/fuentes-datos.html#cartografia';
  }

  function sourceServiceLink(source = {}) {
    try {
      const url = new URL(source.url || '');
      if (url.protocol === 'https:' || url.protocol === 'http:') return `<a href="${esc(url.href)}" target="_blank" rel="noopener">Abrir servicio ↗</a>`;
    } catch {}
    return '';
  }

  function renderSourceLine(source = {}, compact = false) {
    const status = source.status || 'consultado';
    const formatDate = value => value ? new Date(value).toLocaleString('es-ES') : '—';
    const access = source.accessCount > 1 && source.accessedFrom && source.accessedTo
      ? `Consultas: ${number(source.accessCount)} · ${formatDate(source.accessedFrom)} – ${formatDate(source.accessedTo)}`
      : source.accessedAt ? `Acceso: ${formatDate(source.accessedAt)}` : 'Acceso: no registrado';
    const licenseStatus = ({ verified: 'Verificada', conditions: 'Condiciones de uso', 'not-stated': 'No declarada por el servicio' })[source.licenseStatus] || 'No registrada en esta consulta histórica';
    const license = source.license || 'No consta una licencia/condición específica en el histórico de esta consulta; consultar el registro vigente.';
    const details = compact
      ? [`Licencia/uso (${licenseStatus}): ${license}`, source.attribution ? `Atribución: ${source.attribution}` : ''].filter(Boolean)
      : [`Licencia/uso (${licenseStatus}): ${license}`, source.attribution ? `Atribución: ${source.attribution}` : '', source.coverage ? `Cobertura: ${source.coverage}` : '', source.datasetDate ? `Fecha del conjunto: ${source.datasetDate}` : 'Fecha del conjunto: no publicada por el servicio.', source.verticalReference ? `Referencia vertical: ${source.verticalReference}` : ''].filter(Boolean);
    const licenseLink = source.licenseUrl ? `<a href="${esc(source.licenseUrl)}" target="_blank" rel="noopener">Licencia/condiciones ↗</a>` : '';
    return `<article class="source-entry${compact ? ' source-entry-compact' : ''}"><div class="source-entry-heading"><strong>${esc(source.name || 'Fuente externa')}</strong><span>${esc(source.service || 'Servicio')} · ${esc(status)} · ${esc(access)}</span></div><div class="source-entry-details">${details.map(item => `<small>${esc(item)}</small>`).join('')}</div><div class="source-actions">${sourceServiceLink(source)}${licenseLink}<a href="${sourceDocHref(source)}">Origen y método</a></div>${source.warning ? `<small class="source-warning">${esc(source.warning)}</small>` : ''}</article>`;
  }

  function downloadFile(filename, content, mime) {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  function shortParcelLabel(reference) {
    const match = String(reference || '').match(/A(\d{3})(\d{5})/);
    if (!match) return String(reference || '').slice(-5);
    return String(Number(match[2]));
  }

  function createMap(geometry, reference, area, place, province, options = {}) {
    currentGeometry = geometry || null;
    currentReference = reference || null;
    currentArea = area;
    currentPlace = place;
    const memberGeometries = Array.isArray(options.memberGeometries)
      ? options.memberGeometries.filter(member => member?.geometry)
      : [];
    // Exportación KML/GeoJSON y visor 3D del lote: parcelas INSPIRE
    // individuales. currentGeometry sigue siendo la unión para análisis
    // territorial/mapa opcional, pero nunca debe sustituir a las parcelas
    // en el KML ni en Relieve 3D.
    currentMemberGeometries = memberGeometries;
    const isLotView = memberGeometries.length > 1;
    const parcelFeatures = isLotView
      ? memberGeometries.map(member => ({
          type: 'Feature',
          geometry: member.geometry,
          properties: {
            reference: member.parcelReference || member.referenceCatastral,
            referenceCatastral: member.referenceCatastral,
            parcelReference: member.parcelReference || String(member.referenceCatastral || '').slice(0, 14),
            label: shortParcelLabel(member.parcelReference || member.referenceCatastral),
            areaM2: member.areaM2,
          },
        }))
      : (geometry ? [{
          type: 'Feature',
          geometry,
          properties: {
            reference,
            referenceCatastral: reference,
            parcelReference: String(reference || '').slice(0, 14),
            label: shortParcelLabel(reference),
            areaM2: area,
          },
        }] : []);
    document.dispatchEvent(new CustomEvent('tasaciones:geometry', {
      detail: {
        geometry: currentGeometry,
        reference: currentReference,
        areaM2: area,
        memberGeometries,
        parcelFeatures,
      },
    }));
    const parcelMap = document.querySelector('#parcel-map');
    const mapEmpty = document.querySelector('#map-empty');
    fincaTasks.bindMap(null);
    if (!geometry || !window.L) {
      mapPanel.hidden = false;
      if (parcelMap) parcelMap.hidden = true;
      if (mapEmpty) mapEmpty.hidden = false;
      return;
    }
    mapPanel.hidden = false;
    if (parcelMap) parcelMap.hidden = false;
    if (mapEmpty) mapEmpty.hidden = true;
    currentGeometry = geometry;
    currentReference = reference;
    currentArea = area;
    currentPlace = place;
    historySelect.value = '';
    if (mapInstance) mapInstance.remove();
    historicalLayer = null;
    parcelLayer = null;

    const L = window.L;
    mapInstance = L.map('parcel-map', { scrollWheelZoom:false, zoomControl: true, maxZoom: 23, preferCanvas: true });
    const pnoa = L.tileLayer.wms('https://www.ign.es/wms-inspire/pnoa-ma', {
      layers: 'OI.OrthoimageCoverage', format: 'image/png', transparent: false, version: '1.3.0', maxZoom: 23, attribution: '© IGN/CNIG · PNOA (CC BY 4.0) / Copernicus Sentinel-2 (aviso legal propio) · <a href="https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice" target="_blank" rel="noopener">condiciones Sentinel</a>',
    });
    const ignRaster = L.tileLayer.wms('https://www.ign.es/wms-inspire/mapa-raster', {
      layers: 'mtn_rasterizado', format: 'image/png', transparent: false, version: '1.3.0', maxZoom: 23, attribution: '© IGN/CNIG · <a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noopener">CC BY 4.0</a>',
    });
    const esri = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxNativeZoom: 18, maxZoom: 23, attribution: '<a href="https://www.esri.com/en-us/legal/terms/full-master-agreement" target="_blank" rel="noopener">Tiles © Esri · Terms</a>',
    });
    const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxNativeZoom: 19, maxZoom: 23, attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors · ODbL 1.0</a>',
    });
    const ignBase = L.tileLayer('https://www.ign.es/wmts/ign-base?layer=IGNBaseTodo&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/jpeg&TileMatrix={z}&TileCol={x}&TileRow={y}', {
      maxNativeZoom: 19, maxZoom: 23, attribution: '© IGN/CNIG · <a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noopener">CC BY 4.0</a>',
    });
    const baseLayers = { 'Ortofoto PNOA actual': pnoa, 'IGN mapa raster': ignRaster, 'Satélite Esri': esri, 'IGN Base': ignBase, 'OpenStreetMap': osm };
    const overlays = {
      'Red Natura 2000 · MITECO 2024': L.tileLayer.wms('https://iepnb.gob.es/geoserver/RN2000/wms', { layers: 'RN2000:rn2000_2024', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.75, attribution: '© MITECO · IEPNB · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Vías pecuarias clasificadas · 2024': L.tileLayer.wms('https://iepnb.gob.es/geoserver/vias_pecuarias/wms', { layers: 'vias_pecuarias:rgvp_2024', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.8, attribution: '© MITECO · Red General de Vías Pecuarias · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Dominio público hidráulico deslindado': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:DPH_Deslindado', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.8, attribution: '© MITECO · SNCZI · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Dominio público hidráulico estimado': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:DPH_Estimado', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · SNCZI · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Zona de flujo preferente': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:ZI_Laminas_ZFP', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.75, attribution: '© MITECO · SNCZI · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Inundación fluvial · T=10 años': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:Zi_laminas_q10', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · SNCZI · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Inundación fluvial · T=50 años': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:Zi_laminas_q50', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · SNCZI · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Inundación fluvial · T=100 años': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:Zi_laminas_q100', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · SNCZI · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Inundación fluvial · T=500 años': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:Zi_laminas_q500', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · SNCZI · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Espacios naturales protegidos · MITECO 2024': L.tileLayer.wms('https://iepnb.gob.es/geoserver/ENP/wms', { layers: 'ENP:enp_2024', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.7, attribution: '© MITECO · IEPNB · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Incendios forestales · frecuencia 1996–2005': L.tileLayer.wms('https://iepnb.gob.es/geoserver/incendios_forestales/wms', { layers: 'frec_incend_1996_2005', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.7, attribution: '© MITECO · IEPNB · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Incendios forestales · frecuencia 2006–2015': L.tileLayer.wms('https://iepnb.gob.es/geoserver/incendios_forestales/wms', { layers: 'frec_incend_2006_2015', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.7, attribution: '© MITECO · IEPNB · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Erosión laminar': L.tileLayer.wms('https://iepnb.gob.es/geoserver/INES/wms', { layers: 'ErosionLaminarNiveles', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · INES · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Erosión eólica': L.tileLayer.wms('https://iepnb.gob.es/geoserver/INES/wms', { layers: 'ErosionEolica', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · INES · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Erosión potencial': L.tileLayer.wms('https://iepnb.gob.es/geoserver/INES/wms', { layers: 'ErosionPotencialNiveles', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · INES · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Movimientos en masa': L.tileLayer.wms('https://iepnb.gob.es/geoserver/INES/wms', { layers: 'MovimientosMasa', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · INES · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Cárcavas': L.tileLayer.wms('https://iepnb.gob.es/geoserver/INES/wms', { layers: 'carcavas', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · INES · <a href="https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html" target="_blank" rel="noopener">condiciones generales; licencia de capa no declarada</a>' }),
      'Recintos SIGPAC · FEGA': L.tileLayer.wms('https://sigpac-hubcloud.es/wms', { layers: 'AU.Sigpac:recinto', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.8, attribution: '© FEGA · SIGPAC · <a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noopener">CC BY 4.0</a>' }),
      'Cultivo declarado SIGPAC · FEGA': L.tileLayer.wms('https://sigpac-hubcloud.es/wms', { layers: 'AU.Sigpac:cultivo_declarado', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.8, attribution: '© FEGA · SIGPAC · <a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noopener">CC BY 4.0</a>' }),
      'Cartografía catastral': L.tileLayer.wms('https://ovc.catastro.meh.es/Cartografia/WMS/ServidorWMS.aspx', { layers: 'Catastro', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.9, attribution: '© Dirección General del Catastro · <a href="https://www.sedecatastro.gob.es/Accesos/SECAccDescargaDatos.aspx" target="_blank" rel="noopener">condiciones de uso</a>' }),
    };
    const parcelCollection = { type: 'FeatureCollection', features: parcelFeatures };
    if (isLotView) {
      // La unión puede disolver lindes internas y, en lotes SIGPAC antiguos,
      // incluir corredores de recintos residuales. Queda como capa opcional
      // apagada; la vista principal son las parcelas cerradas individuales.
      overlays['Perímetro unión del lote (opcional)'] = L.geoJSON(geometry, {
        style: { color: '#991b1b', weight: 5, opacity: 0.9, dashArray: '7 5', fill: false, lineJoin: 'round', lineCap: 'round' },
        interactive: false,
      });
    }
    pnoa.addTo(mapInstance);
    const plots=L.featureGroup().addTo(mapInstance), originals=L.featureGroup();
    const clippedSeen=new Set(), originalSeen=new Set();
    overlays['Recintos SIGPAC dentro de la finca']=plots;
    overlays['Recintos SIGPAC originales (sin recortar)']=originals;
    fincaTasks.addPlots = sigpac => {
      for (const item of sigpac?.recintos || []) {
        const draw=(geometry,seen,layer,color)=>{
          for(const polygon of parcelPlots(geometry,seen))
            L.geoJSON(polygon,{style:{color,weight:2,fillOpacity:.08,smoothFactor:0}})
              .bindTooltip(esc(item.sigpacReference||'Recinto SIGPAC')).addTo(layer);
        };
        if(item.clasificacion==='interseccion' && item.solape_m2>0) draw(item.interseccion_geometria,clippedSeen,plots,'#005ea6');
        draw(item.geometry,originalSeen,originals,'#785200');
      }
    };
    L.control.layers(baseLayers, overlays, { collapsed: true, position: 'topright' }).addTo(mapInstance);
    L.control.scale({ metric: true, imperial: false, position: 'bottomleft' }).addTo(mapInstance);
    const legend = L.control({ position: 'topleft' });
    legend.onAdd = () => {
      const div = L.DomUtil.create('div', 'parcel-map-legend');
      div.innerHTML = isLotView
        ? `<strong><span class="parcel-map-legend-swatch"></span>Lote: ${memberGeometries.length} parcelas catastrales cerradas</strong><small>Rojo: cada parcela y sus lindes. La unión del lote está en Capas, oculta por defecto.</small>`
        : `<strong><span class="parcel-map-legend-swatch"></span>Parcela catastral (GML/KML cerrado)</strong><small>${esc(reference || '')} · contorno oficial INSPIRE</small>`;
      L.DomEvent.disableClickPropagation(div);
      L.DomEvent.disableScrollPropagation(div);
      return div;
    };
    legend.addTo(mapInstance);

    // Halo claro + contorno rojo fuerte: el polígono cerrado se lee sobre
    // ortofoto clara, cultivos e invernaderos sin tapar las lindes visibles.
    L.geoJSON(parcelCollection, {
      style: { color: '#ffffff', weight: 8, opacity: 0.9, fill: false, lineJoin: 'round', lineCap: 'round' },
      interactive: false,
    }).addTo(mapInstance);
    parcelLayer = L.geoJSON(parcelCollection, {
      style: { color: '#dc2626', weight: 4, opacity: 1, fillColor: '#dc2626', fillOpacity: 0.08, lineJoin: 'round', lineCap: 'round' },
      onEachFeature: (feature, layer) => {
        const props = feature.properties || {};
        const featureArea = props.areaM2 ?? area;
        layer.bindPopup(`<strong>${esc(props.reference || reference)}</strong><br>${esc(place || 'Localización catastral')}<br>${featureArea == null ? 'Superficie no disponible' : `${number(featureArea)} m²`}<br><small>Contorno oficial INSPIRE</small>`);
        if (isLotView && props.label) {
          layer.bindTooltip(esc(props.label), {
            permanent: true,
            direction: 'center',
            className: 'parcel-map-label',
            opacity: 0.95,
          });
        }
      },
    }).addTo(mapInstance);
    fincaTasks.bindMap(mapInstance);
    if (parcelLayer.getBounds().isValid()) mapInstance.fitBounds(parcelLayer.getBounds(), { padding: [45, 45], maxZoom: 19 });
    const coordinateLabel = document.querySelector('#map-coordinates');
    mapInstance.on('mousemove', (event) => { coordinateLabel.textContent = `Lat ${event.latlng.lat.toFixed(6)} · Lon ${event.latlng.lng.toFixed(6)} · Capas de Catastro, IGN/CNIG, SIGPAC y medio rural`; });
    mapInstance.on('mouseout', () => { coordinateLabel.textContent = 'Capas cartográficas de Catastro, IGN/CNIG, SIGPAC y medio rural. La disponibilidad varía según cobertura.'; });
    window.setTimeout(() => mapInstance?.invalidateSize(), 120);
  }

  function isLotExport() {
    return currentGeometryKind === 'lote_catastral' || currentGeometryKind === 'lote_sigpac';
  }

  function exportGeoJSON() {
    if (isLotExport()) {
      if (!currentMemberGeometries.length) {
        window.alert('No están disponibles las geometrías individuales de las parcelas del lote. Vuelve a abrir el lote y reintenta la descarga; no se exporta la unión del lote como si fueran las parcelas.');
        return;
      }
      const collection = {
        type: 'FeatureCollection',
        name: currentReference,
        source: 'Catastro INSPIRE WFS GetParcel · parcelas individuales del lote',
        generatedAt: new Date().toISOString(),
        features: currentMemberGeometries.map(member => ({
          type: 'Feature',
          geometry: member.geometry,
          properties: {
            referenceCatastral: member.referenceCatastral || null,
            parcelReference: member.parcelReference || null,
            areaM2: member.areaM2 ?? null,
            source: 'Catastro INSPIRE WFS GetParcel',
          },
        })),
      };
      downloadFile(`lote-parcelas-${String(currentReference).replace(/[^a-zA-Z0-9_-]/g, '-')}.geojson`, JSON.stringify(collection, null, 2), 'application/geo+json;charset=utf-8');
      return;
    }
    if (!currentGeometry) return;
    const feature = { type: 'Feature', geometry: currentGeometry, properties: { referenceCatastral: currentReference, municipality: currentPlace, areaM2: currentArea, generatedAt: new Date().toISOString(), source: currentGeometrySource } };
    downloadFile(`parcela-${String(currentReference).replace(/[^a-zA-Z0-9_-]/g, '-')}.geojson`, JSON.stringify(feature, null, 2), 'application/geo+json;charset=utf-8');
  }

  function exportKML() {
    const builder = window.TasacionesKml;
    if (!builder) {
      window.alert('El exportador KML no se ha cargado. Recarga la página con Ctrl+F5 y reintenta.');
      return;
    }
    let kml = '';
    let filename = '';
    if (isLotExport()) {
      if (!currentMemberGeometries.length) {
        window.alert('No están disponibles las geometrías individuales de las parcelas del lote. Vuelve a abrir el lote y reintenta la descarga; no se exporta la unión del lote ni la unión SIGPAC como KML de parcelas.');
        return;
      }
      kml = builder.buildLotKml({ lotName: currentReference, members: currentMemberGeometries, lotType: currentGeometryKind });
      filename = `lote-parcelas-${String(currentReference).replace(/[^a-zA-Z0-9_-]/g, '-')}.kml`;
    } else {
      if (!currentGeometry) return;
      kml = builder.buildParcelKml({
        reference: currentReference,
        parcelReference: String(currentReference || '').slice(0, 14),
        areaM2: currentArea,
        geometry: currentGeometry,
        place: currentPlace,
      });
      filename = `parcela-${String(currentReference).replace(/[^a-zA-Z0-9_-]/g, '-')}.kml`;
    }
    if (!kml) {
      window.alert('La geometría disponible no forma un polígono cerrado exportable a KML.');
      return;
    }
    downloadFile(filename, kml, 'application/vnd.google-earth.kml+xml;charset=utf-8');
  }

  document.querySelector('#export-geojson')?.addEventListener('click', exportGeoJSON);
  document.querySelector('#export-kml')?.addEventListener('click', exportKML);
  historySelect?.addEventListener('change', () => {
    if (!mapInstance) return;
    if (historicalLayer) { mapInstance.removeLayer(historicalLayer); historicalLayer = null; }
    if (historySelect.value) {
      historicalLayer = window.L.tileLayer.wms('https://www.ign.es/wms/pnoa-historico', {
        layers: historySelect.value, format: 'image/jpeg', transparent: false, version: '1.1.1', maxZoom: 23, attribution: '© IGN/CNIG · PNOA histórico · <a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noopener">CC BY 4.0</a>',
      }).addTo(mapInstance);
    }
  });

  const affectionPalette = ['#d94841','#2878b5','#8b5fbf','#d18b24','#21876a','#b54f87','#657b35','#6b7280'];
  function geometryCoordinates(geometry) {
    if (!geometry) return [];
    if (geometry.type === 'GeometryCollection') return (geometry.geometries || []).flatMap(geometryCoordinates);
    const points = [];
    const walk = value => {
      if (!Array.isArray(value)) return;
      if (value.length >= 2 && Number.isFinite(Number(value[0])) && Number.isFinite(Number(value[1]))) points.push([Number(value[0]), Number(value[1])]);
      else value.forEach(walk);
    };
    walk(geometry.coordinates);
    return points;
  }
  function svgGeometryPath(geometry, project) {
    if (!geometry) return '';
    const pathFor = (coordinates, close) => coordinates?.length ? `${coordinates.map((point, index) => `${index ? 'L' : 'M'}${project(point).join(',')}`).join(' ')}${close ? ' Z' : ''}` : '';
    if (geometry.type === 'Polygon') return geometry.coordinates.map(ring => pathFor(ring, true)).join(' ');
    if (geometry.type === 'MultiPolygon') return geometry.coordinates.flatMap(poly => poly.map(ring => pathFor(ring, true))).join(' ');
    if (geometry.type === 'LineString') return pathFor(geometry.coordinates, false);
    if (geometry.type === 'MultiLineString') return geometry.coordinates.map(line => pathFor(line, false)).join(' ');
    if (geometry.type === 'GeometryCollection') return geometry.geometries.map(item => svgGeometryPath(item, project)).join(' ');
    return '';
  }
  function renderAffectionMap(parcelGeometry, features, title, idSuffix) {
    const parcelPoints = geometryCoordinates(parcelGeometry);
    if (!parcelPoints.length || !features.length) return '';
    const xs = parcelPoints.map(point => point[0]), ys = parcelPoints.map(point => point[1]);
    let minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const padX = Math.max((maxX - minX) * 0.06, 0.00001), padY = Math.max((maxY - minY) * 0.06, 0.00001);
    minX -= padX; maxX += padX; minY -= padY; maxY += padY;
    const project = point => [Number((34 + (point[0] - minX) / (maxX - minX) * 932).toFixed(2)), Number((666 - (point[1] - minY) / (maxY - minY) * 632).toFixed(2))];
    const parcelPath = svgGeometryPath(parcelGeometry, project);
    const aerialUrl = new URL('https://www.ign.es/wms-inspire/pnoa-ma');
    Object.entries({SERVICE:'WMS',VERSION:'1.1.1',REQUEST:'GetMap',LAYERS:'OI.OrthoimageCoverage',STYLES:'',SRS:'EPSG:4326',BBOX:`${minX},${minY},${maxX},${maxY}`,WIDTH:'1000',HEIGHT:'700',FORMAT:'image/jpeg'}).forEach(([key,value]) => aerialUrl.searchParams.set(key,value));
    const clipId = `parcel-clip-${String(idSuffix).replace(/[^a-zA-Z0-9_-]/g, '-')}`;
    const overlays = features.map((item, index) => {
      const geometry = item.intersectionGeometry || item.geometry;
      const path = svgGeometryPath(geometry, project);
      if (!path) return '';
      const color = affectionPalette[index % affectionPalette.length];
      const linear = item.intersectionMeasure === 'linear' || ['LineString','MultiLineString'].includes(item.geometryType);
      return `<path d="${path}" fill="${linear ? 'none' : color}" fill-opacity="${linear ? 0 : 0.48}" fill-rule="evenodd" stroke="${color}" stroke-width="${linear ? 7 : 3}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"><title>${esc(item.category)} · ${esc(item.name || item.reference || 'Elemento afectado')}</title></path>`;
    }).join('');
    const legend = features.map((item, index) => `<span><i style="background:${affectionPalette[index % affectionPalette.length]}"></i>${esc(item.category)}${item.name ? ` · ${esc(item.name)}` : ''}</span>`).join('');
    return `<figure class="affection-map"><figcaption>${esc(title)}</figcaption><svg viewBox="0 0 1000 700" role="img" aria-label="${esc(title)}: afecciones superpuestas sobre el recinto" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="${clipId}"><path d="${parcelPath}" fill-rule="evenodd" clip-rule="evenodd"/></clipPath><pattern id="grid-${clipId}" width="50" height="50" patternUnits="userSpaceOnUse"><path d="M 50 0 L 0 0 0 50" fill="none" stroke="#dce4df" stroke-width="1"/></pattern></defs><rect width="1000" height="700" fill="#f2f5f1"/><image href="${esc(aerialUrl.toString())}" x="0" y="0" width="1000" height="700" preserveAspectRatio="none"/><rect width="1000" height="700" fill="url(#grid-${clipId})" opacity="0.16"/><g clip-path="url(#${clipId})">${overlays}</g><path d="${parcelPath}" fill="#e4eadf" fill-opacity="0.12" stroke="#183f32" stroke-width="5" fill-rule="evenodd" stroke-linejoin="round" vector-effect="non-scaling-stroke"/><text x="38" y="42" font-size="20" fill="#30483d">LÍMITE DEL RECINTO</text><path d="M940 92 L940 42 M928 58 L940 42 L952 58" fill="none" stroke="#30483d" stroke-width="3"/><text x="940" y="116" text-anchor="middle" font-size="18" fill="#30483d">N</text></svg><div class="affection-legend">${legend}</div><p class="map-attribution">Ortofoto PNOA del IGN con superposición vectorial de las geometrías intersectadas. Las líneas se recortan visualmente al perímetro; no representan superficie.</p></figure>`;
  }
  function renderAffectionMaps(parcelGeometry, features) {
    if (!features.length) return '';
    if (!features.some(item => item.intersectionGeometry || item.geometry)) return '<p class="notice">Este análisis territorial procede de una ejecución anterior que no guardaba las geometrías de solape. Vuelve a pulsar «Analizar relieve y afecciones» para generar los mapas y las superficies de intersección.</p>';
    const grouped = new Map();
    features.forEach(item => grouped.set(item.category, [...(grouped.get(item.category) || []), item]));
    const aggregate = renderAffectionMap(parcelGeometry, features, 'Mapa conjunto de afecciones', 'all-affects');
    const byCategory = [...grouped.entries()].map(([category, items], index) => renderAffectionMap(parcelGeometry, items, `Detalle · ${category}`, `affect-${index}`)).join('');
    return `<section class="affection-maps"><h3>Cartografía de afecciones detectadas</h3><p class="muted">Las zonas coloreadas representan la intersección con el recinto analizado. Cada figura conserva la categoría y el elemento de origen.</p>${aggregate}<div class="affection-map-grid">${byCategory}</div></section>`;
  }

  function coverageHtml(reference) { try { const cov = window.TasacionesCoverage; if (!cov || !reference) return ''; const report = cov.buildCoverageReport(reference, {}); return report && report.ok ? cov.renderCoverageHtml(report) : ''; } catch (error) { return ''; } } function renderTerritorial(territorial, reference = currentReference) {
    const host=document.querySelector('#territorial-summary');
    const status=document.querySelector('#territorial-status');
    const button=document.querySelector('#analyse-territory');
    if(!territorial){host.hidden=true;status.textContent='Todavía no se ha calculado el contexto territorial.'; host.innerHTML = coverageHtml(reference); host.hidden = !host.innerHTML;button.disabled=!currentGeometry;return;}
    const terrain=territorial.terrain||{};
    const protectedAreas=territorial.protectedAreas||{};
    const elevations=terrain.elevationM||{};
    const slope=terrain.slopeDegrees||{};
    const protectedRows=protectedAreas.intersections||[];
    const terrainCards=terrain.status==='ok' && terrain.cobertura && !terrain.unidad_verificada ? [['Relieve','Revisar unidad MDT'],['Detalle',terrain.limitacion_altitud]] : terrain.status==='ok'?[
      ['Altitud media',`${number(elevations.mean)} m`],['Altitud mín. / máx.',`${number(elevations.min)} / ${number(elevations.max)} m`],['Pendiente media / máx.',slope?`${number(slope.mean)}° / ${number(slope.max)}°`:'No calculada'],['Orientación media',terrain.aspectDirection?`${terrain.aspectDirection} · ${number(terrain.aspectDegrees)}°`:'No definida'],['Resolución MDT',`${terrain.resolutionM} m · ${number(terrain.sampledCells)} celdas`],
    ]:[['Relieve','No disponible'],['Detalle',terrain.warning||'El servicio no ha devuelto datos suficientes.']];
    const protectionMessage=protectedAreas.status==='ok'&&!protectedAreas.layers?.some(x=>x.truncated)
      ?(protectedRows.length?`Se han detectado ${protectedRows.length} intersecciones espaciales.`:'No se han detectado intersecciones en las capas consultadas. Esto no sustituye certificados ni comprobaciones administrativas.')
      :'Consulta parcial: alguna capa no respondió o devolvió resultados limitados. No puede concluirse ausencia de afecciones.';
    const affectionMaps = renderAffectionMaps(currentGeometry, protectedRows);
    host.innerHTML=`<div class="territorial-stats">${terrainCards.map(([label,value])=>`<article><span>${esc(label)}</span><strong>${esc(value)}</strong></article>`).join('')}</div><div class="territorial-protection"><h3>Afecciones ambientales, hidráulicas y pecuarias</h3><p class="muted">${esc(protectionMessage)}</p>${affectionMaps}${protectedRows.length?`<div class="table-scroll"><table class="data-table"><thead><tr><th>Tipo de afección</th><th>Elemento / espacio</th><th>Solape</th><th>% del área o del trazado completo</th><th>Ámbito / año</th></tr></thead><tbody>${protectedRows.map(x=>`<tr><td>${esc(x.category)}</td><td><strong>${esc(x.name||'—')}</strong><br><small>${esc(x.reference||'')}</small></td><td>${x.intersectionMeasure==='linear'?(x.longitud_m==null?'Cruce lineal':number(x.longitud_m)+' m lineales'):x.intersectionAreaM2==null?'No calculable · repetir análisis':`${number(x.intersectionAreaM2)} m² (${number(x.intersectionAreaM2/10000)} ha)`}</td><td>${x.intersectionMeasure==='linear'?(x.longitud_fuente_m>0 && x.longitud_m!=null?number(100*x.longitud_m/x.longitud_fuente_m)+' %':'N/D'):(x.solape_pct ?? x.intersectionPercent)==null?'—':number(x.solape_pct ?? x.intersectionPercent)+' %'}</td><td>${esc([x.scope,x.designationYear].filter(Boolean).join(' · ')||'—')}</td></tr>`).join('')}</tbody></table></div><p class="muted">Las superficies se calculan sobre la geometría vectorial de intersección. Los porcentajes por elemento pueden solaparse entre sí y no deben sumarse como superficie única.</p>`:''}<div class="territorial-sources">${(protectedAreas.layers||[]).map(x=>renderSourceLine({...x.source,status:x.status,warning:x.warning||`${x.candidateCount} entidades candidatas`},true)).join('')}${renderSourceLine({...terrain.source,status:terrain.status,warning:[terrain.warning,terrain.source?.metadataWarning].filter(Boolean).join(' · ')},true)}</div></div>`;
    host.hidden=false;
    host.innerHTML += '<p>Catálogo territorial general. Las comprobaciones específicas y sus resultados figuran arriba.</p>'+coverageHtml(reference); status.textContent=territorial.queriedAt?`Consulta realizada: ${new Date(territorial.queriedAt).toLocaleString('es-ES')}`:'Contexto territorial guardado.';
    button.disabled=!currentGeometry;
  }

  const sigpacEstado = estado => ({ok:'Correcto',correcto:'Correcto',partial:'Parcial',parcial:'Parcial',unavailable:'No disponible',no_disponible:'No disponible',not_consulted:'No comprobado',no_comprobado:'No comprobado'})[estado] || 'No comprobado';
  const sigpacSuperficie = item => {
    const m2 = item.superficie_recinto_m2 ?? item.areaM2;
    return m2 == null ? 'No disponible' : `${number(m2)} m² · ${item.superficie_recinto_fuente || 'origen no registrado'}`;
  };
  const sigpacMedida = (valor, unidad) => valor == null ? 'No disponible' : unidad ? `${number(valor)} ${unidad}` : `${number(valor)} (unidad no confirmada)`;

  function renderSigpac(sigpac) {
    const host = document.querySelector('#sigpac-summary');
    const status = document.querySelector('#sigpac-status');
    const button = document.querySelector('#analyse-sigpac');
    if (!sigpac) {
      host.hidden = true;
      status.textContent = 'Todavía no se ha consultado SIGPAC.';
      button.disabled = !currentGeometry;
      return;
    }
    const guardados = Array.isArray(sigpac.recintos) ? sigpac.recintos : [];
    // Los datos históricos sin clasificación/solape no se anuncian como
    // intersección confirmada. Hay que volver a consultar para comprobarlos.
    const recintos = guardados.filter(item => item.clasificacion === 'interseccion' && Number(item.solape_m2) > 0);
    const rows = recintos.map(item => {
      const cropText = (item.cropDeclarations || []).map(crop => [
        crop.productCode ? [crop.cropDescription, `Producto ${crop.productCode}`].filter(Boolean).join(' · ') : null,
        crop.secondaryProductCode ? `Secundario ${crop.secondaryProductCode}` : null,
        crop.exploitationSystem === 'R' ? 'Regadío' : crop.exploitationSystem === 'S' ? 'Secano' : null,

        crop.campaignYear || crop.campana ? `Campaña de declaración ${crop.campaignYear || crop.campana}` : null,
      ].filter(Boolean).join(' · ')).map(esc).join('<br>');
      const ref = item.sigpacReference || item.id || 'No disponible';
      return `<tr><td><strong>${esc(ref)}</strong>${item.es_principal ? '<br><small>Recinto principal</small>' : ''}</td><td>${esc(item.useDescription || item.uso_sigpac || item.useCode || 'No disponible')}</td><td>${esc(sigpacSuperficie(item))}</td><td>${esc(`${number(item.solape_m2)} m² (${number(item.solape_pct)} %)`)}</td><td>${esc(sigpacMedida(item.pendiente_valor ?? item.slopePermille,item.pendiente_unidad))}</td><td>${esc(sigpacMedida(item.altitud_valor ?? item.altitudeM,item.altitud_unidad))}</td><td>${cropText || 'No disponible (sin declaración recuperada)'}</td></tr>`;
    }).join('');
    const estado = guardados.some(item => !item.clasificacion || item.solape_m2 == null) ? 'Parcial · resultados históricos sin solape verificado' : sigpacEstado(sigpac.estado || sigpac.status);
    const datasets = sigpac.campaignMetadata?.datasets;
    const campanasCatalogo = [
      datasets?.recintos?.campaignYear && `Recintos ${datasets.recintos.campaignYear}`,
      datasets?.cultivoDeclarado?.campaignYear && `Cultivos declarados ${datasets.cultivoDeclarado.campaignYear}`,
    ].filter(Boolean);
    host.innerHTML = `<div class="territorial-stats"><article><span>Recintos intersectados (área positiva)</span><strong>${number(recintos.length)}</strong></article><article><span>Declaraciones de cultivo</span><strong>${number(sigpac.cropDeclarationsCount ?? recintos.reduce((total,item) => total + (item.cropDeclarations || []).length, 0))}</strong></article><article><span>Estado de consulta</span><strong>${esc(estado)}</strong></article></div>
      <p class="muted">Campaña del recinto principal: ${esc(sigpac.campana_etiqueta || 'No identificada por el servicio')} · Candidatos evaluados: ${esc(sigpac.candidatos_count ?? 'No consta')}</p>
      ${campanasCatalogo.length ? `<p class="muted">Campañas de referencia del catálogo FEGA · ${esc(campanasCatalogo.join(' · '))}</p>` : ''}
      ${datasets?.recintos?.campaignYear && sigpac.campaignNotice ? `<p class="muted">${esc(sigpac.campaignNotice)}</p>` : ''}
      ${rows ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>Referencia SIGPAC</th><th>Uso SIGPAC</th><th>Superficie del recinto y fuente</th><th>Solape con la parcela</th><th>Pendiente media</th><th>Altitud media</th><th>Cultivo declarado</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">No constan intersecciones verificadas en los datos guardados. Si la fuente no respondió o el análisis es histórico, vuelva a consultar: no equivale a ausencia de recintos.</p>'}
      <p class="muted">Se distingue la superficie oficial o calculada del recinto completo y su superficie de solape geométrico con la parcela. No se asigna a un vecino el uso de esta parcela. El cultivo declarado y el uso son datos distintos.</p>
      ${(sigpac.warnings || []).map(warning => `<p class="notice">${esc(warning)}</p>`).join('')}
      <div class="territorial-sources">${(sigpac.sources || []).map(source => renderSourceLine(source, true)).join('')}</div>`;
    host.hidden = false;
    status.textContent = sigpac.queriedAt ? `Consulta SIGPAC: ${new Date(sigpac.queriedAt).toLocaleString('es-ES')} · ${estado}` : 'Resultado SIGPAC guardado.';
    button.disabled = !currentGeometry;
  }

  async function loadPreTasacion(analysisId, baseWarnings = []) {
    const request = ++preTasacionRequest;
    const notice = document.querySelector('#pre-tasar-blocked-notice');
    const statusNode = document.querySelector('#pre-tasar-status');
    const warningsNode = document.querySelector('#analysis-warnings');
    notice.hidden = true;
    notice.textContent = '';
    statusNode.textContent = 'Comprobando el dossier territorial…';
    try {
      const response = await fetch(`/api/validations/pre-tasar?analysisId=${encodeURIComponent(analysisId)}`, { credentials: 'same-origin' });
      const validation = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(validation.detail || 'No se pudo completar la validación previa.');
      if (request !== preTasacionRequest) return;
      const warnings = [...new Set([...(baseWarnings || []), ...(validation.warnings || [])])];
      warningsNode.hidden = warnings.length === 0;
      warningsNode.textContent = warnings.join(' ');
      if (validation.blocked?.length) {
        notice.hidden = false;
        notice.innerHTML = `<strong>${esc(validation.message || 'No se puede continuar con la valoración.')}</strong><ul>${validation.blocked.map(item => `<li>${esc(item)}</li>`).join('')}</ul>`;
      }
      statusNode.textContent = [validation.salida?.cee?.conclusion, validation.cee?.verification, validation.cee?.validUntil ? `Vigencia máxima calculada hasta ${validation.cee.validUntil}.` : null, validation.message].filter(Boolean).join(' ');
      statusNode.className = validation.ok ? 'analysis-status success' : 'analysis-status error';
    } catch (error) {
      if (request !== preTasacionRequest) return;
      statusNode.textContent = error.message;
      statusNode.className = 'analysis-status error';
    }
  }

  // T10: tipo de salida (dossier sin valor vs informe por finalidad) y
  // decisión CEE condicional. La lógica pura vive en finalidad-sesion.js.
  function salidaFormValues() {
    // Despliegue solo dossier: salida forzada, sin finalidad ni CEE.
    return {
      tipoSalida: 'dossier_sin_valor',
      finalidad: null,
      estadoConstruccion: document.querySelector('#tasacion-estado-construccion')?.value || 'desconocido',
      estadoCee: 'no_aplica',
      edificacionObservadaNoCatastrada: false,
      notaEdificacionManual: '',
      fechaCorreccionManual: '',
    };
  }

  function decisionCeeActual() {
    if (!window.TasacionesT10) return null;
    return window.TasacionesT10.decidirCee({
      ...salidaFormValues(),
      unidadesConstructivas: currentConstructionsCount,
      superficieConstruidaM2: currentBuiltSurfaceM2,
    });
  }

  function applySalidaVisibility() {
    const values = salidaFormValues();
    const informe = values.tipoSalida === 'informe_valoracion';
    const decision = decisionCeeActual();
    const mostrarCee = informe && Boolean(decision?.pedirCee);
    const mostrarManual = informe && currentConstructionsCount === 0;
    const toggle = (selector, show) => { const node = document.querySelector(selector); if (node) node.hidden = !show; };
    // Dossier sin valor: no se pide finalidad financiera ni CEE.
    toggle('#tasacion-finalidad-wrap', informe);
    toggle('#tasacion-estado-construccion-wrap', informe);
    toggle('#tasacion-cee-wrap', mostrarCee);
    toggle('#tasacion-cee-fecha-wrap', mostrarCee);
    toggle('#tasacion-cee-energia-wrap', mostrarCee);
    toggle('#tasacion-cee-emisiones-wrap', mostrarCee);
    toggle('#tasacion-edificacion-manual-wrap', mostrarManual);
    toggle('#tasacion-edificacion-manual-nota-wrap', mostrarManual && values.edificacionObservadaNoCatastrada);
    toggle('#tasacion-edificacion-manual-fecha-wrap', mostrarManual && values.edificacionObservadaNoCatastrada);
    toggle('#cee-regla', informe);
    if (informe && decision?.estado === 'no_aplica') {
      const ceeSelect = document.querySelector('#tasacion-cee');
      if (ceeSelect) ceeSelect.value = 'no_aplica';
    }
    const alcanceNode = document.querySelector('#salida-alcance');
    if (alcanceNode) alcanceNode.textContent = decision?.alcance || '';
    const conclusionNode = document.querySelector('#cee-conclusion');
    if (conclusionNode) conclusionNode.textContent = informe ? (decision?.conclusion || '') : '';
    return decision;
  }

  function renderTasacionAssumptionsSummary() {
    const decision = applySalidaVisibility();
    const summaryNode = document.querySelector('#tasacion-assumptions-summary');
    if (!summaryNode) return;
    if (!decision || decision.tipoSalida === 'dossier_sin_valor') {
      summaryNode.textContent = 'Tipo: Agrario · Salida: Dossier territorial sin valor · Sin finalidad financiera · CEE no aplicable a esta salida';
      return;
    }
    const estado = document.querySelector('#tasacion-estado-construccion').selectedOptions[0]?.textContent || 'No indicado';
    const fecha = document.querySelector('#tasacion-cee-fecha').value;
    const calificacionEnergia = document.querySelector('#tasacion-cee-calificacion-energia').value;
    const calificacionEmisiones = document.querySelector('#tasacion-cee-calificacion-emisiones').value;
    const ceeDetails = [decision.estado, fecha ? `registro ${fecha}` : null, calificacionEnergia ? `consumo ${calificacionEnergia}` : null, calificacionEmisiones ? `emisiones ${calificacionEmisiones}` : null].filter(Boolean).join(' · ');
    summaryNode.textContent = [
      'Tipo: Agrario',
      `Salida: ${decision.tipoSalidaEtiqueta}`,
      `Finalidad: ${decision.finalidadEtiqueta || 'No indicada'}`,
      `Edificación: ${estado}`,
      `CEE: ${ceeDetails}`,
      decision.conclusion,
    ].join(' · ');
  }

  function renderAnalysis(payload) {
    currentLotId = null;
    document.querySelector('#analysis-result').classList.remove('lot-map-only');
    document.querySelector('#generate-analysis-report').hidden = false;
    document.querySelector('#lot-result').hidden = true;
    const data = payload.data || payload;
    const outOfScope = Boolean(data.tipo_tasacion && String(data.tipo_tasacion).toLowerCase() !== 'rural');
    currentAnalysisId = payload.id || null;
    const units = Array.isArray(data.cadastralUnits) ? data.cadastralUnits : [];
    const hasBuildings = (data.constructions || []).length > 0 || units.some(unit => Number(unit.yearBuilt) > 0);
    const initialAssumptions = data.initialAssumptions || {};
    const cadastralConstructions = Array.isArray(data.constructions) ? data.constructions : [];
    currentConstructionsCount = cadastralConstructions.length;
    const knownBuiltSurfaces = cadastralConstructions.map((item) => Number(item.surfaceM2)).filter((value) => Number.isFinite(value));
    currentBuiltSurfaceM2 = cadastralConstructions.length === 0 ? 0
      : (knownBuiltSurfaces.length ? knownBuiltSurfaces.reduce((sum, value) => sum + value, 0) : null);
    // Compatibilidad: análisis existentes sin tipoSalida pero con finalidad
    // se abren como informe; sin finalidad, como dossier sin valor.
    document.querySelector('#tasacion-tipo-salida').value = 'dossier_sin_valor';
    document.querySelector('#tasacion-finalidad').value = '';
    document.querySelector('#tasacion-estado-construccion').value = initialAssumptions.estadoConstruccion || (hasBuildings ? 'desconocido' : 'sin_edificacion');
    document.querySelector('#tasacion-cee').value = 'no_aplica';
    document.querySelector('#tasacion-cee-fecha').value = initialAssumptions.ceeFechaRegistro || '';
    document.querySelector('#tasacion-cee-calificacion-energia').value = initialAssumptions.ceeCalificacionEnergia || initialAssumptions.ceeCalificacion || '';
    document.querySelector('#tasacion-cee-calificacion-emisiones').value = initialAssumptions.ceeCalificacionEmisiones || initialAssumptions.ceeCalificacion || '';
    document.querySelector('#tasacion-edificacion-manual').checked = initialAssumptions.edificacionObservadaNoCatastrada === true;
    document.querySelector('#tasacion-edificacion-manual-nota').value = initialAssumptions.notaEdificacionManual || '';
    document.querySelector('#tasacion-edificacion-manual-fecha').value = initialAssumptions.fechaCorreccionManual || '';
    renderTasacionAssumptionsSummary();
    if (outOfScope) document.querySelector('#tasacion-assumptions-summary').textContent = `Análisis histórico ${String(data.tipo_tasacion).toLowerCase()} · fuera del ámbito agrario · solo consulta`;
    for (const selector of ['#tasacion-tipo-salida','#tasacion-finalidad','#tasacion-estado-construccion','#tasacion-cee','#tasacion-cee-fecha','#tasacion-cee-calificacion-energia','#tasacion-cee-calificacion-emisiones','#tasacion-edificacion-manual','#tasacion-edificacion-manual-nota','#tasacion-edificacion-manual-fecha']) document.querySelector(selector).disabled = outOfScope;
    const outOfScopeNotice = document.querySelector('#pre-tasar-blocked-notice');
    outOfScopeNotice.hidden = !outOfScope;
    if (outOfScope) outOfScopeNotice.textContent = `Análisis histórico ${String(data.tipo_tasacion).toLowerCase()}: queda fuera del ámbito de tasación agraria y se conserva solo para consulta. No se pueden actualizar sus hipótesis, ejecutar nuevos cruces agrarios ni generar un dossier agrario.`;
    document.querySelector('#save-tasacion-assumptions').hidden = outOfScope;
    document.querySelector('#generate-analysis-report').hidden = outOfScope;
    document.querySelector('#analyse-territory').disabled = outOfScope;
    document.querySelector('#analyse-sigpac').disabled = outOfScope;
    const constructions = Array.isArray(data.constructions) ? data.constructions : [];
    const subparcels = Array.isArray(data.subparcels) ? data.subparcels : [];
    const primary = units[0] || {};
    const property = data.property || {};
    const parcel = data.parcel || {};
    const reference = payload.referenceCatastral || data.referenceInput || '—';
    const place = [primary.address || property.address, primary.municipality, primary.province].filter(Boolean).join(' · ') || 'Localización no disponible';
    const area = parcel.areaM2 ?? property.landSurfaceM2 ?? null;
    document.querySelector('#result-reference').textContent = reference;
    document.querySelector('#result-location').textContent = place;
    document.querySelector('#result-area').textContent = number(area);
    const areaSource = parcel.areaSource || (parcel.areaM2 != null ? 'INSPIRE / Catastro' : 'No disponible');
    const areaSourceNode = document.querySelector('#result-area-source');
    if (areaSourceNode) areaSourceNode.textContent = `Fuente: ${areaSource}`;
    document.querySelector('#result-units').textContent = units.length;
    document.querySelector('#result-buildings').textContent = constructions.length;
    document.querySelector('#result-subparcels').textContent = subparcels.length;
    const details = [
      ['Naturaleza catastral', primary.propertyType === 'RU' ? 'Rústica' : primary.propertyType || 'No indicada'],
      ['Uso principal', primary.use], ['Superficie finca / solar', property.landSurfaceM2 ?? property.solarSurfaceM2 ? `${number(property.landSurfaceM2 ?? property.solarSurfaceM2)} m²` : null],
      ['Año de construcción', primary.yearBuilt], ['Código postal', primary.postalCode], ['Paraje', primary.paraje],
      ['Polígono / parcela', [primary.polygon, primary.parcel].filter(Boolean).join(' / ')],
    ];
    document.querySelector('#property-details').innerHTML = details.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value || 'No disponible')}</dd></div>`).join('');
    const sourceRecords = [
      ...(data.sources || []),
      ...(data.sigpac?.sources || []),
      ...(data.territorial?.terrain?.source ? [{ ...data.territorial.terrain.source, status: data.territorial.terrain.status || data.territorial.terrain.source.status, warning: [data.territorial.terrain.warning, data.territorial.terrain.source.metadataWarning, data.territorial.terrain.source.warning].filter(Boolean).join(' · ') || null }] : []),
      ...(data.territorial?.protectedAreas?.layers || []).map(layer => ({ ...layer.source, status: layer.status, warning: layer.warning || layer.source?.warning })),
    ].filter(Boolean);
    const uniqueSources = [...new Map(sourceRecords.map(source => [`${source.name || ''}|${source.service || ''}|${source.url || ''}`, source])).values()];
    document.querySelector('#source-list').innerHTML = uniqueSources.map(source => renderSourceLine(source)).join('') || '<p class="muted">No hay fuentes registradas.</p>';
    document.querySelector('#construction-rows').innerHTML = constructions.length ? constructions.map((item) => `<tr><td>${esc(item.use)}</td><td>${esc(item.typology)}</td><td>${item.surfaceM2 == null ? '—' : `${number(item.surfaceM2)} m²`}</td></tr>`).join('') : '<tr><td colspan="3">Sin unidades constructivas devueltas por Catastro.</td></tr>';
    document.querySelector('#subparcel-rows').innerHTML = subparcels.length ? subparcels.map((item) => `<tr><td>${esc(item.code)}</td><td>${esc([item.cadastralClassification, item.crop].filter(Boolean).join(' · '))}</td><td>${esc(item.productiveIntensity)}</td><td>${item.surfaceM2 == null ? '—' : `${number(item.surfaceM2)} m²`}</td></tr>`).join('') : '<tr><td colspan="4">Sin subparcelas devueltas por Catastro.</td></tr>';
    const warnings = document.querySelector('#analysis-warnings');
    if (data.warnings?.length) { warnings.hidden = false; warnings.textContent = data.warnings.join(' '); } else { warnings.hidden = true; }
    result.hidden = false;
    if (currentAnalysisId && !outOfScope) void loadPreTasacion(currentAnalysisId, data.warnings || []);
    currentGeometryKind = 'parcela_catastral';
    currentGeometrySource = 'Catastro INSPIRE WFS GetParcel; consulta descriptiva Catastro cuando corresponda';
    currentMemberAnalysisIds = payload.id ? [payload.id] : [];
    createMap(data.geometry, reference, area, place, primary.province);
    renderTerritorial(data.territorial || null);
    renderSigpac(data.sigpac || null);
    fincaTasks.addPlots?.(data.sigpac);
    document.querySelector("#generate-lot-report").hidden=true;
    document.querySelector('#map-panel').scrollIntoView({block:'start'});
  }

  function updateLotSelection() {
    const count = selectedAnalysisIds.size;
    const label = document.querySelector('#lot-selection-count');
    const button = document.querySelector('#create-lot-button');
    if (label) label.textContent = `${count} análisis seleccionados · selecciona al menos 2`;
    if (button) button.disabled = count < 2;
  }

  const archive=document.querySelector('#history-details');
  const archiveError=document.querySelector('#archive-error');
  document.querySelector('#open-history').addEventListener('click',()=>{
    archiveError.textContent='';
    archive.showModal();
    loadRecent();
    loadLots();
  });
  async function loadRecent() {
    const body = document.querySelector('#recent-analyses');
    try {
      const response = await fetch('/api/cadastre/analyses?mine=1', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('No se pudo cargar el historial.');
      const rows = await response.json();
      rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      const groups = new Map();
      for (const row of rows) {
        const key = row.parcelReference || row.referenceCatastral;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
      }
      const ordered = [...groups.values()].flat();
      body.innerHTML = ordered.length ? ordered.map((row) => {
        const group = groups.get(row.parcelReference || row.referenceCatastral);
        const position = group.findIndex(item => item.id === row.id);
        const isRepeat = position > 0;
        const outOfScope = Boolean(row.tipoTasacion && String(row.tipoTasacion).toLowerCase() !== 'rural');
        const stamp = new Date(row.createdAt).toLocaleString('es-ES');
        return `<tr class="${isRepeat ? 'analysis-repeat-row' : 'analysis-group-row'}"><td><input type="checkbox" aria-label="Seleccionar análisis ${esc(row.referenceCatastral)}" data-select-analysis="${esc(row.id)}" ${selectedAnalysisIds.has(row.id) ? 'checked' : ''} ${outOfScope ? 'disabled' : ''}></td><td><strong>${isRepeat ? '↳ ' : ''}${esc(row.referenceCatastral)}</strong><small class="muted">${outOfScope ? 'Histórico fuera del ámbito agrario · solo consulta' : row.tipoTasacion === 'rural' ? 'Tipo: Agrario · ' : ''}${isRepeat ? `Repetición ${position + 1} del mismo elemento` : group.length > 1 ? `${group.length} análisis de esta parcela` : 'Análisis'}</small></td><td>${esc([row.municipality, row.province].filter(Boolean).join(' · '))}</td><td>${row.areaM2 == null ? '—' : `${number(row.areaM2)} m²`}</td><td>${stamp}</td><td><button class="button small-button" type="button" data-open-analysis="${esc(row.id)}">Abrir</button></td></tr>`;
      }).join('') : '<tr><td colspan="6">Todavía no hay análisis guardados.</td></tr>';
      updateLotSelection();
    } catch (error) { body.innerHTML = `<tr><td colspan="6">${esc(error.message)}</td></tr>`; }
  }

  fincaTasks.terrain = async () => {
    if(!currentAnalysisId)return;
    const button=document.querySelector('#analyse-territory');
    const status=document.querySelector('#territorial-status');
    button.disabled=true;status.textContent='Consultando MDT IGN y capas oficiales de espacios protegidos…';
    try{
      const response=await fetch(`/api/cadastre/analyses/${encodeURIComponent(currentAnalysisId)}/territorial`,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});
      const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.detail||'No se pudo completar el análisis territorial.');
      renderTerritorial(data); return data;
    }catch(error){status.textContent=error.message;}finally{button.disabled=false;}
  };

  fincaTasks.sigpac = async () => {
    if (!currentAnalysisId) return;
    const button = document.querySelector('#analyse-sigpac');
    const status = document.querySelector('#sigpac-status');
    button.disabled = true;
    status.textContent = 'Consultando recintos y cultivos declarados del FEGA…';
    try {
      const response = await fetch(`/api/cadastre/analyses/${encodeURIComponent(currentAnalysisId)}/sigpac`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo completar la consulta SIGPAC.');
      renderSigpac(data); fincaTasks.addPlots?.(data);
      await loadPreTasacion(currentAnalysisId, data.warnings || []);
      status.textContent += ' · Validación actualizada.'; return data;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };

  for (const selector of ['#tasacion-tipo-salida', '#tasacion-finalidad', '#tasacion-estado-construccion', '#tasacion-cee', '#tasacion-edificacion-manual']) {
    document.querySelector(selector)?.addEventListener('change', () => { applySalidaVisibility(); renderTasacionAssumptionsSummary(); });
  }
  applySalidaVisibility();

  fincaTasks.single = async () => {

    button.disabled = true;
    result.hidden = true;
    status.textContent = 'Consultando Catastro y cartografía INSPIRE…';
    status.className = 'analysis-status';
    try {
      const response = await fetch('/api/cadastre/analyses', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceCatastral: form.elements.referenceCatastral.value,
          tipo_tasacion: 'rural',
          initialAssumptions: {
            tipoSalida: document.querySelector('#tasacion-tipo-salida').value,
            finalidad: document.querySelector('#tasacion-tipo-salida').value === 'dossier_sin_valor' ? null : document.querySelector('#tasacion-finalidad').value,
            estadoConstruccion: document.querySelector('#tasacion-estado-construccion').value,
            estadoCee: document.querySelector('#tasacion-cee').value,
            ceeFechaRegistro: document.querySelector('#tasacion-cee-fecha').value,
            ceeCalificacionEnergia: document.querySelector('#tasacion-cee-calificacion-energia').value,
            ceeCalificacionEmisiones: document.querySelector('#tasacion-cee-calificacion-emisiones').value,
            edificacionObservadaNoCatastrada: document.querySelector('#tasacion-edificacion-manual').checked,
            notaEdificacionManual: document.querySelector('#tasacion-edificacion-manual-nota').value,
            fechaCorreccionManual: document.querySelector('#tasacion-edificacion-manual-fecha').value,
          },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo completar el análisis.');
      status.textContent = 'Catastro consultado. Análisis guardado.';
      status.className = 'analysis-status success';
      renderAnalysis(data); return data;

    } catch (error) {
      status.textContent = error.message;
      status.className = 'analysis-status error';
    } finally { button.disabled = false; }
  };

  document.querySelector('#save-tasacion-assumptions')?.addEventListener('click', async () => {
    if (!currentAnalysisId) return;
    const saveButton = document.querySelector('#save-tasacion-assumptions');
    const statusNode = document.querySelector('#pre-tasar-status');
    saveButton.disabled = true;
    statusNode.textContent = 'Guardando las hipótesis en el expediente y revalidando…';
    try {
      const response = await fetch(`/api/cadastre/analyses/${encodeURIComponent(currentAnalysisId)}/assumptions`, {
        method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipo_tasacion: 'rural',
          initialAssumptions: {
            tipoSalida: document.querySelector('#tasacion-tipo-salida').value,
            finalidad: document.querySelector('#tasacion-tipo-salida').value === 'dossier_sin_valor' ? null : document.querySelector('#tasacion-finalidad').value,
            estadoConstruccion: document.querySelector('#tasacion-estado-construccion').value,
            estadoCee: document.querySelector('#tasacion-cee').value,
            ceeFechaRegistro: document.querySelector('#tasacion-cee-fecha').value,
            ceeCalificacionEnergia: document.querySelector('#tasacion-cee-calificacion-energia').value,
            ceeCalificacionEmisiones: document.querySelector('#tasacion-cee-calificacion-emisiones').value,
            edificacionObservadaNoCatastrada: document.querySelector('#tasacion-edificacion-manual').checked,
            notaEdificacionManual: document.querySelector('#tasacion-edificacion-manual-nota').value,
            fechaCorreccionManual: document.querySelector('#tasacion-edificacion-manual-fecha').value,
          },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudieron guardar las hipótesis.');
      renderTasacionAssumptionsSummary();
      statusNode.textContent = 'Datos guardados. Actualizando la validación previa…';
      await loadPreTasacion(currentAnalysisId, data.data?.warnings || []);

    } catch (error) {
      statusNode.textContent = error.message;
      statusNode.className = 'analysis-status error';
    } finally { saveButton.disabled = false; }
  });

  document.querySelector('#batch-file')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) { document.querySelector('#batch-status').textContent = 'El archivo supera el límite de 1 MB.'; event.target.value = ''; return; }
    document.querySelector('#batch-references').value = await file.text();
    document.querySelector('#batch-status').textContent = `Archivo cargado: ${file.name}`;
  });

  const batchForm = document.querySelector('#batch-form');
  const batchMode = document.querySelector('#batch-mode');
  const batchLotNameWrap = document.querySelector('#batch-lot-name-wrap');
  batchMode?.addEventListener('change', () => {
    if (batchLotNameWrap) batchLotNameWrap.hidden = batchMode.value === 'individual';
  });
  fincaTasks.batch = async () => {

    const batchButton = document.querySelector('#batch-button');
    const batchStatus = document.querySelector('#batch-status');
    const batchResults = document.querySelector('#batch-results');
    const batchInput = document.querySelector('#batch-references');
    const references = batchInput.value.split(/[\s,;]+/).map(value => value.trim().toUpperCase()).filter(Boolean);
    batchResults.hidden = true;
    if (!references.length) {
      batchStatus.textContent = 'Escribe o carga al menos una referencia catastral antes de procesar el lote.';
      batchStatus.className = 'muted error';
      batchInput.focus();
      return;
    }
    if (references.length > 20) {
      batchStatus.textContent = `Has introducido ${references.length} entradas. El máximo es 20 por lote; las referencias repetidas también se guardarán como análisis independientes.`;
      batchStatus.className = 'muted error';
      batchInput.focus();
      return;
    }
    const selectedMode = batchMode?.value || 'individual';
    const requestedLotName = document.querySelector('#batch-lot-name')?.value.trim();
    if (selectedMode !== 'individual' && !requestedLotName) {
      batchStatus.textContent = 'Indica un nombre para el lote conjunto antes de procesar las referencias.';
      batchStatus.className = 'analysis-status error';
      document.querySelector('#batch-lot-name')?.focus();
      return;
    }
    batchButton.disabled = true;
    batchStatus.className = 'muted';
    batchStatus.textContent = `Procesando ${references.length} referencias (máximo 2 consultas simultáneas)…`;
    try {
      const response = await fetch('/api/cadastre/batch', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ references }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo procesar el lote.');
      batchStatus.textContent = `${data.created} análisis guardados · ${data.repeatedInputs || 0} referencias repetidas conservadas · ${data.errors} errores · ${data.total} entradas`;
      batchResults.hidden = false;
      batchResults.innerHTML = `<table class="data-table"><thead><tr><th>Referencia</th><th>Resultado</th><th>Detalle</th><th></th></tr></thead><tbody>${data.results.map(item => `<tr><td>${esc(item.reference)}</td><td>${esc(item.status)}</td><td>${esc(item.municipality || item.detail || item.analysisId || '—')}</td><td>${item.analysisId ? `<button class="button small-button" type="button" data-open-analysis="${esc(item.analysisId)}">Abrir</button>` : ''}</td></tr>`).join('')}</tbody></table>`;
      const mode = batchMode?.value || 'individual';
      if (mode !== 'individual') {
        const analysisIds = data.results.filter(item => item.analysisId).map(item => item.analysisId);
        if (analysisIds.length < 2) {
          batchStatus.textContent += ' · No se ha creado el lote conjunto: hacen falta al menos 2 análisis correctos. Los análisis individuales sí se han guardado.';
          batchStatus.className = 'analysis-status error';
        } else {
          const lotName = requestedLotName;
          batchStatus.textContent += ' · Uniendo geometrías del lote…';
          const lotResponse = await fetch('/api/cadastre/lots', {
            method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: mode, name: lotName, analysisIds }),
          });
          const lot = await lotResponse.json().catch(() => ({}));
          if (!lotResponse.ok) throw new Error(`Se guardaron ${data.created} análisis individuales, pero no se pudo crear el lote conjunto: ${lot.detail || 'error desconocido'}`);
          batchStatus.textContent += ` · Lote «${lot.name}» creado: ${number(lot.areaM2)} m² unificados, ${lot.memberCount} análisis de origen.`;
          batchStatus.className = 'analysis-status success';
          renderLot(lot); return {analysisIds, errors:data.errors};
        }
      }

    } catch (error) {
      batchStatus.textContent = error.message;
      batchStatus.className = 'analysis-status error';
    }
    finally { batchButton.disabled = false; }
  };

  async function loadLots() {
    const body = document.querySelector('#saved-lots');
    if (!body) return;
    try {
      const response = await fetch('/api/cadastre/lots?mine=1', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('No se pudieron cargar los lotes.');
      const lots = await response.json();
      body.innerHTML = lots.length ? lots.map(lot => `<tr><td><strong>${esc(lot.name)}</strong></td><td>${lot.type === 'sigpac' ? 'SIGPAC' : 'Catastral'}</td><td>${number(lot.memberCount)}</td><td>${lot.areaM2 == null ? '—' : `${number(lot.areaM2)} m²`}</td><td>${new Date(lot.createdAt).toLocaleString('es-ES')}</td><td><button class="button small-button" type="button" data-open-lot="${esc(lot.id)}">Abrir</button></td></tr>`).join('') : '<tr><td colspan="6">Todavía no hay lotes creados.</td></tr>';
    } catch (error) { body.innerHTML = `<tr><td colspan="6">${esc(error.message)}</td></tr>`; }
  }

  async function openSavedLot(data) {
      archive.close();
      renderLot(data);
      const add=fincaTasks.addPlots;
      for(const id of currentMemberAnalysisIds){
        if(add!==fincaTasks.addPlots) break;
        try {
          const r=await fetch('/api/cadastre/analyses/'+encodeURIComponent(id)+'?mine=1');
          if(!r.ok) throw Error();
          const info=(await r.json()).data?.sigpac;
          if(add===fincaTasks.addPlots) add?.(info);
        } catch {
          if(add===fincaTasks.addPlots) document.querySelector('#lot-members-summary').append(' No se pudo leer un miembro del lote.');
        }
      }
  }

  function renderLot(lot) {
    currentLotId = lot.id;
    document.querySelector("#generate-lot-report").hidden=false;
    document.querySelector('#analysis-result').classList.add('lot-map-only');
    document.querySelector('#generate-analysis-report').hidden = true;
    currentGeometry = lot.geometry || null;
    currentAnalysisId = null;
    const panel = document.querySelector('#lot-result');
    panel.hidden = false;
    document.querySelector('#lot-result-name').textContent = lot.name;
    const unit = lot.type === 'sigpac' ? 'recintos SIGPAC' : 'parcelas catastrales';
    document.querySelector('#lot-result-description').textContent = `${unit} · ${lot.memberCount || lot.memberAnalysisIds?.length || 0} análisis de origen · parcelas cerradas en rojo; unión en Capas (oculta por defecto)`;
    document.querySelector('#lot-result-area').textContent = number(lot.areaM2);
    document.querySelector('#lot-result-members').textContent = lot.memberCount || lot.memberAnalysisIds?.length || 0;
    document.querySelector('#lot-result-geometry').textContent = lot.geometry?.type || 'No disponible';
    const membersHost = document.querySelector('#lot-members-summary');
    if (lot.type === 'sigpac' && lot.data?.recintos?.length) {
      membersHost.innerHTML = `<h3>Recintos incluidos en el lote</h3><div class="table-scroll"><table class="data-table"><thead><tr><th>Referencia SIGPAC</th><th>Uso</th><th>Superficie del recinto y fuente</th><th>Pendiente</th><th>Altitud</th></tr></thead><tbody>${lot.data.recintos.map(item => `<tr><td>${esc(item.sigpacReference || item.id || '—')}</td><td>${esc(item.useCode || '—')}</td><td>${esc(sigpacSuperficie(item))}</td><td>${esc(sigpacMedida(item.pendiente_valor ?? item.slopePermille,item.pendiente_unidad))}</td><td>${esc(sigpacMedida(item.altitud_valor ?? item.altitudeM,item.altitud_unidad))}</td></tr>`).join('')}</tbody></table></div>`;
    } else {
      membersHost.innerHTML = `<h3>Referencias catastrales incluidas</h3><p class="muted">${(lot.data?.sourceReferences || []).map(esc).join(' · ') || 'No hay referencias disponibles.'}</p>`;
    }
    if (lot.data?.warnings?.length) membersHost.innerHTML += lot.data.warnings.map(warning => `<p class="notice">${esc(warning)}</p>`).join('');
    if (lot.data?.sourceProvenanceWarning) membersHost.innerHTML += `<p class="notice">${esc(lot.data.sourceProvenanceWarning)}</p>`;
    const lotSourceHost = document.querySelector('#lot-source-list');
    lotSourceHost.innerHTML = (lot.data?.sources || lot.sources || []).map(source => renderSourceLine(source)).join('') || '<p class="muted">No se han podido recuperar fuentes registradas para los análisis de origen.</p>';
    document.querySelector('#lot-territorial-status').textContent = lot.territorial?.queriedAt ? `Análisis territorial guardado: ${new Date(lot.territorial.queriedAt).toLocaleString('es-ES')}` : 'El lote está listo para analizarse como una única unidad.';
    if (lot.territorial) {
      renderTerritorial(lot.territorial, (lot.data?.sourceReferences || [])[0] || currentReference);
      const sourceSummary = document.querySelector('#territorial-summary');
      const lotSummary = document.querySelector('#lot-territorial-summary');
      lotSummary.innerHTML = sourceSummary.innerHTML;
      lotSummary.hidden = false;
    } else {
      const lotCoverageHost = document.querySelector('#lot-territorial-summary'); lotCoverageHost.innerHTML = coverageHtml((lot.data?.sourceReferences || [])[0] || currentReference); lotCoverageHost.hidden = !lotCoverageHost.innerHTML;
    }
    result.hidden = false;
    document.querySelector('#result-reference').textContent = lot.name;
    document.querySelector('#result-area').textContent = number(lot.areaM2);
    currentGeometryKind = lot.type === 'sigpac' ? 'lote_sigpac' : 'lote_catastral';
    currentGeometrySource = lot.type === 'sigpac'
      ? 'Catastro INSPIRE WFS GetParcel · parcelas catastrales de origen del lote SIGPAC (KML sin unión de recintos ni caminos)'
      : 'Catastro INSPIRE WFS GetParcel · parcelas individuales del lote (KML sin unión geométrica)';
    currentMemberAnalysisIds = lot.memberAnalysisIds || lot.data?.sourceAnalysisIds || [];
    createMap(lot.geometry, lot.name, lot.areaM2, `${lot.memberCount || lot.memberAnalysisIds?.length || 0} elementos agrupados`, lot.data?.sourceProvinces?.join(', ') || null, { memberGeometries: lot.memberGeometries || [] });
    document.querySelector('#map-panel').scrollIntoView({block:'start'});
  }

  async function generatePdfReport(kind, format = 'pdf') {
    const isLot = kind === 'lot';
    if (!isLot && currentLotId) return;
    const entityId = isLot ? currentLotId : currentAnalysisId;
    if (!entityId) {
      window.alert(isLot ? 'Primero abre un lote para generar su informe.' : 'Primero realiza o abre un análisis para generar su informe.');
      return;
    }
    const button = document.querySelector(isLot ? '#generate-lot-report' : '#generate-analysis-report');
    button.disabled = true;
    try {
      const endpoint = isLot
        ? `/api/cadastre/lots/${encodeURIComponent(entityId)}/report.pdf`
        : `/api/cadastre/analyses/${encodeURIComponent(entityId)}/report.pdf`;
      const response = await fetch(format === 'pdf' ? endpoint : endpoint+'?format='+format, { credentials: 'same-origin' });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.detail || 'No se pudo generar el informe PDF.');
      }
      const expected = format === 'zip' ? 'application/zip' : format === 'json' ? 'application/json' : 'application/pdf';
      if (response.headers.get('content-type')?.split(';')[0].trim() !== expected) {
        throw new Error('El servidor no ha devuelto un '+format.toUpperCase()+' válido. Actualiza la página y comprueba la sesión.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const title = isLot
        ? entityId
        : document.querySelector('#result-reference')?.textContent || 'finca-rustica';
      const prefix = isLot ? 'informe-lote-agrario' : 'informe-agrario';
      link.href = url;
      link.download = `${prefix}-${title.replace(/[^a-zA-Z0-9_-]/g, '_')}.${format}`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      window.alert(error.message);
    } finally {
      button.disabled = false;
    }
  }

  for (const kind of ['analysis','lot']) {
    const pdf = document.querySelector('#generate-'+kind+'-report');
    if (!pdf) continue;
    const zip = document.createElement('button');
    zip.type='button';
    zip.dataset.dossier='zip';
    zip.className=pdf.className;
    zip.textContent='Descargar ZIP';
    zip.title='PDF, JSON, imágenes, cartografía y manifiesto';
    zip.hidden=pdf.hidden;
    zip.addEventListener('click',()=>void generatePdfReport(kind,'zip'));
    pdf.before(zip);
    pdf.classList.remove('primary');
    const json = document.createElement('button');
    json.type = 'button';
    json.dataset.dossier='json';
    json.className = pdf.className;
    json.textContent = 'Descargar JSON';
    json.hidden = pdf.hidden;
    new MutationObserver(()=>{zip.hidden=json.hidden=pdf.hidden; zip.disabled=json.disabled=pdf.disabled;})
      .observe(pdf,{attributes:true,attributeFilter:['hidden','disabled']});
    json.addEventListener('click',()=>void generatePdfReport(kind,'json'));
    pdf.after(json);
  }

  document.querySelector('#generate-analysis-report')?.addEventListener('click', () => { void generatePdfReport('analysis'); });
  document.querySelector('#generate-lot-report')?.addEventListener('click', () => { void generatePdfReport('lot'); });

  document.querySelector('#recent-analyses').addEventListener('change', event => {
    const checkbox = event.target.closest('[data-select-analysis]');
    if (!checkbox) return;
    if (checkbox.checked) selectedAnalysisIds.add(checkbox.dataset.selectAnalysis);
    else selectedAnalysisIds.delete(checkbox.dataset.selectAnalysis);
    updateLotSelection();
  });

  document.querySelector('#create-lot-button')?.addEventListener('click', async () => {
    const button = document.querySelector('#create-lot-button');
    const status = document.querySelector('#lot-status');
    const name = document.querySelector('#lot-name').value.trim();
    const type = document.querySelector('#lot-type').value;
    if (!name) { status.textContent = 'Escribe un nombre para el lote.'; return; }
    if (selectedAnalysisIds.size < 2) { status.textContent = 'Selecciona al menos dos análisis.'; return; }
    button.disabled = true;
    status.textContent = type === 'sigpac' ? 'Recuperando y uniendo los recintos SIGPAC seleccionados…' : 'Uniendo las geometrías catastrales seleccionadas…';
    try {
      const response = await fetch('/api/cadastre/lots', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, name, analysisIds: [...selectedAnalysisIds] }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo crear el lote.');
      status.textContent = `Lote creado: ${number(data.areaM2)} m² de superficie geométrica unificada.`;
      selectedAnalysisIds.clear();
      await loadRecent();
      await loadLots();
      await openSavedLot(data);
    } catch (error) { if(archive.open) archiveError.textContent=error.message; status.textContent = error.message; status.className = 'analysis-status error'; }
    finally { button.disabled = selectedAnalysisIds.size < 2; }
  });

  document.querySelector('#saved-lots')?.addEventListener('click', async event => {
    const button = event.target.closest('[data-open-lot]');
    if (!button) return;
    button.disabled = true;
    try {
      const response = await fetch(`/api/cadastre/lots/${encodeURIComponent(button.dataset.openLot)}?mine=1`, { credentials: 'same-origin' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo abrir el lote.');
      await openSavedLot(data);
    } catch (error) { document.querySelector('#lot-status').textContent = error.message; }
    finally { button.disabled = false; }
  });

  fincaTasks.lotTerrain = async () => {
    if (!currentLotId) return;
    const button = document.querySelector('#analyse-lot-territory');
    const status = document.querySelector('#lot-territorial-status');
    button.disabled = true;
    status.textContent = 'Analizando el relieve y las afecciones sobre toda la geometría del lote…';
    try {
      const response = await fetch(`/api/cadastre/lots/${encodeURIComponent(currentLotId)}/territorial`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo analizar el lote.');
      renderTerritorial(data);
      const sourceSummary = document.querySelector('#territorial-summary');
      const lotSummary = document.querySelector('#lot-territorial-summary');
      lotSummary.innerHTML = sourceSummary.innerHTML;
      lotSummary.hidden = false;
      if (Array.isArray(data.sources)) document.querySelector('#lot-source-list').innerHTML = data.sources.map(source => renderSourceLine(source)).join('');
      if (data.sourceProvenanceWarning) document.querySelector('#lot-members-summary').innerHTML += `<p class="notice">${esc(data.sourceProvenanceWarning)}</p>`;
      status.textContent = 'Análisis territorial del lote completo guardado.'; return data;
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  };

  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-open-analysis]');
    if (!button) return;
    button.disabled = true;
    try {
      const response = await fetch(`/api/cadastre/analyses/${encodeURIComponent(button.dataset.openAnalysis)}?mine=1`, { credentials: 'same-origin' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo abrir el análisis.');
      archive.close();
      renderAnalysis({ id: data.id, referenceCatastral: data.referenceCatastral, data: data.data });
    } catch (error) { if(archive.open) archiveError.textContent=error.message; status.textContent = error.message; status.className = 'analysis-status error'; }
    finally { button.disabled = false; }
  });

});

/* Un único flujo espera cada consulta antes de iniciar la siguiente. */

(() => {
  const state = { busy: false, map: null, failed: [], wmsLayer: null };
  const $ = (s) => document.querySelector(s);
  const visible = el => !!el && !el.hidden && el.offsetParent !== null;
  const origFetch = window.fetch.bind(window);
  fincaTasks.bindMap = map => {
    state.map=map; state.wmsLayer=null;
    const toggle=$('#toggle-catastro-wms');
    toggle.setAttribute('aria-pressed','false');
    toggle.classList.remove('primary');
    if(map) map.on('moveend zoomend',()=>refreshMap());
  };
  function setStep(name, st, msg = '') {
    const li = document.querySelector(`#process-steps li[data-step="${name}"]`); if (!li) return;
    li.dataset.state = st;
    const live=$('#map-progress');
    if(live && st==='running') live.textContent=li.children[1].textContent+'… '+msg;
    li.querySelector('.step-state').textContent = st === 'done' ? '✓' : st === 'warning' ? '⚠' : st === 'error' ? '✗' : st === 'running' ? '…' : '○';
    li.querySelector('.step-message').textContent = msg ? `— ${msg}` : '';
  }
  function resetSteps() { ['catastro', 'mapa', 'relieve', 'sigpac', 'guardado'].forEach((s) => setStep(s, 'pending')); state.failed = []; const r = $('#process-retry'); if (r) r.hidden = true; }
  function failStep(name, msg) { setStep(name, 'error', msg); state.failed.push(name); }
  function refreshMap() {
    const ph = $('#map-placeholder');
    const hasMap = !!state.map;
    if (ph) ph.hidden = hasMap && !visible($('#map-empty'));
    if (state.map) {
      // GeoJSON INSPIRE es lon/lat EPSG:4258/4326 y L.geoJSON ya lo interpreta así;
      // no se desplaza a ojo. invalidateSize evita el desplazamiento por layout/sticky
      // y fitBounds solo encuadra al cargar geometría, no al hacer scroll.
      state.map.invalidateSize();
      const c = state.map.getCenter(); const info = $('#map-center-info');
      if (info && c) info.textContent = `Centro del mapa: ${c.lat.toFixed(6)}, ${c.lng.toFixed(6)} (lat, lon · EPSG:4326) · zoom ${state.map.getZoom()} · geometría INSPIRE EPSG:4258/4326`;
    }
    return hasMap;
  }
  async function enrich(step, task, statusId) {
    setStep(step,'running');
    const result=await task();
    if(step==='relieve' && result?.terrain?.preview)
      document.dispatchEvent(new CustomEvent('tasaciones:mdt',{detail:result.terrain.preview}));
    if(!result) return failStep(step,$(statusId).textContent || 'Sin respuesta');
    if(step==='sigpac' && result.campaignOnly) return setStep(step,'warning',result.recintos.length+' recintos con uso y superficie oficial. '+result.warnings[0]);
    const notes=[result,result.terrain,result.protectedAreas].filter(x=>x && /error|unavailable|failed|partial|no_disponible/i.test(x.status)).map(x=>x.warning || x.warnings?.[0] || x.message || (x.status==='partial'?'Datos parciales. Revisa las fuentes.':'Fuente no disponible'));
    if(notes.length) return failStep(step,notes.join(' · '));
    if (step === 'sigpac') {
      const year = result.campaignMetadata?.datasets?.recintos?.campaignYear;
      const count = (result.recintos?.length ?? 0) + ' recintos';
      return setStep(step, 'done', year ? `${count} · campaña de referencia FEGA ${year}` : count);
    }
    setStep(step, 'done', 'Consulta finalizada');
  }

  async function sigpacMembers(memberIds) {
    const ids = [...new Set(memberIds || [])];
    if (!ids.length) { failStep('sigpac', 'no comprobada: no se localizaron los análisis miembro'); return false; }
    setStep('sigpac', 'running', `0/${ids.length} parcelas`);
    let campaignMissing=0, total=0; const failures = []; let done = 0; let skipped = 0;
    for (const id of ids) { // secuencial: sin carreras que pisen datos; un fallo no detiene al resto
      try {
        const existing = await origFetch(`/api/cadastre/analyses/${id}`, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        let info=existing?.data?.sigpac;
        if (info?.status) skipped++;
        else {
          const r=await origFetch('/api/cadastre/analyses/'+id+'/sigpac',{method:'POST'});
          info=await r.json();
          if (!r.ok) throw new Error(info.detail||'Consulta fallida');
        }
        fincaTasks.addPlots?.(info);
        const line=document.createElement('p');
        line.textContent=(existing?.referenceCatastral||id)+' · '+(info.recintos?.length||0)+' recintos · '+(info.status==='ok'?'Consulta completa':info.warnings?.[0]||'Datos incompletos');
        $('#lot-members-summary').append(line);
        total+=info.recintos?.length||0;
        if(info.campaignOnly) campaignMissing+=info.recintos.filter(r=>!r.campana_recinto).length;
        else if(info.status!=='ok') failures.push(line.textContent);
        done++;
      } catch (e) { failures.push(`${id}: ${e.message}`); }
      setStep('sigpac', 'running', `${done}/${ids.length} parcelas${failures.length ? ` · fallos: ${failures.length}` : ''}`);
    }
    if (failures.length) { failStep('sigpac', `comprobada en ${done}/${ids.length}; incidencias (${failures.join('; ')})`); return false; }
    if(campaignMissing) {
      setStep('sigpac','warning',`${done}/${ids.length} parcelas · ${total} recintos · año de campaña sin confirmar en ${campaignMissing}. Consulta el detalle por parcela.`);
      return true;
    }
    setStep('sigpac', 'done', `${done}/${ids.length} parcelas${skipped ? ` (${skipped} ya estaban)` : ''}`); return true;
  }
  function showReportButtons(isLot) { const a = $('#generate-analysis-report'); const l = $('#generate-lot-report'); if (a) a.hidden = !!isLot; if (l) l.hidden = !isLot; }
  function mapStep(msg) { const has = !!state.map; if(!has) state.failed.push({}); setStep('mapa', has ? 'done' : 'error', has ? msg : 'sin geometría para situar el mapa'); }
  function parseRefs(text) {
    return [...new Set(text.toUpperCase().trim().split(/[\s,;]+/).filter(Boolean))];
  }

  async function processUnified() {
    if (state.busy) return;
    const refs = parseRefs($('#unified-references') && $('#unified-references').value);
    const status = $('#unified-status');
    if(!refs.length || refs.length>20 || refs.some(r=>!/^([A-Z0-9]{14}|[A-Z0-9]{18}|[A-Z0-9]{20})$/.test(r))){
      status.textContent='Introduce de 1 a 20 referencias de 14, 18 o 20 caracteres.'; return;
    }
    state.busy=true; document.body.classList.add('analysing'); resetSteps();
    const entry=$('#unified-entry'), lot=refs.length>1;
    entry.setAttribute('aria-busy','true'); entry.querySelectorAll('input,textarea').forEach(el=>el.disabled=true);
    $('#unified-process').disabled=true;
    for(const id of ['analysis-result','lot-result','map-panel','batch-results']) $('#'+id).hidden=true;
    for(const id of ['analysis-status','batch-status']) $('#'+id).textContent='';
    status.textContent='Analizando…';
    try {
      setStep('catastro','running',(lot?refs.length+' referencias':refs[0]));
      let result;
      if(lot){
        $('#batch-mode').value=$('#unified-sigpac-lot').checked?'sigpac':'cadastral';
        $('#batch-references').value=refs.join('\n');
        $('#batch-lot-name').value=$('#unified-lot-name').value.trim()||'Lote '+new Date().toLocaleString('es-ES');
        result=await fincaTasks.batch();
      }else{
        $('#cadastral-reference').value=refs[0];
        result=await fincaTasks.single();
      }
      if(!result) return failStep('catastro',$(lot?'#batch-status':'#analysis-status').textContent);
      if(result.errors) failStep('catastro',result.errors+' referencias sin datos. El PDF solo incluye las correctas.');
      else setStep('catastro','done',(lot?refs.length+' referencias':refs[0]));
      refreshMap(); mapStep('Geometría catastral');
      await enrich('relieve',lot?fincaTasks.lotTerrain:fincaTasks.terrain,lot?'#lot-territorial-status':'#territorial-status');
      if(lot) await sigpacMembers(result.analysisIds);
      else await enrich('sigpac',fincaTasks.sigpac,'#sigpac-status');
      setStep('guardado','done','Análisis guardado');
      showReportButtons(lot);
    } catch(error) { state.failed.push({}); status.textContent=error.message; }
    finally {
      if(status.textContent==='Analizando…') status.textContent=state.failed.length?'Análisis incompleto. Revisa los avisos.':document.querySelector('#process-steps [data-state=warning]')?'Análisis finalizado con avisos.':'Análisis finalizado.';
      $('#map-progress').textContent=status.textContent;
      document.body.classList.remove('analysing'); state.busy=false; entry.removeAttribute('aria-busy'); entry.querySelectorAll('input,textarea').forEach(el=>el.disabled=false); $('#unified-process').disabled=false;
      refreshMap();
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const processBtn = $('#unified-process');
    if (processBtn) processBtn.addEventListener('click', processUnified);

    const file = $('#unified-file');
    if (file) file.addEventListener('change', async () => {
      const f = file.files && file.files[0]; if (!f) return;
      if(f.size>1048576){$('#unified-status').textContent='El archivo supera 1 MB.'; return;}
      const text = await f.text(); const refs = parseRefs(text);
      const area = $('#unified-references'); if (area) area.value = refs.length ? refs.join('\n') : text;
      const status = $('#unified-status');
      if (status) status.textContent = refs.length ? `${refs.length} referencias cargadas del archivo. Pulsa «Analizar».` : 'No se encontraron referencias válidas en el archivo.';
    });
    let saveTimer = null;
    document.addEventListener('change', (e) => {
      if (/^tasacion-/.test(e.target.id || '') && visible($('#analysis-result')) && !state.busy) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { const b = $('#save-tasacion-assumptions'); if (b && !b.disabled) b.click(); }, 800);
      }
    });

    const wmsBtn = $('#toggle-catastro-wms');
    if (wmsBtn) wmsBtn.addEventListener('click', () => {
      if (!state.map || !window.L) { wmsBtn.textContent = 'Comprobar lindes Catastro'; return; }
      if (state.wmsLayer) {
        state.map.removeLayer(state.wmsLayer); state.wmsLayer = null;
        wmsBtn.setAttribute('aria-pressed', 'false'); wmsBtn.classList.remove('primary');
      } else {
        state.wmsLayer = window.L.tileLayer.wms('https://ovc.catastro.meh.es/Cartografia/WMS/ServidorWMS.aspx', {
          layers: 'Catastro', format: 'image/png', transparent: true, opacity: 0.9, attribution: '© Dirección General del Catastro',
        }).addTo(state.map);
        wmsBtn.setAttribute('aria-pressed', 'true'); wmsBtn.classList.add('primary');
      }
      refreshMap();
    });
    const pngBtn = $('#download-ortofoto-png');
    if (pngBtn) pngBtn.addEventListener('click', async () => {
      if (!state.map) { pngBtn.textContent = 'Descargar ortofoto PNG'; return; }
      const b = state.map.getBounds(); const size = state.map.getSize();
      const w = 1600; const h = Math.max(600, Math.round(w * size.y / Math.max(size.x, 1)));
      const url = 'https://www.ign.es/wms-inspire/pnoa-ma?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap'
        + '&LAYERS=OI.OrthoimageCoverage&STYLES=&FORMAT=image/png&SRS=EPSG:4326'
        + `&BBOX=${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}&WIDTH=${w}&HEIGHT=${h}`;
      try {
        const blob = await origFetch(url).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); });
        const img = await createImageBitmap(blob);
        const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h + 36;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        ctx.fillStyle = '#fff'; ctx.fillRect(0, h, w, 36);
        ctx.fillStyle = '#222'; ctx.font = '20px sans-serif';
        ctx.fillText('Ortofoto © IGN/CNIG · PNOA (CC BY 4.0) — encuadre del mapa, sin lindes', 12, h + 25);
        const a = document.createElement('a'); a.href = canvas.toDataURL('image/png'); a.download = 'ortofoto-pnoa-ign.png'; a.click();
      } catch { window.open(url, '_blank', 'noopener'); }
    });
    const mapEl = $('#parcel-map');
    if (mapEl && window.ResizeObserver) {
      let t = null;
      new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => refreshMap(), 150); }).observe(mapEl);
    }
    window.addEventListener('resize', () => refreshMap());

    refreshMap();
  });
})();
