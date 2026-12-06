import { XMLParser } from 'fast-xml-parser';
import proj4 from 'proj4';

const CATASTRO_JSON = 'https://ovc.catastro.meh.es/OVCServWeb/OVCWcfCallejero/COVCCallejero.svc/json/Consulta_DNPRC';
const CATASTRO_WFS = 'https://ovc.catastro.meh.es/INSPIRE/wfsCP.aspx';
const PNOA_WMS = 'https://www.ign.es/wms-inspire/pnoa-ma';
const PNOA_HISTORIC_WMS = 'https://www.ign.es/wms/pnoa-historico';
const IGN_RASTER_WMS = 'https://www.ign.es/wms-inspire/mapa-raster';
const CATASTRO_WMS = 'https://ovc.catastro.meh.es/Cartografia/WMS/ServidorWMS.aspx';
const SIU_WMS = 'https://mapas.fomento.gob.es/arcgis/services/SIU/Servicios_OGC/MapServer/WMSServer';
const GVA_PLANNING_WMS = 'https://terramapas.icv.gva.es/0702_Planeamiento';
const MURCIA_PLANNING_WMS = 'https://mapas-gis-inter.carm.es/geoserver/SIT_USU_PLA_URB_CARM/wms';
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: true,
});

for (const zone of [27, 28, 29, 30, 31]) {
  proj4.defs(`EPSG:258${zone}`, `+proj=utm +zone=${zone} +ellps=GRS80 +units=m +no_defs +type=crs`);
}
proj4.defs('EPSG:4258', '+proj=longlat +ellps=GRS80 +no_defs +type=crs');
proj4.defs('EPSG:4326', '+proj=longlat +datum=WGS84 +no_defs +type=crs');
proj4.defs('EPSG:3857', '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +no_defs +type=crs');

const asList = (value) => value == null ? [] : Array.isArray(value) ? value : [value];
const valueText = (value) => {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  if (typeof value === 'object') return value['#text'] == null ? '' : String(value['#text']).trim();
  return '';
};
const numberValue = (value) => {
  const raw = valueText(value).replace(',', '.');
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};
const compact = (obj) => Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== null && value !== undefined && value !== ''));

function findAll(node, key, out = []) {
  if (!node || typeof node !== 'object') return out;
  for (const [name, value] of Object.entries(node)) {
    if (name === key) out.push(...asList(value));
    if (value && typeof value === 'object') findAll(value, key, out);
  }
  return out;
}

function extractEpsg(srsName = '') {
  const match = String(srsName).match(/(?:EPSG(?::|\/\d+\/|\/))(\d{4,6})/i) || String(srsName).match(/\/(\d{4,6})$/);
  return match ? `EPSG:${match[1]}` : 'EPSG:4258';
}

function coordinatePair(x, y, sourceCrs) {
  const code = extractEpsg(sourceCrs);
  if (code === 'EPSG:4258' || code === 'EPSG:4326' || code === 'EPSG:4230') {
    // Catastro's INSPIRE WFS serializes geographic axes as latitude, longitude.
    return [Number(y), Number(x)];
  }
  try {
    return proj4(code, 'EPSG:4326', [Number(x), Number(y)]);
  } catch {
    return [Number(x), Number(y)];
  }
}

function parsePositionList(posList, sourceCrs) {
  const raw = valueText(posList).split(/\s+/).map(Number).filter(Number.isFinite);
  if (raw.length < 6) return [];
  const dimension = Number(posList?.['@_srsDimension'] || 2);
  const points = [];
  for (let i = 0; i + dimension - 1 < raw.length; i += dimension) {
    const [lon, lat] = coordinatePair(raw[i], raw[i + 1], sourceCrs);
    if (Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90) points.push([lon, lat]);
  }
  if (points.length && (points[0][0] !== points.at(-1)[0] || points[0][1] !== points.at(-1)[1])) points.push([...points[0]]);
  return points.length >= 4 ? points : [];
}

