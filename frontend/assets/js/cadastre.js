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
  let currentAnalysisId = null;
  let preTasacionRequest = 0;
  let currentLotId = null;
  const selectedAnalysisIds = new Set();

  const number = (value) => value == null ? '—' : new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(Number(value));
  const esc = (value) => String(value ?? '—').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  const xmlEscape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;' }[char]));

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

  function polygonToKml(rings) {
    const ring = (points) => `<LinearRing><coordinates>${points.map(([lng, lat]) => `${lng},${lat},0`).join(' ')}</coordinates></LinearRing>`;
    const outer = rings?.[0] || [];
    if (!outer.length) return '';
    const inner = (rings || []).slice(1).map((points) => `<innerBoundaryIs>${ring(points)}</innerBoundaryIs>`).join('');
    return `<Polygon><outerBoundaryIs>${ring(outer)}</outerBoundaryIs>${inner}</Polygon>`;
  }

  function geometryToKml(geometry, reference) {
    if (!geometry) return '';
    let body = '';
    if (geometry.type === 'Polygon') body = polygonToKml(geometry.coordinates);
    else if (geometry.type === 'MultiPolygon') body = `<MultiGeometry>${geometry.coordinates.map(polygonToKml).join('')}</MultiGeometry>`;
    return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xmlEscape(reference)}</name><Placemark><name>${xmlEscape(reference)}</name><description>${xmlEscape(currentGeometrySource)} · ${xmlEscape(currentPlace || '')}</description>${body}</Placemark></Document></kml>`;
  }

  function createMap(geometry, reference, area, place, province) {
    currentGeometry = geometry || null;
    if (!geometry || !window.L) {
      mapPanel.hidden = true;
      return;
    }
    mapPanel.hidden = false;
    currentGeometry = geometry;
    currentReference = reference;
    currentArea = area;
    currentPlace = place;
    historySelect.value = '';
    if (mapInstance) mapInstance.remove();
    historicalLayer = null;
    parcelLayer = null;

    const L = window.L;
    mapInstance = L.map('parcel-map', { zoomControl: true, maxZoom: 23, preferCanvas: true });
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
      'Sistema de Información Urbana': L.tileLayer.wms('https://mapas.fomento.gob.es/arcgis/services/SIU/Servicios_OGC/MapServer/WMSServer', { layers: 'OGC_Clases_Suelo', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.7, attribution: '© Sistema de Información Urbana · licencia de capa no indicada' }),
    };
    const normalizedProvince = String(province || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const provinceNames = normalizedProvince.split(/[\/,]/).map((part) => part.trim());
    if (provinceNames.some((part) => ['alicante', 'alacant', 'castellon', 'castello', 'valencia'].includes(part))) {
      overlays['GVA · Clasificación'] = L.tileLayer.wms('https://terramapas.icv.gva.es/0702_Planeamiento', { layers: 'Planeamiento.Clasificacion', format: 'image/png', transparent: true, version: '1.3.0', opacity: 0.7, attribution: '© Institut Cartogràfic Valencià · licencia de capa no indicada' });
      overlays['GVA · Zonificación'] = L.tileLayer.wms('https://terramapas.icv.gva.es/0702_Planeamiento', { layers: 'Planeamiento.Zonificacion', format: 'image/png', transparent: true, version: '1.3.0', opacity: 0.7, attribution: '© Institut Cartogràfic Valencià · licencia de capa no indicada' });
    }
    pnoa.addTo(mapInstance);
    L.control.layers(baseLayers, overlays, { collapsed: true, position: 'topright' }).addTo(mapInstance);
    L.control.scale({ metric: true, imperial: false, position: 'bottomleft' }).addTo(mapInstance);

    parcelLayer = L.geoJSON(geometry, {
      style: { color: '#0f766e', weight: 3, opacity: 1, fillColor: '#14b8a6', fillOpacity: 0.16 },
      onEachFeature: (_feature, layer) => layer.bindPopup(`<strong>${esc(reference)}</strong><br>${esc(place || 'Localización catastral')}<br>${area == null ? 'Superficie no disponible' : `${number(area)} m²`}`),
    }).addTo(mapInstance);
    if (parcelLayer.getBounds().isValid()) mapInstance.fitBounds(parcelLayer.getBounds(), { padding: [45, 45], maxZoom: 19 });
    const coordinateLabel = document.querySelector('#map-coordinates');
    mapInstance.on('mousemove', (event) => { coordinateLabel.textContent = `Lat ${event.latlng.lat.toFixed(6)} · Lon ${event.latlng.lng.toFixed(6)} · Capas de Catastro, IGN/CNIG y planeamiento territorial`; });
    mapInstance.on('mouseout', () => { coordinateLabel.textContent = 'Capas cartográficas de Catastro, IGN/CNIG y proveedores territoriales. La disponibilidad varía según cobertura.'; });
    window.setTimeout(() => mapInstance?.invalidateSize(), 120);
  }

  function exportGeoJSON() {
    if (!currentGeometry) return;
    const properties = currentGeometryKind === 'parcela_catastral'
      ? { referenceCatastral: currentReference, municipality: currentPlace, areaM2: currentArea }
      : { lotName: currentReference, lotType: currentGeometryKind, memberAnalysisIds: currentMemberAnalysisIds, areaM2: currentArea, areaMethod: 'Geometría unificada; las intersecciones se cuentan una sola vez' };
    const feature = { type: 'Feature', geometry: currentGeometry, properties: { ...properties, generatedAt: new Date().toISOString(), source: currentGeometrySource } };
    const prefix = currentGeometryKind === 'parcela_catastral' ? 'parcela' : currentGeometryKind === 'lote_sigpac' ? 'lote-sigpac' : 'lote-catastral';
    downloadFile(`${prefix}-${String(currentReference).replace(/[^a-zA-Z0-9_-]/g, '-')}.geojson`, JSON.stringify(feature, null, 2), 'application/geo+json;charset=utf-8');
  }

  function exportKML() {
    if (!currentGeometry) return;
    const prefix = currentGeometryKind === 'parcela_catastral' ? 'parcela' : currentGeometryKind === 'lote_sigpac' ? 'lote-sigpac' : 'lote-catastral';
    downloadFile(`${prefix}-${String(currentReference).replace(/[^a-zA-Z0-9_-]/g, '-')}.kml`, geometryToKml(currentGeometry, currentReference), 'application/vnd.google-earth.kml+xml;charset=utf-8');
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

  function renderTerritorial(territorial) {
    const host=document.querySelector('#territorial-summary');
    const status=document.querySelector('#territorial-status');
    const button=document.querySelector('#analyse-territory');
    if(!territorial){host.hidden=true;status.textContent='Todavía no se ha calculado el contexto territorial.';button.disabled=!currentGeometry;return;}
    const terrain=territorial.terrain||{};
    const protectedAreas=territorial.protectedAreas||{};
    const elevations=terrain.elevationM||{};
    const slope=terrain.slopeDegrees||{};
    const protectedRows=protectedAreas.intersections||[];
    const terrainCards=terrain.status==='ok'?[
      ['Altitud media',`${number(elevations.mean)} m`],['Altitud mín. / máx.',`${number(elevations.min)} / ${number(elevations.max)} m`],['Pendiente media / máx.',slope?`${number(slope.mean)}° / ${number(slope.max)}°`:'No calculada'],['Orientación media',terrain.aspectDirection?`${terrain.aspectDirection} · ${number(terrain.aspectDegrees)}°`:'No definida'],['Resolución MDT',`${terrain.resolutionM} m · ${number(terrain.sampledCells)} celdas`],
    ]:[['Relieve','No disponible'],['Detalle',terrain.warning||'El servicio no ha devuelto datos suficientes.']];
    const protectionMessage=protectedAreas.status==='ok'&&!protectedAreas.layers?.some(x=>x.truncated)
      ?(protectedRows.length?`Se han detectado ${protectedRows.length} intersecciones espaciales.`:'No se han detectado intersecciones en las capas consultadas. Esto no sustituye certificados ni comprobaciones administrativas.')
      :'Consulta parcial: alguna capa no respondió o devolvió resultados limitados. No puede concluirse ausencia de afecciones.';
    const affectionMaps = renderAffectionMaps(currentGeometry, protectedRows);
    host.innerHTML=`<div class="territorial-stats">${terrainCards.map(([label,value])=>`<article><span>${esc(label)}</span><strong>${esc(value)}</strong></article>`).join('')}</div><div class="territorial-protection"><h3>Afecciones ambientales, hidráulicas y pecuarias</h3><p class="muted">${esc(protectionMessage)}</p>${affectionMaps}${protectedRows.length?`<div class="table-scroll"><table class="data-table"><thead><tr><th>Tipo de afección</th><th>Elemento / espacio</th><th>Superficie de solape</th><th>% del recinto</th><th>Ámbito / año</th></tr></thead><tbody>${protectedRows.map(x=>`<tr><td>${esc(x.category)}</td><td><strong>${esc(x.name||'—')}</strong><br><small>${esc(x.reference||'')}</small></td><td>${x.intersectionMeasure==='linear'?'Cruce lineal':x.intersectionAreaM2==null?'No calculable · repetir análisis':`${number(x.intersectionAreaM2)} m² (${number(x.intersectionAreaM2/10000)} ha)`}</td><td>${x.intersectionPercent==null?'—':`${number(x.intersectionPercent)} %`}</td><td>${esc([x.scope,x.designationYear].filter(Boolean).join(' · ')||'—')}</td></tr>`).join('')}</tbody></table></div><p class="muted">Las superficies se calculan sobre la geometría vectorial de intersección. Los porcentajes por elemento pueden solaparse entre sí y no deben sumarse como superficie única.</p>`:''}<div class="territorial-sources">${(protectedAreas.layers||[]).map(x=>renderSourceLine({...x.source,status:x.status,warning:x.warning||`${x.candidateCount} entidades candidatas`},true)).join('')}${renderSourceLine({...terrain.source,status:terrain.status,warning:[terrain.warning,terrain.source?.metadataWarning].filter(Boolean).join(' · ')},true)}</div></div>`;
    host.hidden=false;
    status.textContent=territorial.queriedAt?`Consulta realizada: ${new Date(territorial.queriedAt).toLocaleString('es-ES')}`:'Contexto territorial guardado.';
    button.disabled=!currentGeometry;
  }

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
    const recintos = Array.isArray(sigpac.recintos) ? sigpac.recintos : [];
    const rows = recintos.map(item => {
      const cropText = (item.cropDeclarations || []).map(crop => [
        crop.productCode ? `Producto ${crop.productCode}` : null,
        crop.secondaryProductCode ? `Secundario ${crop.secondaryProductCode}` : null,
        crop.exploitationSystem === 'R' ? 'Regadío' : crop.exploitationSystem === 'S' ? 'Secano' : null,
        crop.declaredAreaM2 == null ? null : `${number(crop.declaredAreaM2)} m² declarados`,
      ].filter(Boolean).join(' · ')).join('<br>');
      return `<tr><td><strong>${esc(item.sigpacReference || item.id || '—')}</strong></td><td>${esc(item.useCode || '—')}</td><td>${item.areaM2 == null ? '—' : `${number(item.areaM2)} m²`}</td><td>${item.slopePermille == null ? '—' : `${number(item.slopePermille)} ‰`}</td><td>${item.altitudeM == null ? '—' : `${number(item.altitudeM)} m`}</td><td>${cropText || 'Sin declaración asociada recuperada'}</td></tr>`;
    }).join('');
    host.innerHTML = `<div class="territorial-stats"><article><span>Recintos intersectados</span><strong>${number(sigpac.recintosCount || 0)}</strong></article><article><span>Declaraciones de cultivo</span><strong>${number(sigpac.cropDeclarationsCount || 0)}</strong></article><article><span>Estado de consulta</span><strong>${esc(sigpac.status || '—')}</strong></article></div>
      ${rows ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>Referencia SIGPAC</th><th>Uso</th><th>Superficie oficial del recinto</th><th>Pendiente media</th><th>Altitud media</th><th>Cultivo declarado</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">No se han detectado recintos intersectados en los datos recuperados.</p>'}
      <p class="muted">Las superficies del recinto son las publicadas por SIGPAC y corresponden al recinto completo, no a la porción de intersección con la parcela catastral. La superficie de cultivo declarado se conserva separada. Los códigos de producto y uso no se traducen sin un catálogo oficial de campaña.</p>
      ${(sigpac.warnings || []).map(warning => `<p class="notice">${esc(warning)}</p>`).join('')}
      <div class="territorial-sources">${(sigpac.sources || []).map(source => renderSourceLine(source, true)).join('')}</div>`;
    host.hidden = false;
    status.textContent = sigpac.queriedAt ? `Consulta SIGPAC: ${new Date(sigpac.queriedAt).toLocaleString('es-ES')} · ${esc(sigpac.status)}` : 'Resultado SIGPAC guardado.';
    button.disabled = !currentGeometry;
  }

  async function loadPreTasacion(analysisId, baseWarnings = []) {
    const request = ++preTasacionRequest;
    const notice = document.querySelector('#pre-tasar-blocked-notice');
    const statusNode = document.querySelector('#pre-tasar-status');
    const warningsNode = document.querySelector('#analysis-warnings');
    notice.hidden = true;
    notice.textContent = '';
    statusNode.textContent = 'Comprobando los requisitos previos a la valoración…';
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
      statusNode.textContent = [validation.cee?.verification, validation.cee?.validUntil ? `Vigencia máxima calculada hasta ${validation.cee.validUntil}.` : null, validation.message].filter(Boolean).join(' ');
      statusNode.className = validation.ok ? 'analysis-status success' : 'analysis-status error';
    } catch (error) {
      if (request !== preTasacionRequest) return;
      statusNode.textContent = error.message;
      statusNode.className = 'analysis-status error';
    }
  }

  function renderTasacionAssumptionsSummary() {
    const tipo = document.querySelector('#tasacion-tipo').value;
    const finalidad = document.querySelector('#tasacion-finalidad').selectedOptions[0]?.textContent || 'No indicada';
    const estado = document.querySelector('#tasacion-estado-construccion').selectedOptions[0]?.textContent || 'No indicado';
    const cee = document.querySelector('#tasacion-cee').selectedOptions[0]?.textContent || 'No indicado';
    const fecha = document.querySelector('#tasacion-cee-fecha').value;
    const calificacionEnergia = document.querySelector('#tasacion-cee-calificacion-energia').value;
    const calificacionEmisiones = document.querySelector('#tasacion-cee-calificacion-emisiones').value;
    const ceeDetails = [cee, fecha ? `registro ${fecha}` : null, calificacionEnergia ? `consumo ${calificacionEnergia}` : null, calificacionEmisiones ? `emisiones ${calificacionEmisiones}` : null].filter(Boolean).join(' · ');
    document.querySelector('#tasacion-assumptions-summary').textContent = [
      `Tipo: ${tipo === 'urbano' ? 'Urbano' : 'Rural'}`,
      `Finalidad: ${finalidad}`,
      `Edificación: ${estado}`,
      `CEE (declaración pendiente de revisión documental): ${ceeDetails}`,
    ].join(' · ');
  }

  function renderAnalysis(payload) {
    currentLotId = null;
    document.querySelector('#analysis-result').classList.remove('lot-map-only');
    document.querySelector('#generate-analysis-report').hidden = false;
    document.querySelector('#lot-result').hidden = true;
    const data = payload.data || payload;
    currentAnalysisId = payload.id || null;
    const units = Array.isArray(data.cadastralUnits) ? data.cadastralUnits : [];
    const hasBuildings = (data.constructions || []).length > 0 || units.some(unit => Number(unit.yearBuilt) > 0);
    const initialAssumptions = data.initialAssumptions || {};
    document.querySelector('#tasacion-tipo').value = data.tipo_tasacion || (units[0]?.propertyType === 'UR' ? 'urbano' : 'rural');
    document.querySelector('#tasacion-finalidad').value = initialAssumptions.finalidad || 'hipotecaria';
    document.querySelector('#tasacion-estado-construccion').value = initialAssumptions.estadoConstruccion || (hasBuildings ? 'desconocido' : 'sin_edificacion');
    document.querySelector('#tasacion-cee').value = initialAssumptions.estadoCee || 'no_aportado';
    document.querySelector('#tasacion-cee-fecha').value = initialAssumptions.ceeFechaRegistro || '';
    document.querySelector('#tasacion-cee-calificacion-energia').value = initialAssumptions.ceeCalificacionEnergia || initialAssumptions.ceeCalificacion || '';
    document.querySelector('#tasacion-cee-calificacion-emisiones').value = initialAssumptions.ceeCalificacionEmisiones || initialAssumptions.ceeCalificacion || '';
    renderTasacionAssumptionsSummary();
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
      ['Naturaleza', primary.propertyType === 'UR' ? 'Urbana' : primary.propertyType === 'RU' ? 'Rústica' : primary.propertyType],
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
    if (currentAnalysisId) void loadPreTasacion(currentAnalysisId, data.warnings || []);
    currentGeometryKind = 'parcela_catastral';
    currentGeometrySource = 'Catastro INSPIRE WFS GetParcel; consulta descriptiva Catastro cuando corresponda';
    currentMemberAnalysisIds = payload.id ? [payload.id] : [];
    createMap(data.geometry, reference, area, place, primary.province);
    renderTerritorial(data.territorial || null);
    renderSigpac(data.sigpac || null);
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function updateLotSelection() {
    const count = selectedAnalysisIds.size;
    const label = document.querySelector('#lot-selection-count');
    const button = document.querySelector('#create-lot-button');
    if (label) label.textContent = `${count} análisis seleccionados · selecciona al menos 2`;
    if (button) button.disabled = count < 2;
  }

  async function loadRecent() {
    const body = document.querySelector('#recent-analyses');
    try {
      const response = await fetch('/api/cadastre/analyses', { credentials: 'same-origin' });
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
        const stamp = new Date(row.createdAt).toLocaleString('es-ES');
        return `<tr class="${isRepeat ? 'analysis-repeat-row' : 'analysis-group-row'}"><td><input type="checkbox" aria-label="Seleccionar análisis ${esc(row.referenceCatastral)}" data-select-analysis="${esc(row.id)}" ${selectedAnalysisIds.has(row.id) ? 'checked' : ''}></td><td><strong>${isRepeat ? '↳ ' : ''}${esc(row.referenceCatastral)}</strong><small class="muted">${row.tipoTasacion ? `Tipo: ${row.tipoTasacion === 'urbano' ? 'Urbano' : 'Rural'} · ` : ''}${isRepeat ? `Repetición ${position + 1} del mismo elemento` : group.length > 1 ? `${group.length} análisis de esta parcela` : 'Análisis'}</small></td><td>${esc([row.municipality, row.province].filter(Boolean).join(' · '))}</td><td>${row.areaM2 == null ? '—' : `${number(row.areaM2)} m²`}</td><td>${stamp}</td><td><button class="button small-button" type="button" data-open-analysis="${esc(row.id)}">Abrir</button></td></tr>`;
      }).join('') : '<tr><td colspan="6">Todavía no hay análisis guardados.</td></tr>';
      updateLotSelection();
    } catch (error) { body.innerHTML = `<tr><td colspan="6">${esc(error.message)}</td></tr>`; }
  }

  document.querySelector('#analyse-territory')?.addEventListener('click',async()=>{
    if(!currentAnalysisId)return;
    const button=document.querySelector('#analyse-territory');
    const status=document.querySelector('#territorial-status');
    button.disabled=true;status.textContent='Consultando MDT IGN y capas oficiales de espacios protegidos…';
    try{
      const response=await fetch(`/api/cadastre/analyses/${encodeURIComponent(currentAnalysisId)}/territorial`,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});
      const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.detail||'No se pudo completar el análisis territorial.');
      renderTerritorial(data);status.textContent+= ' · Resultados guardados en el expediente.';
    }catch(error){status.textContent=error.message;}finally{button.disabled=false;}
  });

  document.querySelector('#analyse-sigpac')?.addEventListener('click', async () => {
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
      renderSigpac(data);
      status.textContent += ' · Resultado guardado en el expediente.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    button.disabled = true;
    result.hidden = true;
    status.textContent = 'Consultando Catastro y cartografía INSPIRE…';
    status.className = 'analysis-status';
    try {
      const response = await fetch('/api/cadastre/analyses', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceCatastral: form.elements.referenceCatastral.value,
          tipo_tasacion: document.querySelector('#tasacion-tipo').value,
          initialAssumptions: {
            finalidad: document.querySelector('#tasacion-finalidad').value,
            estadoConstruccion: document.querySelector('#tasacion-estado-construccion').value,
            estadoCee: document.querySelector('#tasacion-cee').value,
            ceeFechaRegistro: document.querySelector('#tasacion-cee-fecha').value,
            ceeCalificacionEnergia: document.querySelector('#tasacion-cee-calificacion-energia').value,
            ceeCalificacionEmisiones: document.querySelector('#tasacion-cee-calificacion-emisiones').value,
          },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo completar el análisis.');
      status.textContent = 'Análisis guardado. Ya puedes consultar el relieve, las afecciones y SIGPAC.';
      status.className = 'analysis-status success';
      renderAnalysis(data);
      await loadRecent();
    } catch (error) {
      status.textContent = error.message;
      status.className = 'analysis-status error';
    } finally { button.disabled = false; }
  });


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
          tipo_tasacion: document.querySelector('#tasacion-tipo').value,
          initialAssumptions: {
            finalidad: document.querySelector('#tasacion-finalidad').value,
            estadoConstruccion: document.querySelector('#tasacion-estado-construccion').value,
            estadoCee: document.querySelector('#tasacion-cee').value,
            ceeFechaRegistro: document.querySelector('#tasacion-cee-fecha').value,
            ceeCalificacionEnergia: document.querySelector('#tasacion-cee-calificacion-energia').value,
            ceeCalificacionEmisiones: document.querySelector('#tasacion-cee-calificacion-emisiones').value,
          },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudieron guardar las hipótesis.');
      renderTasacionAssumptionsSummary();
      statusNode.textContent = 'Datos guardados. Actualizando la validación previa…';
      await loadPreTasacion(currentAnalysisId, data.data?.warnings || []);
      await loadRecent();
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
  batchForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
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
          if (typeof renderLot === 'function') renderLot(lot);
        }
      }
      await loadRecent();
      await loadLots();
    } catch (error) {
      batchStatus.textContent = error.message;
      batchStatus.className = 'analysis-status error';
    }
    finally { batchButton.disabled = false; }
  });

  async function loadLots() {
    const body = document.querySelector('#saved-lots');
    if (!body) return;
    try {
      const response = await fetch('/api/cadastre/lots', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('No se pudieron cargar los lotes.');
      const lots = await response.json();
      body.innerHTML = lots.length ? lots.map(lot => `<tr><td><strong>${esc(lot.name)}</strong></td><td>${lot.type === 'sigpac' ? 'SIGPAC' : 'Catastral'}</td><td>${number(lot.memberCount)}</td><td>${lot.areaM2 == null ? '—' : `${number(lot.areaM2)} m²`}</td><td>${new Date(lot.createdAt).toLocaleString('es-ES')}</td><td><button class="button small-button" type="button" data-open-lot="${esc(lot.id)}">Abrir</button></td></tr>`).join('') : '<tr><td colspan="6">Todavía no hay lotes creados.</td></tr>';
    } catch (error) { body.innerHTML = `<tr><td colspan="6">${esc(error.message)}</td></tr>`; }
  }

  function renderLot(lot) {
    currentLotId = lot.id;
    document.querySelector('#analysis-result').classList.add('lot-map-only');
    document.querySelector('#generate-analysis-report').hidden = true;
    currentGeometry = lot.geometry || null;
    currentAnalysisId = null;
    const panel = document.querySelector('#lot-result');
    panel.hidden = false;
    document.querySelector('#lot-result-name').textContent = lot.name;
    const unit = lot.type === 'sigpac' ? 'recintos SIGPAC' : 'parcelas catastrales';
    document.querySelector('#lot-result-description').textContent = `${unit} · ${lot.memberCount || lot.memberAnalysisIds?.length || 0} análisis de origen · geometrías unificadas`;
    document.querySelector('#lot-result-area').textContent = number(lot.areaM2);
    document.querySelector('#lot-result-members').textContent = lot.memberCount || lot.memberAnalysisIds?.length || 0;
    document.querySelector('#lot-result-geometry').textContent = lot.geometry?.type || 'No disponible';
    const membersHost = document.querySelector('#lot-members-summary');
    if (lot.type === 'sigpac' && lot.data?.recintos?.length) {
      membersHost.innerHTML = `<h3>Recintos incluidos en el lote</h3><div class="table-scroll"><table class="data-table"><thead><tr><th>Referencia SIGPAC</th><th>Uso</th><th>Superficie oficial</th><th>Pendiente</th><th>Altitud</th></tr></thead><tbody>${lot.data.recintos.map(item => `<tr><td>${esc(item.sigpacReference || item.id || '—')}</td><td>${esc(item.useCode || '—')}</td><td>${item.areaM2 == null ? '—' : `${number(item.areaM2)} m²`}</td><td>${item.slopePermille == null ? '—' : `${number(item.slopePermille)} ‰`}</td><td>${item.altitudeM == null ? '—' : `${number(item.altitudeM)} m`}</td></tr>`).join('')}</tbody></table></div>`;
    } else {
      membersHost.innerHTML = `<h3>Referencias catastrales incluidas</h3><p class="muted">${(lot.data?.sourceReferences || []).map(esc).join(' · ') || 'No hay referencias disponibles.'}</p>`;
    }
    if (lot.data?.warnings?.length) membersHost.innerHTML += lot.data.warnings.map(warning => `<p class="notice">${esc(warning)}</p>`).join('');
    if (lot.data?.sourceProvenanceWarning) membersHost.innerHTML += `<p class="notice">${esc(lot.data.sourceProvenanceWarning)}</p>`;
    const lotSourceHost = document.querySelector('#lot-source-list');
    lotSourceHost.innerHTML = (lot.data?.sources || lot.sources || []).map(source => renderSourceLine(source)).join('') || '<p class="muted">No se han podido recuperar fuentes registradas para los análisis de origen.</p>';
    document.querySelector('#lot-territorial-status').textContent = lot.territorial?.queriedAt ? `Análisis territorial guardado: ${new Date(lot.territorial.queriedAt).toLocaleString('es-ES')}` : 'El lote está listo para analizarse como una única unidad.';
    if (lot.territorial) {
      renderTerritorial(lot.territorial);
      const sourceSummary = document.querySelector('#territorial-summary');
      const lotSummary = document.querySelector('#lot-territorial-summary');
      lotSummary.innerHTML = sourceSummary.innerHTML;
      lotSummary.hidden = false;
    } else {
      document.querySelector('#lot-territorial-summary').hidden = true;
    }
    result.hidden = false;
    document.querySelector('#result-reference').textContent = lot.name;
    document.querySelector('#result-area').textContent = number(lot.areaM2);
    currentGeometryKind = lot.type === 'sigpac' ? 'lote_sigpac' : 'lote_catastral';
    currentGeometrySource = lot.type === 'sigpac'
      ? 'FEGA SIGPAC OGC API Features · recintos disueltos por referencia SIGPAC compuesta'
      : 'Catastro INSPIRE WFS GetParcel · unión geométrica de parcelas seleccionadas';
    currentMemberAnalysisIds = lot.memberAnalysisIds || lot.data?.sourceAnalysisIds || [];
    createMap(lot.geometry, lot.name, lot.areaM2, `${lot.memberCount || lot.memberAnalysisIds?.length || 0} elementos agrupados`, lot.data?.sourceProvinces?.join(', ') || null);
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function generatePdfReport(kind) {
    const isLot = kind === 'lot';
    if (!isLot && currentLotId) return;
    if (isLot && !currentLotId) {
      window.alert('Primero abre un lote para generar su informe.');
      return;
    }
    const title = isLot
      ? document.querySelector('#lot-result-name')?.textContent || 'Lote conjunto'
      : document.querySelector('#result-reference')?.textContent || 'Análisis catastral';
    const selectors = isLot ? ['#lot-result', '#map-panel'] : ['#analysis-result'];
    const sections = selectors.map(selector => {
      const source = document.querySelector(selector);
      if (!source || source.hidden) return '';
      const clone = source.cloneNode(true);
      clone.removeAttribute('hidden');
      clone.querySelectorAll('button, .leaflet-control-container, .map-actions').forEach(node => node.remove());
      clone.querySelectorAll('[hidden]').forEach(node => node.remove());
      return clone.outerHTML;
    }).filter(Boolean).join('');
    if (!sections) {
      window.alert('Primero realiza o abre un análisis para generar su informe.');
      return;
    }
    const reportWindow = window.open('', '_blank');
    if (!reportWindow) {
      window.alert('El navegador ha bloqueado la ventana del informe. Permite las ventanas emergentes para este sitio e inténtalo de nuevo.');
      return;
    }
    const generatedAt = new Date().toLocaleString('es-ES');
    reportWindow.document.open();
    reportWindow.document.write(`<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/assets/vendor/leaflet/leaflet.css">
<title>Informe · ${esc(title)}</title>
<style>
@page{size:A4;margin:16mm}
*{box-sizing:border-box}body{margin:0;color:#24352d;font:10pt/1.5 Arial,sans-serif}
header{padding:0 0 14px;border-bottom:2px solid #315545;margin-bottom:20px}
header .brand{font-size:9pt;letter-spacing:.14em;font-weight:700;color:#315545}
header h1{font:26pt Georgia,serif;margin:12px 0 4px;overflow-wrap:anywhere}
header p{margin:0;color:#68746e;font-size:9pt}
h2,h3{color:#24352d}h2{font:18pt Georgia,serif}h3{font-size:12pt}
.panel,.stat{break-inside:avoid;border:1px solid #dce4dd;padding:12px;margin:12px 0;background:#fff}
.stat-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.stat strong{display:block;font:19pt Georgia,serif;margin:8px 0 3px;color:#24352d}
.analysis-columns{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.detail-list{display:grid;grid-template-columns:1fr 1fr;gap:9px}
.detail-list dt{font-size:7pt;text-transform:uppercase;color:#68746e}
.detail-list dd{margin:3px 0;font-weight:700}
.data-table{width:100%;border-collapse:collapse;font-size:8pt}
.data-table th,.data-table td{padding:6px;border-bottom:1px solid #dce4dd;text-align:left;vertical-align:top}
.data-table th{background:#eef2ed;font-size:7pt;text-transform:uppercase}
.territorial-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
.territorial-stats article{border:1px solid #dce4dd;padding:8px}
.territorial-stats article span,.muted,.map-attribution{color:#68746e}
.affection-maps{margin:18px 0}.affection-map{margin:12px 0 18px;padding:10px;border:1px solid #dce4dd;break-inside:avoid}.affection-map figcaption{font-weight:700;margin-bottom:8px}.affection-map svg{display:block;width:100%;height:auto;max-height:420px;background:#f2f5f1}.affection-legend{display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:8px;font-size:8pt}.affection-legend span{display:inline-flex;align-items:center;gap:5px}.affection-legend i{width:10px;height:10px;display:inline-block;border:1px solid #555}.affection-map-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.affection-map-grid .affection-map{margin:0}.affection-map-grid .affection-map svg{max-height:260px}.affection-map-grid .affection-legend{font-size:7pt}
#parcel-map{height:330px!important;width:100%;border:1px solid #dce4dd}
.leaflet-container{font:inherit}
.source-actions a{display:none}
a{color:#315545;text-decoration:none}
footer{border-top:1px solid #dce4dd;margin-top:24px;padding-top:8px;color:#68746e;font-size:8pt}
@media print{.panel,.stat,.affection-map{break-inside:avoid}.data-table tr{break-inside:avoid}.affection-map-grid{grid-template-columns:1fr 1fr}.affection-map svg{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
</style></head><body>
<header><div class="brand">ANÁLISIS TERRITORIAL · TECNOLOGÍA ALCALÁ</div><h1>Informe técnico catastral</h1><p>${esc(title)} · Generado el ${esc(generatedAt)}</p></header>
${sections}
<footer>Informe generado a partir de los datos disponibles en la plataforma. Las fuentes y fechas de consulta se muestran en cada apartado cuando están disponibles. Este documento no sustituye certificaciones catastrales ni informes administrativos oficiales.</footer>
</body></html>`);
    reportWindow.document.close();
    window.setTimeout(() => {
      reportWindow.focus();
      reportWindow.print();
    }, 1800);
  }

  document.querySelector('#generate-analysis-report')?.addEventListener('click', () => generatePdfReport('analysis'));
  document.querySelector('#generate-lot-report')?.addEventListener('click', () => generatePdfReport('lot'));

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
      renderLot(data);
    } catch (error) { status.textContent = error.message; status.className = 'analysis-status error'; }
    finally { button.disabled = selectedAnalysisIds.size < 2; }
  });

  document.querySelector('#saved-lots')?.addEventListener('click', async event => {
    const button = event.target.closest('[data-open-lot]');
    if (!button) return;
    button.disabled = true;
    try {
      const response = await fetch(`/api/cadastre/lots/${encodeURIComponent(button.dataset.openLot)}`, { credentials: 'same-origin' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo abrir el lote.');
      renderLot(data);
    } catch (error) { document.querySelector('#lot-status').textContent = error.message; }
    finally { button.disabled = false; }
  });

  document.querySelector('#analyse-lot-territory')?.addEventListener('click', async () => {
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
      status.textContent = 'Análisis territorial del lote completo guardado.';
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });

  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-open-analysis]');
    if (!button) return;
    button.disabled = true;
    try {
      const response = await fetch(`/api/cadastre/analyses/${encodeURIComponent(button.dataset.openAnalysis)}`, { credentials: 'same-origin' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo abrir el análisis.');
      renderAnalysis({ id: data.id, referenceCatastral: data.referenceCatastral, data: data.data });
    } catch (error) { status.textContent = error.message; status.className = 'analysis-status error'; }
    finally { button.disabled = false; }
  });

  loadRecent();
  loadLots();
});


[executed on device: easyoanel (d1712518-f8ff-4227-b73a-6617caae72f6)]