import { geometryBbox, geometriesIntersect, intersectionDetails } from './territorial.js';

const API_BASE = 'https://sigpac-hubcloud.es/ogcapi';
const FEGA_ATOM_URL = 'https://www.fega.gob.es/atom/es.fega.sigpac.xml';
const FEGA_RECINTOS_MODEL_URL = 'https://sigpac-hubcloud.es/html/sdsigpac/modelos/recintos-SIGPAC.html';
const FEGA_CROPS_MODEL_URL = 'https://sigpac-hubcloud.es/html/sdsigpac/modelos/cultivos-declarados-SIGPAC.html';
const FEGA_MVT_DOC_URL = 'https://sigpac-hubcloud.es/html/mvt/descServicio.html';
const MVT_BASE = 'https://sigpac-hubcloud.es/mvt';
const MVT_ZOOM = 15;
const MAX_MVT_TILES = 64;
const MVT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const mvtTileCache = new Map();
const mvtTileInFlight = new Map();
const FEGA_METADATA_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let fegaCampaignMetadataCache = null;
let fegaCampaignMetadataCacheExpiresAt = 0;
let fegaCampaignMetadataInFlight = null;
const USER_AGENT = 'TerritorialAnalysisPlatform/1.0 (+https://tecnologiaalcala.com)';
const MAX_PAGES = 3;
const PAGE_SIZE = 1000;
const MAX_FEATURES = 3000;
const MAX_BYTES = 8 * 1024 * 1024;
// Umbral técnico anti-sliver: las coincidencias inferiores se conservan aparte, nunca se borran.
const MIN_PARCEL_OVERLAP_M2 = 100;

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

function sigpacKey(properties = {}) {
  const fields = ['provincia', 'municipio', 'agregado', 'zona', 'poligono', 'parcela', 'recinto'];
  if (fields.some(field => properties[field] === undefined || properties[field] === null)) return null;
  return fields.map(field => String(properties[field])).join('/');
}

function normalizeRecinto(feature) {
  const p = feature.properties || {};
  const area = numberOrNull(firstValue(p, ['dn_surface', 'superficie', 'area', 'sup_recinto']));
  return {
    id: feature.id ?? p.dn_pk ?? null,
    geometryType: feature.geometry?.type || null,
    sigpacReference: sigpacKey(p),
    provinceCode: firstValue(p, ['provincia']),
    municipalityCode: firstValue(p, ['municipio']),
    aggregateCode: firstValue(p, ['agregado']),
    zoneCode: firstValue(p, ['zona']),
    polygonCode: firstValue(p, ['poligono']),
    parcelCode: firstValue(p, ['parcela']),
    recintoCode: firstValue(p, ['recinto']),
    areaM2: area,
    useCode: firstValue(p, ['uso_sigpac', 'uso']),
    slopePermille: numberOrNull(firstValue(p, ['pendiente_media'])),
    altitudeM: numberOrNull(firstValue(p, ['altitud'])),
    irrigationCoefficient: numberOrNull(firstValue(p, ['coef_regadio'])),
    pastureEligibilityPct: numberOrNull(firstValue(p, ['csp', 'subvencionabilidad'])),
    incidents: firstValue(p, ['incidencias']),
    regionCode: firstValue(p, ['region']),
    geometry: feature.geometry || null,
  };
}

function normalizeCrop(feature) {
  const p = feature.properties || {};
  const declaredArea = numberOrNull(firstValue(p, ['parc_supcult']));
  const graphicArea = numberOrNull(firstValue(p, ['dn_surface']));
  return {
    id: feature.id ?? p.dn_pk ?? null,
    geometryType: feature.geometry?.type || null,
    sigpacReference: sigpacKey(p),
    declaredAreaM2: declaredArea,
    declaredAreaAre: declaredArea === null ? null : Number((declaredArea / 100).toFixed(2)),
    graphicAreaM2: graphicArea,
    declaredAreaSourceField: 'parc_supcult',
    graphicAreaSourceField: 'dn_surface',
    declaredAreaUnit: 'm²',
    graphicAreaUnit: 'm²',
    declaredAreaUnitBasis: 'Modelo GeoPackage oficial FEGA; verificado con muestra 2025 y salida gráfica FEGA',
    exploitationSystem: firstValue(p, ['parc_sistexp']),
    productCode: firstValue(p, ['parc_producto']),
    secondaryProductCode: firstValue(p, ['cultsecun_producto']),
    cropOrUseIndicator: firstValue(p, ['parc_indcultapro']),
    exploitationType: firstValue(p, ['tipo_aprovecha']),
    requestedAidCodes: firstValue(p, ['parc_ayudasol']),
    pdrAidCodes: firstValue(p, ['pdr_rec']),
    campaignYear: firstValue(p, ['exp_ano']),
    campaignProvinceCode: firstValue(p, ['exp_provincia']),
  };
}

