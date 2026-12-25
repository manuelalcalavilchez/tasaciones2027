import { geometryBbox, geometriesIntersect, relacionGeometrica, geometryAreaM2 } from './territorial.js';

const API_BASE = 'https://sigpac-hubcloud.es/ogcapi';
const USER_AGENT = 'TerritorialAnalysisPlatform/1.0 (+https://tecnologiaalcala.com)';
const MAX_PAGES = 3;
const PAGE_SIZE = 1000;
const MAX_FEATURES = 3000;
const MAX_BYTES = 8 * 1024 * 1024;
const RECINFO_BASE = 'https://sigpac-hubcloud.es/servicioconsultassigpac/query/recinfo/';
const RECINFO_DOC = 'https://sigpac-hubcloud.es/html/csp/consultas/codigoSigPac.html';
const MAX_RECINFO = 12;
const RECINFO_CONCURRENCY = 4;
const RECINFO_TIMEOUT_MS = 6000;
export const TOLERANCIA_SOLAPE_M2 = 1;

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
  const recinfo = feature.recinfo || null;
  const areaOgc = numberOrNull(firstValue(p, ['superficie', 'area', 'sup_recinto']));
  const areaOficial = areaOgc ?? recinfo?.superficie_m2 ?? null;
  const useCode = firstValue(p, ['uso_sigpac', 'uso']) ?? recinfo?.uso_sigpac ?? null;
  const areaCalculada = areaOficial == null ? geometryAreaM2(feature.geometry) : null;
  const pendienteValor = numberOrNull(firstValue(p, ['pendiente_media', 'pendiente']));
  const pendienteUnidad = firstValue(p, ['pendiente_unidad', 'unidad_pendiente']);
  const altitudValor = numberOrNull(firstValue(p, ['altitud']));
  const altitudUnidad = firstValue(p, ['altitud_unidad', 'unidad_altitud']);
  const campanaRecinto = firstValue(p, ['campana', 'ano_campana', 'exp_ano']) ?? recinfo?.campana ?? null;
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
    atributos_recinfo: recinfo ? { url: recinfo.url, fecha_consulta: recinfo.fecha_consulta,
      superficie_ha: recinfo.superficie_ha, uso_sigpac: recinfo.uso_sigpac,
      campana: recinfo.campana, metodo: 'Consulta oficial por identidad completa de recinto' } : null,
    campana_recinto_alcance: recinfo ? 'Campaña vigente según el catálogo del servicio de consultas; año no inferido.' : null,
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
  const year = firstValue(row, ['campana', 'ano_campana']);
  const campana = /^\d{4}$/.test(String(year ?? '')) ? String(year) : null;
  if (surfaceM2 == null && !uso && !campana) return null;
  return { url: RECINFO_BASE + expectedKey + '.json', fecha_consulta: fechaConsulta,
    superficie_ha: surfaceM2 != null ? ha : null, superficie_m2: surfaceM2, uso_sigpac: uso, campana };
}

async function recuperarRecinfo(recinto, get = getJson) {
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
    const record = normalizarRecinfo(await get(url, RECINFO_TIMEOUT_MS), clave, fechaConsulta);
    return { clave, record, source: { ...base, status: record ? 'ok' : 'partial',
      warning: record ? null : 'Respuesta vacía, ambigua, sin atributos utilizables o identidad no coincidente.' } };
  } catch (error) {
    return { clave, record: null, source: { ...base, status: 'unavailable', warning: 'Consulta recinfo no disponible.' } };
  }
}

