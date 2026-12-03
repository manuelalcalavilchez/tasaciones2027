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
  let currentAnalysisId = null;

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

  function renderSourceLine(source = {}) {
    const status = source.status || 'consultado';
    const accessed = source.accessedAt ? ` · Acceso: ${new Date(source.accessedAt).toLocaleString('es-ES')}` : '';
    return `<span>${esc(source.name || 'Fuente externa')} · ${esc(source.service || 'Servicio')} · ${esc(status)}${esc(accessed)}</span><div class="source-actions">${sourceServiceLink(source)}<a href="${sourceDocHref(source)}">Origen y método</a></div>${source.warning ? `<small class="source-warning">${esc(source.warning)}</small>` : ''}`;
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
    return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xmlEscape(reference)}</name><Placemark><name>${xmlEscape(reference)}</name><description>Geometría catastral INSPIRE · ${xmlEscape(currentPlace || '')}</description>${body}</Placemark></Document></kml>`;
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
      layers: 'OI.OrthoimageCoverage', format: 'image/png', transparent: false, version: '1.3.0', maxZoom: 23, attribution: '© IGN/CNIG · PNOA',
    });
    const ignRaster = L.tileLayer.wms('https://www.ign.es/wms-inspire/mapa-raster', {
      layers: 'mtn_rasterizado', format: 'image/png', transparent: false, version: '1.3.0', maxZoom: 23, attribution: '© IGN',
    });
    const esri = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxNativeZoom: 18, maxZoom: 23, attribution: 'Tiles © Esri',
    });
    const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxNativeZoom: 19, maxZoom: 23, attribution: '© OpenStreetMap contributors',
    });
    const ignBase = L.tileLayer('https://www.ign.es/wmts/ign-base?layer=IGNBaseTodo&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/jpeg&TileMatrix={z}&TileCol={x}&TileRow={y}', {
      maxNativeZoom: 19, maxZoom: 23, attribution: '© IGN',
    });
    const baseLayers = { 'Ortofoto PNOA actual': pnoa, 'IGN mapa raster': ignRaster, 'Satélite Esri': esri, 'IGN Base': ignBase, 'OpenStreetMap': osm };
    const overlays = {
      'Red Natura 2000 · MITECO 2024': L.tileLayer.wms('https://iepnb.gob.es/geoserver/RN2000/wms', { layers: 'RN2000:rn2000_2024', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.75, attribution: '© MITECO · IEPNB' }),
      'Vías pecuarias clasificadas · 2024': L.tileLayer.wms('https://iepnb.gob.es/geoserver/vias_pecuarias/wms', { layers: 'vias_pecuarias:rgvp_2024', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.8, attribution: '© MITECO · Red General de Vías Pecuarias' }),
      'Dominio público hidráulico deslindado': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:DPH_Deslindado', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.8, attribution: '© MITECO · SNCZI' }),
      'Dominio público hidráulico estimado': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:DPH_Estimado', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · SNCZI' }),
      'Zona de flujo preferente': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:ZI_Laminas_ZFP', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.75, attribution: '© MITECO · SNCZI' }),
      'Inundación fluvial · T=10 años': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:Zi_laminas_q10', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · SNCZI' }),
      'Inundación fluvial · T=50 años': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:Zi_laminas_q50', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · SNCZI' }),
      'Inundación fluvial · T=100 años': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:Zi_laminas_q100', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · SNCZI' }),
      'Inundación fluvial · T=500 años': L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/wms', { layers: 'agua:Zi_laminas_q500', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · SNCZI' }),
      'Espacios naturales protegidos · MITECO 2024': L.tileLayer.wms('https://iepnb.gob.es/geoserver/ENP/wms', { layers: 'ENP:enp_2024', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.7, attribution: '© MITECO · IEPNB' }),
      'Incendios forestales · frecuencia 1996–2005': L.tileLayer.wms('https://iepnb.gob.es/geoserver/incendios_forestales/wms', { layers: 'frec_incend_1996_2005', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.7, attribution: '© MITECO · IEPNB' }),
      'Incendios forestales · frecuencia 2006–2015': L.tileLayer.wms('https://iepnb.gob.es/geoserver/incendios_forestales/wms', { layers: 'frec_incend_2006_2015', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.7, attribution: '© MITECO · IEPNB' }),
      'Erosión laminar': L.tileLayer.wms('https://iepnb.gob.es/geoserver/INES/wms', { layers: 'ErosionLaminarNiveles', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · INES' }),
      'Erosión eólica': L.tileLayer.wms('https://iepnb.gob.es/geoserver/INES/wms', { layers: 'ErosionEolica', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · INES' }),
      'Erosión potencial': L.tileLayer.wms('https://iepnb.gob.es/geoserver/INES/wms', { layers: 'ErosionPotencialNiveles', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · INES' }),
      'Movimientos en masa': L.tileLayer.wms('https://iepnb.gob.es/geoserver/INES/wms', { layers: 'MovimientosMasa', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · INES' }),
      'Cárcavas': L.tileLayer.wms('https://iepnb.gob.es/geoserver/INES/wms', { layers: 'carcavas', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.65, attribution: '© MITECO · INES' }),
      'Recintos SIGPAC · FEGA': L.tileLayer.wms('https://sigpac-hubcloud.es/wms', { layers: 'AU.Sigpac:recinto', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.8, attribution: '© FEGA · SIGPAC · CC BY 4.0' }),
      'Cultivo declarado SIGPAC · FEGA': L.tileLayer.wms('https://sigpac-hubcloud.es/wms', { layers: 'AU.Sigpac:cultivo_declarado', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.8, attribution: '© FEGA · SIGPAC · CC BY 4.0' }),
      'Cartografía catastral': L.tileLayer.wms('https://ovc.catastro.meh.es/Cartografia/WMS/ServidorWMS.aspx', { layers: 'Catastro', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.9, attribution: '© Dirección General del Catastro' }),
      'Sistema de Información Urbana': L.tileLayer.wms('https://mapas.fomento.gob.es/arcgis/services/SIU/Servicios_OGC/MapServer/WMSServer', { layers: 'OGC_Clases_Suelo', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.7, attribution: '© Sistema de Información Urbana' }),
    };
    const normalizedProvince = String(province || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const provinceNames = normalizedProvince.split(/[\/,]/).map((part) => part.trim());
    if (provinceNames.some((part) => ['alicante', 'alacant', 'castellon', 'castello', 'valencia'].includes(part))) {
      overlays['GVA · Clasificación'] = L.tileLayer.wms('https://terramapas.icv.gva.es/0702_Planeamiento', { layers: 'Planeamiento.Clasificacion', format: 'image/png', transparent: true, version: '1.3.0', opacity: 0.7, attribution: '© Institut Cartogràfic Valencià' });
      overlays['GVA · Zonificación'] = L.tileLayer.wms('https://terramapas.icv.gva.es/0702_Planeamiento', { layers: 'Planeamiento.Zonificacion', format: 'image/png', transparent: true, version: '1.3.0', opacity: 0.7, attribution: '© Institut Cartogràfic Valencià' });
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
    const feature = { type: 'Feature', geometry: currentGeometry, properties: { referenceCatastral: currentReference, municipality: currentPlace, areaM2: currentArea, generatedAt: new Date().toISOString(), source: 'Catastro INSPIRE WFS GetParcel' } };
    downloadFile(`parcela-${currentReference}.geojson`, JSON.stringify(feature, null, 2), 'application/geo+json;charset=utf-8');
  }

  function exportKML() {
    if (!currentGeometry) return;
    downloadFile(`parcela-${currentReference}.kml`, geometryToKml(currentGeometry, currentReference), 'application/vnd.google-earth.kml+xml;charset=utf-8');
  }

  document.querySelector('#export-geojson')?.addEventListener('click', exportGeoJSON);
  document.querySelector('#export-kml')?.addEventListener('click', exportKML);
  historySelect?.addEventListener('change', () => {
    if (!mapInstance) return;
    if (historicalLayer) { mapInstance.removeLayer(historicalLayer); historicalLayer = null; }
    if (historySelect.value) {
      historicalLayer = window.L.tileLayer.wms('https://www.ign.es/wms/pnoa-historico', {
        layers: historySelect.value, format: 'image/jpeg', transparent: false, version: '1.1.1', maxZoom: 23, attribution: '© IGN/CNIG · PNOA histórico',
      }).addTo(mapInstance);
    }
  });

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
    host.innerHTML=`<div class="territorial-stats">${terrainCards.map(([label,value])=>`<article><span>${esc(label)}</span><strong>${esc(value)}</strong></article>`).join('')}</div><div class="territorial-protection"><h3>Afecciones ambientales, hidráulicas y pecuarias</h3><p class="muted">${esc(protectionMessage)}</p>${protectedRows.length?`<div class="table-scroll"><table class="data-table"><thead><tr><th>Tipo de afección</th><th>Elemento / espacio</th><th>Ámbito</th><th>Superficie oficial</th><th>Año</th></tr></thead><tbody>${protectedRows.map(x=>`<tr><td>${esc(x.category)}</td><td><strong>${esc(x.name||'—')}</strong><br><small>${esc(x.reference||'')}</small></td><td>${esc(x.scope||'—')}</td><td>${x.areaHa==null?'—':`${number(x.areaHa)} ha`}</td><td>${esc(x.designationYear||'—')}</td></tr>`).join('')}</tbody></table></div>`:''}<div class="territorial-sources">${(protectedAreas.layers||[]).map(x=>`<div>${renderSourceLine({...x.source,status:x.status,warning:x.warning||`${x.candidateCount} entidades candidatas`})}</div>`).join('')}<div>${renderSourceLine({...terrain.source,status:terrain.status,warning:[terrain.warning,terrain.source?.metadataWarning].filter(Boolean).join(' · ')})}</div></div></div>`;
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
      <div class="territorial-sources">${(sigpac.sources || []).map(source => `<div>${renderSourceLine(source)}${source.license ? `<small>Licencia indicada: ${esc(source.license)}</small>` : ''}</div>`).join('')}</div>`;
    host.hidden = false;
    status.textContent = sigpac.queriedAt ? `Consulta SIGPAC: ${new Date(sigpac.queriedAt).toLocaleString('es-ES')} · ${esc(sigpac.status)}` : 'Resultado SIGPAC guardado.';
    button.disabled = !currentGeometry;
  }

  function renderAnalysis(payload) {
    const data = payload.data || payload;
    currentAnalysisId = payload.id || null;
    const units = Array.isArray(data.cadastralUnits) ? data.cadastralUnits : [];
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
    document.querySelector('#source-list').innerHTML = (data.sources || []).map((source) => `<article><strong>${esc(source.name)}</strong>${renderSourceLine(source)}</article>`).join('') || '<p class="muted">No hay fuentes registradas.</p>';
    document.querySelector('#construction-rows').innerHTML = constructions.length ? constructions.map((item) => `<tr><td>${esc(item.use)}</td><td>${esc(item.typology)}</td><td>${item.surfaceM2 == null ? '—' : `${number(item.surfaceM2)} m²`}</td></tr>`).join('') : '<tr><td colspan="3">Sin unidades constructivas devueltas por Catastro.</td></tr>';
    document.querySelector('#subparcel-rows').innerHTML = subparcels.length ? subparcels.map((item) => `<tr><td>${esc(item.code)}</td><td>${esc([item.cadastralClassification, item.crop].filter(Boolean).join(' · '))}</td><td>${esc(item.productiveIntensity)}</td><td>${item.surfaceM2 == null ? '—' : `${number(item.surfaceM2)} m²`}</td></tr>`).join('') : '<tr><td colspan="4">Sin subparcelas devueltas por Catastro.</td></tr>';
    const warnings = document.querySelector('#analysis-warnings');
    if (data.warnings?.length) { warnings.hidden = false; warnings.textContent = data.warnings.join(' '); } else { warnings.hidden = true; }
    result.hidden = false;
    createMap(data.geometry, reference, area, place, primary.province);
    renderTerritorial(data.territorial || null);
    renderSigpac(data.sigpac || null);
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function loadRecent() {
    const body = document.querySelector('#recent-analyses');
    try {
      const response = await fetch('/api/cadastre/analyses', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('No se pudo cargar el historial.');
      const rows = await response.json();
      body.innerHTML = rows.length ? rows.map((row) => `<tr><td><strong>${esc(row.referenceCatastral)}</strong></td><td>${esc([row.municipality, row.province].filter(Boolean).join(' · '))}</td><td>${row.areaM2 == null ? '—' : `${number(row.areaM2)} m²`}</td><td>${new Date(row.createdAt).toLocaleDateString('es-ES')}</td><td><button class="button small-button" type="button" data-open-analysis="${esc(row.id)}">Abrir</button></td></tr>`).join('') : '<tr><td colspan="5">Todavía no hay análisis guardados.</td></tr>';
    } catch (error) { body.innerHTML = `<tr><td colspan="5">${esc(error.message)}</td></tr>`; }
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
        body: JSON.stringify({ referenceCatastral: form.elements.referenceCatastral.value }),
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


  document.querySelector('#batch-file')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) { document.querySelector('#batch-status').textContent = 'El archivo supera el límite de 1 MB.'; event.target.value = ''; return; }
    document.querySelector('#batch-references').value = await file.text();
    document.querySelector('#batch-status').textContent = `Archivo cargado: ${file.name}`;
  });

  const batchForm = document.querySelector('#batch-form');
  batchForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const batchButton = document.querySelector('#batch-button');
    const batchStatus = document.querySelector('#batch-status');
    const batchResults = document.querySelector('#batch-results');
    const batchInput = document.querySelector('#batch-references');
    const references = [...new Set(batchInput.value.split(/[\s,;]+/).map(value => value.trim().toUpperCase()).filter(Boolean))];
    batchResults.hidden = true;
    if (!references.length) {
      batchStatus.textContent = 'Escribe o carga al menos una referencia catastral antes de procesar el lote.';
      batchStatus.className = 'muted error';
      batchInput.focus();
      return;
    }
    if (references.length > 20) {
      batchStatus.textContent = `Has introducido ${references.length} referencias distintas. El máximo es 20 por lote; divide el archivo en varios lotes.`;
      batchStatus.className = 'muted error';
      batchInput.focus();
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
      batchStatus.textContent = `${data.created} creados · ${data.duplicates} duplicados · ${data.errors} errores · ${data.total} referencias`;
      batchResults.hidden = false;
      batchResults.innerHTML = `<table class="data-table"><thead><tr><th>Referencia</th><th>Resultado</th><th>Detalle</th></tr></thead><tbody>${data.results.map(item => `<tr><td>${esc(item.reference)}</td><td>${esc(item.status)}</td><td>${esc(item.municipality || item.detail || item.analysisId || '—')}</td></tr>`).join('')}</tbody></table>`;
      await loadRecent();
    } catch (error) {
      batchStatus.textContent = error.message;
      batchStatus.className = 'muted error';
    }
    finally { batchButton.disabled = false; }
  });

  document.querySelector('#recent-analyses').addEventListener('click', async (event) => {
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
});
