const SOURCE_FIELDS = ['license','licenseStatus','licenseUrl','attribution','coverage','datasetDate'];
const licensePriority = status => ({ verified: 3, conditions: 2, 'not-stated': 1 })[status] || 0;
const normalizeSourceUrl = value => {
  if (!value) return '';
  try { const url = new URL(value); return `${url.origin}${url.pathname}`; } catch { return String(value); }
};

export function collectSourceRecords(data = {}) {
  if (!data || typeof data !== 'object') return [];
  const records = [
    ...(Array.isArray(data.sources) ? data.sources : []),
    ...(Array.isArray(data.sigpac?.sources) ? data.sigpac.sources : []),
  ];
  const territorial = data.territorial || (data.terrain || data.protectedAreas ? data : null);
  if (territorial?.terrain?.source) {
    const terrain = territorial.terrain;
    records.push({ ...terrain.source, status: terrain.status || terrain.source.status, warning: [terrain.warning, terrain.source.metadataWarning, terrain.source.warning].filter(Boolean).join(' · ') || null });
  }
  for (const layer of territorial?.protectedAreas?.layers || []) {
    if (layer?.source) records.push({ ...layer.source, status: layer.status || layer.source.status, warning: layer.warning || layer.source.warning || null });
  }
  return records.filter(source => source && typeof source === 'object' && (source.name || source.service || source.url));
}

export function aggregateSourceRecords(records = []) {
  const groups = new Map();
  for (const source of records.filter(item => item && typeof item === 'object')) {
    const endpoint = normalizeSourceUrl(source.url);
    const key = [source.name || '', source.service || '', endpoint].join('|');
    let group = groups.get(key);
    if (!group) {
      group = { ...source, serviceEndpoint: endpoint, accessCount: 0, accessTimes: [], warnings: [], statuses: new Set(), _seenTimes: new Set(), _seenUnstamped: false };
      groups.set(key, group);
    }
    const times = Array.isArray(source.accessTimes) && source.accessTimes.length
      ? source.accessTimes
      : source.accessedAt ? [source.accessedAt] : [];
    if (times.length) {
      for (const time of times) {
        if (!time || group._seenTimes.has(time)) continue;
        group._seenTimes.add(time);
        group.accessTimes.push(time);
        group.accessCount += 1;
      }
      const declaredCount = Number(source.accessCount) || times.length;
      if (declaredCount > times.length) group.accessCount += declaredCount - times.length;
    } else if (!group._seenUnstamped) {
      group._seenUnstamped = true;
      group.accessCount += Number(source.accessCount) || 1;
    }
    if (source.status) group.statuses.add(source.status);
    for (const warning of [...(Array.isArray(source.warnings) ? source.warnings : []), source.warning].filter(Boolean)) {
      if (!group.warnings.includes(warning)) group.warnings.push(warning);
    }
    const sourceLicensePriority = licensePriority(source.licenseStatus);
    const groupLicensePriority = licensePriority(group.licenseStatus);
    for (const field of SOURCE_FIELDS) {
      if (!source[field]) continue;
      if (!group[field] || sourceLicensePriority > groupLicensePriority) group[field] = source[field];
    }
  }
  return [...groups.values()].map(group => {
    group.accessTimes.sort((a, b) => new Date(a) - new Date(b));
    if (group.accessTimes.length) {
      group.accessedFrom = group.accessTimes[0];
      group.accessedTo = group.accessTimes[group.accessTimes.length - 1];
      group.accessedAt = group.accessedTo;
    }
    if (group.accessCount > 1 && group.serviceEndpoint) {
      group.sampleRequestUrl = group.url;
      group.url = group.serviceEndpoint;
    }
    const statuses = [...group.statuses];
    group.status = statuses.length && statuses.every(status => status === 'unavailable') ? 'unavailable' : statuses.some(status => ['partial', 'unavailable', 'error'].includes(status)) ? 'partial' : statuses[0] || group.status || 'unknown';
    group.warning = group.warnings.join(' · ') || null;
    delete group.statuses;
    delete group._seenTimes;
    delete group._seenUnstamped;
    return group;
  }).sort((a, b) => String(a.name || a.service || '').localeCompare(String(b.name || b.service || ''), 'es'));
}

export function collectLotSourceRecords(analysisRows = [], lotData = {}) {
  const records = analysisRows.flatMap(row => collectSourceRecords(row?.data || row));
  records.push(...collectSourceRecords(lotData));
  return aggregateSourceRecords(records);
}

export function publicAnalysisData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const { raw, ...safeData } = data;
  return safeData;
}

