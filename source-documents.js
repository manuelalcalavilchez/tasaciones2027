import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink, lstat } from 'node:fs/promises';
import path from 'node:path';
import { territoryFor } from './source-metadata.js';

export const OFFICIAL_SOURCE_RESOURCES = [
  {
    id: 'sigpac-andalucia-downloads',
    scope: 'autonomic',
    community: 'Andalucía',
    category: 'SIGPAC',
    title: 'Descarga oficial de cartografía SIGPAC de Andalucía por provincia, municipio y campaña',
    publisher: 'Junta de Andalucía',
    url: 'https://www.juntadeandalucia.es/organismos/agriculturapescaaguaydesarrollorural/servicios/sigpac/visor/paginas/sigpac-descarga-informacion-geografica-shapes-provincias.html',
    formats: ['SHP'],
    availability: 'official-download',
    note: 'Descarga de conjuntos cartográficos oficiales. No equivale a una ficha PDF individual del recinto.',
  },
  {
    id: 'sigpac-graphical-pdf-service',
    category: 'SIGPAC',
    title: 'Servicio oficial de salidas gráficas SIGPAC en PDF por recinto',
    publisher: 'FEGA',
    url: 'https://sigpac-hubcloud.es/html/ssgs/descServicio.html',
    formats: ['PDF'],
    availability: 'official-pdf-service',
    note: 'Permite generar una salida gráfica con información gráfica y alfanumérica de cada recinto; el PDF se genera al abrir el enlace individual.',
  },
  {
    id: 'sigpac-fega-viewer',
    category: 'SIGPAC',
    title: 'Visor oficial SIGPAC',
    publisher: 'FEGA / Ministerio de Agricultura',
    url: 'https://sigpac.mapa.gob.es/fega/visor/',
    formats: ['Visor web'],
    availability: 'official-viewer',
    note: 'Consulta gráfica y alfanumérica de recintos y campañas.',
  },
  {
    id: 'sigpac-national-catalogue',
    category: 'SIGPAC',
    title: 'Catálogo nacional de recintos SIGPAC y servicios de datos',
    publisher: 'FEGA · datos.gob.es',
    url: 'https://datos.gob.es/es/catalogo/e0dat0002-recintos-del-sistema-de-informacion-geografica-de-parcelas-agricolas-sigpac-espana',
    formats: ['OGC API', 'WMS', 'ATOM', 'SHP'],
    availability: 'official-catalogue',
    note: 'Catálogo de distribución y servicios geográficos; la descarga depende de la distribución y campaña.',
  },
  {
    id: 'catastro-descriptive-graphic',
    category: 'Catastro',
    title: 'Consulta descriptiva y gráfica de Catastro',
    publisher: 'Dirección General del Catastro',
    url: 'https://www.sedecatastro.gob.es/',
    formats: ['PDF', 'GML'],
    availability: 'official-portal',
    note: 'La sede permite obtener documentación descriptiva y gráfica cuando está disponible. La consulta libre no es una certificación.',
  },
  {
    id: 'catastro-pdf-help',
    category: 'Catastro',
    title: 'Ayuda oficial sobre consulta descriptiva y gráfica en PDF',
    publisher: 'Dirección General del Catastro',
    url: 'https://www.catastro.hacienda.gob.es/ayuda/faq.htm',
    formats: ['PDF informativo'],
    availability: 'official-guidance',
    note: 'La consulta libre en PDF no tiene carácter de certificación catastral.',
  },
  {
    id: 'catastro-gml-format',
    category: 'Catastro',
    title: 'Formato GML y certificación descriptiva y gráfica',
    publisher: 'Dirección General del Catastro',
    url: 'https://www.catastro.hacienda.gob.es/ayuda/formato_gml.html',
    formats: ['PDF', 'GML', 'XML'],
    availability: 'official-guidance',
    note: 'Explica los ficheros asociados a la certificación descriptiva y gráfica y sus formatos.',
  },
  {
    id: 'catastro-protected-certification',
    category: 'Catastro',
    title: 'Acceso a certificaciones catastrales y coordinación Catastro-Registro',
    publisher: 'Dirección General del Catastro',
    url: 'https://www.catastro.hacienda.gob.es/es-ES/faqs_catastro_registro.html',
    formats: ['PDF', 'GML', 'CSV'],
    availability: 'official-guidance',
    note: 'Las certificaciones protegidas requieren legitimación y acceso autorizado; no se automatizan accesos restringidos.',
  },
  {
    id: 'miteco-protected-areas',
    category: 'Medio ambiente',
    title: 'Espacios naturales protegidos — catálogo y descargas',
    publisher: 'MITECO',
    url: 'https://catalogo.datosabiertos.miteco.gob.es/catalogo/dataset/cb550555-548b-450f-bee1-4435a4c40b6c',
    formats: ['SHP', 'GML', 'WMS'],
    availability: 'official-catalogue',
    note: 'Datos geográficos oficiales; no existe necesariamente un informe PDF por parcela.',
  },
  {
    id: 'ign-pnoa',
    category: 'Cartografía',
    title: 'Centro Nacional de Información Geográfica — servicios PNOA',
    publisher: 'IGN / CNIG',
    url: 'https://www.cnig.es/',
    formats: ['WMS', 'Descargas'],
    availability: 'official-catalogue',
    note: 'Ortofotografía y cartografía de referencia; el servicio WMS no es un PDF original parcelario.',
  },
];


