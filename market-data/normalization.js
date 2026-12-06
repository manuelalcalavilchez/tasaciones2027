const positive = (value) => Number.isFinite(Number(value)) && Number(value) > 0;
const optionalNumber = (value) => value === '' || value == null ? null : Number(value);
const clean = (value, max = 500) => String(value ?? '').trim().slice(0, max);

export function normalizeStatisticsRow(row = {}) {
  const year = Number(row.datasetYear ?? row.dataset_year);
  const geographyLevel = clean(row.geographyLevel ?? row.geography_level, 40);
  const cropGroup = clean(row.cropGroup ?? row.crop_group, 12).toUpperCase();
  const cropName = clean(row.cropName ?? row.crop_name, 120);
  const price = optionalNumber(row.priceEurHa ?? row.price_eur_ha);
  if (!Number.isInteger(year) || year < 1980 || year > 2200) throw new Error('Año estadístico no válido.');
  if (!['national', 'autonomous_community', 'province'].includes(geographyLevel)) throw new Error('Nivel geográfico no válido.');
  if (geographyLevel === 'province' && (!clean(row.provinceCode ?? row.province_code, 10) || !clean(row.provinceName ?? row.province_name, 120))) throw new Error('La estadística provincial requiere código y nombre de provincia.');
  if (geographyLevel === 'autonomous_community' && !clean(row.regionName ?? row.region_name, 120)) throw new Error('La estadística autonómica requiere comunidad autónoma.')
  if (!cropGroup || !cropName) throw new Error('La agrupación y el nombre del cultivo son obligatorios.');
  if (price !== null && (!Number.isFinite(price) || price <= 0)) throw new Error('El precio estadístico debe ser positivo.');
  const indexValue = optionalNumber(row.indexValue ?? row.index_value);
  const variationPct = optionalNumber(row.variationPct ?? row.variation_pct);
  const baseYear = optionalNumber(row.baseYear ?? row.base_year);
  if ([indexValue, variationPct, baseYear].some((value) => value !== null && !Number.isFinite(value))) throw new Error('Índice, variación o año base no válido.');
  if (indexValue !== null && indexValue <= 0) throw new Error('El índice debe ser positivo.');
  if (baseYear !== null && (!Number.isInteger(baseYear) || baseYear < 1980 || baseYear > 2200)) throw new Error('El año base no es válido.')
  if (price === null && indexValue === null && variationPct === null) {
    throw new Error('La fila debe contener precio, índice o variación.');
  }
  return {
    datasetYear: year,
    baseYear,
    geographyLevel,
    regionCode: clean(row.regionCode ?? row.region_code, 20) || null,
    regionName: clean(row.regionName ?? row.region_name, 120) || null,
    provinceCode: clean(row.provinceCode ?? row.province_code, 10) || null,
    provinceName: clean(row.provinceName ?? row.province_name, 120) || null,
    cropGroup,
    cropName,
    priceEurHa: price,
    indexValue,
    variationPct,
    metadata: row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata) ? row.metadata : {},
  };
}

export function normalizeListing(input = {}) {
  const title = clean(input.title, 300);
  const landAreaHa = optionalNumber(input.landAreaHa ?? input.land_area_ha);
  const askingPriceEur = optionalNumber(input.askingPriceEur ?? input.asking_price_eur);
  const url = clean(input.canonicalUrl ?? input.canonical_url, 2000);
  const irrigationType = clean(input.irrigationType ?? input.irrigation_type, 20) || 'unknown';
  const listingStatus = clean(input.listingStatus ?? input.listing_status, 20) || 'active';
  if (!title) throw new Error('El anuncio necesita un título.');
  if (url && !/^https:\/\//i.test(url)) throw new Error('La URL del anuncio debe usar HTTPS.');
  if (landAreaHa !== null && (!Number.isFinite(landAreaHa) || landAreaHa <= 0)) throw new Error('La superficie debe ser positiva.');
  if (askingPriceEur !== null && (!Number.isFinite(askingPriceEur) || askingPriceEur <= 0)) throw new Error('El precio anunciado debe ser positivo.');
  if (!['irrigated', 'dryland', 'mixed', 'unknown'].includes(irrigationType)) throw new Error('Tipo de riego no válido.');
  if (!['active', 'inactive', 'withdrawn', 'sold', 'unknown'].includes(listingStatus)) throw new Error('Estado del anuncio no válido.');
  const publishedAt = clean(input.publishedAt ?? input.published_at, 10) || null;
  if (publishedAt && !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(publishedAt)) throw new Error('Fecha de publicación no válida.');
  return {
    externalId: clean(input.externalId ?? input.external_id, 200) || null,
    canonicalUrl: url || null,
    title,
    provinceCode: clean(input.provinceCode ?? input.province_code, 10) || null,
    provinceName: clean(input.provinceName ?? input.province_name, 120) || null,
    municipalityCode: clean(input.municipalityCode ?? input.municipality_code, 20) || null,
    municipalityName: clean(input.municipalityName ?? input.municipality_name, 120) || null,
    regionName: clean(input.regionName ?? input.region_name, 120) || null,
    landAreaHa,
    askingPriceEur,
    cropGroup: clean(input.cropGroup ?? input.crop_group, 12).toUpperCase() || null,
    cropDescription: clean(input.cropDescription ?? input.crop_description, 1000) || null,
    irrigationType,
    waterRights: clean(input.waterRights ?? input.water_rights, 1000) || null,
    buildingsDescription: clean(input.buildingsDescription ?? input.buildings_description, 1000) || null,
    listingStatus,
    publishedAt,
    contentFingerprint: clean(input.contentFingerprint ?? input.content_fingerprint, 128) || null,
    notes: clean(input.notes, 2000) || null,
    metadata: input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata) ? input.metadata : {},
  };
}