// ---------------------------------------------------------------------------
// Bloque A (T01-T04): presentación en español, fechas, códigos y territorio.
// Funciones puras compartidas por los generadores PDF (report.js y
// valuation-engine/report.js). No inventan datos: lo desconocido se etiqueta
// como «No disponible», «No comprobado» o «No aplica», según el caso.
// ---------------------------------------------------------------------------

export const STATUS_LABELS_ES = {
  ok: 'Correcto', complete: 'Correcto', completed: 'Correcto', correcto: 'Correcto',
  success: 'Correcto', available: 'Correcto', valid: 'Correcto',
  partial: 'Parcial', parcial: 'Parcial', truncated: 'Parcial',
  unavailable: 'No disponible', error: 'No disponible', failed: 'No disponible',
  not_available: 'No disponible', missing: 'No disponible',
  not_consulted: 'No comprobado', not_checked: 'No comprobado', unknown: 'No comprobado',
  pending: 'No comprobado', unchecked: 'No comprobado',
  not_applicable: 'No aplica', na: 'No aplica', 'n/a': 'No aplica', no_aplica: 'No aplica',
  consulted: 'Consultado', consultado: 'Consultado',
  draft: 'Borrador', final: 'Final', verified: 'Verificado', unverified: 'No verificado',
};

export function statusLabelEs(status) {
  if (status == null || status === '') return 'No comprobado';
  const key = String(status).trim().toLowerCase();
  if (STATUS_LABELS_ES[key]) return STATUS_LABELS_ES[key];
  // Un texto ya redactado en español se conserva; un token técnico suelto no
  // se muestra tal cual porque el lector no puede interpretarlo.
  if (/\s/.test(String(status).trim())) return String(status).trim();
  return `No comprobado (estado interno: ${status})`;
}

export function formatEsNumber(value, decimals = 0) {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return 'No disponible';
  // useGrouping siempre: la auditoría exige 1.643, no 1643.
  return new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: 0, maximumFractionDigits: decimals, useGrouping: 'always',
  }).format(Number(value));
}

function asDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatEsDate(value) {
  const date = asDate(value);
  if (!date) return null;
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid',
  }).format(date);
}

export function formatEsDateTime(value) {
  const date = asDate(value);
  if (!date) return null;
  const day = formatEsDate(date);
  const time = new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Madrid',
  }).format(date);
  return `${day}, ${time}`;
}

export function sameMadridDay(a, b) {
  const da = asDate(a); const db = asDate(b);
  if (!da || !db) return false;
  const fmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Madrid' });
  return fmt.format(da) === fmt.format(db);
}