// ---------------------------------------------------------------------------
// Bloque A (T03): enlaces por comunidad autónoma, destino anunciado real y
// anexos canónicos. Un recurso autonómico solo se ofrece a parcelas de esa
// comunidad; si la provincia no consta, se ofrecen solo recursos nacionales.
// ---------------------------------------------------------------------------

const AUTONOMIC_HOSTS = [
  { host: 'juntadeandalucia.es', community: 'Andalucía' },
  { host: 'jcyl.es', community: 'Castilla y León' },
  { host: 'castillayleon.es', community: 'Castilla y León' },
  { host: 'gva.es', community: 'Comunitat Valenciana' },
  { host: 'xunta.gal', community: 'Galicia' },
  { host: 'euskadi.eus', community: 'País Vasco' },
  { host: 'gencat.cat', community: 'Cataluña' },
  { host: 'madrid.org', community: 'Comunidad de Madrid' },
  { host: 'aragon.es', community: 'Aragón' },
  { host: 'juntaex.es', community: 'Extremadura' },
  { host: 'gobiernodecanarias.org', community: 'Canarias' },
];

export function communityForUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return AUTONOMIC_HOSTS.find(item => host === item.host || host.endsWith(`.${item.host}`))?.community || null;
  } catch { return null; }
}

/**
 * Un enlace solo puede imprimirse si es https, no lleva credenciales ni
 * tokens y no pertenece a una comunidad distinta de la de la parcela.
 */
export function isLinkAllowedForTerritory(url, { province = null, reference = null } = {}) {
  if (!url) return false;
  let parsed;
  try { parsed = new URL(url); } catch { return false; }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
  for (const key of parsed.searchParams.keys()) {
    if (/token|key|secret|password|auth|session/i.test(key)) return false;
  }
  const linkCommunity = communityForUrl(url);
  if (!linkCommunity) return true;
  const { community } = territoryFor({ province, reference });
  return community != null && community === linkCommunity;
}

export function officialResourcesFor({ province = null, reference = null } = {}) {
  const { community } = territoryFor({ province, reference });
  return OFFICIAL_SOURCE_RESOURCES.filter(resource => {
    if (resource.scope === 'autonomic') return community != null && resource.community === community;
    return isLinkAllowedForTerritory(resource.url, { province, reference });
  });
}

/** Etiqueta que anuncia el destino real del enlace, no uno más concreto. */
export function describeResourceDestination(resource) {
  const host = (() => { try { return new URL(resource.url).hostname; } catch { return 'destino no válido'; } })();
  const kind = {
    'official-download': 'descarga oficial de conjuntos de datos',
    'official-pdf-service': 'servicio oficial que genera el PDF al abrir el enlace individual del recinto',
    'official-viewer': 'visor oficial (portal genérico, no una ficha de esta parcela)',
    'official-catalogue': 'catálogo oficial de datos (portal genérico)',
    'official-portal': 'portal oficial genérico (no una ficha de esta parcela)',
    'official-guidance': 'página oficial de ayuda (portal genérico)',
  }[resource.availability] || 'portal oficial genérico';
  return `Abrir ${kind} — ${resource.publisher} (${host})`;
}

