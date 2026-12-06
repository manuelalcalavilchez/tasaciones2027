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

[executed on device: easyoanel (d1712518-f8ff-4227-b73a-6617caae72f6)]