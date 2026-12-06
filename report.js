import PDFDocument from 'pdfkit';
import { fetchPnoaMap, fetchIgnRasterMap, fetchCadastralMap, projectToMercator, geometryPolygonRings } from './cadastre.js';
import { OFFICIAL_SOURCE_RESOURCES, buildSigpacGraphicalPdfUrl } from './source-documents.js';

const COLORS = { ink: '#172A35', muted: '#63727B', teal: '#147D78', pale: '#EAF2F1', line: '#D9E2E4', white: '#FFFFFF', amber: '#A56A16' };
const fmt = (value, decimals = 0) => value == null || value === '' ? 'No disponible' : new Intl.NumberFormat('es-ES', { maximumFractionDigits: decimals }).format(Number(value));
const safe = (value) => value == null || value === '' ? 'No disponible' : String(value);
const list = (value) => Array.isArray(value) ? value : [];

function sectionTitle(doc, title, subtitle) {
  if (Array.isArray(doc._reportSections)) doc._reportSections.push({ title, page: doc._pageBuffer?.length || 1 });
  doc.moveDown(0.5).fillColor(COLORS.teal).font('Helvetica-Bold').fontSize(9).text(title.toUpperCase(), { characterSpacing: 1.4 });
  if (subtitle) doc.moveDown(0.25).fillColor(COLORS.muted).font('Helvetica').fontSize(9).text(subtitle);
  doc.moveDown(0.5).strokeColor(COLORS.line).lineWidth(0.8).moveTo(48, doc.y).lineTo(547, doc.y).stroke();
  doc.moveDown(0.7);
}

function keyValue(doc, label, value, x, y, width = 245) {
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8).text(label.toUpperCase(), x, y, { width });
  doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(10).text(safe(value), x, y + 13, { width, height: 28, ellipsis: true });
}

function table(doc, headers, rows, widths, options = {}) {
  const x = options.x || 48;
  const width = widths.reduce((a, b) => a + b, 0);
  let y = doc.y;
  const rowHeight = options.rowHeight || 28;
  doc.save().fillColor(COLORS.ink).rect(x, y, width, 25).fill().restore();
  let cx = x;
  headers.forEach((header, i) => {
    doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(7.5).text(header, cx + 7, y + 8, { width: widths[i] - 12, ellipsis: true });
    cx += widths[i];
  });
  y += 25;
  rows.forEach((row, index) => {
    if (y + rowHeight > 770) { doc.addPage(); y = 55; }
    if (index % 2 === 0) doc.save().fillColor('#F4F7F7').rect(x, y, width, rowHeight).fill().restore();
    cx = x;
    row.forEach((cell, i) => {
      doc.fillColor(COLORS.ink).font('Helvetica').fontSize(8).text(safe(cell), cx + 7, y + 8, { width: widths[i] - 12, height: rowHeight - 8, ellipsis: true });
      cx += widths[i];
    });
    y += rowHeight;
  });
  doc.y = y + 12;
}

function drawFooter(doc, pageNumber) {
  // Keep footer inside the printable area. Drawing below the bottom margin
  // makes PDFKit auto-insert pages while iterating the buffered page list.
  const y = 780;
  doc.save().strokeColor(COLORS.line).lineWidth(0.6).moveTo(48, y - 12).lineTo(547, y - 12).stroke().restore();
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7).text('DOSSIER DE ANÁLISIS TERRITORIAL · DATOS Y FUENTES IDENTIFICADOS', 48, y - 2, { width: 420, lineBreak: false });
  doc.text(String(pageNumber).padStart(2, '0'), 520, y - 2, { width: 27, align: 'right', lineBreak: false });
}

export function drawMapOverlay(doc, map, geometry, box, style = {}) {
  const [minX, minY, maxX, maxY] = map.bbox;
  const [x, y, width, height] = box;
  const stroke = style.stroke || COLORS.teal;
  const fill = style.fill || stroke;
  doc.save().rect(x, y, width, height).clip().lineWidth(style.lineWidth || 2).strokeColor(stroke).fillColor(fill).fillOpacity(style.fillOpacity ?? 0.18);
  const polygons = geometryPolygonRings(geometry);
  for (const polygon of polygons) {
    let hasValidRing = false;
    for (const ring of Array.isArray(polygon) ? polygon : []) {
      if (!Array.isArray(ring) || ring.length < 4) continue;
      if (ring.some(point => !Array.isArray(point) || point.length < 2 || !Number.isFinite(Number(point[0])) || !Number.isFinite(Number(point[1])))) continue;
      ring.forEach((point, index) => {
        const [mx, my] = projectToMercator(point);
        const px = x + ((mx - minX) / (maxX - minX)) * width;
        const py = y + height - ((my - minY) / (maxY - minY)) * height;
        if (index === 0) doc.moveTo(px, py); else doc.lineTo(px, py);
      });
      doc.closePath();
      hasValidRing = true;
    }
    if (hasValidRing) doc.fillAndStroke('even-odd');
  }
  doc.restore();
}

function drawMapLegend(doc, box, entries, explanation) {
  let y = box.y + box.height + 16;
  const x = box.x;
  for (const entry of entries) {
    doc.save().fillColor(entry.color).rect(x, y + 1, 9, 9).fill().restore();
    doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(7.5).text(entry.label, x + 15, y, { width: 150, lineBreak: false });
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5).text(entry.detail, x + 170, y, { width: 329 });
    y += 14;
  }
  if (explanation) {
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5).text(explanation, x, y + 2, { width: 499, lineGap: 2 });
    y += 24;
  }
  doc.y = y + 5;
}