export function parseParcelGeometry(xml) {
  const parsed = parser.parse(xml);
  const features = findAll(parsed, 'CadastralParcel');
  const polygons = [];
  let areaM2 = null;
  let beginDate = null;
  let parcelReference = null;

  for (const feature of features) {
    const multiSurface = feature?.geometry?.MultiSurface || feature?.geometry?.MultiCurve || {};
    const srsName = multiSurface['@_srsName'] || findAll(multiSurface, 'posList')[0]?.['@_srsName'] || 'EPSG:4258';
    const members = asList(multiSurface.surfaceMember);
    for (const member of members) {
      const patches = findAll(member, 'PolygonPatch');
      for (const patch of patches) {
        const exterior = patch?.exterior?.LinearRing?.posList;
        const outer = parsePositionList(exterior, srsName);
        if (!outer.length) continue;
        const inner = asList(patch?.interior).map((ring) => parsePositionList(ring?.LinearRing?.posList, srsName)).filter((ring) => ring.length);
        polygons.push([outer, ...inner]);
      }
    }
    if (areaM2 == null) areaM2 = numberValue(feature.areaValue);
    if (!beginDate) beginDate = valueText(feature.beginLifespanVersion) || null;
    if (!parcelReference) parcelReference = valueText(feature.nationalCadastralReference) || null;
  }

  if (!polygons.length) return { geometry: null, areaM2, beginDate, parcelReference, warning: 'Catastro no devolvió geometría INSPIRE interpretable.' };
  const all = polygons.flat(2);
  const bbox = [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))];
  return {
    geometry: { type: 'MultiPolygon', coordinates: polygons },
    areaM2,
    beginDate,
    parcelReference,
    bbox,
  };
}

function normaliseUnit(unit) {
  const id = unit?.idbi || {};
  const rc = id.rc || {};
  const location = unit?.dt || {};
  const locs = location?.locs || {};
  const urban = locs?.lous?.lourb || locs?.lors?.lourb || {};
  const rural = locs?.lors?.lorus || locs?.lous?.lorus || {};
  const direction = urban?.dir || {};
  const polygonParcel = rural?.cpp || {};
  const address = valueText(unit?.ldt) || valueText(location.ldt) || [direction.tv, direction.nv, direction.pnp, location.nm, location.np].filter(Boolean).join(' ');
  return compact({
    referenceCatastral: [rc.pc1, rc.pc2, rc.car, rc.cc1, rc.cc2].map(valueText).join('') || null,
    propertyType: valueText(id.cn) || null,
    province: valueText(location.np) || null,
    municipality: valueText(location.nm) || null,
    municipalityCode: valueText(location.cmc) || null,
    address: address || null,
    postalCode: valueText(urban.dp) || null,
    district: valueText(urban.dm) || null,
    paraje: valueText(rural.npa) || null,
    polygon: valueText(polygonParcel.cpo) || null,
    parcel: valueText(polygonParcel.cpa) || null,
    use: valueText(unit?.debi?.luso) || null,
    surfaceM2: numberValue(unit?.debi?.sfc),
    participation: valueText(unit?.debi?.cpt) || null,
    yearBuilt: numberValue(unit?.debi?.ant),
  });
}

function normaliseConstruction(item) {
  const internal = item?.dt?.lourb?.loint || {};
  return compact({
    use: valueText(item?.lcd) || null,
    typology: valueText(item?.dvcons?.dtip) || null,
    surfaceM2: numberValue(item?.dfcons?.stl),
    block: valueText(internal.bq) || null,
    staircase: valueText(internal.es) || null,
    floor: valueText(internal.pt) || null,
    door: valueText(internal.pu) || null,
  });
}

function normaliseSubparcel(item) {
  const data = item?.dspr || {};
  return compact({
    code: valueText(item?.cspr) || null,
    cadastralClassification: valueText(data.ccc) || null,
    crop: valueText(data.dcc) || null,
    productiveIntensity: valueText(data.ip) || null,
    surfaceM2: numberValue(data.ssp),
  });
}

async function getText(url, timeoutMs = 22000) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'TerritorialAnalysisPlatform/1.0 (+https://tecnologiaalcala.com)', Accept: '*/*' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`Fuente externa HTTP ${response.status}`);
  return response.text();
}

export function normaliseReference(input) {
  const reference = String(input || '').toUpperCase().replace(/[\s-]/g, '');
  if (![14, 18, 20].includes(reference.length) || !/^[A-Z0-9]+$/.test(reference) || !/\d/.test(reference)) {
    const error = new Error('La referencia catastral debe tener 14, 18 o 20 caracteres alfanuméricos.');
    error.status = 422;
    throw error;
  }
  return reference;
}