async function getJson(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/geo+json, application/json' },
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error(`SIGPAC HTTP ${response.status}`);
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
  const response = await fetch(dataset.feedUrl, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/atom+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(15000) });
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
  const padding = 1;
  const tileLimit = 2 ** MVT_ZOOM - 1;
  const minX = Math.max(0, Math.min(northWest.x, southEast.x) - padding);
  const maxX = Math.min(tileLimit, Math.max(northWest.x, southEast.x) + padding);
  const minY = Math.max(0, Math.min(northWest.y, southEast.y) - padding);
  const maxY = Math.min(tileLimit, Math.max(northWest.y, southEast.y) + padding);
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

function sourceRecord(collection, status, accessedAt, campaignMetadata, warning = null) {
  const dataset = collection === 'recintos' ? campaignMetadata?.datasets?.recintos : campaignMetadata?.datasets?.cultivoDeclarado;
  const modelUrl = collection === 'recintos' ? FEGA_RECINTOS_MODEL_URL : FEGA_CROPS_MODEL_URL;
  return {
    name: 'SIGPAC — ' + (collection === 'recintos' ? 'recintos' : 'cultivos declarados'),
    service: 'OGC API Features (consulta) · colección ' + collection,
    url: API_BASE + '/collections/' + collection,
    officialPublisher: 'Fondo Español de Garantía Agraria (FEGA)',
    officialFeedUrl: FEGA_ATOM_URL,
    officialDatasetFeedUrl: dataset?.feedUrl || null,
    officialDownloadIndexUrl: dataset?.downloadIndexUrl || null,
    modelUrl,
    mvtDocumentationUrl: FEGA_MVT_DOC_URL,
    campaignYear: dataset?.campaignYear ?? null,
    campaignPublishedAt: dataset?.updatedAt || campaignMetadata?.feedUpdated || null,
    license: campaignMetadata?.license || null,
    licenseStatus: campaignMetadata ? 'confirmed_official_fega_atom_feed' : 'unverified',
    licenseUrl: campaignMetadata?.licenseUrl || FEGA_ATOM_URL,
    attribution: campaignMetadata?.attribution || 'Atribución FEGA pendiente de verificar contra el catálogo Atom oficial.',
    coverage: 'Cobertura nacional; GeoPackage oficial distribuido por municipio; escala de referencia 1:5.000.',
    datasetDate: dataset?.updatedAt || 'Fecha de publicación no disponible en el catálogo.',
    accessedAt,
    status,
    warning,
  };
}