export function normalizeAddressText(value) {
  if (value == null || value === '') return null;
  return String(value)
    .replace(/([A-Za-zÁÉÍÓÚÜÑáéíóúüñ])\.(?=[A-ZÁÉÍÓÚÜÑ])/g, '$1. ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function pluralEs(count, singular, plural) {
  return `${formatEsNumber(count)} ${Number(count) === 1 ? singular : (plural || `${singular}s`)}`;
}

const PROVINCES_BY_CODE = {
  '01': ['Álava', 'País Vasco'], '02': ['Albacete', 'Castilla-La Mancha'],
  '03': ['Alicante', 'Comunitat Valenciana'], '04': ['Almería', 'Andalucía'],
  '05': ['Ávila', 'Castilla y León'], '06': ['Badajoz', 'Extremadura'],
  '07': ['Illes Balears', 'Illes Balears'], '08': ['Barcelona', 'Cataluña'],
  '09': ['Burgos', 'Castilla y León'], '10': ['Cáceres', 'Extremadura'],
  '11': ['Cádiz', 'Andalucía'], '12': ['Castellón', 'Comunitat Valenciana'],
  '13': ['Ciudad Real', 'Castilla-La Mancha'], '14': ['Córdoba', 'Andalucía'],
  '15': ['A Coruña', 'Galicia'], '16': ['Cuenca', 'Castilla-La Mancha'],
  '17': ['Girona', 'Cataluña'], '18': ['Granada', 'Andalucía'],
  '19': ['Guadalajara', 'Castilla-La Mancha'], '20': ['Gipuzkoa', 'País Vasco'],
  '21': ['Huelva', 'Andalucía'], '22': ['Huesca', 'Aragón'],
  '23': ['Jaén', 'Andalucía'], '24': ['León', 'Castilla y León'],
  '25': ['Lleida', 'Cataluña'], '26': ['La Rioja', 'La Rioja'],
  '27': ['Lugo', 'Galicia'], '28': ['Madrid', 'Comunidad de Madrid'],
  '29': ['Málaga', 'Andalucía'], '30': ['Murcia', 'Región de Murcia'],
  '31': ['Navarra', 'Navarra'], '32': ['Ourense', 'Galicia'],
  '33': ['Asturias', 'Asturias'], '34': ['Palencia', 'Castilla y León'],
  '35': ['Las Palmas', 'Canarias'], '36': ['Pontevedra', 'Galicia'],
  '37': ['Salamanca', 'Castilla y León'], '38': ['Santa Cruz de Tenerife', 'Canarias'],
  '39': ['Cantabria', 'Cantabria'], '40': ['Segovia', 'Castilla y León'],
  '41': ['Sevilla', 'Andalucía'], '42': ['Soria', 'Castilla y León'],
  '43': ['Tarragona', 'Cataluña'], '44': ['Teruel', 'Aragón'],
  '45': ['Toledo', 'Castilla-La Mancha'], '46': ['Valencia', 'Comunitat Valenciana'],
  '47': ['Valladolid', 'Castilla y León'], '48': ['Bizkaia', 'País Vasco'],
  '49': ['Zamora', 'Castilla y León'], '50': ['Zaragoza', 'Aragón'],
  '51': ['Ceuta', 'Ceuta'], '52': ['Melilla', 'Melilla'],
};

const foldName = (value) => String(value || '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Provincia y comunidad a partir del nombre de provincia o de la referencia. */
export function territoryFor({ province = null, reference = null } = {}) {
  if (province) {
    const wanted = foldName(province);
    for (const [code, [name, community]] of Object.entries(PROVINCES_BY_CODE)) {
      if (foldName(name) === wanted) return { provinceCode: code, province: name, community };
    }
  }
  const digits = String(reference || '').match(/^(\d{2})/)?.[1];
  if (digits && PROVINCES_BY_CODE[digits]) {
    const [name, community] = PROVINCES_BY_CODE[digits];
    return { provinceCode: digits, province: name, community };
  }
  return { provinceCode: null, province: province || null, community: null };
}

export const CODE_GLOSSARY = {
  nature: { RU: 'Rústico', UR: 'Urbano' },
  sigpacUse: {
    MB: 'Monte bajo', TA: 'Tierras arables', OL: 'Olivar', PS: 'Pastizal',
    PA: 'Pasto con arbolado', PR: 'Pasto arbustivo', FO: 'Forestal',
    IM: 'Improductivo', ED: 'Edificaciones', AG: 'Corrientes y superficies de agua',
    ZU: 'Zona urbana', CA: 'Viales', VI: 'Viñedo', FY: 'Frutales',
  },
  layer: {
    DPH: 'Dominio público hidráulico',
    ZFP: 'Zona de flujo preferente',
    q10: 'Lámina de inundación con periodo de retorno de 10 años',
    q50: 'Lámina de inundación con periodo de retorno de 50 años',
    q100: 'Lámina de inundación con periodo de retorno de 100 años',
    q500: 'Lámina de inundación con periodo de retorno de 500 años',
  },
  aspect: {
    N: 'Norte', NE: 'Noreste', E: 'Este', SE: 'Sureste',
    S: 'Sur', SW: 'Suroeste', W: 'Oeste', NW: 'Noroeste',
  },
};

/**
 * Decodifica un código conocido conservándolo entre paréntesis.
 * Un código desconocido se marca como no catalogado; un texto ya redactado
 * (con espacios o más de tres caracteres alfabéticos) se devuelve tal cual.
 */
export function decodeCodeText(kind, code) {
  if (code == null || code === '') return 'No disponible';
  const raw = String(code).trim();
  if (kind === 'intensity') {
    if (raw === '00' || raw === '0') return 'Sin intensidad productiva consignada (00)';
    return `Intensidad productiva ${raw}`;
  }
  const table = CODE_GLOSSARY[kind] || {};
  const label = table[raw] || table[raw.toUpperCase()] || table[raw.toLowerCase()];
  if (label) return `${label} (${raw})`;
  if (/\s/.test(raw) || /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{4,}$/.test(raw)) return raw;
  return `${raw} (significado no catalogado)`;
}

/** Nombre comprensible de una capa técnica WFS (DPH, ZFP, q100…). */
export function friendlyLayerName(serviceOrLayer, fallback = null) {
  const text = String(serviceOrLayer || '');
  const q = text.match(/q(10|50|100|500)\b/i);
  if (q) return `${CODE_GLOSSARY.layer[`q${q[1]}`]} (q${q[1]})`;
  if (/ZFP/i.test(text)) return `${CODE_GLOSSARY.layer.ZFP} (ZFP)`;
  if (/DPH/i.test(text)) {
    const qualifier = /deslindado/i.test(text) ? ' deslindado' : /estimado/i.test(text) ? ' cartográfico estimado' : '';
    return `${CODE_GLOSSARY.layer.DPH}${qualifier} (DPH)`;
  }
  return fallback || text || 'Capa no identificada';
}