export async function fetchCadastralData(input) {
  const reference = normaliseReference(input);
  const parcelReference = reference.slice(0, 14);
  const dataUrl = new URL(CATASTRO_JSON);
  dataUrl.searchParams.set('RefCat', reference);
  const geometryUrl = new URL(CATASTRO_WFS);
  geometryUrl.searchParams.set('service', 'WFS');
  geometryUrl.searchParams.set('version', '2.0.0');
  geometryUrl.searchParams.set('request', 'GetFeature');
  geometryUrl.searchParams.set('STOREDQUERY_ID', 'GetParcel');
  geometryUrl.searchParams.set('refcat', parcelReference);
  geometryUrl.searchParams.set('srsName', 'EPSG:4258');

  const [dataResult, geometryResult] = await Promise.allSettled([getText(dataUrl.toString()), getText(geometryUrl.toString())]);
  if (dataResult.status !== 'fulfilled') throw new Error(`No se pudo consultar el servicio de datos del Catastro: ${dataResult.reason?.message || 'error de conexión'}`);

  let payload;
  try { payload = JSON.parse(dataResult.value); } catch { throw new Error('El servicio del Catastro devolvió una respuesta JSON no válida.'); }
  const root = payload?.consulta_dnprcResult || payload?.Consulta_DNPRCResult || payload;
  const bico = root?.bico || {};
  const units = asList(bico.bi).map(normaliseUnit);
  const constructions = asList(bico.lcons?.cons ?? bico.lcons).map(normaliseConstruction);
  const subparcels = asList(bico.lspr?.spr ?? bico.lspr).map(normaliseSubparcel);
  const finca = bico.finca || {};
  const physical = finca?.dff || {};
  const property = compact({
    address: valueText(finca.ldt) || null,
    type: valueText(finca.ltp) || null,
    landSurfaceM2: numberValue(physical.ssf) ?? numberValue(physical.ss),
    solarSurfaceM2: numberValue(physical.ss),
    graphicInformationUrl: valueText(finca?.infgraf?.igraf) || null,
  });

  if (!units.length && !Object.keys(finca).length) {
    const errors = findAll(root, 'des') .map(valueText).filter(Boolean);
    const error = new Error(errors[0] || 'Catastro no ha encontrado ningún inmueble con esa referencia.');
    error.status = 404;
    throw error;
  }

  let geometry = { geometry: null, areaM2: null, beginDate: null, parcelReference, warning: 'La geometría no está disponible en este momento.' };
  if (geometryResult.status === 'fulfilled') {
    try { geometry = parseParcelGeometry(geometryResult.value); }
    catch { geometry.warning = 'La geometría recibida no pudo interpretarse.'; }
  }

  const now = new Date().toISOString();
  return {
    referenceInput: reference,
    parcelReference,
    queriedAt: now,
    cadastralUnits: units,
    property,
    constructions,
    subparcels,
    parcel: compact({
      reference: geometry.parcelReference || parcelReference,
      areaM2: geometry.areaM2 ?? property.landSurfaceM2 ?? null,
      areaSource: geometry.areaM2 != null ? 'Catastro INSPIRE WFS GetParcel' : property.landSurfaceM2 != null ? 'Catastro Consulta_DNPRC' : null,
      geometryBeginDate: geometry.beginDate,
      bbox: geometry.bbox || null,
    }),
    geometry: geometry.geometry,
    warnings: [geometry.warning].filter(Boolean),
    sources: [
      {
        name: 'Dirección General del Catastro — datos catastrales no protegidos', service: 'COVCCallejero.svc / Consulta_DNPRC (JSON)', url: dataUrl.toString(), accessedAt: now,
        license: 'Servicio web libre para datos catastrales no protegidos; no se declara una licencia CC BY específica. Aplican las condiciones de uso de la Sede Electrónica y las limitaciones operativas del servicio.',
        licenseStatus: 'conditions', licenseUrl: 'https://www.sedecatastro.gob.es/Accesos/SECAccDescargaDatos.aspx',
        attribution: 'Dirección General del Catastro', coverage: 'Territorio nacional bajo competencia de la DGC; excluye País Vasco y Navarra.',
        datasetDate: 'El servicio no expone fecha de actualización por inmueble; se registra la fecha de consulta.',
      },
      {
        name: 'Dirección General del Catastro — cartografía INSPIRE', service: 'WFS GetParcel', url: geometryUrl.toString(), accessedAt: now, status: geometryResult.status === 'fulfilled' && geometry.geometry ? 'ok' : 'unavailable',
        license: 'Licencia DGC INSPIRE v1.0 (julio de 2016): permite el uso propio y productos de valor añadido transformados; no redistribuir la información catastral original sin transformación.',
        licenseStatus: 'verified', licenseUrl: 'https://www.catastro.hacienda.gob.es/webinspire/documentos/Licencia.pdf',
        attribution: 'Dirección General del Catastro', coverage: 'Territorio nacional bajo competencia de la DGC; excluye País Vasco y Navarra.',
        datasetDate: 'El servicio WFS no expone fecha de actualización por inmueble; se registra la fecha de consulta.',
      },
    ],
    raw: { catastro: root },
  };
}

export function projectToMercator(point) {
  return proj4('EPSG:4326', 'EPSG:3857', point);
}