function drawMapFurniture(doc, map, box) {
  const [minX, , maxX] = map.bbox;
  const extent = Math.max(1, maxX - minX);
  const mapWidthMm = box.width * 25.4 / 72;
  const metresPerMm = extent / mapWidthMm;
  const targetMetres = metresPerMm > 0.8 ? 100 : 25;
  const barMm = targetMetres / metresPerMm;
  const barWidth = Math.max(24, Math.min(box.width * .28, barMm * 72 / 25.4));
  const bx = box.x + 14;
  const by = box.y + box.height - 18;
  doc.save().lineWidth(2).strokeColor('#172A35').moveTo(bx, by).lineTo(bx + barWidth, by).stroke();
  doc.moveTo(bx, by - 4).lineTo(bx, by + 3).moveTo(bx + barWidth, by - 4).lineTo(bx + barWidth, by + 3).stroke();
  doc.fillColor('#172A35').font('Helvetica-Bold').fontSize(7).text(`${targetMetres} m`, bx, by - 14, { width: barWidth + 18 });
  const nx = box.x + box.width - 22;
  const ny = box.y + 24;
  doc.moveTo(nx, ny + 22).lineTo(nx, ny).lineTo(nx - 5, ny + 8).moveTo(nx, ny).lineTo(nx + 5, ny + 8).stroke();
  doc.font('Helvetica-Bold').fontSize(8).text('N', nx - 4, ny + 25, { width: 10, align: 'center' });
  doc.restore();
}

export async function buildLotPdf(lot, analysisRows = []) {
  const units = analysisRows.flatMap(row => list(row.data?.cadastralUnits));
  const constructions = analysisRows.flatMap(row => list(row.data?.constructions));
  const subparcels = analysisRows.flatMap(row => list(row.data?.subparcels));
  const sigpacByReference = new Map();
  for (const row of analysisRows) {
    for (const recinto of list(row.data?.sigpac?.recintos)) {
      const key = recinto.sigpacReference || JSON.stringify(recinto.geometry || recinto);
      if (!sigpacByReference.has(key)) sigpacByReference.set(key, recinto);
    }
  }
  const sigpacRecintos = lot.lot_type === 'sigpac' && list(lot.data?.recintos).length
    ? list(lot.data.recintos)
    : [...sigpacByReference.values()];
  const sourceRecords = analysisRows.flatMap(row => [
    ...list(row.data?.sources),
    ...list(row.data?.sigpac?.sources),
    row.data?.territorial?.terrain?.source,
    ...list(row.data?.territorial?.protectedAreas?.layers).map(layer => layer?.source),
  ].filter(Boolean));
  const sigpacSources = analysisRows.flatMap(row => list(row.data?.sigpac?.sources));
  const sigpacWarnings = analysisRows.flatMap(row => list(row.data?.sigpac?.warnings));
  if (lot.lot_type === 'sigpac') {
    sigpacSources.push(...list(lot.data?.sources));
    sigpacWarnings.push(...list(lot.data?.warnings));
  }
  const sigpac = sigpacRecintos.length || sigpacSources.length ? {
    status: sigpacWarnings.length ? 'partial' : 'ok',
    recintosCount: sigpacRecintos.length,
    cropDeclarationsCount: sigpacRecintos.reduce((count, item) => count + list(item.cropDeclarations).length, 0),
    recintos: sigpacRecintos,
    sources: sigpacSources,
    warnings: [...new Set(sigpacWarnings)],
  } : { status: 'not_consulted', recintosCount: 0, cropDeclarationsCount: 0, recintos: [], sources: [], warnings: [] };
  const data = {
    cadastralUnits: units,
    constructions,
    subparcels,
    property: { landSurfaceM2: lot.area_m2 },
    parcel: { areaM2: lot.area_m2 },
    sigpac,
    sourceDocuments: analysisRows.flatMap(row => list(row.data?.sourceDocuments)),
    sourceDocumentWarnings: analysisRows.map(row => row.data?.sourceDocumentWarning).filter(Boolean),
    territorial: lot.data?.territorial || null,
    sources: [...new Map([...sourceRecords, ...list(lot.data?.sources)].map(source => [`${source.name || ''}|${source.service || ''}|${source.url || ''}`, source])).values()],
    lotMembers: analysisRows.map(row => ({
      referenceCatastral: row.reference_catastral,
      parcelReference: row.parcel_reference,
      municipality: row.data?.cadastralUnits?.[0]?.municipality,
      province: row.data?.cadastralUnits?.[0]?.province,
      areaM2: row.data?.parcel?.areaM2 ?? row.data?.property?.landSurfaceM2,
    })),
  };
  return buildCadastralPdf({
    id: lot.id,
    reference_catastral: lot.name,
    parcel_reference: lot.name,
    geometry_geojson: lot.geometry_geojson,
    data,
  });
}

