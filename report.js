import PDFDocument from 'pdfkit';
import { fetchPnoaMap, fetchPlanningMap, projectToMercator } from './cadastre.js';

const COLORS = { ink: '#172A35', muted: '#63727B', teal: '#147D78', pale: '#EAF2F1', line: '#D9E2E4', white: '#FFFFFF', amber: '#A56A16' };
const fmt = (value, decimals = 0) => value == null || value === '' ? 'No disponible' : new Intl.NumberFormat('es-ES', { maximumFractionDigits: decimals }).format(Number(value));
const safe = (value) => value == null || value === '' ? 'No disponible' : String(value);
const list = (value) => Array.isArray(value) ? value : [];

function sectionTitle(doc, title, subtitle) {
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
  const y = 805;
  doc.save().strokeColor(COLORS.line).lineWidth(0.6).moveTo(48, y - 12).lineTo(547, y - 12).stroke().restore();
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7).text('DOSSIER DE ANÁLISIS TERRITORIAL · DATOS Y FUENTES IDENTIFICADOS', 48, y - 2, { width: 420 });
  doc.text(String(pageNumber).padStart(2, '0'), 520, y - 2, { width: 27, align: 'right' });
}

function drawMapOverlay(doc, map, geometry, box) {
  const [minX, minY, maxX, maxY] = map.bbox;
  const [x, y, width, height] = box;
  doc.save().lineWidth(2).strokeColor(COLORS.teal).fillColor(COLORS.teal).fillOpacity(0.18);
  const polygons = geometry.coordinates;
  for (const polygon of polygons) {
    const ring = polygon[0] || [];
    if (!ring.length) continue;
    ring.forEach((point, index) => {
      const [mx, my] = projectToMercator(point);
      const px = x + ((mx - minX) / (maxX - minX)) * width;
      const py = y + height - ((my - minY) / (maxY - minY)) * height;
      if (index === 0) doc.moveTo(px, py); else doc.lineTo(px, py);
    });
    doc.closePath().fillAndStroke();
  }
  doc.restore();
}

