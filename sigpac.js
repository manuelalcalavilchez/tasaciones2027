import { productos, usos } from './catalogos-agrarios.js';
import { geometryBbox, geometriesIntersect, relacionGeometrica, geometryAreaM2 } from './territorial.js';
import { setTimeout as delay } from 'node:timers/promises';

const API_BASE = 'https://sigpac-hubcloud.es/ogcapi';
const USER_AGENT = 'TerritorialAnalysisPlatform/1.0 (+https://tecnologiaalcala.com)';
const MAX_PAGES = 3;
const PAGE_SIZE = 1000;
const MAX_FEATURES = 3000;
const MAX_BYTES = 8 * 1024 * 1024;
const RECINFO_BASE = 'https://sigpac-hubcloud.es/servicioconsultassigpac/query/recinfo/';
const RECINFO_DOC = 'https://sigpac-hubcloud.es/html/csp/consultas/codigoSigPac.html';
const RECINFO_CONCURRENCY = 4;
const RECINFO_TIMEOUT_MS = 6000;
const RECINFO_BUDGET_MS = 15000;
const RECINFO_CACHE_TTL_MS = 30 * 60 * 1000;
const RECINFO_CACHE_MAX = 4000;
const recinfoCache = new Map();
const recinfoInFlight = new Map();
let activeRecinfo = 0;
let recinfoResumeAt = 0;
export const TOLERANCIA_SOLAPE_M2 = 1;

