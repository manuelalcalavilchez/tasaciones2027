import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const OFFICIAL_SOURCE_RESOURCES = [
  {
    id: 'sigpac-andalucia-downloads',
    category: 'SIGPAC',
    title: 'Descarga oficial de cartografía SIGPAC de Andalucía por provincia, municipio y campaña',
    publisher: 'Junta de Andalucía',
    url: 'https://www.juntadeandalucia.es/organismos/agriculturapescaaguaydesarrollorural/servicios/sigpac/visor/paginas/sigpac-descarga-informacion-geografica-shapes-provincias.html',
    formats: ['SHP'],
    availability: 'official-download',
    note: 'Descarga de conjuntos cartográficos oficiales. No equivale a una ficha PDF individual del recinto.',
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
      officialResources: OFFICIAL_SOURCE_RESOURCES.filter(item => item.category === 'SIGPAC').map(({ id, title, publisher, url, formats }) => ({ id, title, publisher, url, formats })),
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
  const officialUrl = OFFICIAL_SOURCE_RESOURCES.find(item => item.id === 'sigpac-andalucia-downloads')?.url || null;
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
  if (typeof storageKey !== 'string' || !/^[a-f0-9-]{36}\.geojson$/i.test(storageKey)) return null;
  const root = path.resolve(storageDir);
  const filePath = path.resolve(root, storageKey);
  return filePath.startsWith(root + path.sep) ? filePath : null;
}
