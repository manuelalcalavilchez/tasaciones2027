import { geometryBbox, geometriesIntersect } from './territorial.js';

const API_BASE = 'https://sigpac-hubcloud.es/ogcapi';
const USER_AGENT = 'TerritorialAnalysisPlatform/1.0 (+https://tecnologiaalcala.com)';
const MAX_PAGES = 3;
const PAGE_SIZE = 1000;
const MAX_FEATURES = 3000;
const MAX_BYTES = 8 * 1024 * 1024;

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
  const area = numberOrNull(firstValue(p, ['superficie', 'area', 'sup_recinto']));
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
    areaM2: area,
    useCode: firstValue(p, ['uso_sigpac', 'uso']),
    slopePermille: numberOrNull(firstValue(p, ['pendiente_media'])),
    altitudeM: numberOrNull(firstValue(p, ['altitud'])),
    irrigationCoefficient: numberOrNull(firstValue(p, ['coef_regadio'])),
    pastureEligibilityPct: numberOrNull(firstValue(p, ['subvencionabilidad'])),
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
    datasetDate: 'La colección OGC API declara extensión temporal desde 2011-11-11 sin fecha final y no publica un campo updated; campaña vigente según el servicio.',
    accessedAt,
    status,
    warning,
  };
}

export function normalizeSigpacFeatures(recintoFeatures, cropFeatures, parcelGeometry) {
  const recintos = recintoFeatures
    .filter(feature => feature.geometry && geometriesIntersect(parcelGeometry, feature.geometry))
    .map(normalizeRecinto);
  const keys = new Set(recintos.map(item => item.sigpacReference).filter(Boolean));
  const cropDeclarations = cropFeatures
    .filter(feature => {
      const key = sigpacKey(feature.properties || {});
      const spatialMatch = feature.geometry && geometriesIntersect(parcelGeometry, feature.geometry);
      return (key && keys.has(key)) || spatialMatch;
    })
    .map(normalizeCrop);
  const cropsByRecinto = new Map();
  for (const crop of cropDeclarations) {
    if (!crop.sigpacReference) continue;
    const items = cropsByRecinto.get(crop.sigpacReference) || [];
    items.push(crop);
    cropsByRecinto.set(crop.sigpacReference, items);
  }
  return recintos.map(recinto => ({
    ...recinto,
    cropDeclarations: recinto.sigpacReference ? (cropsByRecinto.get(recinto.sigpacReference) || []) : [],
  }));
}

export async function fetchSigpacAnalysis(parcelGeometry) {
  const bbox = geometryBbox(parcelGeometry);
  const accessedAt = new Date().toISOString();
  const collections = await Promise.allSettled([
    fetchCollection('recintos', bbox),
    fetchCollection('cultivo_declarado', bbox),
  ]);
  const recintoResult = collections[0].status === 'fulfilled' ? collections[0].value : null;
  const cropResult = collections[1].status === 'fulfilled' ? collections[1].value : null;
  const sources = [
    sourceRecord('recintos', recintoResult ? (recintoResult.truncated ? 'partial' : 'ok') : 'unavailable', accessedAt, collections[0].status === 'rejected' ? collections[0].reason.message : null),
    sourceRecord('cultivo_declarado', cropResult ? (cropResult.truncated ? 'partial' : 'ok') : 'unavailable', accessedAt, collections[1].status === 'rejected' ? collections[1].reason.message : null),
  ];
  if (!recintoResult && !cropResult) {
    return {
      status: 'unavailable', queriedAt: accessedAt, recintos: [], recintosCount: 0,
      cropDeclarationsCount: 0, sources, warnings: sources.map(source => source.warning),
    };
  }
  const recintos = normalizeSigpacFeatures(
    recintoResult?.features || [],
    cropResult?.features || [],
    parcelGeometry,
  );
  const truncated = Boolean(recintoResult?.truncated || cropResult?.truncated);
  const status = !recintoResult || !cropResult || truncated ? 'partial' : 'ok';
  const warnings = [];
  if (!recintoResult) warnings.push(`No se han podido consultar los recintos SIGPAC: ${sources[0].warning}`);
  if (!cropResult) warnings.push(`No se han podido consultar los cultivos declarados: ${sources[1].warning}`);
  if (truncated) warnings.push('La consulta SIGPAC ha alcanzado el límite de páginas o elementos; los resultados pueden estar incompletos.');
  if (recintoResult?.numberMatched !== null && recintoResult?.numberMatched !== undefined && recintoResult.numberMatched > recintoResult.features.length) warnings.push('La colección de recintos contiene más candidatos que los recuperados.');
  if (cropResult?.numberMatched !== null && cropResult?.numberMatched !== undefined && cropResult.numberMatched > cropResult.features.length) warnings.push('La colección de cultivos declarados contiene más candidatos que los recuperados.');
  return {
    status,
    queriedAt: accessedAt,
    campaign: 'Campaña vigente publicada por el FEGA en la colección OGC API; la fecha/campaña exacta se conserva por elemento cuando el proveedor la facilita.',
    recintosCount: recintos.length,
    cropDeclarationsCount: recintos.reduce((total, item) => total + item.cropDeclarations.length, 0),
    recintos,
    sources,
    warnings,
    limits: { maxPagesPerCollection: MAX_PAGES, pageSize: PAGE_SIZE, maxFeaturesPerCollection: MAX_FEATURES },
  };
}

export const sigpacInternals = { sigpacKey, normalizeRecinto, normalizeCrop };