export async function completarRecintosRecinfo(features, analisis, get = getJson) {
  // Se consultan únicamente recintos con intersección positiva significativa,
  // ordenados por solape. No se consultan candidatos, tocantes ni residuales.
  const needed = analisis.recintos.filter(r => r.clasificacion === 'interseccion'
    && r.sigpacReference && (!r.uso_sigpac || r.superficie_recinto_oficial_m2 == null));
  const distinct = [...new Map(needed.map(r => [r.sigpacReference, r])).values()];
  const requested = distinct.slice(0, MAX_RECINFO);
  const responses = [];
  for (let i = 0; i < requested.length; i += RECINFO_CONCURRENCY) {
    responses.push(...await Promise.all(requested.slice(i, i + RECINFO_CONCURRENCY).map(r => recuperarRecinfo(r, get))));
  }
  const valid = responses.filter(Boolean);
  const byKey = new Map(valid.filter(r => r.record).map(r => [r.clave, r.record]));
  return { features: features.map(f => byKey.has(sigpacKey(f.properties))
      ? { ...f, recinfo: byKey.get(sigpacKey(f.properties)) } : f),
    sources: valid.map(r => r.source), skipped: distinct.length - requested.length };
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

function enriquecerAtributos(recinto, cropDeclarations, fechaConsulta) {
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
    && atributos_estado.campana === 'correcto';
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
export function analyzeSigpacFeatures(recintoFeatures = [], cropFeatures = [], parcelGeometry, { toleranciaM2 = TOLERANCIA_SOLAPE_M2, fechaConsulta = new Date().toISOString() } = {}) {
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
    .sort((a, b) => b.solape_m2 - a.solape_m2);
  const residuales = evaluados.filter(r => r.clasificacion === 'residual_tolerancia').sort((a, b) => b.solape_m2 - a.solape_m2);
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
    ...enriquecerAtributos(recinto, recinto.sigpacReference ? (cropsByRecinto.get(recinto.sigpacReference) || []) : [], fechaConsulta),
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
  const estado = noCalculables.length || sumaSupera || (principal && principal.estado_atributos !== 'correcto') ? 'parcial' : 'correcto';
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
  ]);
  const recintoResult = collections[0].status === 'fulfilled' ? collections[0].value : null;
  const cropResult = collections[1].status === 'fulfilled' ? collections[1].value : null;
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
      cropDeclarationsCount: 0, sources, warnings: sources.map(source => source.warning),
    };
  }
  const originalFeatures = recintoResult?.features || [];
  const cropFeatures = cropResult?.features || [];
  let analisis = analyzeSigpacFeatures(originalFeatures, cropFeatures, parcelGeometry, { fechaConsulta: accessedAt });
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
    analisis = analyzeSigpacFeatures(supplement.features, cropFeatures, parcelGeometry, { fechaConsulta: accessedAt });
  }
  const truncated = Boolean(recintoResult?.truncated || cropResult?.truncated);
  const parcial = !recintoResult || !cropResult || truncated || analisis.estado !== 'correcto';
  const status = parcial ? 'partial' : 'ok';
  const warnings = [...analisis.avisos];
  if (supplement.skipped) warnings.push('Límite de consultas de atributos recinfo alcanzado; algunos recintos conservan atributos parciales.');
  if (supplement.sources.some(source => source.status !== 'ok')) warnings.push('Alguna consulta oficial de atributos por código no devolvió datos utilizables; no se han inventado.');
  if (!recintoResult) warnings.push(`No se han podido consultar los recintos SIGPAC: ${sources[0].warning}`);
  if (!cropResult) warnings.push(`No se han podido consultar los cultivos declarados: ${sources[1].warning}`);
  if (truncated) warnings.push('La consulta SIGPAC ha alcanzado el límite de páginas o elementos; los resultados pueden estar incompletos.');
  if (recintoResult?.numberMatched !== null && recintoResult?.numberMatched !== undefined && recintoResult.numberMatched > recintoResult.features.length) warnings.push('La colección de recintos contiene más candidatos que los recuperados.');
  if (cropResult?.numberMatched !== null && cropResult?.numberMatched !== undefined && cropResult.numberMatched > cropResult.features.length) warnings.push('La colección de cultivos declarados contiene más candidatos que los recuperados.');
  if (analisis.recinto_principal && analisis.recinto_principal.estado_atributos !== 'correcto') {
    warnings.push('El recinto SIGPAC principal tiene atributos esenciales no disponibles en el servicio consultado (uso, superficie o campaña); estado parcial por atributo en atributos_estado.');
  }
  return {
    status,
    estado: parcial ? 'parcial' : 'correcto',
    queriedAt: accessedAt,
    fecha_consulta: accessedAt,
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

export const sigpacInternals = { sigpacKey, normalizeRecinto, normalizeCrop };