export function describeSourceDocumentLink(item) {
  if (item?.documentKind === 'official_original') {
    return 'Descargar original oficial FEGA (archivo oficial enlazado)';
  }
  const host = (() => { try { return new URL(item?.officialUrl).hostname; } catch { return null; } })();
  return host
    ? `Abrir portal oficial genérico de la fuente (${host}); no es el extracto ni una ficha de la parcela`
    : 'Abrir portal oficial genérico de la fuente; no es el extracto ni una ficha de la parcela';
}

/**
 * Clave canónica de anexo: fuente + tipo + título + consulta + campaña/fecha
 * de datos. Dos extractos de la misma consulta con distinto nombre o huella
 * son el mismo anexo a efectos del informe, no dos evidencias.
 */
export function canonicalSourceDocumentKey(item = {}) {
  const norm = (value) => String(value || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  return [
    item.documentKind || '', norm(item.sourceKey || item.sourceName),
    norm(item.title), item.accessedAt ? String(item.accessedAt).slice(0, 19) : '',
    norm(item.campaign), norm(item.datasetDate),
  ].join('|');
}

export function isSourceDocumentAccessible(item = {}) {
  return item.downloadAvailable === true
    || (item.id != null && item.id !== '' && item.downloadAvailable !== false);
}

/**
 * Deduplica anexos por clave canónica (y por huella idéntica). Conserva la
 * copia accesible o más completa y devuelve también los duplicados retirados
 * para poder declararlos en el informe en vez de ocultarlos.
 */
export function dedupeSourceDocuments(documents = []) {
  const kept = [];
  const duplicates = [];
  const score = (item) => (isSourceDocumentAccessible(item) ? 4 : 0)
    + (item.sha256 ? 2 : 0) + (item.byteLength != null ? 1 : 0);
  for (const item of (Array.isArray(documents) ? documents : []).filter(Boolean)) {
    const key = canonicalSourceDocumentKey(item);
    const index = kept.findIndex(existing =>
      canonicalSourceDocumentKey(existing) === key
      || (item.sha256 && existing.sha256 && item.sha256 === existing.sha256));
    if (index === -1) { kept.push(item); continue; }
    const existing = kept[index];
    const reason = item.sha256 && existing.sha256 && item.sha256 !== existing.sha256
      ? 'misma fuente y consulta con distinta huella; se conserva una sola copia'
      : 'duplicado de la misma fuente y consulta';
    if (score(item) > score(existing)) {
      duplicates.push({ removed: existing, kept: item, reason });
      kept[index] = item;
    } else {
      duplicates.push({ removed: item, kept: existing, reason });
    }
  }
  return { documents: kept, duplicates };
}

export function buildSigpacGraphicalPdfUrl(reference) {
  const parts = String(reference ?? '').trim().split(/[/:]/);
  if (parts.length !== 7 || parts.some(part => !/^\d{1,3}$/.test(part))) return null;
  return `https://sigpac-hubcloud.es/salidasgraficassigpac/?recinto/${parts.join('/')}`;
}

export function buildSigpacFeatureCollection(analysis) {
  const data = analysis?.data && typeof analysis.data === 'object' ? analysis.data : analysis || {};
  const sigpac = data.sigpac || {};
  const recintos = Array.isArray(sigpac.recintos) ? sigpac.recintos : [];
  const features = recintos.filter(item => item?.geometry && ['Polygon', 'MultiPolygon'].includes(item.geometry.type)).map(item => {
    const { geometry, ...properties } = item;
    return { type: 'Feature', geometry, properties };
  });
  if (!features.length) return null;
  const campaignYears = [...new Set(features.flatMap(feature => (feature.properties.cropDeclarations || []).map(item => item.campaignYear).filter(Boolean).map(String)))];
  return {
    type: 'FeatureCollection',
    name: 'Extracto técnico SIGPAC asociado al análisis',
    metadata: {
      documentKind: 'derived_extract',
      isOfficialOriginal: false,
      title: 'Extracto técnico derivado de datos SIGPAC consultados',
      analysisId: String(analysis.id || ''),
      referenceCatastral: analysis.reference_catastral || analysis.referenceCatastral || null,
      parcelReference: analysis.parcel_reference || analysis.parcelReference || null,
      campaign: campaignYears.length ? campaignYears.join(', ') : sigpac.campaign || null,
      queriedAt: sigpac.queriedAt || null,
      provider: 'Servicio OGC API consultado por la aplicación',
      sourceRecords: Array.isArray(sigpac.sources) ? sigpac.sources : [],
      officialResources: officialResourcesFor({ reference: analysis.reference_catastral || analysis.referenceCatastral }).filter(item => item.category === 'SIGPAC').map(({ id, title, publisher, url, formats }) => ({ id, title, publisher, url, formats })),
      notice: 'Este archivo es una extracción técnica generada por la aplicación a partir de los elementos recibidos. No es el fichero original publicado por FEGA/Junta, no es una certificación administrativa y no sustituye la descarga oficial de la campaña.',
    },
    features,
  };
}

export async function persistSigpacExtractDocument({ analysis, userId, pool, storageDir = process.env.SOURCE_DOCUMENTS_DIR || '/app/data/source-documents' }) {
  const featureCollection = buildSigpacFeatureCollection(analysis);
  if (!featureCollection) return null;
  const content = Buffer.from(JSON.stringify(featureCollection, null, 2), 'utf8');
  if (content.length > 64 * 1024 * 1024) throw new Error('El extracto SIGPAC supera el límite documental de 64 MB.');
  const sha256 = createHash('sha256').update(content).digest('hex');
  const analysisId = String(analysis.id);
  const existing = await pool.query(
    'SELECT id, analysis_id AS "analysisId", title, document_kind AS "documentKind", file_name AS "fileName", mime_type AS "mimeType", byte_length AS "byteLength", sha256, campaign, dataset_date AS "datasetDate", accessed_at AS "accessedAt", source_url AS "sourceUrl", official_url AS "officialUrl", license, attribution, created_at AS "createdAt" FROM source_documents WHERE analysis_id = $1 AND source_key = $2 AND sha256 = $3',
    [analysisId, 'sigpac-parcel-extract', sha256],
  );
  if (existing.rowCount) return existing.rows[0];

  const id = randomUUID();
  const fileName = `sigpac-extract-${sha256.slice(0, 16)}.geojson`;
  const root = path.resolve(storageDir);
  const storageKey = `${id}.geojson`;
  const filePath = path.resolve(root, storageKey);
  if (!filePath.startsWith(root + path.sep)) throw new Error('Ruta de almacenamiento documental no válida.');
  await mkdir(root, { recursive: true });
  await writeFile(filePath, content, { flag: 'wx', mode: 0o640 });

  const sources = Array.isArray(featureCollection.metadata.sourceRecords) ? featureCollection.metadata.sourceRecords : [];
  const primarySource = sources.find(item => item?.url) || {};
  const officialUrl = OFFICIAL_SOURCE_RESOURCES.find(item => item.id === 'sigpac-fega-viewer')?.url || null;
  const result = await pool.query(
    `INSERT INTO source_documents
      (id, analysis_id, created_by, source_key, document_kind, title, source_name, source_url, official_url, file_name, mime_type, storage_key, byte_length, sha256, campaign, dataset_date, accessed_at, license, attribution)
     VALUES ($1,$2,$3,$4,'derived_extract',$5,$6,$7,$8,$9,'application/geo+json',$10,$11,$12,$13,$14,$15,$16,$17)
     ON CONFLICT (analysis_id, source_key, sha256) DO NOTHING
     RETURNING id, analysis_id AS "analysisId", title, document_kind AS "documentKind", file_name AS "fileName", mime_type AS "mimeType", byte_length AS "byteLength", sha256, campaign, dataset_date AS "datasetDate", accessed_at AS "accessedAt", source_url AS "sourceUrl", official_url AS "officialUrl", license, attribution, created_at AS "createdAt"`,
    [
      id, analysisId, userId, 'sigpac-parcel-extract',
      'Extracto técnico SIGPAC de recintos intersectados',
      primarySource.name || 'Servicio OGC API SIGPAC consultado',
      primarySource.url || null, officialUrl, fileName, storageKey, content.length, sha256,
      featureCollection.metadata.campaign,
      primarySource.datasetDate || null,
      featureCollection.metadata.queriedAt,
      primarySource.license || null,
      primarySource.attribution || 'FEGA / SIGPAC; consultar atribución y licencia de la distribución original.',
    ],
  );
  if (result.rowCount) return result.rows[0];
  const duplicate = await pool.query(
    'SELECT id, analysis_id AS "analysisId", title, document_kind AS "documentKind", file_name AS "fileName", mime_type AS "mimeType", byte_length AS "byteLength", sha256, campaign, dataset_date AS "datasetDate", accessed_at AS "accessedAt", source_url AS "sourceUrl", official_url AS "officialUrl", license, attribution, created_at AS "createdAt" FROM source_documents WHERE analysis_id = $1 AND source_key = $2 AND sha256 = $3',
    [analysisId, 'sigpac-parcel-extract', sha256],
  );
  return duplicate.rows[0] || null;
}

export function resolveSourceDocumentPath(storageDir, storageKey) {
  const allowed = /^[a-f0-9-]{36}\.(?:geojson|json|zip|gpkg|shp|shx|dbf|prj|cpg|gml|pdf|tif|tiff|xml|csv)$/i;
  if (typeof storageKey !== 'string' || !allowed.test(storageKey)) return null;
  const root = path.resolve(storageDir);
  const filePath = path.resolve(root, storageKey);
  return filePath.startsWith(root + path.sep) ? filePath : null;
}


const FEGA_ATOM_ROOT = 'https://www.fega.gob.es/atom/es.fega.sigpac.xml';
const FEGA_HOST = 'www.fega.gob.es';
const MAX_OFFICIAL_PACKAGE_BYTES = 180 * 1024 * 1024;

function atomEntries(xml) {
  return [...String(xml).matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].map(match => match[0]);
}
function htmlLinks(html) {
  return [...String(html).matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map(match => ({ href: match[1], text: match[2].replace(/<[^>]+>/g, '').trim() }));
}
async function fetchOfficialText(url, fetchImpl) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.hostname !== FEGA_HOST) throw new Error('URL FEGA no permitida.');
  const response = await fetchImpl(parsed, { headers: { Accept: 'application/atom+xml, application/xml, text/html' }, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('FEGA respondió HTTP ' + response.status + '.');
  const body = await response.text();
  if (Buffer.byteLength(body, 'utf8') > 12 * 1024 * 1024) throw new Error('El índice FEGA supera el tamaño permitido.');
  return body;
}

/**
 * Conserva el paquete oficial de recintos SIGPAC del municipio catastral.
 * Descarga bajo demanda el GPKG ZIP publicado por FEGA; nunca convierte
 * el extracto OGC API en un supuesto original.
 */
export async function persistOfficialSigpacMunicipalityOriginal({
  analysis, userId, pool,
  storageDir = process.env.SOURCE_DOCUMENTS_DIR || '/app/data/source-documents',
  fetchImpl = fetch,
  campaign = null,
  maxBytes = MAX_OFFICIAL_PACKAGE_BYTES,
} = {}) {
  const reference = String(analysis?.reference_catastral || analysis?.referenceCatastral || '');
  const match = reference.match(/^(\d{2}\d{3})[A-Z]/i);
  if (!match) throw new Error('La referencia catastral no permite identificar el código de municipio SIGPAC.');
  const municipalityCode = match[1];
  const rootXml = await fetchOfficialText(FEGA_ATOM_ROOT, fetchImpl);
  const rootEntries = atomEntries(rootXml);
  const campaigns = rootEntries.map(entry => {
    const title = entry.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
    const href = entry.match(/<link\b(?=[^>]*rel=["'](?:alternate|self)["'])[^>]*href=["']([^"']+)["']/i)?.[1]
      || entry.match(/<link\b[^>]*href=["']([^"']+\.xml)["']/i)?.[1];
    const year = title.match(/Recintos SIGPAC de (20\d{2})/i)?.[1];
    return year && href ? { year, href } : null;
  }).filter(Boolean).sort((a, b) => Number(b.year) - Number(a.year));
  const selected = campaign ? campaigns.find(item => item.year === String(campaign)) : campaigns[0];
  if (!selected) throw new Error(campaign ? 'FEGA no publica esa campaña de recintos.' : 'No se ha encontrado una campaña vigente de recintos SIGPAC en FEGA.');
  const feedUrl = new URL(selected.href, FEGA_ATOM_ROOT).toString();
  const feedXml = await fetchOfficialText(feedUrl, fetchImpl);
  const entry = atomEntries(feedXml).find(item => /Descargas de Recintos SIGPAC/i.test(item));
  const baseHref = entry?.match(/<link\b[^>]*rel=["']enclosure["'][^>]*href=["']([^"']+)["']/i)?.[1]
    || entry?.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1];
  if (!baseHref) throw new Error('El catálogo ATOM FEGA no incluye la ubicación de descarga de recintos.');
  const baseUrl = new URL(baseHref, feedUrl);
  if (baseUrl.hostname !== FEGA_HOST || !baseUrl.pathname.startsWith('/atom/')) throw new Error('La distribución FEGA contiene una ubicación no permitida.');
  if (!baseUrl.pathname.endsWith('/')) baseUrl.pathname += '/';
  const provinceIndex = await fetchOfficialText(baseUrl.toString(), fetchImpl);
  const provinceFolder = htmlLinks(provinceIndex).find(link => {
    try { return decodeURIComponent(link.href).match(new RegExp('^' + municipalityCode.slice(0, 2) + '\\s+-\\s+.+/$')); } catch { return false; }
  });
  if (!provinceFolder) throw new Error('FEGA no ofrece una carpeta provincial para el municipio ' + municipalityCode + '.');
  const provinceUrl = new URL(provinceFolder.href, baseUrl);
  if (provinceUrl.hostname !== FEGA_HOST || !provinceUrl.pathname.startsWith(baseUrl.pathname)) throw new Error('La ruta provincial de FEGA no es válida.');
  const municipalityIndex = await fetchOfficialText(provinceUrl.toString(), fetchImpl);
  const archives = htmlLinks(municipalityIndex).filter(link => {
    let name = link.text;
    try { name = decodeURIComponent(name); } catch {}
    return new RegExp('^' + municipalityCode + '_rec_' + selected.year + '_\\d{8}_(?:gpkg|shp)\\.zip$', 'i').test(name);
  });
  const chosen = archives.find(item => /_gpkg\.zip$/i.test(item.text)) || archives.find(item => /_shp\.zip$/i.test(item.text));
  if (!chosen) throw new Error('No se ha localizado el paquete GPKG/SHP oficial de recintos para el municipio ' + municipalityCode + ' y campaña ' + selected.year + '.');
  const archiveName = decodeURIComponent(chosen.text);
  const archiveUrl = new URL(chosen.href, provinceUrl);
  if (archiveUrl.hostname !== FEGA_HOST || !archiveUrl.pathname.startsWith(provinceUrl.pathname) || !archiveName.startsWith(municipalityCode + '_rec_' + selected.year + '_')) {
    throw new Error('El enlace del paquete oficial no supera la validación de procedencia.');
  }

  const response = await fetchImpl(archiveUrl, { headers: { Accept: 'application/zip, application/octet-stream' }, signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error('No se pudo descargar el paquete oficial FEGA (HTTP ' + response.status + ').');
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) throw new Error('El paquete oficial supera el límite de ' + Math.round(maxBytes / 1024 / 1024) + ' MB.');
  const chunks = [];
  let receivedBytes = 0;
  for await (const chunk of response.body || []) {
    const part = Buffer.from(chunk);
    receivedBytes += part.length;
    if (receivedBytes > maxBytes) throw new Error('El paquete oficial supera el limite permitido.');
    chunks.push(part);
  }
  const bytes = Buffer.concat(chunks, receivedBytes);
  if (!bytes.length) throw new Error('El paquete oficial esta vacio.');
  if (bytes.length > maxBytes) throw new Error('El paquete oficial supera el limite permitido.');
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('FEGA no ha devuelto un archivo ZIP válido.');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const sourceKey = 'sigpac-recintos-' + municipalityCode + '-' + selected.year;
  const existing = await pool.query(
    'SELECT id, analysis_id AS "analysisId", title, document_kind AS "documentKind", file_name AS "fileName", mime_type AS "mimeType", byte_length AS "byteLength", sha256, campaign, dataset_date AS "datasetDate", accessed_at AS "accessedAt", source_url AS "sourceUrl", official_url AS "officialUrl", license, attribution, created_at AS "createdAt" FROM source_documents WHERE analysis_id = $1 AND source_key = $2 AND sha256 = $3',
    [String(analysis.id), sourceKey, sha256],
  );
  if (existing.rowCount) return existing.rows[0];

  const id = randomUUID();
  const storageKey = id + '.zip';
  const root = path.resolve(storageDir);
  const filePath = path.resolve(root, storageKey);
  if (!filePath.startsWith(root + path.sep)) throw new Error('Ruta de almacenamiento documental no válida.');
  await mkdir(root, { recursive: true });
  await writeFile(filePath, bytes, { flag: 'wx', mode: 0o640 });
  const datasetDate = archiveName.match(/_(\d{8})_(?:gpkg|shp)\.zip$/i)?.[1] || null;
  try {
    const result = await pool.query(
      `INSERT INTO source_documents
        (id, analysis_id, created_by, source_key, document_kind, title, source_name, source_url, official_url, file_name, mime_type, storage_key, byte_length, sha256, campaign, dataset_date, accessed_at, license, attribution)
       VALUES ($1,$2,$3,$4,'official_original',$5,$6,$7,$8,$9,'application/zip',$10,$11,$12,$13,$14,NOW(),'CC BY 4.0',$15)
       ON CONFLICT (analysis_id, source_key, sha256) DO NOTHING
       RETURNING id, analysis_id AS "analysisId", title, document_kind AS "documentKind", file_name AS "fileName", mime_type AS "mimeType", byte_length AS "byteLength", sha256, campaign, dataset_date AS "datasetDate", accessed_at AS "accessedAt", source_url AS "sourceUrl", official_url AS "officialUrl", license, attribution, created_at AS "createdAt"`,
      [id, String(analysis.id), userId, sourceKey, 'Cartografía oficial SIGPAC de recintos · municipio ' + municipalityCode,
        'Fondo Español de Garantía Agraria (FEGA) — SIGPAC', archiveUrl.toString(), feedUrl,
        archiveName, storageKey, bytes.length, sha256, selected.year, datasetDate,
        'FEGA · SIGPAC · licencia CC BY 4.0'],
    );
    if (result.rowCount) return result.rows[0];
    const duplicate = await pool.query(
      'SELECT id, analysis_id AS "analysisId", title, document_kind AS "documentKind", file_name AS "fileName", mime_type AS "mimeType", byte_length AS "byteLength", sha256, campaign, dataset_date AS "datasetDate", accessed_at AS "accessedAt", source_url AS "sourceUrl", official_url AS "officialUrl", license, attribution, created_at AS "createdAt" FROM source_documents WHERE analysis_id = $1 AND source_key = $2 AND sha256 = $3',
      [String(analysis.id), sourceKey, sha256],
    );
    await unlink(filePath).catch(() => {});
    return duplicate.rows[0] || null;
  } catch (error) {
    await unlink(filePath).catch(() => {});
    throw error;
  }
}


/**
 * Restores a missing derived SIGPAC extract from the analysis JSON already held in PostgreSQL.
 * It never fabricates or replaces an official original package.
 */
export async function restoreMissingDerivedSourceDocument({ document, analysis, pool, storageDir = process.env.SOURCE_DOCUMENTS_DIR || '/app/data/source-documents' } = {}) {
  if (document?.document_kind !== 'derived_extract' || !/\.geojson$/i.test(document.file_name || '')) return null;
  const filePath = resolveSourceDocumentPath(storageDir, document.storage_key);
  if (!filePath) return null;
  try {
    const existing = await lstat(filePath);
    if (existing.isFile() && !existing.isSymbolicLink()) return null;
    if (existing.isSymbolicLink()) throw new Error('El archivo derivado apunta a un enlace simbólico no permitido.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const collection = buildSigpacFeatureCollection(analysis);
  if (!collection) return null;
  const content = Buffer.from(JSON.stringify(collection, null, 2), 'utf8');
  if (content.length > 64 * 1024 * 1024) throw new Error('El extracto SIGPAC supera el limite documental de 64 MB.');
  const sha256 = createHash('sha256').update(content).digest('hex');
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content, { flag: 'wx', mode: 0o640 }).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  const fileName = 'sigpac-extract-' + sha256.slice(0, 16) + '.geojson';
  try {
    const result = await pool.query(
      `UPDATE source_documents SET sha256 = $1, byte_length = $2, file_name = $3, mime_type = 'application/geo+json'
       WHERE id = $4 AND document_kind = 'derived_extract'
       RETURNING id, analysis_id AS "analysisId", title, document_kind AS "documentKind", file_name AS "fileName", mime_type AS "mimeType", byte_length AS "byteLength", sha256, campaign, dataset_date AS "datasetDate", accessed_at AS "accessedAt", source_url AS "sourceUrl", official_url AS "officialUrl", license, attribution, created_at AS "createdAt"`,
      [sha256, content.length, fileName, String(document.id)],
    );
    if (result.rowCount) return result.rows[0];
    await unlink(filePath).catch(() => {});
    return null;
  } catch (error) {
    await unlink(filePath).catch(() => {});
    throw error;
  }
}

const CATASTRO_WFS_ROOT = 'https://ovc.catastro.meh.es/INSPIRE/wfsCP.aspx';
export async function persistOfficialCadastralGml({ analysis, userId, pool, storageDir = process.env.SOURCE_DOCUMENTS_DIR || '/app/data/source-documents', fetchImpl = fetch, maxBytes = 16777216 } = {}) {
  const reference = String(analysis?.reference_catastral || analysis?.referenceCatastral || '').toUpperCase().replace(/\s/g, '').slice(0, 14);
  if (!/^\d{5}[A-Z]\d{8}$/.test(reference)) throw new Error('La referencia catastral no permite identificar una parcela rústica válida de 14 caracteres.');
  const url = new URL(CATASTRO_WFS_ROOT);
  for (const [key, value] of Object.entries({ service: 'WFS', version: '2.0.0', request: 'GetFeature', STOREDQUERY_ID: 'GetParcel', refcat: reference, srsName: 'EPSG:4258' })) url.searchParams.set(key, value);
  const response = await fetchImpl(url, { redirect:'error', headers: { Accept: 'application/gml+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw new Error('Catastro WFS respondió HTTP ' + response.status + '.');
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) throw new Error('El GML de Catastro supera el límite permitido.');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > maxBytes) throw new Error('El GML de Catastro está vacío o supera el límite permitido.');
  const xml = bytes.toString('utf8');
  if (!/<(?:(?:\w+):)?FeatureCollection\b/i.test(xml) || /ExceptionReport|ExceptionText/i.test(xml) || !/CadastralParcel/i.test(xml)) throw new Error('Catastro no ha devuelto un GML de parcela reconocible para esta referencia.');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const sourceKey = 'catastro-inspire-gml-' + reference;
  const selectSql = 'SELECT id, analysis_id AS "analysisId", title, document_kind AS "documentKind", file_name AS "fileName", mime_type AS "mimeType", byte_length AS "byteLength", sha256, accessed_at AS "accessedAt", source_url AS "sourceUrl", official_url AS "officialUrl", license, attribution, created_at AS "createdAt" FROM source_documents WHERE analysis_id = $1 AND source_key = $2 AND sha256 = $3';
  const existing = await pool.query(selectSql, [String(analysis.id), sourceKey, sha256]);
  if (existing.rowCount) return existing.rows[0];
  const id = randomUUID();
  const storageKey = id + '.gml';
  const root = path.resolve(storageDir);
  const filePath = path.resolve(root, storageKey);
  if (!filePath.startsWith(root + path.sep)) throw new Error('Ruta de almacenamiento documental no válida.');
  await mkdir(root, { recursive: true });
  await writeFile(filePath, bytes, { flag: 'wx', mode: 0o640 });
  try {
    const result = await pool.query(`INSERT INTO source_documents (id, analysis_id, created_by, source_key, document_kind, title, source_name, source_url, official_url, file_name, mime_type, storage_key, byte_length, sha256, accessed_at, license, attribution) VALUES ($1,$2,$3,$4,'official_original',$5,$6,$7,$8,$9,'application/gml+xml',$10,$11,$12,NOW(),$13,$14) ON CONFLICT (analysis_id, source_key, sha256) DO NOTHING RETURNING id, analysis_id AS "analysisId", title, document_kind AS "documentKind", file_name AS "fileName", mime_type AS "mimeType", byte_length AS "byteLength", sha256, accessed_at AS "accessedAt", source_url AS "sourceUrl", official_url AS "officialUrl", license, attribution, created_at AS "createdAt"`, [id, String(analysis.id), userId, sourceKey, 'GML oficial INSPIRE de parcela catastral', 'Dirección General del Catastro — WFS INSPIRE GetParcel', url.toString(), 'https://www.catastro.hacienda.gob.es/webinspire/index.html', reference + '.gml', storageKey, bytes.length, sha256, 'Licencia DGC INSPIRE v1.0 (julio 2016); consultar condiciones oficiales.', 'Dirección General del Catastro']);
    if (result.rowCount) return result.rows[0];
    const duplicate = await pool.query(selectSql, [String(analysis.id), sourceKey, sha256]);
    await unlink(filePath).catch(() => {});
    return duplicate.rows[0] || null;
  } catch (error) {
    await unlink(filePath).catch(() => {});
    throw error;
  }
}