function orientation(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function segmentsCross(a, b, c, d) {
  const epsilon = 1e-12;
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  return ((o1 > epsilon && o2 < -epsilon) || (o1 < -epsilon && o2 > epsilon))
    && ((o3 > epsilon && o4 < -epsilon) || (o3 < -epsilon && o4 > epsilon));
}

function ringHasSelfIntersection(ring) {
  if (!Array.isArray(ring) || ring.length < 4) return true;
  const first = ring[0], last = ring[ring.length - 1];
  if (!first || !last || Math.abs(first[0] - last[0]) > 1e-12 || Math.abs(first[1] - last[1]) > 1e-12) return true;
  const segmentCount = ring.length - 1;
  for (let i = 0; i < segmentCount; i += 1) {
    for (let j = i + 2; j < segmentCount; j += 1) {
      if (i === 0 && j === segmentCount - 1) continue;
      if (segmentsCross(ring[i], ring[i + 1], ring[j], ring[j + 1])) return true;
    }
  }
  return false;
}

function isSimplePolygonGeometry(geometry) {
  if (!geometry) return false;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  return polygons.length > 0 && polygons.every(rings => Array.isArray(rings) && rings.length > 0 && rings.every(ring => !ringHasSelfIntersection(ring)));
}

export function normalizeSigpacFeatures(recintoFeatures, cropFeatures, parcelGeometry) {
  const unlocatedRecintos = recintoFeatures.filter(feature => !feature.geometry).map(feature => ({ ...normalizeRecinto(feature), matchClass: 'missing_geometry' }));
  const unmeasuredIntersections = [];
  const zeroAreaContacts = [];
  const measured = recintoFeatures.flatMap(feature => {
    if (!feature.geometry) return [];
    const overlap = intersectionDetails(parcelGeometry, feature.geometry);
    if (overlap.areaM2 === null) {
      if (geometriesIntersect(parcelGeometry, feature.geometry)) {
        const simple = isSimplePolygonGeometry(parcelGeometry) && isSimplePolygonGeometry(feature.geometry);
        if (simple) zeroAreaContacts.push({ ...normalizeRecinto(feature), parcelIntersectionAreaM2: null, matchClass: 'boundary_or_subprecision_contact' });
        else unmeasuredIntersections.push({ ...normalizeRecinto(feature), matchClass: 'unmeasured_intersection' });
      }
      return [];
    }
    if (overlap.areaM2 <= 0) {
      if (geometriesIntersect(parcelGeometry, feature.geometry)) zeroAreaContacts.push({ ...normalizeRecinto(feature), parcelIntersectionAreaM2: 0, matchClass: 'boundary_contact' });
      return [];
    }
    return [{ feature, overlapAreaM2: Number(overlap.areaM2.toFixed(2)) }];
  });
  const primaryCandidates = measured.filter(item => item.overlapAreaM2 >= MIN_PARCEL_OVERLAP_M2);
  const urbanCandidates = primaryCandidates.filter(item => normalizeRecinto(item.feature).useCode === 'ZU');
  const primary = primaryCandidates.filter(item => normalizeRecinto(item.feature).useCode !== 'ZU');
  const edgeIntersections = [...measured
    .filter(item => item.overlapAreaM2 < MIN_PARCEL_OVERLAP_M2)
    .map(({ feature, overlapAreaM2 }) => ({
      ...normalizeRecinto(feature),
      parcelIntersectionAreaM2: overlapAreaM2,
      matchClass: 'marginal_overlap',
    })), ...zeroAreaContacts];
  const recintos = primary.map(({ feature, overlapAreaM2 }) => ({
    ...normalizeRecinto(feature),
    parcelIntersectionAreaM2: overlapAreaM2,
    matchClass: 'meaningful_overlap',
  }));
  const keys = new Set(recintos.map(item => item.sigpacReference).filter(Boolean));
  // Una declaración solo se asigna a un recinto principal con la misma clave SIGPAC.
  const cropDeclarations = cropFeatures
    .filter(feature => {
      const key = sigpacKey(feature.properties || {});
      return Boolean(key && keys.has(key));
    })
    .map(normalizeCrop);
  const unmatchedCropDeclarations = [];
  const marginalCropDeclarations = [];
  const boundaryCropDeclarations = [];
  const unmeasuredCropDeclarations = [];
  const unlocatedCropDeclarations = [];
  for (const feature of cropFeatures) {
    const key = sigpacKey(feature.properties || {});
    if (key && keys.has(key)) continue;
    const crop = normalizeCrop(feature);
    if (!feature.geometry) {
      unlocatedCropDeclarations.push({ ...crop, matchClass: 'missing_geometry' });
      continue;
    }
    if (!geometriesIntersect(parcelGeometry, feature.geometry)) continue;
    const overlap = intersectionDetails(parcelGeometry, feature.geometry);
    if (overlap.areaM2 === null) {
      if (isSimplePolygonGeometry(parcelGeometry) && isSimplePolygonGeometry(feature.geometry)) {
        boundaryCropDeclarations.push({ ...crop, parcelIntersectionAreaM2: null, matchClass: 'boundary_or_subprecision_contact' });
      } else {
        unmeasuredCropDeclarations.push({ ...crop, parcelIntersectionAreaM2: null, matchClass: 'unmeasured_intersection' });
      }
      continue;
    }
    const area = Number(overlap.areaM2.toFixed(3));
    if (area >= MIN_PARCEL_OVERLAP_M2) {
      unmatchedCropDeclarations.push({ ...crop, parcelIntersectionAreaM2: area, matchClass: 'significant_key_mismatch' });
    } else if (area > 0) {
      marginalCropDeclarations.push({ ...crop, parcelIntersectionAreaM2: area, matchClass: 'marginal_overlap' });
    } else {
      boundaryCropDeclarations.push({ ...crop, parcelIntersectionAreaM2: 0, matchClass: 'boundary_contact' });
    }
  }
  const nonAgriculturalRecintos = urbanCandidates.map(({ feature, overlapAreaM2 }) => ({ ...normalizeRecinto(feature), parcelIntersectionAreaM2: overlapAreaM2, matchClass: 'non_agricultural_use' }));
  const cropsByRecinto = new Map();
  for (const crop of cropDeclarations) {
    const items = cropsByRecinto.get(crop.sigpacReference) || [];
    items.push(crop);
    cropsByRecinto.set(crop.sigpacReference, items);
  }
  const mainRecintos = recintos.map(recinto => ({
    ...recinto,
    cropDeclarations: recinto.sigpacReference ? (cropsByRecinto.get(recinto.sigpacReference) || []) : [],
  }));
  const unclassifiedRecintos = mainRecintos.filter(item => !item.useCode).map(item => ({ reference: item.sigpacReference, matchClass: 'missing_use_code' }));
  Object.defineProperties(mainRecintos, {
    nonAgriculturalRecintos: { value: nonAgriculturalRecintos, enumerable: false },
    unclassifiedRecintos: { value: unclassifiedRecintos, enumerable: false },
    edgeIntersections: { value: edgeIntersections, enumerable: false },
    unmeasuredIntersections: { value: unmeasuredIntersections, enumerable: false },
    unlocatedRecintos: { value: unlocatedRecintos, enumerable: false },
    unmatchedCropDeclarations: { value: unmatchedCropDeclarations, enumerable: false },
    marginalCropDeclarations: { value: marginalCropDeclarations, enumerable: false },
    boundaryCropDeclarations: { value: boundaryCropDeclarations, enumerable: false },
    unmeasuredCropDeclarations: { value: unmeasuredCropDeclarations, enumerable: false },
    unlocatedCropDeclarations: { value: unlocatedCropDeclarations, enumerable: false },
  });
  return mainRecintos;
}

export async function fetchSigpacAnalysis(parcelGeometry) {
  const bbox = geometryBbox(parcelGeometry);
  const accessedAt = new Date().toISOString();
  const collections = await Promise.allSettled([
    fetchCollection('recintos', bbox),
    fetchCollection('cultivo_declarado', bbox),
    fetchFegaCampaignMetadata(),
    fetchMvtRecintoAttributes(parcelGeometry),
  ]);
  const recintoResult = collections[0].status === 'fulfilled' ? collections[0].value : null;
  const cropResult = collections[1].status === 'fulfilled' ? collections[1].value : null;
  const campaignMetadata = collections[2].status === 'fulfilled' ? collections[2].value : null;
  const mvtResult = collections[3].status === 'fulfilled' ? collections[3].value : { status: 'unavailable', attributes: new Map(), tileCount: 0, matchedFeatureCount: 0, warning: collections[3].reason?.message || 'Servicio MVT no disponible' };
  const rawRecintoFeatures = recintoResult?.features || [];
  const enrichedRecintoFeatures = rawRecintoFeatures.map(feature => {
    const key = sigpacKey(feature.properties || {});
    const attrs = key ? mvtResult.attributes.get(key) : null;
    return attrs ? { ...feature, properties: { ...(feature.properties || {}), ...attrs } } : feature;
  });
  const sources = [
    sourceRecord('recintos', recintoResult ? (recintoResult.truncated ? 'partial' : 'ok') : 'unavailable', accessedAt, campaignMetadata, collections[0].status === 'rejected' ? collections[0].reason.message : null),
    sourceRecord('cultivo_declarado', cropResult ? (cropResult.truncated ? 'partial' : 'ok') : 'unavailable', accessedAt, campaignMetadata, collections[1].status === 'rejected' ? collections[1].reason.message : null),
    mvtSourceRecord(mvtResult.status, accessedAt, campaignMetadata, mvtResult.warning),
  ];
  if (!recintoResult && !cropResult) {
    return {
      status: 'unavailable', queriedAt: accessedAt, recintos: [], recintosCount: 0,
      cropDeclarationsCount: 0, sources, warnings: sources.map(source => source.warning),
    };
  }
  const normalized = normalizeSigpacFeatures(
    enrichedRecintoFeatures,
    cropResult?.features || [],
    parcelGeometry,
  );
  const recintos = normalized;
  const { edgeIntersections, unmeasuredIntersections, unlocatedRecintos, unmatchedCropDeclarations, marginalCropDeclarations, boundaryCropDeclarations, unmeasuredCropDeclarations, unlocatedCropDeclarations, nonAgriculturalRecintos, unclassifiedRecintos } = normalized;
  const truncated = Boolean(recintoResult?.truncated || cropResult?.truncated);
  const noCoverage = Boolean(recintoResult && cropResult && recintos.length === 0 && nonAgriculturalRecintos.length === 0 && edgeIntersections.length === 0 && unmeasuredIntersections.length === 0 && unlocatedRecintos.length === 0 && unmatchedCropDeclarations.length === 0 && unmeasuredCropDeclarations.length === 0 && unlocatedCropDeclarations.length === 0);
  const status = !recintoResult || !cropResult || truncated || mvtResult.status !== 'ok' || edgeIntersections.length || unmeasuredIntersections.length || unlocatedRecintos.length || unmatchedCropDeclarations.length || unmeasuredCropDeclarations.length || unlocatedCropDeclarations.length || nonAgriculturalRecintos.length || unclassifiedRecintos.length ? 'partial' : noCoverage ? 'no_coverage' : 'ok';
  const agrarianCoverageStatus = recintos.length ? (nonAgriculturalRecintos.length ? 'mixed' : unclassifiedRecintos.length ? 'unverified' : 'covered') : nonAgriculturalRecintos.length ? 'urban_only' : noCoverage ? 'none' : 'partial';
  const warnings = [];
  if (!recintoResult) warnings.push(`No se han podido consultar los recintos SIGPAC: ${sources[0].warning}`);
  if (!cropResult) warnings.push(`No se han podido consultar los cultivos declarados: ${sources[1].warning}`);
  if (truncated) warnings.push('La consulta SIGPAC ha alcanzado el límite de páginas o elementos; los resultados pueden estar incompletos.');
  if (mvtResult.status !== 'ok') warnings.push('No se ha podido enriquecer la consulta con los atributos MVT SIGPAC: ' + (mvtResult.warning || 'servicio no disponible') + '.');
  if (nonAgriculturalRecintos.length) warnings.push(nonAgriculturalRecintos.length + ' recinto(s) con uso ZU (zona urbana) se excluyen del cómputo agrario.');
  if (unclassifiedRecintos.length) warnings.push(unclassifiedRecintos.length + ' recinto(s) no tienen código de uso MVT verificable; se mantienen señalados como no clasificados.');
  if (!campaignMetadata) warnings.push('No se ha podido verificar la campaña/licencia contra el catálogo Atom del FEGA: ' + (collections[2].status === 'rejected' ? collections[2].reason.message : 'metadatos no disponibles') + '.');
  if (noCoverage) warnings.push('Las consultas SIGPAC han respondido correctamente, pero no se han encontrado recintos con intersección igual o superior a 100 m². Esto se informa como ausencia de cobertura coincidente, no como error del servicio.');
  if (edgeIntersections.length) warnings.push(`${edgeIntersections.length} coincidencia(s) marginal(es) con menos de ${MIN_PARCEL_OVERLAP_M2} m² se conservan aparte y no se computan como recintos de la finca.`);
  if (unmeasuredIntersections.length) warnings.push(`${unmeasuredIntersections.length} intersección(es) no se han podido medir con fiabilidad; se conservan para revisión y no se computan como recintos principales.`);
  if (unlocatedRecintos.length) warnings.push(`${unlocatedRecintos.length} recinto(s) SIGPAC no aportan geometría; se conservan aparte y no se asignan espacialmente a la finca.`);
  if (unmatchedCropDeclarations.length) warnings.push(unmatchedCropDeclarations.length + ' declaración(es) de cultivo con intersección igual o superior a ' + MIN_PARCEL_OVERLAP_M2 + ' m² tienen una clave SIGPAC distinta; no se asignan ni suman.');
  if (marginalCropDeclarations.length) warnings.push(marginalCropDeclarations.length + ' declaración(es) de cultivo presentan contactos marginales inferiores a ' + MIN_PARCEL_OVERLAP_M2 + ' m²; se conservan aparte y no se asignan.');
  if (boundaryCropDeclarations.length) warnings.push(boundaryCropDeclarations.length + ' declaración(es) de cultivo presentan contacto de borde o solape inferior a la precisión del cruce; se conservan aparte y no se asignan.');
  if (unmeasuredCropDeclarations.length) warnings.push(unmeasuredCropDeclarations.length + ' declaración(es) de cultivo no permiten medir su intersección; se conservan sin asignar.');
  if (unlocatedCropDeclarations.length) warnings.push(unlocatedCropDeclarations.length + ' declaración(es) de cultivo carecen de geometría utilizable; se conservan sin asignar.');
  if (recintoResult?.numberMatched !== null && recintoResult?.numberMatched !== undefined && recintoResult.numberMatched > recintoResult.features.length) warnings.push('La colección de recintos contiene más candidatos que los recuperados.');
  if (cropResult?.numberMatched !== null && cropResult?.numberMatched !== undefined && cropResult.numberMatched > cropResult.features.length) warnings.push('La colección de cultivos declarados contiene más candidatos que los recuperados.');
  return {
    status,
    queriedAt: accessedAt,
    campaign: 'Recintos ' + (campaignMetadata?.datasets?.recintos?.campaignYear ?? 'sin verificar') + '; declaraciones ' + (campaignMetadata?.datasets?.cultivoDeclarado?.campaignYear ?? 'sin verificar'),
    campaignMetadata: { recintos: campaignMetadata?.datasets?.recintos || null, cultivoDeclarado: campaignMetadata?.datasets?.cultivoDeclarado || null, feedUrl: campaignMetadata?.feedUrl || FEGA_ATOM_URL, feedUpdated: campaignMetadata?.feedUpdated || null, license: campaignMetadata?.license || null, attribution: campaignMetadata?.attribution || null },
    recintosCount: recintos.length,
    nonAgriculturalRecintosCount: nonAgriculturalRecintos.length,
    unclassifiedRecintosCount: unclassifiedRecintos.length,
    agrarianCoverageStatus,
    mvtTileCount: mvtResult.tileCount,
    mvtMatchedFeatureCount: mvtResult.matchedFeatureCount,
    edgeIntersectionsCount: edgeIntersections.length,
    unmeasuredIntersectionsCount: unmeasuredIntersections.length,
    unlocatedRecintosCount: unlocatedRecintos.length,
    unmatchedCropDeclarationsCount: unmatchedCropDeclarations.length,
    marginalCropDeclarationsCount: marginalCropDeclarations.length,
    boundaryCropDeclarationsCount: boundaryCropDeclarations.length,
    unmeasuredCropDeclarationsCount: unmeasuredCropDeclarations.length,
    unlocatedCropDeclarationsCount: unlocatedCropDeclarations.length,
    cropDeclarationsCount: recintos.reduce((total, item) => total + item.cropDeclarations.length, 0),
    recintos,
    nonAgriculturalRecintos,
    unclassifiedRecintos,
    edgeIntersections,
    unmeasuredIntersections,
    unlocatedRecintos,
    unmatchedCropDeclarations,
    marginalCropDeclarations,
    boundaryCropDeclarations,
    unmeasuredCropDeclarations,
    unlocatedCropDeclarations,
    sources,
    warnings,
    limits: { maxPagesPerCollection: MAX_PAGES, pageSize: PAGE_SIZE, maxFeaturesPerCollection: MAX_FEATURES },
  };
}

export const sigpacInternals = { sigpacKey, normalizeRecinto, normalizeCrop, parseFegaCampaignFeed, parseFegaDatasetFeed, fetchFegaCampaignMetadata, clearFegaCampaignMetadataCache, clearSigpacMvtCache, fetchMvtRecintoAttributes, isSimplePolygonGeometry, MIN_PARCEL_OVERLAP_M2 };