export async function buildCadastralPdf(analysis) {
  const data = analysis.data || {};
  const geometry = analysis.geometry_geojson || data.geometry;
  const primaryUnit = data.cadastralUnits?.[0] || {};
  let map = null;
  let planningMap = null;
  try { map = await fetchPnoaMap(geometry); } catch { /* PDF remains useful without remote imagery */ }
  try { planningMap = await fetchPlanningMap(geometry, primaryUnit.province || data.province); } catch { /* Regional planning coverage is not universal. */ }

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, info: { Title: `Dossier territorial ${analysis.reference_catastral}`, Author: 'Plataforma de análisis territorial', Subject: 'Análisis catastral y territorial' } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    const reference = analysis.reference_catastral;
    const primary = list(data.cadastralUnits)[0] || {};
    const property = data.property || {};
    const parcel = data.parcel || {};
    const territorial = data.territorial || {};
    const sigpac = data.sigpac || {};
    const generated = new Date().toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Madrid' });
    const place = [primary.municipality, primary.province].filter(Boolean).join(' · ');

    // Cover / executive summary
    doc.rect(0, 0, 595.28, 250).fill(COLORS.ink);
    doc.fillColor('#8ED4C9').font('Helvetica-Bold').fontSize(9).text('PLATAFORMA DE ANÁLISIS TERRITORIAL', 48, 48, { characterSpacing: 1.6 });
    doc.fillColor(COLORS.white).font('Helvetica').fontSize(27).text('Dossier catastral', 48, 92, { width: 470 });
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
    doc.y = 445;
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
    const descriptionY = doc.y;
    keyValue(doc, 'Naturaleza', primary.propertyType === 'UR' ? 'Urbana' : primary.propertyType === 'RU' ? 'Rústica' : primary.propertyType, 48, descriptionY, 245);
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

    // Page 3: map, provenance and caveats
    doc.addPage();
    sectionTitle(doc, 'Contexto cartográfico', 'Geometría parcelaria INSPIRE y ortofotografía PNOA cuando el servicio está disponible.');
    const mapBox = { x: 48, y: doc.y, width: 499, height: 345 };
    if (map) {
      doc.image(map.buffer, mapBox.x, mapBox.y, { width: mapBox.width, height: mapBox.height });
      if (analysis.geometry_geojson || data.geometry) drawMapOverlay(doc, map, analysis.geometry_geojson || data.geometry, [mapBox.x, mapBox.y, mapBox.width, mapBox.height]);
      doc.y = mapBox.y + mapBox.height + 12;
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7).text('Ortofotografía: PNOA Máxima Actualidad · IGN/CNIG. Contorno: cartografía catastral INSPIRE.', 48, doc.y, { width: 499 });
    } else {
      doc.roundedRect(mapBox.x, mapBox.y, mapBox.width, mapBox.height, 4).fill('#F1F4F4');
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(11).text('La imagen cartográfica no ha podido recuperarse durante la generación. La geometría catastral se conserva en el expediente.', mapBox.x + 30, mapBox.y + 145, { width: mapBox.width - 60, align: 'center' });
      doc.y = mapBox.y + mapBox.height + 12;
    }
    sectionTitle(doc, 'Fuentes, fecha y trazabilidad', 'Cada fuente se identifica por separado; los datos no disponibles no se sustituyen por estimaciones.');
    const reportSources = [...list(data.sources)];
    if (map) reportSources.push({ name: 'Instituto Geográfico Nacional / CNIG — PNOA Máxima Actualidad', service: 'WMS OI.OrthoimageCoverage', accessedAt: new Date().toISOString(), status: 'ok' });
    if (planningMap) reportSources.push({ name: planningMap.name, service: planningMap.service, accessedAt: new Date().toISOString(), status: 'ok' });
    for (const source of reportSources) {
      doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8).text(source.name, 48, doc.y, { width: 499 });
      doc.moveDown(0.2).fillColor(COLORS.muted).font('Helvetica').fontSize(7).text(`${source.service} · ${source.accessedAt ? new Date(source.accessedAt).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) : 'fecha no disponible'} · ${source.status || 'consultado'}`, { width: 499 });
      doc.moveDown(0.6);
    }
    // Page 4: urban planning / land classification context (regional when available, national fallback).
    doc.addPage();
    sectionTitle(doc, 'Planeamiento y clasificación del suelo', 'Capa cartográfica territorial seleccionada según la provincia de la parcela.');
    const planningBox = { x: 48, y: doc.y, width: 499, height: 345 };
    if (planningMap) {
      doc.image(planningMap.buffer, planningBox.x, planningBox.y, { width: planningBox.width, height: planningBox.height });
      if (geometry) drawMapOverlay(doc, planningMap, geometry, [planningBox.x, planningBox.y, planningBox.width, planningBox.height]);
      doc.y = planningBox.y + planningBox.height + 12;
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7).text(`${planningMap.name} · ${planningMap.service}. La disponibilidad y el detalle dependen de la cobertura publicada por el proveedor.`, 48, doc.y, { width: 499 });
    } else {
      doc.roundedRect(planningBox.x, planningBox.y, planningBox.width, planningBox.height, 4).fill('#F1F4F4');
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(11).text('No se ha podido recuperar una capa de planeamiento para esta ubicación. La ausencia de capa no implica ausencia de afecciones urbanísticas.', planningBox.x + 30, planningBox.y + 145, { width: planningBox.width - 60, align: 'center' });
      doc.y = planningBox.y + planningBox.height + 12;
    }
    doc.moveDown(1).fillColor(COLORS.amber).font('Helvetica-Bold').fontSize(8).text('LECTURA URBANÍSTICA');
    doc.moveDown(0.3).fillColor(COLORS.muted).font('Helvetica').fontSize(8).text('La representación cartográfica es orientativa y depende de la escala, fecha, precisión y cobertura del servicio. No sustituye la consulta del planeamiento vigente ni un certificado urbanístico municipal. La clasificación y calificación aplicables deben verificarse ante la administración competente.', { width: 499, lineGap: 3 });

    doc.moveDown(0.5).fillColor(COLORS.amber).font('Helvetica-Bold').fontSize(8).text('ALCANCE Y LIMITACIONES');
    doc.moveDown(0.3).fillColor(COLORS.muted).font('Helvetica').fontSize(8).text('Este documento es un dossier informativo generado a partir de datos catastrales no protegidos y servicios cartográficos identificados. No es una certificación catastral, nota simple registral ni tasación homologada. No incluye titularidad ni valor de mercado. La valoración económica requerirá metodología, evidencias de mercado y revisión técnica independiente.', { width: 499, lineGap: 3 });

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

    // Page 6: official SIGPAC recintos and declared crops, with their own provenance.
    doc.addPage();
    sectionTitle(doc, 'Recintos agrícolas y cultivos declarados · SIGPAC', 'Cruce espacial con las colecciones OGC API publicadas por el Fondo Español de Garantía Agraria.');
    if (sigpac.status === 'ok' || sigpac.status === 'partial') {
      keyValue(doc, 'Recintos intersectados', sigpac.recintosCount ?? 0, 48, doc.y, 245);
      keyValue(doc, 'Declaraciones de cultivo', sigpac.cropDeclarationsCount ?? 0, 310, doc.y, 237);
      doc.y += 52;
      const recintoRows = list(sigpac.recintos).map(item => [
        item.sigpacReference || item.id,
        item.useCode,
        item.areaM2 == null ? '—' : `${fmt(item.areaM2, 2)} m²`,
        item.slopePermille == null ? '—' : `${fmt(item.slopePermille)} ‰`,
        item.altitudeM == null ? '—' : `${fmt(item.altitudeM)} m`,
      ]);
      if (recintoRows.length) table(doc, ['REFERENCIA SIGPAC', 'USO', 'SUPERFICIE RECINTO', 'PENDIENTE', 'ALTITUD'], recintoRows, [155, 65, 110, 82, 87], { rowHeight: 32 });
      const cropRows = list(sigpac.recintos).flatMap(item => list(item.cropDeclarations).map(crop => [
        item.sigpacReference || item.id,
        crop.productCode || '—',
        crop.exploitationSystem === 'R' ? 'Regadío' : crop.exploitationSystem === 'S' ? 'Secano' : '—',
        crop.declaredAreaM2 == null ? '—' : `${fmt(crop.declaredAreaM2, 2)} m²`,
        crop.campaignYear || '—',
      ]));
      if (cropRows.length) {
        sectionTitle(doc, 'Declaraciones de cultivo asociadas', 'Se muestran los códigos y superficies publicados por SIGPAC sin asignarles una traducción o rendimiento no verificado.');
        table(doc, ['RECINTO', 'PRODUCTO', 'SISTEMA', 'SUPERFICIE DECLARADA', 'CAMPAÑA'], cropRows, [155, 75, 75, 115, 79], { rowHeight: 30 });
      }
      doc.moveDown(.8).fillColor(COLORS.amber).font('Helvetica-Bold').fontSize(8).text('NOTA SOBRE SUPERFICIES Y CAMPAÑA');
      doc.moveDown(.3).fillColor(COLORS.muted).font('Helvetica').fontSize(8).text('La superficie del recinto corresponde a la unidad SIGPAC completa que intersecta la geometría catastral; no representa la superficie exacta de solape. La superficie de cultivo declarado se mantiene como atributo independiente. La disponibilidad de declaraciones y su campaña debe interpretarse según la versión publicada por el FEGA. Los códigos de producto y uso no se convierten en rendimientos ni valores económicos.', { width: 499, lineGap: 3 });
    } else {
      doc.fillColor(COLORS.amber).font('Helvetica').fontSize(9).text('La consulta SIGPAC no está disponible o no ha devuelto datos completos. No puede concluirse que la parcela carezca de recintos o aprovechamientos agrícolas.', 48, doc.y, { width: 499, lineGap: 3 });
    }
    for (const source of list(sigpac.sources)) {
      doc.moveDown(.5).fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8).text(source.name || 'FEGA — SIGPAC', 48, doc.y, { width: 499 });
      doc.moveDown(.2).fillColor(COLORS.muted).font('Helvetica').fontSize(7).text(`${source.service || 'OGC API Features'} · ${source.accessedAt ? new Date(source.accessedAt).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) : 'fecha no disponible'} · Licencia ${source.license || 'no indicada'} · Atribución ${source.attribution || 'FEGA'} · ${source.status || 'sin estado'}`, { width: 499 });
    }
    for (const warning of list(sigpac.warnings)) {
      doc.moveDown(.3).fillColor(COLORS.amber).font('Helvetica').fontSize(7).text(warning, 48, doc.y, { width: 499 });
    }

    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(i);
      drawFooter(doc, i + 1);
    }
    doc.end();
  });
}