export async function buildCadastralPdf(analysis) {
  const data = analysis.data || {};
  const geometry = analysis.geometry_geojson || data.geometry;
  const primaryUnit = data.cadastralUnits?.[0] || {};
  let map = null;
  let locationMap = null;
  let cadastralMap = null;
  try { map = await fetchPnoaMap(geometry); } catch { /* PDF remains useful without remote imagery */ }
  try { locationMap = await fetchIgnRasterMap(geometry); } catch { /* optional municipal situation plan */ }
  try { cadastralMap = await fetchCadastralMap(geometry); } catch { /* optional Catastro WMS annex */ }

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, info: { Title: `Dossier territorial ${analysis.reference_catastral}`, Author: 'Plataforma de análisis territorial', Subject: 'Análisis agrario y territorial' } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    const reference = analysis.reference_catastral;
    const primary = list(data.cadastralUnits)[0] || {};
    const property = data.property || {};
    const parcel = data.parcel || {};
    const territorial = data.territorial || {};
    const generated = new Date().toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Madrid' });
    const place = [primary.municipality, primary.province].filter(Boolean).join(' · ');

    // Cover / executive summary
    doc.rect(0, 0, 595.28, 250).fill(COLORS.ink);
    doc.fillColor('#8ED4C9').font('Helvetica-Bold').fontSize(9).text('PLATAFORMA DE ANÁLISIS TERRITORIAL', 48, 48, { characterSpacing: 1.6 });
    doc.fillColor(COLORS.white).font('Helvetica').fontSize(27).text('Dossier agrario', 48, 92, { width: 470 });
    doc.fillColor('#D6E4E5').fontSize(11).text('Identificación, descripción física y contexto territorial de la parcela', 48, 132, { width: 460 });
    doc.fillColor('#8ED4C9').font('Helvetica-Bold').fontSize(8).text('REFERENCIA CATASTRAL', 48, 190, { characterSpacing: 1.2 });
    doc.fillColor(COLORS.white).fontSize(18).text(reference, 48, 205);
    doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(10).text(place || 'Localización pendiente de confirmar', 48, 282, { width: 500 });
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8).text(`Generado el ${generated}`, 48, 300);

    const cards = [
      ['SUPERFICIE CATASTRAL', parcel.areaM2 ?? property.landSurfaceM2, 'm²'],
      ['UNIDADES CATASTRALES', list(data.cadastralUnits).length, ''],
      ['UNIDADES CONSTRUCTIVAS', list(data.constructions).length, ''],
      ['SUBPARCELAS', list(data.subparcels).length, ''],
    ];
    const cardY = 350;
    cards.forEach((card, index) => {
      const x = 48 + index * 127;
      doc.roundedRect(x, cardY, 116, 78, 5).fill(COLORS.pale);
      doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(6.5).text(card[0], x + 9, cardY + 10, { width: 98 });
      doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(17).text(fmt(card[1]), x + 9, cardY + 30, { width: 98 });
      if (card[2]) doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7).text(card[2], x + 9, cardY + 56);
    });
    // Reserved index page: its exact page references are filled after all annexes are built.
    doc.addPage();
    doc._reportSections = [];
    doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(18).text('Índice del informe y anexos', 48, 62, { width: 499 });
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8).text('Relación de apartados y documentos incorporados, con referencia a su página.', 48, 91, { width: 499 });
    doc.y = 445;
    doc.addPage();
    sectionTitle(doc, 'Identificación y localización', 'Datos no protegidos obtenidos de los servicios oficiales de Catastro.');
    const identityY = doc.y;
    keyValue(doc, 'Referencia consultada', reference, 48, identityY, 245);
    keyValue(doc, 'Referencia de parcela', data.parcelReference, 310, identityY, 237);
    keyValue(doc, 'Municipio', primary.municipality, 48, identityY + 48, 245);
    keyValue(doc, 'Provincia', primary.province, 310, identityY + 48, 237);
    keyValue(doc, 'Dirección / localización', primary.address || property.address, 48, identityY + 96, 499);
    keyValue(doc, 'Paraje', primary.paraje, 48, identityY + 144, 245);
    keyValue(doc, 'Polígono / parcela', [primary.polygon, primary.parcel].filter(Boolean).join(' / '), 310, identityY + 144, 237);
    doc.y = identityY + 188;

    // Page 2: cadastral description
    doc.addPage();
    sectionTitle(doc, 'Descripción catastral', 'Características descriptivas comunicadas por la Dirección General del Catastro.');
    if (list(data.lotMembers).length) {
      sectionTitle(doc, 'Composición del lote agrario', 'Análisis de origen incluidos en la geometría disuelta del lote.');
      table(doc, ['REFERENCIA', 'PARCELA', 'MUNICIPIO / PROVINCIA', 'SUPERFICIE'], list(data.lotMembers).map(item => [item.referenceCatastral, item.parcelReference, [item.municipality, item.province].filter(Boolean).join(' · '), item.areaM2 == null ? '—' : `${fmt(item.areaM2)} m²`]), [125, 115, 160, 94], { rowHeight: 34 });
    }
    const descriptionY = doc.y;
    keyValue(doc, 'Código de naturaleza catastral', primary.propertyType, 48, descriptionY, 245);
    keyValue(doc, 'Uso principal', primary.use, 310, descriptionY, 237);
    keyValue(doc, 'Superficie de finca / solar', property.landSurfaceM2 ?? property.solarSurfaceM2, 48, descriptionY + 48, 245);
    keyValue(doc, 'Antigüedad catastral', primary.yearBuilt, 310, descriptionY + 48, 237);
    doc.y = descriptionY + 100;
    if (list(data.cadastralUnits).length) {
      sectionTitle(doc, 'Bienes inmuebles asociados', 'La referencia de parcela puede agrupar varios inmuebles o cargos.');
      table(doc, ['REFERENCIA', 'TIPO', 'USO', 'SUPERFICIE'], list(data.cadastralUnits).map((item) => [item.referenceCatastral, item.propertyType, item.use, item.surfaceM2 == null ? '—' : `${fmt(item.surfaceM2)} m²`]), [190, 55, 170, 84]);
    }
    if (list(data.constructions).length) {
      sectionTitle(doc, 'Unidades constructivas', 'Superficies y tipologías devueltas por el servicio catastral.');
      table(doc, ['USO', 'TIPOLOGÍA', 'SUPERFICIE'], list(data.constructions).map((item) => [item.use, item.typology, item.surfaceM2 == null ? '—' : `${fmt(item.surfaceM2)} m²`]), [130, 275, 94]);
    }
    if (list(data.subparcels).length) {
      sectionTitle(doc, 'Subparcelas y cultivos', 'Clasificación, intensidad productiva y superficie catastral.');
      table(doc, ['CÓDIGO', 'CLASE / CULTIVO', 'INTENSIDAD', 'SUPERFICIE'], list(data.subparcels).map((item) => [item.code, [item.cadastralClassification, item.crop].filter(Boolean).join(' · '), item.productiveIntensity, item.surfaceM2 == null ? '—' : `${fmt(item.surfaceM2)} m²`]), [60, 220, 95, 124]);
    }

    // Dedicated page for the valuation purpose and document declarations.
    doc.addPage();
    const assumptions = data.initialAssumptions || {};
    sectionTitle(doc, 'Finalidad y documentación de tasación', 'Datos declarados en la ficha previa; no sustituyen la comprobación de los documentos originales.');
    const purposeLabel = ({hipotecaria:'Garantía hipotecaria',eco805:'Otra finalidad incluida en Orden ECO/805/2003',otra:'Otra finalidad fuera de Orden ECO/805/2003'})[assumptions.finalidad] || assumptions.finalidad || 'No indicada';
    const buildingLabel = ({desconocido:'No determinado',terminado:'Edificio terminado',en_construccion:'En construcción / proyecto',sin_edificacion:'Suelo sin edificación'})[assumptions.estadoConstruccion] || assumptions.estadoConstruccion || 'No indicado';
    const ceeLabel = ({no_aportado:'No aportado',registrado:'Declarado registrado · pendiente de revisión',solicitud:'Declarado CEE + solicitud · pendiente de revisión',no_aplica:'No aplicable'})[assumptions.estadoCee] || assumptions.estadoCee || 'No indicado';
    keyValue(doc, 'Finalidad', purposeLabel, 48, doc.y, 499);
    doc.y += 46;
    keyValue(doc, 'Estado de la edificación', buildingLabel, 48, doc.y, 245);
    keyValue(doc, 'Estado documental CEE', ceeLabel, 310, doc.y, 237);
    doc.y += 48;
    keyValue(doc, 'Fecha de registro CEE', assumptions.ceeFechaRegistro || 'No indicada', 48, doc.y, 245);
    keyValue(doc, 'Calificación consumo energético', assumptions.ceeCalificacionEnergia || assumptions.ceeCalificacion || 'No indicada', 310, doc.y, 237);
    doc.y += 48;
    keyValue(doc, 'Calificación emisiones CO₂', assumptions.ceeCalificacionEmisiones || assumptions.ceeCalificacion || 'No indicada', 48, doc.y, 245);
    doc.y += 50;
    doc.fillColor(COLORS.amber).font('Helvetica').fontSize(7.5).text('Los estados del CEE reflejan lo declarado en la aplicación. La existencia, contenido, registro, vigencia y correspondencia del certificado deben comprobarse documentalmente. La exigencia concreta depende del tipo de inmueble, su estado y la finalidad.', 48, doc.y, { width: 499, lineGap: 2 });
    doc.y += 34;

    // Cartographic overview and provenance.
    doc.addPage();
    sectionTitle(doc, 'Contexto cartográfico', 'Geometría parcelaria INSPIRE y ortofotografía PNOA cuando el servicio está disponible.');
    const mapBox = { x: 48, y: doc.y, width: 499, height: 345 };
    if (map) {
      doc.image(map.buffer, mapBox.x, mapBox.y, { width: mapBox.width, height: mapBox.height });
      if (analysis.geometry_geojson || data.geometry) drawMapOverlay(doc, map, analysis.geometry_geojson || data.geometry, [mapBox.x, mapBox.y, mapBox.width, mapBox.height]);
      drawMapFurniture(doc, map, mapBox);
      drawMapLegend(doc, mapBox, [{ color: COLORS.teal, label: 'Límite catastral', detail: 'Geometría INSPIRE consultada a la Dirección General del Catastro' }], 'Imagen aérea PNOA Máxima Actualidad (IGN/CNIG). El contorno identifica la parcela objeto del informe; no acredita por sí solo la titularidad ni la realidad física de los linderos.');
    } else {
      doc.roundedRect(mapBox.x, mapBox.y, mapBox.width, mapBox.height, 4).fill('#F1F4F4');
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(11).text('La imagen cartográfica no ha podido recuperarse durante la generación. La geometría catastral se conserva en el expediente.', mapBox.x + 30, mapBox.y + 145, { width: mapBox.width - 60, align: 'center' });
      doc.y = mapBox.y + mapBox.height + 12;
    }
    sectionTitle(doc, 'Fuentes, fecha y trazabilidad', 'Cada fuente se identifica por separado; los datos no disponibles no se sustituyen por estimaciones.');
    const reportSources = [...list(data.sources)];
    if (map) reportSources.push({ name: 'Instituto Geográfico Nacional / CNIG — PNOA Máxima Actualidad', service: 'WMS OI.OrthoimageCoverage', accessedAt: new Date().toISOString(), status: 'ok' });
    for (const source of reportSources) {
      doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8).text(source.name, 48, doc.y, { width: 499 });
      doc.moveDown(0.2).fillColor(COLORS.muted).font('Helvetica').fontSize(7).text(`${source.service} · ${source.accessedAt ? new Date(source.accessedAt).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) : 'fecha no disponible'} · ${source.status || 'consultado'}`, { width: 499 });
      doc.moveDown(0.6);
    }
    // Page 4: agricultural evidence and SIGPAC coverage.
    doc.addPage();
    sectionTitle(doc, 'Información agraria y SIGPAC', 'Recintos y declaraciones de cultivo disponibles para la geometría consultada.');
    const sigpac = data.sigpac || {};
    keyValue(doc, 'Estado de consulta SIGPAC', sigpac.status || 'No consultado', 48, doc.y, 245);
    keyValue(doc, 'Recintos intersectados', sigpac.recintosCount ?? 'No disponible', 310, doc.y, 237);
    doc.y += 48;
    keyValue(doc, 'Declaraciones de cultivo', sigpac.cropDeclarationsCount ?? 'No disponible', 48, doc.y, 245);
    keyValue(doc, 'Fecha de consulta', sigpac.queriedAt ? new Date(sigpac.queriedAt).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) : 'No disponible', 310, doc.y, 237);
    doc.y += 54;
    if (list(sigpac.recintos).length) {
      const rows = list(sigpac.recintos).map(item => [
        item.sigpacReference || item.reference || '—',
        [item.useCode, item.useDescription, ...list(item.cropDeclarations).map(crop => crop.cropDescription || crop.cropCode)].filter(Boolean).join(' · '),
        item.surfaceHa == null ? '—' : `${fmt(item.surfaceHa, 4)} ha`,
      ]);
      table(doc, ['REFERENCIA SIGPAC', 'USO / CULTIVO DECLARADO', 'SUPERFICIE'], rows, [150, 260, 89], { rowHeight: 34 });
    } else {
      doc.fillColor(COLORS.amber).font('Helvetica').fontSize(9).text(
        sigpac.status === 'unavailable' ? 'El servicio SIGPAC no ha devuelto datos utilizables en esta consulta.' : 'No hay recintos SIGPAC asociados en los datos guardados. La ausencia de resultados no acredita que la finca carezca de aprovechamiento agrícola.',
        48, doc.y, { width: 499, lineGap: 3 },
      );
    }
    for (const warning of list(sigpac.warnings)) {
      doc.moveDown(0.35).fillColor(COLORS.amber).font('Helvetica').fontSize(8).text(warning, 48, doc.y, { width: 499, lineGap: 2 });
    }
    doc.moveDown(1).fillColor(COLORS.amber).font('Helvetica-Bold').fontSize(8).text('ALCANCE DE LA INFORMACIÓN AGRARIA');
    doc.moveDown(0.3).fillColor(COLORS.muted).font('Helvetica').fontSize(8).text(
      'SIGPAC describe recintos y declaraciones publicadas para una campaña y fecha determinadas. No acredita por sí solo el cultivo realmente implantado, la titularidad o derechos de explotación, la disponibilidad legal de agua, los rendimientos, las ayudas percibidas ni la situación registral. Estas circunstancias requieren evidencias documentales específicas y comprobación profesional.',
      { width: 499, lineGap: 3 },
    );
    doc.moveDown(0.7).fillColor(COLORS.amber).font('Helvetica-Bold').fontSize(8).text('ALCANCE Y LIMITACIONES');
    doc.moveDown(0.3).fillColor(COLORS.muted).font('Helvetica').fontSize(8).text(
      'Este dossier se limita a la descripción catastral y al contexto agrario y territorial. No es una certificación catastral, nota simple registral ni tasación homologada. No incluye titularidad ni determina por sí solo el valor de mercado. La valoración económica requiere metodología, evidencias de mercado y revisión técnica independiente.',
      { width: 499, lineGap: 3 },
    );

    // Page 5: measured relief and official protected-area spatial checks.
    doc.addPage();
    sectionTitle(doc, 'Relieve y afecciones ambientales', 'Resultados espaciales calculados a partir de coberturas oficiales consultadas para la geometría parcelaria.');
    const terrain = territorial.terrain || {};
    if (terrain.status === 'ok') {
      const elevation = terrain.elevationM || {};
      const slope = terrain.slopeDegrees || {};
      keyValue(doc, 'Altitud mínima / media / máxima', `${fmt(elevation.min,2)} / ${fmt(elevation.mean,2)} / ${fmt(elevation.max,2)} m`, 48, doc.y, 499);
      doc.y += 48;
      keyValue(doc, 'Pendiente media / máxima', slope.mean == null ? 'No disponible' : `${fmt(slope.mean,2)}° / ${fmt(slope.max,2)}°`, 48, doc.y, 245);
      keyValue(doc, 'Orientación media', terrain.aspectDirection ? `${terrain.aspectDirection} · ${fmt(terrain.aspectDegrees,1)}°` : 'No definida', 310, doc.y, 237);
      doc.y += 48;
      keyValue(doc, 'Resolución del MDT', `${terrain.resolutionM} m · ${terrain.sampledCells} celdas dentro de parcela`, 48, doc.y, 499);
      doc.y += 48;
      if (terrain.warning) doc.fillColor(COLORS.amber).font('Helvetica').fontSize(8).text(terrain.warning,48,doc.y,{width:499});
      if (terrain.source?.metadataWarning) doc.moveDown(.3).fillColor(COLORS.amber).font('Helvetica').fontSize(7).text(terrain.source.metadataWarning,48,doc.y,{width:499});
    } else {
      doc.fillColor(COLORS.amber).font('Helvetica').fontSize(9).text(`Relieve no disponible: ${terrain.warning || 'el servicio MDT no ha devuelto datos suficientes.'}`,48,doc.y,{width:499});
    }
    doc.moveDown(1.2);
    sectionTitle(doc, 'Afecciones ambientales, hidráulicas y pecuarias', 'Se comprueban intersecciones con polígonos y trazados oficiales; cada capa conserva su versión y estado de consulta.');
    const protection = territorial.protectedAreas || {};
    const intersections = list(protection.intersections);
    if (intersections.length) {
      table(doc,['TIPO DE AFECCIÓN','ELEMENTO / ESPACIO','ÁMBITO','SUPERFICIE','AÑO'],intersections.map(item=>[item.designation||item.category,item.name,item.scope,item.areaHa==null?'—':`${fmt(item.areaHa,2)} ha`,item.designationYear]),[100,175,70,95,59],{rowHeight:34});
    } else if (protection.status === 'ok' && !list(protection.layers).some(layer=>layer.truncated)) {
      doc.fillColor(COLORS.ink).font('Helvetica').fontSize(9).text('No se han detectado intersecciones con las capas consultadas en esta ejecución. Esta comprobación espacial no equivale a un certificado administrativo ni acredita por sí sola la ausencia de limitaciones.',48,doc.y,{width:499,lineGap:3});
    } else {
      doc.fillColor(COLORS.amber).font('Helvetica').fontSize(9).text('Consulta parcial o no disponible. No es posible concluir que la parcela carezca de afecciones ambientales.',48,doc.y,{width:499,lineGap:3});
    }
    doc.moveDown(.8);
    for (const layer of list(protection.layers)) {
      const source=layer.source||{};
      doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8).text(source.service||'Servicio de espacios protegidos',48,doc.y,{width:499});
      doc.moveDown(.2).fillColor(COLORS.muted).font('Helvetica').fontSize(7).text(`${source.name||''} · ${source.status||layer.status||'sin estado'} · ${source.accessedAt?new Date(source.accessedAt).toLocaleString('es-ES',{timeZone:'Europe/Madrid'}):'fecha no disponible'} · ${layer.matchedCount==null?'candidatos no disponibles':`${layer.matchedCount} candidatos`}`,{width:499});
      if(layer.warning)doc.moveDown(.2).fillColor(COLORS.amber).font('Helvetica').fontSize(7).text(layer.warning,{width:499});
      doc.moveDown(.45);
    }
    if (terrain.source) {
      doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8).text(terrain.source.name,48,doc.y,{width:499});
      doc.moveDown(.2).fillColor(COLORS.muted).font('Helvetica').fontSize(7).text(`${terrain.source.service} · ${terrain.source.status} · ${terrain.source.accessedAt?new Date(terrain.source.accessedAt).toLocaleString('es-ES',{timeZone:'Europe/Madrid'}):'fecha no disponible'} · Licencia ${terrain.source.license||'no indicada'} · ${terrain.source.verticalReference||'referencia vertical no indicada'}`,{width:499});
    }
    doc.moveDown(1).fillColor(COLORS.amber).font('Helvetica-Bold').fontSize(8).text('LIMITACIONES DE INTERPRETACIÓN');
    doc.moveDown(.3).fillColor(COLORS.muted).font('Helvetica').fontSize(8).text('La altitud, pendiente y orientación son estadísticas del modelo digital del terreno y dependen de su resolución, fecha y cobertura. Las intersecciones ambientales se basan en las geometrías y versiones de las capas consultadas; no sustituyen informes de afección, consultas sectoriales ni certificaciones de la administración competente. La falta de respuesta de una fuente no debe interpretarse como ausencia de afección.',{width:499,lineGap:3});

    // Municipal situation plan using IGN raster cartography, with parcel boundary and scale furniture.
    if (locationMap && geometry) {
      doc.addPage();
      sectionTitle(doc, 'Plano de situación y emplazamiento', 'Cartografía de referencia del IGN con delimitación de la geometría catastral consultada.');
      const box = { x: 48, y: doc.y, width: 499, height: 390 };
      doc.image(locationMap.buffer, box.x, box.y, { width: box.width, height: box.height });
      drawMapOverlay(doc, locationMap, geometry, [box.x, box.y, box.width, box.height]);
      drawMapFurniture(doc, locationMap, box);
      drawMapLegend(doc, box, [{ color: COLORS.teal, label: 'Parcela analizada', detail: 'Perímetro catastral superpuesto sobre cartografía topográfica IGN' }], 'La base topográfica ayuda a localizar caminos, edificaciones y entorno. Es un plano de situación, no un levantamiento topográfico ni un plano acotado.');
    }

    // Cadastral WMS map as a graphical annex; it is not a cadastral certification.
    if (cadastralMap && geometry) {
      doc.addPage();
      sectionTitle(doc, 'Plano de cartografía catastral', 'Representación del servicio WMS de la Dirección General del Catastro, con el perímetro consultado resaltado.');
      const box = { x: 48, y: doc.y, width: 499, height: 390 };
      doc.image(cadastralMap.buffer, box.x, box.y, { width: box.width, height: box.height });
      drawMapOverlay(doc, cadastralMap, geometry, [box.x, box.y, box.width, box.height]);
      drawMapFurniture(doc, cadastralMap, box);
      drawMapLegend(doc, box, [{ color: COLORS.teal, label: 'Parcela consultada', detail: 'Polígono resaltado; las líneas finas representan límites y referencias catastrales' }], 'Fuente: WMS de la Dirección General del Catastro. Representación de consulta; no es una certificación catastral ni sustituye el documento descriptivo y gráfico oficial.');
    }

    // Cartographic annexes: include additional available SIGPAC and environmental overlays.
    const sigpacMapItems = list(data.sigpac?.recintos).filter(item => item.geometry && ['Polygon','MultiPolygon'].includes(item.geometry.type));
    if (map && sigpacMapItems.length) {
      doc.addPage();
      sectionTitle(doc, 'Plano de recintos SIGPAC sobre ortofoto', 'Representación de las geometrías SIGPAC recuperadas para la finca. La campaña y la fuente se indican en el apartado de procedencia.');
      const box = { x: 48, y: doc.y, width: 499, height: 390 };
      doc.image(map.buffer, box.x, box.y, { width: box.width, height: box.height });
      if (geometry) drawMapOverlay(doc, map, geometry, [box.x, box.y, box.width, box.height], { stroke: '#172A35', fill: '#172A35', fillOpacity: 0.04, lineWidth: 2.5 });
      for (const item of sigpacMapItems) drawMapOverlay(doc, map, item.geometry, [box.x, box.y, box.width, box.height], { stroke: '#D97706', fill: '#F59E0B', fillOpacity: 0.22, lineWidth: 1.5 });
      drawMapLegend(doc, box, [{ color: '#172A35', label: 'Parcela catastral', detail: 'Contorno oscuro: perímetro de la referencia catastral analizada' }, { color: '#D97706', label: 'Recintos SIGPAC', detail: `Naranja: ${sigpacMapItems.length} geometrías SIGPAC que intersectan la finca` }], 'Los recintos SIGPAC pueden dividir una parcela catastral y no tienen por qué coincidir con ella. La geometría no acredita cultivo realmente implantado, derechos de explotación ni titularidad; consulte las fichas oficiales de cada recinto.');
    }
    const affectedGeometryItems = list(territorial.protectedAreas?.intersections).filter(item => (item.geometry || item.intersectionGeometry) && ['Polygon','MultiPolygon'].includes((item.geometry || item.intersectionGeometry).type));
    if (map && (affectedGeometryItems.length || list(territorial.protectedAreas?.layers).length)) {
      doc.addPage();
      sectionTitle(doc, 'Plano de afecciones territoriales', 'Intersecciones espaciales disponibles sobre ortofoto; solo se dibujan las geometrías efectivamente devueltas por las fuentes.');
      const box = { x: 48, y: doc.y, width: 499, height: 390 };
      doc.image(map.buffer, box.x, box.y, { width: box.width, height: box.height });
      if (geometry) drawMapOverlay(doc, map, geometry, [box.x, box.y, box.width, box.height], { stroke: '#172A35', fill: '#172A35', fillOpacity: 0.04, lineWidth: 2.5 });
      for (const item of affectedGeometryItems) drawMapOverlay(doc, map, item.geometry || item.intersectionGeometry, [box.x, box.y, box.width, box.height], { stroke: '#B42318', fill: '#F04438', fillOpacity: 0.3, lineWidth: 1.5 });
      const envLegend = [{ color: '#172A35', label: 'Parcela analizada', detail: 'Límite catastral de referencia' }];
      if (affectedGeometryItems.length) envLegend.push({ color: '#B42318', label: 'Afección detectada', detail: `${affectedGeometryItems.length} geometrías de intersección devueltas por las capas consultadas` });
      else envLegend.push({ color: '#63727B', label: 'Sin intersección detectada', detail: 'No se recibió ninguna geometría intersectada en las capas consultadas' });
      drawMapLegend(doc, box, envLegend, 'La imagen sirve para localizar la parcela durante el contraste ambiental. La ausencia de polígonos resaltados no certifica que no existan afecciones; deben revisarse las capas, sus coberturas y los informes sectoriales aplicables.');
    }

    // Final annex: links to the original publishers and immutable, hash-identified extracts.
    doc.addPage();
    sectionTitle(doc, 'Documentación original y anexos de fuente', 'Enlaces oficiales y archivos complementarios conservados para esta finca. La naturaleza de cada elemento se identifica expresamente.');
    const sourceDocuments = [...new Map(list(data.sourceDocuments).map(item => [item.sha256 || item.fileName || item.title, item])).values()];
    if (sourceDocuments.length) {
      for (const item of sourceDocuments) {
        doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8).text(item.title || item.fileName || 'Documento de fuente', 48, doc.y, { width: 499 });
        doc.moveDown(0.2).fillColor(COLORS.amber).font('Helvetica-Bold').fontSize(7).text(item.documentKind === 'official_original' ? 'ORIGINAL OFICIAL CONSERVADO' : 'EXTRACTO TÉCNICO DERIVADO · NO ES EL ORIGINAL OFICIAL', { width: 499 });
        doc.moveDown(0.2).fillColor(COLORS.muted).font('Helvetica').fontSize(7).text(`${item.sourceName || 'Fuente no indicada'} · ${item.fileName || 'archivo no disponible'} · ${item.byteLength == null ? 'tamaño no disponible' : `${fmt(item.byteLength)} bytes`}`, { width: 499 });
        if (item.sha256) doc.moveDown(0.15).text(`SHA-256: ${item.sha256}`, { width: 499, lineBreak: true });
        if (item.campaign) doc.moveDown(0.15).text(`Campana: ${item.campaign}${item.datasetDate ? ' | Fecha de distribucion: ' + item.datasetDate : ''}`, { width: 499 });
        if (item.license || item.attribution) doc.moveDown(0.15).text([item.license, item.attribution].filter(Boolean).join(' | '), { width: 499 });
        if (item.accessedAt) doc.moveDown(0.15).text(`Consulta: ${new Date(item.accessedAt).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}`, { width: 499 });
        const sourceLink = item.documentKind === 'official_original' ? item.sourceUrl : item.officialUrl;
        if (sourceLink) doc.moveDown(0.15).fillColor(COLORS.teal).text(item.documentKind === 'official_original' ? 'Descargar original oficial FEGA' : 'Abrir portal oficial de la fuente', { link: sourceLink, underline: true, width: 499 });
        doc.moveDown(0.6);
      }
    } else {
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8).text('No se ha conservado un extracto SIGPAC descargable para este análisis. Cuando existan recintos con geometría, el centro documental podrá generar un GeoJSON derivado y registrar su huella SHA-256.', { width: 499, lineGap: 3 });
      doc.moveDown(0.6);
    }
    for (const warning of list(data.sourceDocumentWarnings)) {
      doc.fillColor(COLORS.amber).font('Helvetica').fontSize(7).text(warning, { width: 499 });
      doc.moveDown(0.3);
    }
    const graphicalPdfLinks = [...new Set(list(data.sigpac?.recintos).map(item => item.sigpacReference).filter(Boolean))]
      .map(reference => ({ reference, url: buildSigpacGraphicalPdfUrl(reference) }))
      .filter(item => item.url);
    if (graphicalPdfLinks.length) {
      doc.moveDown(0.35).fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8).text('SALIDAS GRÁFICAS OFICIALES SIGPAC (PDF)', { width: 499 });
      doc.moveDown(0.15).fillColor(COLORS.muted).font('Helvetica').fontSize(7).text('El servicio del FEGA genera el PDF gráfico y alfanumérico del recinto al abrir cada enlace. El PDF se obtiene directamente del servicio oficial; no es un documento creado por esta plataforma.', { width: 499, lineGap: 2 });
      for (const item of graphicalPdfLinks.slice(0, 40)) {
        doc.moveDown(0.12).fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(7).text(`Recinto ${item.reference}`, { width: 499 });
        doc.fillColor(COLORS.teal).font('Helvetica').fontSize(7).text('Generar / descargar salida gráfica oficial en PDF', { link: item.url, underline: true, width: 499 });
      }
      if (graphicalPdfLinks.length > 40) {
        doc.moveDown(0.15).fillColor(COLORS.muted).font('Helvetica').fontSize(7).text(`Se muestran 40 de ${graphicalPdfLinks.length} recintos. Los restantes pueden consultarse desde el visor SIGPAC.`, { width: 499 });
      }
    }
    doc.moveDown(0.4).fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8).text('PORTALES Y DESCARGAS OFICIALES');
    doc.moveDown(0.3);
    for (const resource of OFFICIAL_SOURCE_RESOURCES) {
      doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(7.5).text(`${resource.category} · ${resource.title}`, { width: 499 });
      doc.moveDown(0.1).fillColor(COLORS.teal).font('Helvetica').fontSize(7).text(resource.url, { link: resource.url, underline: true, width: 499 });
      doc.moveDown(0.1).fillColor(COLORS.muted).font('Helvetica').fontSize(7).text(`${resource.publisher} · Formatos: ${resource.formats.join(', ')}. ${resource.note}`, { width: 499, lineGap: 1 });
      doc.moveDown(0.4);
    }
    doc.moveDown(0.4).fillColor(COLORS.amber).font('Helvetica-Bold').fontSize(7.5).text('NOTA SOBRE AUTENTICIDAD Y VALIDEZ', { width: 499 });
    doc.moveDown(0.2).fillColor(COLORS.muted).font('Helvetica').fontSize(7).text('La aplicación no transforma un extracto en documento oficial. Los originales se descargan del organismo emisor cuando este ofrece un fichero individual o un conjunto de datos. SIGPAC publica principalmente cartografía y datos geográficos por campaña; no debe suponerse que exista un PDF oficial individual para cada recinto. La consulta descriptiva y gráfica libre de Catastro no es una certificación. Las certificaciones protegidas solo pueden obtenerse por los canales autorizados.', { width: 499, lineGap: 2 });

    // Fill the index on page 2 with the final page numbers (including any table overflow pages).
    if (Array.isArray(doc._reportSections) && doc._reportSections.length) {
      doc.switchToPage(1);
      let indexY = 126;
      for (const entry of doc._reportSections) {
        if (indexY > 755) break;
        doc.fillColor(COLORS.ink).font('Helvetica').fontSize(8).text(entry.title, 48, indexY, { width: 430, ellipsis: true, lineBreak: false });
        doc.fillColor(COLORS.teal).font('Helvetica-Bold').fontSize(8).text(String(entry.page), 500, indexY, { width: 47, align: 'right', lineBreak: false });
        doc.save().strokeColor(COLORS.line).lineWidth(.35).dash(1, 2).moveTo(48, indexY + 12).lineTo(547, indexY + 12).stroke().restore();
        indexY += 19;
      }
      if (doc._reportSections.length > 33) {
        doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7).text('El índice muestra los primeros 33 apartados. La estructura completa se conserva en los encabezados del documento.', 48, 760, { width: 499 });
      }
    }
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(i);
      drawFooter(doc, i + 1);
    }
    doc.end();
  });
}