function mapExtent(geometry, width, height) {
  if (!geometry?.coordinates?.length) throw new Error('No hay geometría parcelaria para encuadrar el mapa.');
  const points = geometry.coordinates.flat(2).map(projectToMercator);
  let [minX, minY, maxX, maxY] = [
    Math.min(...points.map((point) => point[0])), Math.min(...points.map((point) => point[1])),
    Math.max(...points.map((point) => point[0])), Math.max(...points.map((point) => point[1])),
  ];
  const padX = Math.max((maxX - minX) * 0.22, 35);
  const padY = Math.max((maxY - minY) * 0.22, 35);
  minX -= padX; maxX += padX; minY -= padY; maxY += padY;
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const aspect = width / height;
  let spanX = maxX - minX;
  let spanY = maxY - minY;
  if (spanX / spanY < aspect) spanX = spanY * aspect;
  else spanY = spanX / aspect;
  return [centerX - spanX / 2, centerY - spanY / 2, centerX + spanX / 2, centerY + spanY / 2];
}

async function fetchWmsMap({ url, layers, version = '1.3.0', geometry, width = 1100, height = 760, transparent = true }) {
  const bbox = mapExtent(geometry, width, height);
  const requestUrl = new URL(url);
  const params = {
    SERVICE: 'WMS', VERSION: version, REQUEST: 'GetMap', LAYERS: layers, STYLES: '',
    BBOX: bbox.join(','), WIDTH: String(width), HEIGHT: String(height), FORMAT: 'image/png',
    TRANSPARENT: transparent ? 'true' : 'false',
  };
  params[version === '1.3.0' ? 'CRS' : 'SRS'] = 'EPSG:3857';
  for (const [key, value] of Object.entries(params)) requestUrl.searchParams.set(key, value);
  const response = await fetch(requestUrl, {
    headers: { 'User-Agent': 'TerritorialAnalysisPlatform/1.0', Accept: 'image/png' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`WMS HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 1000 || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('El servicio cartográfico no devolvió una imagen PNG válida.');
  }
  return { buffer, bbox, width, height, sourceUrl: url, layers, version };
}

export function getPlanningSourceForProvince(province) {
  const value = String(province || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const code = value.slice(0, 2);
  const provinceNames = value.split(/[\/,]/).map((part) => part.trim());
  const isValencianCommunity = provinceNames.some((part) => ['alicante', 'alacant', 'castellon', 'castello', 'valencia'].includes(part)) || ['03', '12', '46'].includes(value);
  if (isValencianCommunity) {
    return {
      name: 'Institut Cartogràfic Valencià — Planeamiento urbanístico',
      service: 'WMS Planeamiento.Clasificacion + Planeamiento.Zonificacion',
      url: GVA_PLANNING_WMS,
      layers: 'Planeamiento.Clasificacion,Planeamiento.Zonificacion',
      version: '1.3.0',
    };
  }
  if (value === 'murcia' || value === 'region de murcia' || code === '30') {
    return {
      name: 'IDERM — Planeamiento urbanístico de la Región de Murcia',
      service: 'WMS clases_plu_ze_37mun + plu_ze_37_mun_uso_suelo',
      url: MURCIA_PLANNING_WMS,
      layers: 'clases_plu_ze_37mun,plu_ze_37_mun_uso_suelo',
      version: '1.3.0',
    };
  }
  return {
    name: 'Sistema de Información Urbana — Ministerio de Vivienda y Agenda Urbana',
    service: 'WMS OGC_Clases_Suelo',
    url: SIU_WMS,
    layers: 'OGC_Clases_Suelo',
    version: '1.1.1',
  };
}

export async function fetchPnoaMap(geometry, width = 1100, height = 760) {
  return fetchWmsMap({ url: PNOA_WMS, layers: 'OI.OrthoimageCoverage', version: '1.3.0', geometry, width, height, transparent: false });
}

export async function fetchPlanningMap(geometry, parcelReference, width = 1100, height = 760) {
  const source = getPlanningSourceForProvince(parcelReference);
  const map = await fetchWmsMap({ ...source, geometry, width, height, transparent: true });
  return { ...map, name: source.name, service: source.service };
}

export const CARTOGRAPHIC_SOURCES = {
  pnoa: { url: PNOA_WMS, layer: 'OI.OrthoimageCoverage', version: '1.3.0' },
  pnoaHistoric: { url: PNOA_HISTORIC_WMS, version: '1.1.1' },
  ignRaster: { url: IGN_RASTER_WMS, layer: 'mtn_rasterizado', version: '1.3.0' },
  catastro: { url: CATASTRO_WMS, layer: 'Catastro', version: '1.1.1' },
};

[executed on device: easyoanel (d1712518-f8ff-4227-b73a-6617caae72f6)]