const FEGA_ATOM_URL = 'https://www.fega.gob.es/atom/es.fega.sigpac.xml';
const FEGA_RECINTOS_MODEL_URL = 'https://sigpac-hubcloud.es/html/sdsigpac/modelos/recintos-SIGPAC.html';
const FEGA_CROPS_MODEL_URL = 'https://sigpac-hubcloud.es/html/sdsigpac/modelos/cultivos-declarados-SIGPAC.html';
const FEGA_MVT_DOC_URL = 'https://sigpac-hubcloud.es/html/mvt/descServicio.html';
const MVT_BASE = 'https://sigpac-hubcloud.es/mvt';
const MVT_ZOOM = 15;
const MAX_MVT_TILES = 12;
const MVT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const mvtTileCache = new Map();
const mvtTileInFlight = new Map();
const FEGA_METADATA_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let fegaCampaignMetadataCache = null;
let fegaCampaignMetadataCacheExpiresAt = 0;
let fegaCampaignMetadataInFlight = null;
export function parseFegaCampaignFeed(xml) {
  const feedUpdated = xml.match(/<updated>\s*([^<]+)\s*<\/updated>/i)?.[1]?.trim() || null;
  const datasets = {};
  for (const match of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)) {
    const entry = match[1];
    const title = entry.match(/<title>\s*([^<]+)\s*<\/title>/i)?.[1]?.trim() || '';
    const updatedAt = entry.match(/<updated>\s*([^<]+)\s*<\/updated>/i)?.[1]?.trim() || null;
    const enclosure = entry.match(/<link\b(?=[^>]*\brel=["']enclosure["'])[^>]*\bhref=["']([^"']+)["'][^>]*\/?\s*>/i)?.[1] || null;
    const recinto = title.match(/Recintos SIGPAC de (\d{4})/i);
    const crops = title.match(/Cultivo declarado SIGC de (\d{4})/i);
    if (recinto) {
      const year = Number(recinto[1]);
      if (!datasets.recintos || year > datasets.recintos.campaignYear) datasets.recintos = { campaignYear: year, updatedAt, feedUrl: enclosure || ('https://www.fega.gob.es/atom/es.fega.sigpac.rec.' + year + '.xml') };
    }
    if (crops) {
      const year = Number(crops[1]);
      if (!datasets.cultivoDeclarado || year > datasets.cultivoDeclarado.campaignYear) datasets.cultivoDeclarado = { campaignYear: year, updatedAt, feedUrl: enclosure || ('https://www.fega.gob.es/atom/es.fega.sigpac.cd.' + year + '.xml') };
    }
  }
  return { feedUrl: FEGA_ATOM_URL, feedUpdated, datasets, license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', attribution: 'Fondo Español de Garantía Agraria (FEGA) — autor y propietario de la información.' };
}

export function parseFegaDatasetFeed(xml) {
  const updatedAt = xml.match(/<updated>\s*([^<]+)\s*<\/updated>/i)?.[1]?.trim() || null;
  for (const match of xml.matchAll(/<link\b([^>]*)\/?\s*>/gi)) {
    const attrs = match[1];
    const rel = attrs.match(/\brel=["']([^"']+)["']/i)?.[1] || '';
    const type = attrs.match(/\btype=["']([^"']+)["']/i)?.[1] || '';
    const href = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1] || null;
    if (rel === 'enclosure' && type.toLowerCase().includes('geopackage') && href) return { updatedAt, downloadIndexUrl: href, format: 'GeoPackage ZIP' };
  }
  return { updatedAt, downloadIndexUrl: null, format: null };
}

async function fetchFegaDatasetFeed(dataset) {
  const feed = new URL(dataset.feedUrl);
  if(feed.origin!=='https://www.fega.gob.es' || !feed.pathname.startsWith('/atom/')) throw Error('Distribución FEGA no reconocida');
  const response = await fetch(dataset.feedUrl, {redirect:'error', headers: { 'User-Agent': USER_AGENT, Accept: 'application/atom+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('FEGA dataset feed HTTP ' + response.status);
  const xml = await response.text();
  if (Buffer.byteLength(xml, 'utf8') > MAX_BYTES || !/<feed\b/i.test(xml)) throw new Error('El feed de distribución FEGA no es válido.');
  return { ...dataset, ...parseFegaDatasetFeed(xml) };
}

async function loadFegaCampaignMetadata() {
  const response = await fetch(FEGA_ATOM_URL, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/atom+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('FEGA Atom HTTP ' + response.status);
  const xml = await response.text();
  if (Buffer.byteLength(xml, 'utf8') > MAX_BYTES || !/<feed\b/i.test(xml)) throw new Error('El catálogo Atom de FEGA no ha devuelto un feed válido.');
  const metadata = parseFegaCampaignFeed(xml);
  if (!metadata.datasets.recintos || !metadata.datasets.cultivoDeclarado) throw new Error('El catálogo FEGA no identifica ambas campañas SIGPAC.');
  const datasets = await Promise.all([
    fetchFegaDatasetFeed(metadata.datasets.recintos),
    fetchFegaDatasetFeed(metadata.datasets.cultivoDeclarado),
  ]);
  return { ...metadata, datasets: { recintos: datasets[0], cultivoDeclarado: datasets[1] } };
}

async function fetchFegaCampaignMetadata() {
  if (fegaCampaignMetadataCache && Date.now() < fegaCampaignMetadataCacheExpiresAt) return fegaCampaignMetadataCache;
  if (fegaCampaignMetadataInFlight) return fegaCampaignMetadataInFlight;
  fegaCampaignMetadataInFlight = loadFegaCampaignMetadata();
  try {
    fegaCampaignMetadataCache = await fegaCampaignMetadataInFlight;
    fegaCampaignMetadataCacheExpiresAt = Date.now() + FEGA_METADATA_CACHE_TTL_MS;
    return fegaCampaignMetadataCache;
  } finally {
    fegaCampaignMetadataInFlight = null;
  }
}

function clearFegaCampaignMetadataCache() {
  fegaCampaignMetadataCache = null;
  fegaCampaignMetadataCacheExpiresAt = 0;
  fegaCampaignMetadataInFlight = null;
}

function lonLatToMvtTile(lon, lat, zoom = MVT_ZOOM) {
  const n = 2 ** zoom;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const radians = clampedLat * Math.PI / 180;
  const x = Math.floor((lon + 180) / 360 * n);
  const y = Math.floor((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2 * n);
  return { x: Math.max(0, Math.min(n - 1, x)), y: Math.max(0, Math.min(n - 1, y)) };
}

async function fetchMvtTile(z, x, y) {
  const key = z + '/' + x + '/' + y;
  const cached = mvtTileCache.get(key);
  if (cached && Date.now() < cached.expiresAt) return cached.properties;
  if (mvtTileInFlight.has(key)) return mvtTileInFlight.get(key);
  const request = (async () => {
    const url = MVT_BASE + '/recinto@3857@geojson/' + z + '/' + x + '/' + y + '.geojson';
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/geo+json, application/json' },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error('SIGPAC MVT HTTP ' + response.status + ' en tile ' + key);
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) throw new Error('Tile SIGPAC MVT demasiado grande: ' + key);
    const payload = JSON.parse(text);
    if (!Array.isArray(payload.features)) throw new Error('Tile SIGPAC MVT sin colección de entidades: ' + key);
    const properties = payload.features.map(feature => feature?.properties || {}).filter(item => Object.keys(item).length);
    if(mvtTileCache.size>=48) mvtTileCache.delete(mvtTileCache.keys().next().value);
    mvtTileCache.set(key, { properties, expiresAt: Date.now() + MVT_CACHE_TTL_MS });
    while (mvtTileCache.size > 512) mvtTileCache.delete(mvtTileCache.keys().next().value);
    return properties;
  })();
  mvtTileInFlight.set(key, request);
  try {
    return await request;
  } finally {
    mvtTileInFlight.delete(key);
  }
}

async function fetchMvtRecintoAttributes(parcelGeometry) {
  const bbox = geometryBbox(parcelGeometry);
  const northWest = lonLatToMvtTile(bbox[0], bbox[3]);
  const southEast = lonLatToMvtTile(bbox[2], bbox[1]);
  const padding = 0;
  const tileLimit = 2 ** MVT_ZOOM - 1;
  const minX = Math.max(0, Math.min(northWest.x, southEast.x) - padding);
  const maxX = Math.min(tileLimit, Math.max(northWest.x, southEast.x) + padding);
  const minY = Math.max(0, Math.min(northWest.y, southEast.y) - padding);
  const maxY = Math.min(tileLimit, Math.max(northWest.y, southEast.y) + padding);
  const tileCount=(maxX-minX+1)*(maxY-minY+1);
  if(tileCount>MAX_MVT_TILES) return {status:'partial',attributes:new Map(),tileCount,warning:'Extensión superior al límite de consulta MVT.'};
  const tiles = [];
  for (let x = minX; x <= maxX; x += 1) for (let y = minY; y <= maxY; y += 1) tiles.push({ x, y });
  if (!tiles.length || tiles.length > MAX_MVT_TILES) {
    return { status: 'partial', attributes: new Map(), tileCount: tiles.length, warning: 'La extensión requiere ' + tiles.length + ' tiles MVT; el máximo permitido es ' + MAX_MVT_TILES + '.' };
  }
  const results = await Promise.allSettled(tiles.map(tile => fetchMvtTile(MVT_ZOOM, tile.x, tile.y)));
  const attributes = new Map();
  const failures = [];
  for (let index = 0; index < results.length; index += 1) {
    const result = results[index];
    if (result.status === 'rejected') {
      failures.push(result.reason?.message || 'Error MVT desconocido');
      continue;
    }
    for (const properties of result.value) {
      const key = sigpacKey(properties);
      if (!key) continue;
      attributes.set(key, {
        uso_sigpac: firstValue(properties, ['uso_sigpac']),
        pendiente_media: firstValue(properties, ['pendiente_media']),
        altitud: firstValue(properties, ['altitud']),
        coef_regadio: firstValue(properties, ['coef_regadio']),
        incidencias: firstValue(properties, ['incidencias']),
        region: firstValue(properties, ['region']),
      });
    }
  }
  return {
    status: failures.length ? 'partial' : 'ok',
    attributes,
    tileCount: tiles.length,
    matchedFeatureCount: attributes.size,
    warning: failures.length ? failures.join('; ') : null,
  };
}

function clearSigpacMvtCache() {
  mvtTileCache.clear();
  mvtTileInFlight.clear();
}

function mvtSourceRecord(status, accessedAt, campaignMetadata, warning = null) {
  const dataset = campaignMetadata?.datasets?.recintos;
  return {
    name: 'SIGPAC — atributos de recintos MVT',
    service: 'MVT GeoJSON tiles · enriquecimiento de uso, pendiente, altitud y regadío',
    url: MVT_BASE + '/recinto@3857@geojson/{z}/{x}/{y}.geojson',
    officialPublisher: 'Fondo Español de Garantía Agraria (FEGA)',
    officialFeedUrl: FEGA_ATOM_URL,
    officialDatasetFeedUrl: dataset?.feedUrl || null,
    modelUrl: FEGA_RECINTOS_MODEL_URL,
    documentationUrl: FEGA_MVT_DOC_URL,
    campaignYear: dataset?.campaignYear ?? null,
    license: campaignMetadata?.license || null,
    licenseStatus: campaignMetadata ? 'confirmed_official_fega_atom_feed' : 'unverified',
    licenseUrl: campaignMetadata?.licenseUrl || FEGA_ATOM_URL,
    attribution: campaignMetadata?.attribution || 'Atribución FEGA pendiente de verificar.',
    accessedAt,
    status,
    warning,
  };
}


function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
function firstValue(properties, names) {
  for (const name of names) {
    const value = properties?.[name];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return null;
}
function campanaDelRecinto(properties) {
  for (const key of ['campana', 'ano_campana', 'anio_campana']) {
    const year = String(properties?.[key] ?? '').trim();
    if (/^(19|20)\d{2}$/.test(year)) return year;
  }
  return null;
}
function sigpacKey(properties = {}) {
  const fields = ['provincia', 'municipio', 'agregado', 'zona', 'poligono', 'parcela', 'recinto'];
  if (fields.some(field => properties[field] === undefined || properties[field] === null)) return null;
  return fields.map(field => String(properties[field])).join('/');
}

function normalizeRecinto(feature) {
  const p = feature.properties || {};
  const recinfo = feature.recinfo || null;
  const areaOgc = numberOrNull(firstValue(p, ['superficie', 'area', 'sup_recinto', 'dn_surface']));
  const areaOficial = areaOgc ?? recinfo?.superficie_m2 ?? null;
  const useCode = firstValue(p, ['uso_sigpac', 'uso']) ?? recinfo?.uso_sigpac ?? null;
  const areaCalculada = areaOficial == null ? geometryAreaM2(feature.geometry) : null;
  const pendienteValor = numberOrNull(firstValue(p, ['pendiente_media', 'pendiente']));
  const pendienteUnidad = firstValue(p, ['pendiente_unidad', 'unidad_pendiente']);
  const altitudValor = numberOrNull(firstValue(p, ['altitud']));
  const altitudUnidad = firstValue(p, ['altitud_unidad', 'unidad_altitud']);
  const campanaRecinto = campanaDelRecinto(p) ?? recinfo?.campana ?? null;
  return {
    id: feature.id ?? p.dn_pk ?? null,
    sigpacReference: sigpacKey(p),
    provinceCode: firstValue(p, ['provincia']),
    municipalityCode: firstValue(p, ['municipio']),
    aggregateCode: firstValue(p, ['agregado']),
    zoneCode: firstValue(p, ['zona']),
    polygonCode: firstValue(p, ['poligono']),
    parcelCode: firstValue(p, ['parcela']),
    recintoCode: firstValue(p, ['recinto']),
    // Compatibilidad: areaM2 es la superficie del recinto (oficial si existe;
    // si no, calculada y etiquetada en superficie_recinto_fuente).
    areaM2: areaOficial ?? areaCalculada,
    superficie_recinto_m2: areaOficial ?? areaCalculada,
    superficie_recinto_oficial_m2: areaOficial,
    superficie_recinto_fuente: areaOficial != null ? areaOgc == null ? 'atributo oficial SIGPAC (recinfo; ha a m²)' : 'atributo oficial SIGPAC' : areaCalculada != null ? 'calculada desde geometría SIGPAC' : null,
    superficie_recinto_metodo: areaOficial != null ? areaOgc == null ? 'Atributo recinfo en hectáreas multiplicado por 10.000; no altera el solape geométrico.' : 'Atributo de superficie devuelto por el servicio SIGPAC.' : areaCalculada != null ? 'Área geodésica calculada (@turf/area, WGS84) desde la geometría del recinto SIGPAC; no es el atributo oficial.' : null,
    // Uso SIGPAC y cultivo declarado son conceptos distintos: nunca se
    // rellena uno con el otro. El cultivo se añade al unir declaraciones.
    useCode,
    uso_sigpac: useCode,
    useDescription: usos[useCode] ? usos[useCode]+" ("+useCode+")" : null,
    atributos_recinfo: recinfo ? { url: recinfo.url, fecha_consulta: recinfo.fecha_consulta,
      superficie_ha: recinfo.superficie_ha, uso_sigpac: recinfo.uso_sigpac,
      campana: recinfo.campana, metodo: 'Consulta oficial por identidad completa de recinto' } : null,
    campana_recinto_alcance: campanaRecinto ? 'atributo_individual' : 'no_publicada_por_servicio',
    cultivo_declarado: null,
    // Campos heredados (compatibilidad): la unidad NO está confirmada por el
    // servicio; los campos pendiente_*/altitud_* son los autoritativos.
    slopePermille: pendienteValor,
    altitudeM: altitudValor,
    pendiente_valor: pendienteValor,
    pendiente_unidad: pendienteUnidad ? String(pendienteUnidad) : null,
    pendiente_estado: pendienteValor == null ? 'no_disponible' : pendienteUnidad ? 'correcto' : 'parcial',
    pendiente_detalle_tecnico: pendienteValor == null ? 'El servicio no devuelve pendiente para este recinto.' : pendienteUnidad ? `Pendiente ${pendienteValor} ${pendienteUnidad} según el servicio.` : `Pendiente devuelta por el servicio: ${pendienteValor} (unidad no confirmada; no se afirma en el resumen).`,
    altitud_valor: altitudValor,
    altitud_unidad: altitudUnidad ? String(altitudUnidad) : null,
    altitud_m: altitudValor != null && String(altitudUnidad).toLowerCase() === 'm' ? altitudValor : null,
    altitud_estado: altitudValor == null ? 'no_disponible' : altitudUnidad ? 'correcto' : 'parcial',
    altitud_detalle_tecnico: altitudValor == null ? 'El servicio no devuelve altitud para este recinto.' : altitudUnidad ? `Altitud ${altitudValor} ${altitudUnidad} según el servicio.` : `Altitud devuelta por el servicio: ${altitudValor} (unidad no confirmada; no se afirma en el resumen).`,
    campana_recinto: campanaRecinto == null ? null : String(campanaRecinto),
    irrigationCoefficient: numberOrNull(firstValue(p, ['coef_regadio'])),
    pastureEligibilityPct: numberOrNull(firstValue(p, ['subvencionabilidad', 'csp'])),
    incidents: firstValue(p, ['incidencias']),
    regionCode: firstValue(p, ['region']),
    geometry: feature.geometry || null,
  };
}

function normalizeCrop(feature) {
  const p = feature.properties || {};
  const declaredArea = numberOrNull(firstValue(p, ['parc_supcult', 'superficie', 'area']));
  return {
    id: feature.id ?? p.dn_pk ?? null,
    sigpacReference: sigpacKey(p),
    declaredAreaAre: declaredArea,
    declaredAreaM2: declaredArea === null ? null : Number((declaredArea * 100).toFixed(2)),
    exploitationSystem: firstValue(p, ['parc_sistexp']),
    productCode: firstValue(p, ['parc_producto']),
    cropDescription: productos[p.parc_producto] ?? null,
    cultivo_declarado: firstValue(p, ['parc_producto']),
    secondaryProductCode: firstValue(p, ['cultsecun_producto']),
    cropOrUseIndicator: firstValue(p, ['parc_indcultapro']),
    exploitationType: firstValue(p, ['tipo_aprovecha']),
    requestedAidCodes: firstValue(p, ['parc_ayudasol']),
    pdrAidCodes: firstValue(p, ['pdr_rec']),
    campaignYear: firstValue(p, ['exp_ano']),
    campana: firstValue(p, ['exp_ano']) == null ? null : String(firstValue(p, ['exp_ano'])),
    campaignProvinceCode: firstValue(p, ['exp_provincia']),
  };
}

async function getJson(url, timeoutMs = 25000) {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/geo+json, application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    const retryAfter = response.headers.get('retry-after');
    const retryAfterMs = /^\d+$/.test(retryAfter || '')
      ? Number(retryAfter) * 1000
      : Date.parse(retryAfter ?? '') - Date.now();
    await response.body?.cancel().catch(() => {});
    throw Object.assign(new Error(`SIGPAC HTTP ${response.status}`), {
      status: response.status, retryAfterMs,
    });
  }
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BYTES) throw new Error('La respuesta SIGPAC supera el límite de tamaño.');
  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) throw new Error('La respuesta SIGPAC supera el límite de tamaño.');
  try { return JSON.parse(text); } catch { throw new Error('SIGPAC no ha devuelto un JSON válido.'); }
}

async function fetchCollection(collection, bbox) {
  const url = new URL(`${API_BASE}/collections/${collection}/items`);
  url.searchParams.set('f', 'json');
  url.searchParams.set('bbox', bbox.join(','));
  url.searchParams.set('limit', String(PAGE_SIZE));
  const features = [];
  let nextUrl = url.toString();
  let pages = 0;
  let numberMatched = null;
  while (nextUrl && pages < MAX_PAGES && features.length < MAX_FEATURES) {
    const pageUrl = new URL(nextUrl);
    if (pageUrl.origin !== 'https://sigpac-hubcloud.es' || !pageUrl.pathname.startsWith(`/ogcapi/collections/${collection}/items`)) {
      throw new Error('SIGPAC ha proporcionado un enlace de paginación externo no permitido.');
    }
    const payload = await getJson(pageUrl.toString());
    if (!Array.isArray(payload.features)) throw new Error(`La colección SIGPAC ${collection} no contiene una lista de elementos.`);
    if (numberMatched === null) numberMatched = numberOrNull(payload.numberMatched);
    features.push(...payload.features.slice(0, MAX_FEATURES - features.length));
    pages += 1;
    const next = Array.isArray(payload.links) ? payload.links.find(link => link.rel === 'next') : null;
    nextUrl = next?.href || null;
  }
  const truncated = Boolean(nextUrl) || (numberMatched !== null && numberMatched > features.length);
  return { features, pages, numberMatched, truncated };
}

function sourceRecord(collection, status, accessedAt, warning = null) {
  return {
    name: 'SIGPAC — servicio OGC API consultado',
    service: `OGC API Features (servicio intermediario) · colección ${collection}`,
    url: `${API_BASE}/collections/${collection}`,
    license: 'Consultar las condiciones de reutilización de la distribución oficial; el servicio intermediario no acredita por sí mismo la licencia del conjunto original.',
    licenseStatus: 'conditions',
    licenseUrl: 'https://datos.gob.es/es/catalogo/e0dat0002-recintos-del-sistema-de-informacion-geografica-de-parcelas-agricolas-sigpac-espana',
    attribution: 'Datos SIGPAC publicados por FEGA; endpoint técnico consultado: sigpac-hubcloud.es. Verificar atribución y licencia en la distribución oficial.',
    coverage: 'Cobertura nacional; escala de referencia 1:5.000.',
    datasetDate: 'La colección OGC API no identifica la campaña exacta en sus metadatos; la campaña se toma por elemento (exp_ano) cuando el servicio la devuelve y, si no, consta como «campaña no identificada por el servicio».',
    accessedAt,
    status,
    warning,
  };
}

// El servicio OGC abreviado puede no publicar el uso ni la superficie.
 // El servicio oficial recinfo devuelve hectáreas, no m²; nunca reutilizar
 // su geometría ni cambiar la relación espacial ya calculada con OGC.
export function normalizarRecinfo(rows, expectedKey, fechaConsulta) {
  if (!/^\d+(?:\/\d+){6}$/.test(expectedKey || '') || !Array.isArray(rows) || rows.length !== 1) return null;
  const row = rows[0];
  if (!row || sigpacKey(row) !== expectedKey) return null;
  const ha = numberOrNull(row.superficie);
  const surfaceM2 = ha != null && ha > 0 && Number.isFinite(ha * 10000) ? Number((ha * 10000).toFixed(4)) : null;
  const uso = typeof row.uso_sigpac === 'string' && /^[A-Z0-9]{2,3}$/.test(row.uso_sigpac) ? row.uso_sigpac : null;
  const campana = campanaDelRecinto(row);
  if (surfaceM2 == null && !uso && !campana) return null;
  return { url: RECINFO_BASE + expectedKey + '.json', fecha_consulta: fechaConsulta,
    superficie_ha: surfaceM2 != null ? ha : null, superficie_m2: surfaceM2, uso_sigpac: uso, campana };
}

async function requestRecinfo(url, get, deadline) {
  for (let attempt = 0; ; attempt++) {
    while (activeRecinfo >= RECINFO_CONCURRENCY || (get === getJson && Date.now() < recinfoResumeAt)) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('Tiempo de consulta agotado.');
      await delay(Math.min(remaining, 100));
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('Tiempo de consulta agotado.');
    let backoff;
    activeRecinfo++;
    try {
      return await get(url, Math.min(RECINFO_TIMEOUT_MS, remaining));
    } catch (error) {
      const throttled = error.status === 429 || error.status === 503;
      const transient = throttled || ['TimeoutError', 'AbortError', 'TypeError'].includes(error.name);
      backoff = Math.max(250 * 2 ** attempt, error.retryAfterMs || 0);
      if (throttled && get === getJson) recinfoResumeAt = Math.max(recinfoResumeAt, Date.now() + backoff);
      if (!transient || attempt >= 2 || Date.now() + backoff >= deadline) throw error;
    } finally {
      activeRecinfo--;
    }
    await delay(backoff);
  }
}

async function recuperarRecinfo(recinto, get, deadline) {
  const clave = recinto.sigpacReference;
  if (!/^\d+(?:\/\d+){6}$/.test(clave || '')) return null;
  const fechaConsulta = new Date().toISOString();
  const url = RECINFO_BASE + clave + '.json';
  const base = { ...sourceRecord('recintos', 'partial', fechaConsulta),
    name: 'FEGA — Servicio de Consultas SIGPAC',
    service: 'Recinfo por código completo de recinto ' + clave,
    url, datasetDate: 'Campaña vigente según catálogo FEGA; el año solo se registra si viene explícitamente en la respuesta.',
    license: 'CC BY 4.0 según catálogo de servicios SIGPAC', licenseStatus: 'conditions',
    licenseUrl: 'https://sigpac-hubcloud.es/html/csp/descServicio.html',
    attribution: 'FEGA / SIGPAC — consulta por código, ' + RECINFO_DOC };
  try {
    const data = await requestRecinfo(url, get, deadline);
    const candidate = normalizarRecinfo(data, clave, fechaConsulta);
    const record = !recinto.campana_recinto || candidate?.campana === recinto.campana_recinto ? candidate : null;
    return { clave, record, source: { ...base, status: record ? 'ok' : 'partial',
      warning: record ? null : 'Respuesta vacía, ambigua, sin atributos utilizables o con identidad o campaña sin confirmar.' } };
  } catch (error) {
    const status = Number.isInteger(error.status) ? ` (HTTP ${error.status})` : '';
    return { clave, record: null, source: { ...base, status: 'unavailable', warning: `Consulta recinfo no disponible${status}.` } };
  }
}

function recinfoCacheKey(clave, campana) {
  return `${clave}@${campana || 'vigente-sin-identificar'}`;
}

async function cachedRecinfo(recinto, get, deadline) {
  const key = recinfoCacheKey(recinto.sigpacReference, recinto.campana_recinto);
  const cached = recinfoCache.get(key);
  if (cached?.expiresAt > Date.now()) return cached.value;
  recinfoCache.delete(key);
  if (recinfoInFlight.has(key)) return recinfoInFlight.get(key);
  const pending = recuperarRecinfo(recinto, get, deadline).then(value => {
    if (value?.record) {
      recinfoCache.set(key, { value, expiresAt: Date.now() + RECINFO_CACHE_TTL_MS });
      if (recinfoCache.size > RECINFO_CACHE_MAX) recinfoCache.delete(recinfoCache.keys().next().value);
    }
    return value;
  }).finally(() => recinfoInFlight.delete(key));
  recinfoInFlight.set(key, pending);
  return pending;
}

export async function completarRecintosRecinfo(features, analisis, get = getJson) {
  // Se consultan únicamente recintos con intersección positiva significativa,
  // ordenados por solape. No se consultan candidatos, tocantes ni residuales.
  const needed = analisis.recintos.filter(r => r.clasificacion === 'interseccion'
    && r.sigpacReference && (!r.uso_sigpac || r.superficie_recinto_oficial_m2 == null));
  const distinct = [...new Map(needed.map(r => [recinfoCacheKey(r.sigpacReference, r.campana_recinto), r])).entries()];
  const deadline = Date.now() + RECINFO_BUDGET_MS;
  const results = new Map();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(distinct.length, RECINFO_CONCURRENCY) }, async () => {
    while (next < distinct.length && Date.now() < deadline) {
      const [key, recinto] = distinct[next++];
      const response = await (get === getJson ? cachedRecinfo : recuperarRecinfo)(recinto, get, deadline);
      if (response) results.set(key, response);
    }
  }));
  return {
    features: features.map(feature => {
      const properties = feature.properties;
      const year = campanaDelRecinto(properties) ?? feature.recinfo?.campana ?? null;
      const record = results.get(recinfoCacheKey(sigpacKey(properties), year))?.record;
      return record ? { ...feature, recinfo: record } : feature;
    }),
    sources: distinct.flatMap(([key]) => results.has(key) ? [results.get(key).source] : []),
    skipped: distinct.length - next,
  };
}

function resumenCandidato(recinto) {
  // Sin uso/cultivo/geometría: un vecino descartado no se presenta como de la parcela.
  return {
    sigpacReference: recinto.sigpacReference,
    clasificacion: recinto.clasificacion,
    solape_m2: recinto.solape_m2,
    solape_pct: recinto.solape_pct,
    distancia_min_m: recinto.distancia_min_m,
    detalle_tecnico: recinto.detalle_tecnico,
  };
}

function enriquecerAtributos(recinto, cropDeclarations, fechaConsulta, tieneCampanaReferencia) {
  const cultivos = [...new Set(cropDeclarations.map(c => c.cultivo_declarado).filter(Boolean).map(String))];
  // La campaña publicada para cultivo declarado puede ser anterior a la
  // del recinto. No trasladar un año de declaración al recinto.
  const campanasDeclaradas = [...new Set(cropDeclarations.map(c => c.campana).filter(Boolean))];
  const campana = recinto.campana_recinto ?? null;
  const campanas = campana ? [campana] : [];
  const atributos_estado = {
    uso_sigpac: recinto.uso_sigpac ? 'correcto' : 'no_disponible',
    cultivo_declarado: cultivos.length ? 'correcto' : 'no_disponible',
    superficie_recinto: recinto.superficie_recinto_m2 != null ? 'correcto' : 'no_disponible',
    campana: campana ? 'correcto' : 'no_disponible',
    pendiente: recinto.pendiente_estado,
    altitud: recinto.altitud_estado,
  };
  const esencialesOk = atributos_estado.uso_sigpac === 'correcto'
    && atributos_estado.superficie_recinto === 'correcto'
    && (campana || tieneCampanaReferencia);
  return {
    ...recinto,
    cropDeclarations,
    cultivo_declarado: cultivos.length ? cultivos.join(', ') : null,
    cultivos_declarados: cultivos,
    campana,
    campanas,
    campanas_declaradas: campanasDeclaradas,
    campana_etiqueta: campana ? `Campaña ${campana}` : 'campaña no identificada por el servicio',
    fecha_consulta: fechaConsulta,
    atributos_estado,
    estado_atributos: esencialesOk ? 'correcto' : 'parcial',
    atributos_faltantes: Object.entries(atributos_estado).filter(([, v]) => v !== 'correcto').map(([k]) => k),
  };
}

// T05+T06: separa candidatos bbox / tocantes (solape 0) / residuales por
// tolerancia / intersecciones con área positiva / recinto principal.
export function analyzeSigpacFeatures(recintoFeatures = [], cropFeatures = [], parcelGeometry, { toleranciaM2 = TOLERANCIA_SOLAPE_M2, fechaConsulta = new Date().toISOString(), campaignMetadata = null } = {}) {
  const catalogYear = campaignMetadata?.datasets?.recintos?.campaignYear;
  const areaParcela = geometryAreaM2(parcelGeometry);
  const avisos = [];
  if (!areaParcela) {
    return {
      estado: 'no_disponible', fecha_consulta: fechaConsulta, tolerancia_m2: toleranciaM2,
      superficie_parcela_geometrica_m2: null, candidatos: [], candidatos_count: 0,
      recintos: [], recintos_intersectados: [], tocantes: [], residuales: [], descartados: [],
      recinto_principal: null, cobertura: null,
      campana: null, campana_etiqueta: 'campaña no identificada por el servicio',
      avisos: ['Sin geometría parcelaria válida no se puede calcular el solape SIGPAC.'],
    };
  }
  const evaluados = recintoFeatures.map(feature => {
    const recinto = normalizeRecinto(feature);
    const relacion = relacionGeometrica(parcelGeometry, feature.geometry, { toleranciaM2 });
    return {
      ...recinto,
      clasificacion: relacion.clasificacion,
      solape_m2: relacion.solape_m2,
      solape_pct: relacion.solape_pct,
      distancia_min_m: relacion.distancia_min_m,
      toca_borde: relacion.toca_borde,
      interseccion_geometria: relacion.interseccion_geometria,
      detalle_tecnico: relacion.detalle,
      metodo_solape: relacion.metodo,
      tolerancia_m2: toleranciaM2,
      es_principal: false,
    };
  });
  const intersectados = evaluados
    .filter(r => r.clasificacion === 'interseccion')
    .sort((a,b)=>b.solape_m2-a.solape_m2 || String(a.sigpacReference).localeCompare(String(b.sigpacReference),'es',{numeric:true}));
  const residuales = evaluados.filter(r => r.clasificacion === 'residual_tolerancia').sort((a,b)=>b.solape_m2-a.solape_m2 || String(a.sigpacReference).localeCompare(String(b.sigpacReference),'es',{numeric:true}));
  const tocantes = evaluados.filter(r => r.clasificacion === 'tocante_borde');
  const descartados = evaluados.filter(r => ['candidato_sin_contacto', 'proximo'].includes(r.clasificacion));
  const noCalculables = evaluados.filter(r => r.clasificacion === 'no_calculable');
  if (noCalculables.length) avisos.push(`${noCalculables.length} candidato(s) SIGPAC con geometría no calculable: su solape no se ha podido determinar.`);

  // Declaraciones solo por identidad SIGPAC de recintos intersectados
  // (o del residual único principal); nunca por proximidad de un vecino.
  const clavesValidas = new Set([...intersectados, ...(intersectados.length === 0 && residuales.length === 1 ? residuales : [])].map(r => r.sigpacReference).filter(Boolean));
  const cropsByRecinto = new Map();
  for (const feature of cropFeatures) {
    const crop = normalizeCrop(feature);
    if (!crop.sigpacReference || !clavesValidas.has(crop.sigpacReference)) continue;
    const items = cropsByRecinto.get(crop.sigpacReference) || [];
    items.push(crop);
    cropsByRecinto.set(crop.sigpacReference, items);
  }
  const conAtributos = (recinto, orden) => ({
    ...enriquecerAtributos(recinto, recinto.sigpacReference ? (cropsByRecinto.get(recinto.sigpacReference) || []) : [], fechaConsulta, Boolean(catalogYear)),
    orden_solape: orden,
  });
  const recintos = intersectados.map((r, i) => conAtributos(r, i + 1));
  const residualesConAtributos = residuales.map((r, i) => conAtributos(r, recintos.length + i + 1));

  let principal = recintos[0] || null;
  let principalEsResidual = false;
  if (!principal && residualesConAtributos.length === 1) {
    principal = residualesConAtributos[0];
    principalEsResidual = true;
    avisos.push('El único solape SIGPAC es residual por tolerancia (≤1 m²); se señala como principal solo a título técnico y no acredita cobertura de la parcela.');
  }
  if (principal) principal.es_principal = true;

  const solapeTotal = Number([...intersectados, ...residuales].reduce((s, r) => s + (r.solape_m2 || 0), 0).toFixed(2));
  const sumaSupera = solapeTotal > areaParcela + toleranciaM2;
  if (sumaSupera) avisos.push(`La suma de solapes SIGPAC (${solapeTotal} m²) supera la superficie geométrica de la parcela (${areaParcela} m²): hay solapes entre recintos o geometrías inconsistentes. No se ha normalizado.`);
  const cobertura = {
    superficie_parcela_geometrica_m2: areaParcela,
    solape_total_m2: solapeTotal,
    cobertura_pct: Number((100 * solapeTotal / areaParcela).toFixed(2)),
    superficie_no_cubierta_m2: sumaSupera ? null : Number(Math.max(0, areaParcela - solapeTotal).toFixed(2)),
    superficie_no_cubierta_nota: sumaSupera ? 'No calculable de forma fiable porque la suma de solapes supera el área de la parcela.' : 'Superficie geométrica de la parcela no cubierta por recintos SIGPAC intersectados.',
    suma_supera_area_parcela: sumaSupera,
    tolerancia_m2: toleranciaM2,
    metodo: 'solape_m2 = área geodésica (parcela INSPIRE ∩ recinto SIGPAC); solape_pct = 100 × solape_m2 / superficie geométrica de la parcela.',
  };
  const campana = principal?.campana ?? null;
  const incompletos = recintos.filter(r => r.estado_atributos !== 'correcto');
  for (const [field,label] of [['uso_sigpac','uso'],['superficie_recinto','superficie']]) {
    const count = incompletos.filter(r => r.atributos_estado[field] !== 'correcto').length;
    if (count) avisos.push(`${count} de ${recintos.length} recintos sin ${label} disponible en SIGPAC.`);
  }
  const sinCampana = recintos.filter(r => !r.campana_recinto).length;
  const campaignNotice = sinCampana
    ? `${sinCampana} de ${recintos.length} recintos sin año de campaña del recinto publicado por el servicio.`
    : null;
  if (campaignNotice && !catalogYear) avisos.push(campaignNotice);
  const estado = noCalculables.length || sumaSupera || incompletos.length || (principal && principal.estado_atributos !== 'correcto') ? 'parcial' : 'correcto';
  return {
    estado,
    fecha_consulta: fechaConsulta,
    tolerancia_m2: toleranciaM2,
    superficie_parcela_geometrica_m2: areaParcela,
    candidatos: evaluados.map(resumenCandidato),
    candidatos_count: evaluados.length,
    recintos,
    recintos_intersectados: recintos,
    residuales: residualesConAtributos.map(resumenCandidato),
    tocantes: tocantes.map(resumenCandidato),
    descartados: descartados.map(resumenCandidato),
    no_calculables: noCalculables.map(resumenCandidato),
    recinto_principal: principal ? {
      sigpacReference: principal.sigpacReference,
      solape_m2: principal.solape_m2,
      solape_pct: principal.solape_pct,
      uso_sigpac: principal.uso_sigpac,
      cultivo_declarado: principal.cultivo_declarado,
      superficie_recinto_m2: principal.superficie_recinto_m2,
      superficie_recinto_fuente: principal.superficie_recinto_fuente,
      campana: principal.campana,
      campana_etiqueta: principal.campana_etiqueta,
      es_residual_tolerancia: principalEsResidual,
      estado_atributos: principal.estado_atributos,
    } : null,
    cobertura,
    campana,
    campaignNotice,
    campana_etiqueta: principal?.campana_etiqueta || 'campaña no identificada por el servicio',
    avisos,
  };
}

// Compatibilidad: devuelve solo recintos intersectados (área positiva),
// ordenados por solape descendente, ya enriquecidos.
export function normalizeSigpacFeatures(recintoFeatures, cropFeatures, parcelGeometry, opciones = {}) {
  return analyzeSigpacFeatures(recintoFeatures, cropFeatures, parcelGeometry, opciones).recintos;
}

export async function fetchSigpacAnalysis(parcelGeometry) {
  const bbox = geometryBbox(parcelGeometry);
  const accessedAt = new Date().toISOString();
  const collections = await Promise.allSettled([
    fetchCollection('recintos', bbox),
    fetchCollection('cultivo_declarado', bbox),
    fetchFegaCampaignMetadata(),
  ]);
  const recintoResult = collections[0].status === 'fulfilled' ? collections[0].value : null;
  const cropResult = collections[1].status === 'fulfilled' ? collections[1].value : null;
  const campaignMetadata = collections[2].status === 'fulfilled' ? collections[2].value : null;
  const sources = [
    sourceRecord('recintos', recintoResult ? (recintoResult.truncated ? 'partial' : 'ok') : 'unavailable', accessedAt, collections[0].status === 'rejected' ? collections[0].reason.message : null),
    sourceRecord('cultivo_declarado', cropResult ? (cropResult.truncated ? 'partial' : 'ok') : 'unavailable', accessedAt, collections[1].status === 'rejected' ? collections[1].reason.message : null),
  ];
  if (!recintoResult && !cropResult) {
    return {
      status: 'unavailable', estado: 'no_disponible', queriedAt: accessedAt, fecha_consulta: accessedAt,
      recintos: [], recintosCount: 0, candidatos_count: 0, tocantes: [], descartados: [], residuales: [],
      recinto_principal: null, cobertura: null,
      campana: null, campana_etiqueta: 'campaña no identificada por el servicio',
      campaignMetadata, cropDeclarationsCount: 0, sources, warnings: sources.map(source => source.warning),
    };
  }
  let originalFeatures = recintoResult?.features || [];
  // Complementar solo atributos ausentes. La campaña del catálogo no acredita la de una finca.
  if(originalFeatures.some(f=>!firstValue(f.properties||{},['uso_sigpac','uso']))){
    const tiles=await fetchMvtRecintoAttributes(parcelGeometry).catch(()=>null);
    sources.push(mvtSourceRecord(tiles?.status||'unavailable',accessedAt,campaignMetadata,tiles?.warning));
    originalFeatures=originalFeatures.map(feature=>{
      const properties={...feature.properties};
      const attrs=tiles?.attributes.get(sigpacKey(properties));
      if(!attrs) return feature;
      for(const [key,value] of Object.entries(attrs)){
        if(value==null || properties[key]!=null || (key==='uso_sigpac' && properties.uso)) continue;
        properties[key]=value;
      }
      return {...feature,properties};
    });
  }
  const cropFeatures = cropResult?.features || [];
  let analisis = analyzeSigpacFeatures(originalFeatures, cropFeatures, parcelGeometry, { fechaConsulta: accessedAt, campaignMetadata });
  const supplement = await completarRecintosRecinfo(originalFeatures, analisis);
  if (supplement.sources.length) {
    // Una sola fila en la trazabilidad general; cada consulta con su URL,
    // fecha y resultado completos se conserva aparte para auditoría.
    const allGood = supplement.sources.every(source => source.status === 'ok');
    const allFailed = supplement.sources.every(source => source.status === 'unavailable');
    sources.push({ ...supplement.sources[0],
      service: 'Recinfo por código de recinto (' + supplement.sources.length + ' consultas)',
      url: RECINFO_DOC, accessTimes: supplement.sources.map(source => source.accessedAt),
      status: allGood ? 'ok' : allFailed ? 'unavailable' : 'partial',
      warning: allGood ? null : 'Hay consultas de atributos no disponibles o parciales.' });
    analisis = analyzeSigpacFeatures(supplement.features, cropFeatures, parcelGeometry, { fechaConsulta: accessedAt, campaignMetadata });
  }
  const truncated = Boolean(recintoResult?.truncated || cropResult?.truncated);
  const parcial = Boolean(supplement.skipped) || supplement.sources.some(s => s.status !== 'ok') || !recintoResult || !cropResult || truncated || analisis.estado !== 'correcto';
  const status = parcial ? 'partial' : 'ok';
  const warnings = [...analisis.avisos];
  if (supplement.skipped) warnings.push('Tiempo de consulta de atributos recinfo agotado; algunos recintos conservan atributos parciales.');
  if (supplement.sources.some(source => source.status !== 'ok')) warnings.push('Alguna consulta oficial de atributos por código no devolvió datos utilizables; no se han inventado.');
  if (!recintoResult) warnings.push(`No se han podido consultar los recintos SIGPAC: ${sources[0].warning}`);
  if (!cropResult) warnings.push(`No se han podido consultar los cultivos declarados: ${sources[1].warning}`);
  if (truncated) warnings.push('La consulta SIGPAC ha alcanzado el límite de páginas o elementos; los resultados pueden estar incompletos.');
  if (recintoResult?.numberMatched !== null && recintoResult?.numberMatched !== undefined && recintoResult.numberMatched > recintoResult.features.length) warnings.push('La colección de recintos contiene más candidatos que los recuperados.');
  if (cropResult?.numberMatched !== null && cropResult?.numberMatched !== undefined && cropResult.numberMatched > cropResult.features.length) warnings.push('La colección de cultivos declarados contiene más candidatos que los recuperados.');
  const campaignOnly = parcial && warnings.length === 1 && warnings[0] === analisis.campaignNotice &&
    analisis.recintos.every(r => r.uso_sigpac && r.superficie_recinto_oficial_m2 > 0);
  return {
    status,
    campaignOnly,
    estado: parcial ? 'parcial' : 'correcto',
    queriedAt: accessedAt,
    fecha_consulta: accessedAt,
    campaignMetadata,
    campaignNotice: analisis.campaignNotice,
    agrarianCoverageStatus: !analisis.recintos.length ? 'partial' :
      analisis.recintos.some(item=>!item.useCode)?'unverified':
      analisis.recintos.every(item=>item.useCode==='ZU')?'urban_only':
      analisis.recintos.some(item=>item.useCode==='ZU')?'mixed':'covered',
    campaign: analisis.campana_etiqueta,
    campana: analisis.campana,
    campana_etiqueta: analisis.campana_etiqueta,
    tolerancia_m2: analisis.tolerancia_m2,
    superficie_parcela_geometrica_m2: analisis.superficie_parcela_geometrica_m2,
    candidatos_count: analisis.candidatos_count,
    candidatos: analisis.candidatos,
    tocantes: analisis.tocantes,
    descartados: analisis.descartados,
    residuales: analisis.residuales,
    recinto_principal: analisis.recinto_principal,
    cobertura: analisis.cobertura,
    recintosCount: analisis.recintos.length,
    cropDeclarationsCount: analisis.recintos.reduce((total, item) => total + item.cropDeclarations.length, 0),
    recintos: analisis.recintos,
    recinfo_consultas: supplement.sources,
    sources,
    warnings,
    limits: { maxPagesPerCollection: MAX_PAGES, pageSize: PAGE_SIZE, maxFeaturesPerCollection: MAX_FEATURES },
  };
}

export const sigpacInternals = { fetchFegaCampaignMetadata, clearFegaCampaignMetadataCache, clearSigpacMvtCache, fetchMvtRecintoAttributes, parseFegaCampaignFeed, parseFegaDatasetFeed, sigpacKey, normalizeRecinto, normalizeCrop };
