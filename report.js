import { buildDossier, normalizarSigpac } from './dossier.js';
import PDFDocument from 'pdfkit';
import { fetchPnoaMap, projectToMercator, geometryPolygonRings } from './cadastre.js';
import {
  buildSigpacGraphicalPdfUrl, dedupeSourceDocuments, describeResourceDestination,
  describeSourceDocumentLink, isLinkAllowedForTerritory, isSourceDocumentAccessible,
  officialResourcesFor,
} from './source-documents.js';
import {
  aggregateSourceRecords, collectSourceRecords, decodeCodeText, formatEsDate,
  formatEsDateTime, formatEsNumber, friendlyLayerName, normalizeAddressText,
  pluralEs, sameMadridDay, statusLabelEs, territoryFor,
} from './source-metadata.js';
import {
  AFECCIONES_NO_COMPROBADAS, GLOSARIO_AFECCIONES, contrasteSuperficies,
  resumenAfecciones,
} from './territorial.js';
import { evaluarPlantilla, estadoDocumento } from './plantillas-informe.js';
import { bloqueFirma } from './informe-archivo.js'; import coverage from './coverage-registry.cjs';

// Bloque A (T01-T04). Reglas de maquetación:
// - El pie se estampa al final bajando temporalmente el margen inferior de
//   cada página; dibujarlo por debajo del margen creaba una página en blanco
//   por página real (21 páginas, 7 con contenido en el informe auditado).
// - Ningún bloque de texto usa posicionamiento absoluto salvo portada, mapa,
//   tarjetas y pie; todo lo demás fluye con x y ancho fijos (48 / 499), para
//   que un bloque no desplace el siguiente fuera del margen.
// - Las tablas calculan la altura de cada fila, repiten cabecera al partirse
//   y nunca parten una fila: si no cabe, pasa entera a la página siguiente.
// - Los encabezados exigen espacio para contenido detrás (no quedan solos).

const COLORS = { ink: '#172A35', muted: '#4E5D66', teal: '#147D78', pale: '#EAF2F1', line: '#D9E2E4', white: '#FFFFFF', amber: '#8A5A12', amberPale: '#FBF0DC', parcelRed: '#DC2626' };
const MARGIN = 48;
const CONTENT_WIDTH = 499;
const CONTENT_BOTTOM = 778; // el pie vive entre 790 y 806, fuera del contenido
const PAGE_WIDTH = 595.28;

const list = (value) => (Array.isArray(value) ? value : []);
const safe = (value, fallback = 'No disponible') => (value == null || value === '' ? fallback : String(value));
const fmt = formatEsNumber;

function ensureSpace(doc, needed) {
  if (doc.y + needed > CONTENT_BOTTOM) {
    doc.addPage();
    doc.x = MARGIN;
    doc.y = MARGIN;
  }
}

function sectionTitle(doc, title, subtitle) {
  ensureSpace(doc, subtitle ? 118 : 92);
  try { doc.outline.addItem(title); } catch { /* marcadores opcionales */ }
  doc.moveDown(0.5).fillColor(COLORS.teal).font('Helvetica-Bold').fontSize(10)
    .text(title.toUpperCase(), MARGIN, doc.y, { width: CONTENT_WIDTH, characterSpacing: 1.2 });
  if (subtitle) {
    doc.moveDown(0.25).fillColor(COLORS.muted).font('Helvetica').fontSize(9)
      .text(subtitle, MARGIN, doc.y, { width: CONTENT_WIDTH, lineGap: 2 });
  }
  doc.moveDown(0.5).strokeColor(COLORS.line).lineWidth(0.8)
    .moveTo(MARGIN, doc.y).lineTo(MARGIN + CONTENT_WIDTH, doc.y).stroke();
  doc.moveDown(0.7);
  doc.x = MARGIN;
}

function subTitle(doc, title, needed = 124) {
  // Encabezado nunca solo al final de página; `needed` es el alto real del
  // bloque que sigue (titular + primer contenido), no una reserva genérica:
  // reservar de más empuja notas cortas de cierre a una página casi vacía.
  ensureSpace(doc, needed);
  doc.moveDown(0.6).fillColor(COLORS.amber).font('Helvetica-Bold').fontSize(8.5)
    .text(title.toUpperCase(), MARGIN, doc.y, { width: CONTENT_WIDTH });
  doc.moveDown(0.3);
  doc.x = MARGIN;
}

function coverageSection(doc, reference, model, map) {
  if (!reference) return;
  const report = coverage.buildCoverageReport(reference, {});
  if (!report?.ok) return;
  sectionTitle(doc, 'Cobertura territorial');
  const format = {size:8, gap:0.22, lineGap:1.5};
  paragraph(doc, report.headline + '. ' + report.disclaimer, format);
  const groups = new Map();
  const p = model.parcelas[0];
  const evidence = {
    catastro_parcela:p.catastro.suelo_m2 != null && 'Superficie recibida de Catastro',
    sigpac:p.sigpac.recintos.length && 'Recintos recibidos. Ver atributos y campaña en SIGPAC',
    pnoa:map && 'Imagen recibida. La imagen no acredita fecha de vuelo',
    relieve:model.relieve.elevacion && 'MDT recibido. Ver limitaciones de unidad. LiDAR no comprobado',
    inundabilidad_snczi:model.capas.some(c=>/inundable|hidráulico|preferente/i.test(c.nombre)) && 'Ver estado y alcance por capa SNCZI en afecciones',
    red_natura:model.capas.some(c=>/Red Natura/i.test(c.nombre)) && 'Ver resultado específico en afecciones',
  };
  for (const check of report.checks) {
    if (evidence[check.id]) {
      paragraph(doc, check.label+' · '+evidence[check.id],format);
      continue;
    }
    if (check.id.includes('vias_pecuarias') && model.capas.some(c=>/pecuarias/i.test(c.nombre))) {
      paragraph(doc,'Vías pecuarias · ver capa estatal en afecciones. Inventario autonómico y caminos públicos no comprobados.',format);
      continue;
    }
    const reason = check.status==='conectada_verificada' ? 'sin resultado guardado' : check.status.replaceAll('_',' ');
    const key = check.outcomeLabel+' ('+reason+')';
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(check.label);
  }
  for (const [label,items] of groups) paragraph(doc,label+' · '+items.join(', '),format);
}

function paragraph(doc, text, { size = 9, color = COLORS.ink, bold = false, gap = 0.45, lineGap = 3 } = {}) {
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
  const altoBloque = doc.heightOfString(String(text), { width: CONTENT_WIDTH, lineGap });
  if (altoBloque > CONTENT_BOTTOM - doc.y && altoBloque < CONTENT_BOTTOM - MARGIN) {
    doc.addPage(); doc.x = MARGIN; doc.y = MARGIN;
  } else ensureSpace(doc, 30);
  doc.fillColor(color).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size)
    .text(String(text), MARGIN, doc.y, { width: CONTENT_WIDTH, lineGap });
  doc.moveDown(gap);
  doc.x = MARGIN;
}

function bullets(doc, items, options = {}) {
  for (const item of items) paragraph(doc, `•  ${item}`, { gap: 0.22, ...options });
  doc.moveDown(0.25);
}

function warningBox(doc, text, { tone = 'amber' } = {}) {
  const width = CONTENT_WIDTH - 28;
  doc.font('Helvetica-Bold').fontSize(9);
  const height = doc.heightOfString(String(text), { width, lineGap: 3 }) + 22;
  ensureSpace(doc, height + 10);
  const y = doc.y;
  doc.roundedRect(MARGIN, y, CONTENT_WIDTH, height, 4)
    .fill(tone === 'amber' ? COLORS.amberPale : COLORS.pale);
  doc.fillColor(tone === 'amber' ? COLORS.amber : COLORS.ink)
    .font('Helvetica-Bold').fontSize(9)
    .text(String(text), MARGIN + 14, y + 11, { width, lineGap: 3 });
  doc.y = y + height + 10;
  doc.x = MARGIN;
}

function keyValueGrid(doc, pairs, columns = 2) {
  const gap = 17;
  const colWidth = (CONTENT_WIDTH - gap * (columns - 1)) / columns;
  for (let i = 0; i < pairs.length; i += columns) {
    const row = pairs.slice(i, i + columns);
    const heights = row.map(([label, value]) => {
      doc.font('Helvetica').fontSize(8);
      const labelHeight = doc.heightOfString(String(label).toUpperCase(), { width: colWidth });
      doc.font('Helvetica-Bold').fontSize(10);
      const valueHeight = doc.heightOfString(safe(value), { width: colWidth, lineGap: 2 });
      return labelHeight + 3 + valueHeight;
    });
    const rowHeight = Math.max(...heights) + 14;
    ensureSpace(doc, rowHeight);
    const y = doc.y;
    row.forEach(([label, value], index) => {
      const x = MARGIN + index * (colWidth + gap);
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8)
        .text(String(label).toUpperCase(), x, y, { width: colWidth });
      doc.font('Helvetica').fontSize(8);
      const labelHeight = doc.heightOfString(String(label).toUpperCase(), { width: colWidth });
      doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(10)
        .text(safe(value), x, y + labelHeight + 3, { width: colWidth, lineGap: 2 });
    });
    doc.y = y + rowHeight;
    doc.x = MARGIN;
  }
}

function cellText(cell) {
  return cell && typeof cell === 'object' ? safe(cell.text, '—') : safe(cell, '—');
}

function table(doc, headers, rows, widths, options = {}) {
  if (!rows.length) {
    paragraph(doc, options.emptyText || 'Sin datos en esta tabla: no consta ninguna fila en los datos guardados.',
      { size: 8.5, color: COLORS.muted });
    return;
  }
  const totalWidth = widths.reduce((a, b) => a + b, 0);
  const drawHeader = () => {
    doc.font('Helvetica-Bold').fontSize(7.5);
    const height = Math.max(...headers.map((header, i) =>
      doc.heightOfString(String(header), { width: widths[i] - 12, lineGap: 1 }))) + 14;
    ensureSpace(doc, height + 30);
    const y = doc.y;
    doc.save().fillColor(COLORS.ink).rect(MARGIN, y, totalWidth, height).fill().restore();
    let cx = MARGIN;
    headers.forEach((header, i) => {
      doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(7.5)
        .text(String(header), cx + 6, y + 7, { width: widths[i] - 12, lineGap: 1 });
      cx += widths[i];
    });
    doc.y = y + height;
    doc.x = MARGIN;
    return height;
  };
  drawHeader();
  rows.forEach((row, index) => {
    doc.font('Helvetica').fontSize(8);
    const height = Math.max(...row.map((cell, i) =>
      doc.heightOfString(cellText(cell), { width: widths[i] - 12, lineGap: 1 }))) + 14;
    if (doc.y + height > CONTENT_BOTTOM) {
      doc.addPage();
      doc.x = MARGIN;
      doc.y = MARGIN;
      drawHeader();
    }
    const y = doc.y;
    if (index % 2 === 0) {
      doc.save().fillColor('#F4F7F7').rect(MARGIN, y, totalWidth, height).fill().restore();
    }
    let cx = MARGIN;
    row.forEach((cell, i) => {
      const isLink = cell && typeof cell === 'object' && cell.link;
      doc.fillColor(isLink ? COLORS.teal : COLORS.ink)
        .font(cell && typeof cell === 'object' && cell.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(8)
        .text(cellText(cell), cx + 6, y + 7, {
          width: widths[i] - 12, lineGap: 1,
          ...(isLink ? { link: cell.link, underline: true } : {}),
        });
      cx += widths[i];
    });
    doc.y = y + height;
    doc.x = MARGIN;
  });
  doc.moveDown(0.7);
  doc.x = MARGIN;
}

function linkLine(doc, label, url, gap = 0.3) {
  ensureSpace(doc, 26);
  doc.fillColor(COLORS.teal).font('Helvetica').fontSize(8.5)
    .text(label, MARGIN, doc.y, { width: CONTENT_WIDTH, link: url, underline: true, lineGap: 2 });
  doc.moveDown(gap);
  doc.x = MARGIN;
}

function drawFooter(doc, page, total, label) {
  // Sin esto, el texto del pie queda bajo el margen inferior y pdfkit
  // añade una página nueva por cada pie estampado.
  doc.page.margins.bottom = 18;
  const bottom = doc.page.height - 52;
  doc.save().strokeColor(COLORS.line).lineWidth(0.6)
    .moveTo(MARGIN, bottom).lineTo(MARGIN + CONTENT_WIDTH, bottom).stroke().restore();
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7)
    .text(label, MARGIN, bottom + 7, { width: 380, lineBreak: false });
  doc.text(`Página ${page} de ${total}`, MARGIN + 390, bottom + 7,
    { width: 109, align: 'right', lineBreak: false });
}

function stampFooters(doc, label) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    drawFooter(doc, i + 1, range.count, label);
  }
}

// --- Cableado T17/T18 + bloques B/D: helpers de presentación ---------------
const ESTADO_ES = {
  correcto: 'Correcto', parcial: 'Parcial', no_disponible: 'No disponible',
  no_comprobado: 'No comprobado', no_aplica: 'No aplica',
  ok: 'Correcto', partial: 'Parcial', unavailable: 'No disponible',
  not_consulted: 'No comprobado', not_applicable: 'No aplica',
};
const estadoEs = (value) => ESTADO_ES[String(value || '').toLowerCase()] || statusLabelEs(value);
const RESULTADO_AFECCION_ES = {
  interseccion_detectada: 'Intersección detectada',
  sin_interseccion_en_capa_comprobada: 'Sin intersección detectada en esta capa',
  contacto_residual_por_tolerancia: 'Contacto residual por tolerancia (hasta 1 m²)',
  contacto_en_borde_sin_solape: 'Contacto en borde, sin solape',
  elemento_proximo_sin_interseccion: 'Elemento próximo, sin intersección',
  no_comprobado_por_fallo_de_capa: 'No comprobado por fallo de la capa',
};
const resultadoAfeccionEs = (value) => RESULTADO_AFECCION_ES[value] || safe(value, 'Resultado no consta');

// Salida T10 (payload de server.js en data.salida) con caída honesta a
// dossier sin valor si no consta; nunca se inventa finalidad.
function salidaDe(data, analysis = {}) {
  const salida = data.salida || analysis.salida || null;
  if (salida && salida.tipoSalida) return salida;
  const initial = data.initialAssumptions || {};
  if (initial.tipoSalida === 'informe_valoracion') {
    return {
      tipoSalida: 'informe_valoracion', finalidad: initial.finalidad || null,
      finalidadEtiqueta: initial.finalidad || null,
      tipoSalidaEtiqueta: 'Informe de valoración por finalidad',
      alcance: 'Informe de valoración para la finalidad registrada. No implica conformidad con la Orden ECO/805/2003 ni que sea una tasación homologada.',
      cee: null,
    };
  }
  return {
    tipoSalida: 'dossier_sin_valor', finalidad: null, finalidadEtiqueta: null,
    tipoSalidaEtiqueta: 'Dossier territorial sin valor',
    alcance: 'Dossier territorial sin valor: no contiene valoración, no es una tasación homologada y no se le pide finalidad financiera ni CEE.',
    cee: { estado: 'no_aplica', conclusion: 'CEE no aplicable a un dossier territorial sin valor; no se pide finalidad financiera ni CEE en esta salida.' },
  };
}

function renderFirma(doc, firma) {
  const bloque = bloqueFirma(firma);
  ensureSpace(doc, 150); // la firma no se parte entre páginas
  subTitle(doc, bloque.titulo);
  paragraph(doc, bloque.nota, { size: 8, color: COLORS.muted, gap: 0.3 });
  for (const linea of bloque.lineas) paragraph(doc, linea, { size: 9, gap: 0.35 });
}

// Norte y escala gráfica sobre la ortofoto (absolutas solo aquí, T01/T07).
function escalaImpresa(info) {
  if (!info?.ancho_terreno_m) return info;
  const scale=Math.round(info.ancho_terreno_m/(CONTENT_WIDTH*0.0254/72));
  return {...info,escala_texto:'1:'+scale.toLocaleString('es-ES')};
}

function drawMapDecorations(doc, mapaInfo, box) {
  const [x, y, width, height] = box;
  // Norte: el WMS EPSG:3857 se sirve con el norte hacia arriba.
  const nx = x + width - 26; const ny = y + 12;
  doc.save().fillColor(COLORS.white).fillOpacity(0.85).roundedRect(nx - 12, ny - 6, 26, 40, 3).fill().restore();
  doc.save().strokeColor(COLORS.ink).fillColor(COLORS.ink).lineWidth(1.4)
    .moveTo(nx, ny + 24).lineTo(nx, ny + 6).stroke()
    .moveTo(nx - 5, ny + 13).lineTo(nx, ny + 3).lineTo(nx + 5, ny + 13).closePath().fill().restore();
  doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8)
    .text('N', nx - 6, ny + 26, { width: 14, align: 'center', lineBreak: false });
  // Escala gráfica desde el ancho real de terreno del encuadre.
  const anchoTerrenoM = Number(mapaInfo?.ancho_terreno_m)
    || (Array.isArray(mapaInfo?.bbox) ? Math.abs(mapaInfo.bbox[2] - mapaInfo.bbox[0]) : null);
  if (anchoTerrenoM > 0) {
    const ptPorMetro = width / anchoTerrenoM;
    const candidato = [10, 20, 25, 50, 100, 200, 250, 500, 1000]
      .filter(m => m * ptPorMetro <= 170).at(-1) || 10;
    const barW = Math.max(24, candidato * ptPorMetro);
    const bx = x + 12; const by = y + height - 26;
    doc.save().fillColor(COLORS.white).fillOpacity(0.88)
      .roundedRect(bx - 6, by - 14, barW + 36, 32, 3).fill().restore();
    doc.save().fillColor(COLORS.ink).rect(bx, by, barW / 2, 5).fill()
      .strokeColor(COLORS.ink).lineWidth(0.8).rect(bx, by, barW, 5).stroke().restore();
    doc.fillColor(COLORS.ink).font('Helvetica').fontSize(7)
      .text('0 m', bx - 4, by + 7, { width: 26, lineBreak: false });
    // Unidad «m» siempre visible y dentro de la caja de la escala.
    doc.text(`${candidato} m`, bx + barW - 34, by + 7, { width: 44, align: 'right', lineBreak: false });
    if (mapaInfo?.escala_texto) {
      doc.text(`Escala aprox. ${mapaInfo.escala_texto}`, bx, by - 12, { width: barW + 30, lineBreak: false });
    }
  }
}

const superficieRecintoM2 = (item) => item?.superficie_recinto_m2 ?? item?.surfaceM2
  ?? (item?.surfaceHa != null ? Number(item.surfaceHa) * 10000 : null)
  ?? item?.areaM2 ?? null;
const solapeM2De = (item) => item?.solape_m2 ?? item?.overlapM2
  ?? item?.overlapAreaM2 ?? item?.intersectionM2 ?? null;
function solapeTexto(item, parcelSurfaceM2) {
  const solape = solapeM2De(item);
  if (solape == null) return 'No cuantificado';
  const pct = item.solape_pct ?? (parcelSurfaceM2 ? (Number(solape) / parcelSurfaceM2) * 100 : null);
  return `${fmt(solape)} m²${pct == null ? '' : ` (${fmt(pct, 1)} % de la parcela)`}`;
}
const usoSigpacTexto = (item) => item?.useDescription
  || decodeCodeText('sigpacUse', item?.uso_sigpac || item?.useCode);
function cultivoDeclaradoTexto(item) {
  if (item?.cultivo_declarado) {
    return String(item.cultivo_declarado).split(',').map(codigo =>
      decodeCodeText('producto', codigo.trim())).join(' · ');
  }
  return list(item?.cropDeclarations).map(crop =>
    crop.cropDescription || decodeCodeText('producto', crop.cropCode || crop.productCode || crop.cultivo_declarado))
    .filter(value => value && value !== 'No disponible').join(' · ') || 'No disponible';
}

export function drawMapOverlay(doc, map, geometry, box) {
  const [minX, minY, maxX, maxY] = map.bbox;
  const [x, y, width, height] = box;
  const polygons = geometryPolygonRings(geometry);
  const tracePolygon = (polygon) => {
    let hasValidRing = false;
    for (const ring of Array.isArray(polygon) ? polygon : []) {
      if (!Array.isArray(ring) || ring.length < 4) continue;
      if (ring.some(point => !Array.isArray(point) || point.length < 2
        || !Number.isFinite(Number(point[0])) || !Number.isFinite(Number(point[1])))) continue;
      ring.forEach((point, index) => {
        const [mx, my] = projectToMercator(point);
        const px = x + ((mx - minX) / (maxX - minX)) * width;
        const py = y + height - ((my - minY) / (maxY - minY)) * height;
        if (index === 0) doc.moveTo(px, py); else doc.lineTo(px, py);
      });
      doc.closePath();
      hasValidRing = true;
    }
    return hasValidRing;
  };
  // Mismo lenguaje visual que el mapa 2D: halo claro y polígono cerrado rojo
  // con relleno muy ligero, legible sobre ortofoto sin tapar lindes.
  doc.save().lineWidth(4.5).strokeColor(COLORS.white).strokeOpacity(0.92);
  for (const polygon of polygons) if (tracePolygon(polygon)) doc.stroke();
  doc.restore();
  doc.save().lineWidth(2.2).strokeColor(COLORS.parcelRed).fillColor(COLORS.parcelRed).fillOpacity(0.10);
  for (const polygon of polygons) if (tracePolygon(polygon)) doc.fillAndStroke('even-odd');
  doc.restore();
}

function sourceDates(data, aggregated, generatedAt, map) {
  const dates = [];
  for (const source of aggregated) {
    for (const value of [source.accessedFrom, source.accessedTo, source.accessedAt]) {
      const date = value ? new Date(value) : null;
      if (date && !Number.isNaN(date.getTime())) dates.push(date);
    }
  }
  for (const value of [data.sigpac?.queriedAt, data.sigpac?.fecha_consulta, ...list(data.sourceDocuments).map(item => item.accessedAt)]) {
    const date = value ? new Date(value) : null;
    if (date && !Number.isNaN(date.getTime())) dates.push(date);
  }
  // La ortofoto se consulta al generar; no debe maquillar la antigüedad del
  // resto de datos, así que no entra en el rango de consulta del análisis.
  void map; void generatedAt;
  dates.sort((a, b) => a - b);
  return { oldest: dates[0] || null, newest: dates[dates.length - 1] || null };
}

function completeness(data, { geometry, map, annexes }) {
  const sigpac = data.sigpac || {};
  const recintos = list(sigpac.recintos);
  // Motivo SIGPAC real: puede haber geometría/solape calculados y superficie
  // del recinto calculada desde su geometría aunque el servicio no devuelva
  // uso, cultivo ni campaña (null). No se resume como «recintos con uso o
  // superficie»: se dice qué se calculó y qué atributo no devolvió.
  const recintoRef = recintos.find(item => item.es_principal)
    || sigpac.recinto_principal || null;
  const usoSigpacRef = recintoRef?.uso_sigpac || recintoRef?.useCode
    || recintoRef?.useDescription || null;
  const cultivoSigpacRef = recintoRef?.cultivo_declarado
    || (list(recintoRef?.cropDeclarations).length ? 'declarado' : null);
  const campanaSigpacRef = sigpac.campana || recintoRef?.campana
    || recintoRef?.campana_recinto || null;
  const catalogYear = sigpac.campaignMetadata?.datasets?.recintos?.campaignYear;
  const superficieRecintoRef = recintoRef ? superficieRecintoM2(recintoRef) : null;
  const solapeRecintoRef = recintoRef ? solapeM2De(recintoRef) : null;
  const faltanSigpac = [
    !usoSigpacRef && 'uso SIGPAC',
    !cultivoSigpacRef && 'cultivo declarado',
    !campanaSigpacRef && !catalogYear && 'campaña',
    superficieRecintoRef == null && 'superficie del recinto',
  ].filter(Boolean);
  // Esenciales de plantilla: uso, superficie y campaña (el cultivo se
  // consigna en el motivo aunque por sí solo no bloquee la completitud).
  const sigpacAttrsMissing = recintos.length > 0
    && (!usoSigpacRef || (!campanaSigpacRef && !catalogYear) || superficieRecintoRef == null);
  const sigpacMotivo = !recintos.length
    ? 'Consulta sin recintos asociados en los datos guardados.'
    : !recintoRef ? 'Sin principal verificable mediante solape positivo.'
    : faltanSigpac.length
      ? `Geometría de recinto${solapeRecintoRef != null ? ` y solape calculados (${fmt(solapeRecintoRef)} m²)` : ' calculada'}`
        + `${superficieRecintoRef != null ? `; superficie del recinto ${fmt(superficieRecintoRef)} m² (${recintoRef.superficie_recinto_fuente || 'fuente no etiquetada en datos guardados'})` : ''}`
        + `; el servicio no devolvió ${faltanSigpac.join(', ')} (atributos null en los datos guardados): no se atribuyen ni se inventan.`
      : catalogYear && !campanaSigpacRef
        ? `Recinto principal con uso, cultivo declarado y superficie. Campaña de referencia del catálogo FEGA ${catalogYear}.`
        : 'Recinto principal con uso SIGPAC, cultivo declarado, superficie y campaña en los datos guardados.';
  const sigpacEstado = sigpac.estado || sigpac.status;
  const protection = data.territorial?.protectedAreas || {};
  const terrain = data.territorial?.terrain || {};
  const items = [
    { component: 'Catastro', essential: true,
      status: list(data.cadastralUnits).length ? 'Correcto' : 'No disponible',
      reason: list(data.cadastralUnits).length ? 'Unidades catastrales guardadas.' : 'Sin unidades catastrales en los datos guardados.' },
    { component: 'Geometría parcelaria', essential: true,
      status: geometry ? 'Correcto' : 'No disponible',
      reason: geometry ? 'Geometría guardada en el análisis.' : 'No consta geometría de parcela.' },
    { component: 'Mapa / ortofoto', essential: true,
      status: map ? 'Correcto' : 'No disponible',
      reason: map ? 'Ortofotografía PNOA recuperada al generar.' : 'La imagen cartográfica no ha podido recuperarse; no puede comprobarse visualmente el contorno.' },
    { component: 'SIGPAC', essential: true,
      status: !sigpacEstado || sigpacEstado === 'not_consulted' || sigpacEstado === 'no_comprobado' ? 'No comprobado'
        : sigpacEstado === 'unavailable' || sigpacEstado === 'no_disponible' ? 'No disponible'
        : sigpacEstado === 'partial' || sigpacEstado === 'parcial' || sigpacAttrsMissing || !recintos.length ? 'Parcial' : 'Correcto',
      reason: !sigpacEstado || sigpacEstado === 'not_consulted' || sigpacEstado === 'no_comprobado' ? 'No consta consulta SIGPAC en los datos guardados.'
        : sigpacEstado === 'unavailable' || sigpacEstado === 'no_disponible' ? 'El servicio SIGPAC no devolvió datos utilizables.'
        : sigpacMotivo },
    { component: 'Afecciones (capas consultadas)', essential: false,
      status: !(protection.status || protection.estado) ? 'No comprobado' : estadoEs(protection.estado || protection.status),
      reason: (protection.status || protection.estado)
        ? 'Solo las capas enumeradas en su sección; no es una comprobación general de afecciones.'
        : 'No consta consulta de afecciones en los datos guardados.' },
    { component: 'Relieve (MDT)', essential: false,
      status: !terrain.status ? 'No comprobado' : estadoEs(terrain.estado || terrain.status),
      reason: terrain.status === 'ok' ? 'Estadísticas del modelo digital del terreno.' : 'Sin estadísticas de relieve utilizables.' },
    { component: 'Valoración económica', essential: false,
      status: data.valuation || data.adoptedValueEur != null ? 'Parcial' : 'No aplica',
      reason: data.valuation || data.adoptedValueEur != null
        ? 'Consta referencia a valoración; véase su documento propio.'
        : 'Este dossier no contiene valor ni es una tasación homologada.' },
    { component: 'Extractos y anexos de fuente', essential: false,
      status: annexes.documents.length ? (annexes.duplicates.length ? 'Parcial' : 'Correcto') : 'No disponible',
      reason: annexes.documents.length
        ? (annexes.duplicates.length
          ? `Se ha retirado ${pluralEs(annexes.duplicates.length, 'anexo duplicado')} y se conserva una copia por consulta.`
          : 'Anexos conservados sin duplicados detectados.')
        : 'Sin extractos conservados para este análisis.' },
  ];
  const missingEssential = items.filter(item => item.essential && item.status !== 'Correcto');
  return { items, missingEssential, incomplete: missingEssential.length > 0 };
}

const m2 = n => n == null ? 'N/D' : fmt(n,2);
function medida(c) {
  if (c.longitud_m > 0) {
    const pct = c.longitud_pct == null ? '% N/D, falta longitud de origen' : fmt(c.longitud_pct,2)+' % de '+fmt(c.longitud_fuente_m,2)+' m';
    return fmt(c.longitud_m,1)+' m lineales · '+pct;
  }
  if (c.estado === 'no_disponible' || c.solape_m2 == null) return 'No disponible';
  if (!c.solape_m2 && c.resultado?.includes('contacto')) return 'Contacto de borde';
  return fmt(c.solape_m2,2)+' m²'+(c.solape_pct == null ? '' : ' · '+fmt(c.solape_pct,2)+' %');
}

function usosTabla(doc, model) {
  const t = model.totales;
  paragraph(doc,'Solapes SIGPAC por uso dentro de las parcelas · cálculo geométrico en m². Incluye contactos residuales medidos. La suma no equivale a superficie cultivada ni a una unión sin duplicidades.',{size:8});
  table(doc,['GRUPO','USO SIGPAC','SOLAPE m²'],t.usos.map(u=>[u.grupo, u.nombre ? u.nombre+' ('+u.uso+')' : safe(u.uso),m2(u.m2)]),[151,245,103]);
  paragraph(doc,'Diferencia entre suelo catastral y suma de solapes · '+m2(t.diferencia_catastro_menos_solape_m2)+' m². Contrastar límites, tolerancias y cobertura. Los viales y edificaciones pueden formar parte del suelo. La superficie construida puede incluir varias plantas.',{size:8});
}

function fichaVisita(doc, model) {
  ensureSpace(doc,245);
  subTitle(doc,'Ficha de comprobación · técnico y fecha ____________________________');
  table(doc,['COMPROBACIÓN','ESTADO','OBSERVACIÓN / EVIDENCIA'],Object.entries(model.visita).map(([k,v])=>[k,v.estado,'_____________________________']),[152,119,228]);
}

export async function buildLotPdf(lot, analysisRows = [], options = {}) {
  const model = buildDossier(lot, analysisRows);
  const t = model.totales;
  const date = options.generatedAt ? new Date(options.generatedAt) : new Date();
  const geometry = lot.geometry_geojson;
  let map = options.map;
  let failure = options.mapError || null;
  if (geometry && map === undefined && !options.skipMap) {
    try { map = await fetchPnoaMap(geometry,1500,1500); } catch (error) { failure = error.message; }
  }
  const doc = new PDFDocument({size:'A4',bufferPages:true,margins:{top:MARGIN,left:MARGIN,right:MARGIN,bottom:64},
    info:{Title:'Dossier agrario · '+safe(lot.id),CreationDate:date}});
  const chunks = [];
  const result = new Promise((resolve,reject)=>{
    doc.on('data',chunk=>chunks.push(chunk));
    doc.once('error',reject);
    doc.once('end',()=>resolve(Buffer.concat(chunks)));
  });
  const small = {size:8,gap:0.35};
  sectionTitle(doc,'Dossier agrario · revisión previa','Lote '+safe(lot.id)+'   /   Generado '+formatEsDateTime(date));
  if (options.informeId) paragraph(doc,'Informe '+options.informeId,small);
  paragraph(doc,'Recinto principal del lote · '+safe(t.principal),{bold:true,size:12});
  paragraph(doc,model.criterio,small);
  subTitle(doc,'Composición del lote agrario');
  const ps = model.parcelas;
  table(doc,['REFERENCIA CATASTRAL','SUELO m²','CONSTR. m²','UDS.','GEOM. m²','SOLAPES m²'],[
    ...ps.map(p=>[safe(p.referencia),m2(p.catastro.suelo_m2),m2(p.catastro.construida_m2),p.catastro.unidades_devueltas ?? 'N/D',m2(p.calculo.geometrica_m2),m2(p.calculo.solape_m2)]),
    ['Total',m2(t.catastral_m2),m2(t.construida_m2),t.unidades ?? 'N/D',model.tipo==='sigpac'?'Ver mapa':m2(t.geometrica_m2),m2(t.solape_m2)]
  ],[126,79,79,41,83,91]);
  paragraph(doc,'Catastro · suelo, construcción y unidades constructivas devueltas. Cálculo propio · geometría y solapes. N/D indica datos no disponibles o insuficientes para sumar.',small);
  usosTabla(doc,model);
  const hits = model.capas.filter(c=>c.longitud_m>0 || c.solape_m2>0);
  paragraph(doc,'Revisar en gabinete · '+(hits.map(c=>c.nombre).join(' · ') || 'Consultar alcance en cobertura territorial.'),{size:9,bold:true,color:COLORS.amber});
  for (const msg of model.avisos) paragraph(doc,msg,small);
  doc.addPage();
  sectionTitle(doc,'Recintos y declaraciones','Una fila por referencia SIGPAC. Los solapes se acumulan entre parcelas. El producto declarado no confirma la plantación actual.');
  const years = field => [...new Set(ps.map(p=>p.sigpac[field] ?? 'N/D'))].join(', ');
  paragraph(doc,'Catálogo FEGA · recintos '+years('catalogo_recintos')+' · cultivos declarados '+years('catalogo_cultivos')+'. N/D indica año o producto no devuelto. Los contactos residuales sin atributos no se asignan a un uso.',small);
  const decode = (kind,codes)=>codes.map(code=>decodeCodeText(kind,code)).join(', ') || 'N/D';
  const residuals = model.recintos.filter(r=>r.residual);
  if (residuals.length) paragraph(doc,'Se agrupan '+residuals.length+' recintos exclusivamente residuales. Detalle por referencia en el JSON.',small);
  table(doc,['REFERENCIA SIGPAC','USO','PRODUCTO DECLARADO','CAMPAÑA','SOLAPE m²'],model.recintos.filter(r=>!r.residual).map(r=>[
    r.referencia+(r.referencia===t.principal?' (principal)':r.residual?' (residual)':''),decode('sigpacUse',r.usos),decode('producto',r.productos),r.campanas.join(', ') || 'N/D',m2(r.solape_m2)
  ]),[130,112,127,59,71]);
  const units=ps.flatMap(p=>p.catastro.unidades.map(u=>[p.referencia,safe(u.uso),safe(u.tipologia),m2(u.m2)]));
  if (units.length) {
    subTitle(doc,'Unidades constructivas · Catastro',Math.min(420,45+units.length*26));
    table(doc,['PARCELA','DESTINO','TIPOLOGÍA','m²'],units,[120,127,182,70]);
  }
  doc.addPage();
  sectionTitle(doc,'Cobertura territorial','Consulta de capas MITECO · IEPNB y SNCZI. OK significa que la consulta se completó. Revisar señala contacto, intersección o cobertura parcial.');
  const status = c=>c.estado==='no_disponible'?'No disponible':c.estado==='correcto' && !c.longitud_m && !c.solape_m2 && !c.tocantes_count?'OK':'Revisar';
  table(doc,['CAPA','ESTADO','RESULTADO','MEDICIÓN'],model.capas.map(c=>[c.nombre,status(c),resultadoAfeccionEs(c.resultado),medida(c)]),[157,70,133,139],{emptyText:'No disponible. No consta análisis de capas sobre la geometría del lote.'});
  for (const c of model.capas.filter(c=>c.error || c.aviso)) paragraph(doc,c.nombre+' · '+(c.error || c.aviso),small);
  paragraph(doc,'Porcentajes calculados sobre el área geométrica del lote ('+m2(t.geometrica_m2)+' m²) o, en líneas, sobre la longitud completa de los elementos devueltos que cruzan el contorno. Los escenarios de inundación se superponen y no se suman.',small);
  const r = model.relieve;
  subTitle(doc,'Relieve · IGN / CNIG');
  paragraph(doc,r.unidad==='m' && r.elevacion ? 'Cotas mínima, media y máxima (m) · '+[r.elevacion.min,r.elevacion.mean,r.elevacion.max].map(n=>fmt(n,1)).join(' / ')
    : 'Cotas en metros no disponibles. '+(r.limitacion || 'Sin metadatos de unidad verificados.'),small);
  fichaVisita(doc,model);
  doc.addPage();
  sectionTitle(doc,'Cartografía y trazabilidad',model.tipo==='sigpac'?'Unión de recintos SIGPAC seleccionados':'Unión de parcelas catastrales INSPIRE');
  if (map?.buffer) {
    const box=[MARGIN,doc.y,CONTENT_WIDTH,CONTENT_WIDTH];
    doc.image(map.buffer,box[0],box[1],{width:box[2],height:box[3]});
    if (geometry) drawMapOverlay(doc,{bbox:map.mapa?.bbox || map.bbox},geometry,box);
    drawMapDecorations(doc,escalaImpresa(map.mapa || map),box);
    doc.y=box[1]+box[3]+10;
    paragraph(doc,'© IGN / CNIG · PNOA. Fecha de vuelo no disponible en la imagen WMS.',small);
  } else paragraph(doc,'PNOA no disponible · '+(failure || map?.motivo || 'Sin imagen guardada ni respuesta WMS.'),small);
  const dates = xs=>[...new Set(xs.filter(Boolean).map(x=>formatEsDate(x)))].join(', ') || 'N/D';
  paragraph(doc,'Consultas · SIGPAC '+dates(ps.map(p=>p.sigpac.consulta))+' · MITECO '+dates(model.capas.map(c=>c.fecha_consulta))+' · MDT '+dates([r.fuente?.accessedAt])+' · Catastro '+dates(analysisRows.flatMap(row=>list(row.data?.sources).map(s=>s.accessedAt))),small);
  for (const p of ps) if (p.avisos.length || !['ok','correcto'].includes(p.sigpac.estado))
    paragraph(doc,p.referencia+' · SIGPAC · '+(p.avisos.join(' ') || p.sigpac.estado),small);
  for (const url of Object.keys(model.fuentesSHA256)) linkLine(doc,url.includes('fega')?'FEGA · Catálogo SIEX de productos':'BOE · Usos SIGPAC, RD 1047/2022',url);
  if (t.principal) {
    const url = buildSigpacGraphicalPdfUrl(t.principal);
    if (url) linkLine(doc,'FEGA · Salida gráfica del recinto principal '+t.principal,url);
  }
  subTitle(doc,'Conclusión y límites',95);
  paragraph(doc,'Principal por solape · '+safe(t.principal)+'. '+(hits.length?'Contrastar los cruces identificados con la administración competente. ':'Verificar cobertura antes de descartar afecciones. ')+'Cribado previo sin valoración económica. No acredita titularidad, deslindes, legalidad, disponibilidad de agua ni compatibilidad urbanística. Las capas no enumeradas quedan sin comprobar.',small);
  stampFooters(doc,'DOSSIER AGRARIO · '+safe(lot.id));
  doc.end();
  return result;
}

export async function buildCadastralPdf(analysis, options = {}) {
  const model = buildDossier(analysis);
  const data = {...analysis.data, sigpac:normalizarSigpac(analysis.data?.sigpac,model.parcelas[0])};
  const geometry = analysis.geometry_geojson || data.geometry || null;
  const generatedAt = options.generatedAt ? new Date(options.generatedAt) : new Date();
  let map = null;
  let mapError = options.mapError || null;
  if (options.map !== undefined) map = options.map;
  else if (geometry && !options.skipMap) {
    // fetchPnoaMap delega en obtenerMapaParcela (mapa-parcela.js, WMS PNOA
    // validado con caché) y devuelve su resultado en map.mapa: escala,
    // centroide, atribución y fecha de consulta para el pie del mapa.
    try { map = await fetchPnoaMap(geometry,1500,1500); } catch (error) { map = null; mapError = error.message; }
  }
  if (map && map.estado === 'no_disponible') { mapError = map.motivo || mapError; }
  const mapaInfo = escalaImpresa(map?.mapa || (map && (map.centroide || map.escala_texto) ? map : null)
    || options.mapaInfo || null);
  if (map && !map.buffer) map = null;
  const salida = salidaDe(data, analysis);
  const informeId = options.informeId || options.informe?.id || data.informeId || analysis.informe_id || null;
  const firma = options.firma || data.firma || null;

  return new Promise((resolve, reject) => {
    const reference = analysis.reference_catastral || data.parcelReference || 'Sin referencia';
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: MARGIN, bottom: 64, left: MARGIN, right: MARGIN },
      bufferPages: true,
      info: {
        Title: `Dossier territorial sin valor ${reference}${informeId ? ` · ${informeId}` : ''}`,
        // Autor solo si se configura en la firma (T18/D5); sin datos personales en código.
        Author: firma?.nombre ? String(firma.nombre) : '',
        Subject: salida.alcance || 'Dossier agrario y territorial: identificación, descripción y contexto de la parcela',
        Keywords: `plantilla dossier_sin_valor v${'1.0.0'}${informeId ? `, informe ${informeId}` : ''}`,
        CreationDate: generatedAt,
      },
    });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    const primary = list(data.cadastralUnits)[0] || {};
    const property = data.property || {};
    const parcel = data.parcel || {};
    const territorial = data.territorial || {};
    const initial = data.initialAssumptions || {};
    const territory = territoryFor({ province: primary.province, reference });
    const annexes = dedupeSourceDocuments(list(data.sourceDocuments));
    const aggregatedSources = aggregateSourceRecords(collectSourceRecords(data));
    const dates = sourceDates(data, aggregatedSources, generatedAt, map);
    const complete = completeness(data, { geometry, map, annexes });
    const analysisId = analysis.id ?? data.analysisId ?? null;
    const dataVersion = data.dataVersion ?? data.version ?? analysis.data_version ?? analysis.version ?? null;
    const analysisCreatedAt = analysis.created_at ?? analysis.createdAt ?? data.createdAt ?? data.analysisCreatedAt ?? null;
    const valuationDate = data.valuationDate ?? initial.valuationDate ?? initial.fechaValoracion ?? null;
    const inspectionDate = data.inspectionDate ?? data.inspection?.date
      ?? initial.inspectionDate ?? initial.fechaInspeccion ?? null;
    const hasConstructions = list(data.constructions).length > 0;
    const builtSurfaceM2 = model.totales.construida_m2;
    const parcelSurfaceM2 = parcel.areaM2 ?? property.landSurfaceM2 ?? null;
    const place = [primary.municipality, primary.province].filter(Boolean).join(' · ');
    const staleData = dates.newest && !sameMadridDay(dates.newest, generatedAt);
    // T17: este documento es siempre el dossier territorial (sin panel de
    // adopción); si la salida registrada es informe de valoración, ese es un
    // documento separado y aquí solo se consignan finalidad/alcance/CEE.
    const plantillaEval = evaluarPlantilla({
      tipoSalida: 'dossier_sin_valor', plantilla: options.plantilla || null,
      contexto: {
        identificacion: list(data.cadastralUnits).length > 0,
        geometria: Boolean(geometry),
        mapa: Boolean(map),
        sigpac: complete.items.find(item => item.component === 'SIGPAC')?.status === 'Correcto',
      },
    });

    // --- Portada -----------------------------------------------------------
    doc.rect(0, 0, PAGE_WIDTH, 250).fill(COLORS.ink);
    doc.fillColor('#8ED4C9').font('Helvetica-Bold').fontSize(9)
      .text('PLATAFORMA DE ANÁLISIS TERRITORIAL', MARGIN, 48, { characterSpacing: 1.6 });
    doc.fillColor(COLORS.white).font('Helvetica').fontSize(27)
      .text('Dossier agrario', MARGIN, 92, { width: 470 });
    doc.fillColor('#D6E4E5').fontSize(11)
      .text('Identificación, descripción física y contexto territorial de la parcela', MARGIN, 132, { width: 460 });
    doc.fillColor('#8ED4C9').font('Helvetica-Bold').fontSize(8)
      .text('REFERENCIA CATASTRAL', MARGIN, 190, { characterSpacing: 1.2 });
    doc.fillColor(COLORS.white).fontSize(18).text(String(reference), MARGIN, 205, { width: 499 });
    doc.y = 272;
    doc.x = MARGIN;
    paragraph(doc, place || 'Localización pendiente de confirmar', { size: 10, bold: true, gap: 0.15 });
    paragraph(doc, `PDF generado el ${formatEsDateTime(generatedAt)} (Europe/Madrid). `
      + `Identificador del análisis: ${analysisId ?? 'no registrado'}. `
      + `Identificador de informe: ${informeId ?? 'no registrado'}. `
      + `Versión de datos: ${dataVersion ?? 'no registrada'}. `
      + `Plantilla: ${plantillaEval.titulo} v${plantillaEval.version}.`,
    { size: 8.5, color: COLORS.muted, gap: 0.35 });
    paragraph(doc, `Estado del documento: ${estadoDocumento({ tipoSalida: salida.tipoSalida, finalidad: salida.finalidad, documento: 'dossier' }).etiqueta}. `
      + `Tipo de salida: ${salida.tipoSalidaEtiqueta || salida.tipoSalida}. `
      + (salida.tipoSalida === 'informe_valoracion'
        ? `Finalidad registrada: ${salida.finalidadEtiqueta || salida.finalidad || 'no indicada'}. `
          + 'Este PDF es el dossier territorial vinculado, sin valor ni panel de adopción; el informe de valoración es un documento separado. '
        : 'Sin finalidad financiera: no contiene valor ni panel de adopción. ')
      + `Alcance: ${salida.alcance || ''} `
      + (salida.cee?.conclusion ? `CEE: ${salida.cee.conclusion}` : ''),
    { size: 8.5, color: COLORS.ink, gap: 0.5 });
    if (plantillaEval.aviso) paragraph(doc, plantillaEval.aviso, { size: 8.5, color: COLORS.amber });
    if (staleData) {
      const consulted = dates.oldest && !sameMadridDay(dates.oldest, dates.newest)
        ? `Datos consultados entre el ${formatEsDate(dates.oldest)} y el ${formatEsDate(dates.newest)}`
        : `Datos consultados el ${formatEsDate(dates.newest)}`;
      warningBox(doc, `AVISO DE ANTIGÜEDAD: ${consulted}; PDF generado el ${formatEsDate(generatedAt)}. `
        + 'Generar este PDF no ha vuelto a consultar las fuentes: los datos pueden haber cambiado desde su consulta.');
    } else if (!dates.newest) {
      warningBox(doc, 'AVISO: no consta la fecha de consulta de las fuentes en los datos guardados; '
        + `este PDF se ha generado el ${formatEsDate(generatedAt)} y no debe parecer recién consultado.`);
    }
    if (plantillaEval.esBorrador || complete.incomplete) {
      warningBox(doc, `BORRADOR / INCOMPLETO — Informe incompleto (completitud de plantilla incompleta): no debe entregarse como final ni consta como informe emitido. `
        + `«Borrador/incompleto» describe la completitud (requisitos esenciales sin cumplir o plantilla legal no activada, según los bloqueos), no una emisión. `
        + `Bloqueos: ${plantillaEval.bloqueos.join(' ')}`
        + (complete.missingEssential.length
          ? ` Componentes esenciales no correctos: ${complete.missingEssential
            .map(item => `${item.component.toLowerCase()} (${item.status.toLowerCase()})`).join(', ')}.`
          : ''));
    } else {
      paragraph(doc, `Completitud de plantilla: ${plantillaEval.etiquetaEstado} (${plantillaEval.titulo} v${plantillaEval.version}). `
        + '«Completo según requisitos» solo dice que constan los requisitos esenciales de la plantilla: no significa emitido ni final, '
        + 'y no implica homologación ni conformidad ECO.',
      { size: 8.5, color: COLORS.muted });
    }

    const cards = [
      ['SUPERFICIE DE PARCELA CATASTRAL', parcelSurfaceM2 == null ? 'No disponible' : `${fmt(parcelSurfaceM2)} m²`],
      ['UNIDADES CATASTRALES', fmt(list(data.cadastralUnits).length)],
      ['UNIDADES CONSTRUCTIVAS', fmt(list(data.constructions).length)],
      ['SUBPARCELAS', fmt(list(data.subparcels).length)],
    ];
    ensureSpace(doc, 92);
    const cardY = doc.y;
    cards.forEach((card, index) => {
      const x = MARGIN + index * 127;
      doc.roundedRect(x, cardY, 116, 78, 5).fill(COLORS.pale);
      doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(6.5)
        .text(card[0], x + 9, cardY + 10, { width: 98 });
      doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(card[1].length > 12 ? 12 : 16)
        .text(card[1], x + 9, cardY + 38, { width: 98 });
    });
    doc.y = cardY + 92;
    doc.x = MARGIN;

    sectionTitle(doc, 'Identificación y localización',
      'Datos no protegidos obtenidos de los servicios oficiales de Catastro.');
    keyValueGrid(doc, [
      ['Referencia consultada', reference],
      ['Referencia de parcela', data.parcelReference || analysis.parcel_reference],
      ['Municipio', primary.municipality],
      ['Provincia / comunidad autónoma', [primary.province || territory.province, territory.community].filter(Boolean).join(' · ') || null],
      ['Dirección / localización', normalizeAddressText(primary.address || property.address)],
      ['Paraje', normalizeAddressText(primary.paraje)],
      ['Polígono / parcela', [primary.polygon, primary.parcel].filter(v => v != null && v !== '').join(' / ') || null],
      ['Naturaleza catastral', decodeCodeText('nature', primary.propertyType)],
    ]);

    sectionTitle(doc, 'Identidad, fechas y completitud',
      'Cada fecha es la suya: generar el PDF no actualiza los datos ni sustituye la fecha de valoración o de inspección.');
    keyValueGrid(doc, [
      ['Fecha de generación del PDF', formatEsDateTime(generatedAt)],
      ['Fecha de creación del análisis', analysisCreatedAt ? formatEsDateTime(analysisCreatedAt) : 'No registrada'],
      ['Consulta de fuentes (más antigua)', dates.oldest ? formatEsDateTime(dates.oldest) : 'No consta'],
      ['Consulta de fuentes (más reciente)', dates.newest ? formatEsDateTime(dates.newest) : 'No consta'],
      ['Identificador del análisis', analysisId ?? 'No registrado'],
      ['Versión de datos', dataVersion ?? 'No registrada'],
      ['Fecha de valoración', valuationDate ? formatEsDate(valuationDate) : 'No consta (este dossier no contiene valoración)'],
      ['Inspección / visita', inspectionDate ? formatEsDate(inspectionDate) : 'No consta inspección'],
    ]);
    table(doc, ['COMPONENTE', 'ESTADO', 'MOTIVO'],
      complete.items.map(item => [item.component, item.status, item.reason]),
      [150, 95, 254]);
    paragraph(doc, complete.incomplete
      ? 'Informe incompleto según la tabla anterior. La completitud se expresa por componentes, no con un porcentaje único.'
      : 'Sin componentes esenciales ausentes según la tabla anterior. La completitud se expresa por componentes, no con un porcentaje único.',
    { size: 8.5, color: COLORS.muted });

    // --- Descripción catastral y superficies etiquetadas -------------------
    sectionTitle(doc, 'Descripción catastral',
      'Características descriptivas comunicadas por la Dirección General del Catastro.');
    if (list(data.lotMembers).length) {
      subTitle(doc, 'Composición del lote agrario');
      paragraph(doc, 'Análisis de origen incluidos en la geometría disuelta del lote.',
        { size: 8.5, color: COLORS.muted });
      table(doc, ['REFERENCIA', 'PARCELA', 'MUNICIPIO / PROVINCIA', 'SUPERFICIE DE PARCELA'],
        list(data.lotMembers).map(item => [
          item.referenceCatastral, item.parcelReference,
          [item.municipality, item.province].filter(Boolean).join(' · '),
          item.areaM2 == null ? 'No disponible' : `${fmt(item.areaM2)} m²`,
        ]), [125, 105, 160, 109]);
    }
    keyValueGrid(doc, [
      ['Naturaleza catastral', decodeCodeText('nature', primary.propertyType)],
      ['Uso principal catastral', primary.use],
      ['Superficie de parcela catastral', parcelSurfaceM2 == null ? null : `${fmt(parcelSurfaceM2)} m²`],
      ['Superficie construida catastral', builtSurfaceM2 == null
        ? 'No disponible'
        : `${fmt(builtSurfaceM2)} m²${hasConstructions ? '' : ' (sin edificación catastral; no es la superficie de la parcela)'}`],
      ['Antigüedad catastral', hasConstructions
        ? (primary.yearBuilt ? `Año ${primary.yearBuilt}` : 'No disponible')
        : 'No aplica (sin edificación catastral)'],
      ['Unidades constructivas', hasConstructions ? fmt(list(data.constructions).length) : '0 (ninguna según Catastro)'],
    ]);

    subTitle(doc, 'Contraste de superficies (cada una con su etiqueta y fuente)');
    const geometricM2 = data.geometryAreaM2 ?? data.inspireAreaM2
      ?? parcel.superficieGeometricaM2 ?? parcel.geometryAreaM2
      ?? parcel.geometricAreaM2
      ?? data.sigpac?.superficie_parcela_geometrica_m2 ?? null;
    const sigpacRecintos = list(data.sigpac?.recintos);
    const principalSigpacRef = data.sigpac?.recinto_principal?.sigpacReference || null;
    const recintoPrincipalContraste = sigpacRecintos.find(item => item.es_principal)
      || sigpacRecintos.find(item => principalSigpacRef && item.sigpacReference === principalSigpacRef)
      || null;
    const sigpacPrincipalM2 = data.sigpac?.recinto_principal?.superficie_recinto_m2
      ?? (recintoPrincipalContraste ? superficieRecintoM2(recintoPrincipalContraste) : null);
    const sigpacSolapeM2 = data.sigpac?.recinto_principal?.solape_m2
      ?? (recintoPrincipalContraste ? solapeM2De(recintoPrincipalContraste) : null);
    const sigpacSurfaceM2 = sigpacPrincipalM2;
    const contraste = contrasteSuperficies({
        sigpacTotalM2:model.totales.solape_m2,
        catastralM2: parcelSurfaceM2,
        geometricaInspireM2: geometricM2,
        sigpacPrincipalM2,
        sigpacSolapeM2,
        fechaConsulta: data.sigpac?.fecha_consulta || data.sigpac?.queriedAt || null,
      });
    const filasContraste = contraste.superficies.map(item => [
      item.clave === 'geometrica_inspire' ? 'Geométrica INSPIRE' : String(item.nombre).replaceAll('∩', 'intersección con'),
      item.superficie_m2 == null ? 'No disponible' : `${fmt(item.superficie_m2)} m²`,
      item.clave === 'sigpac_principal' || item.clave === 'sigpac_solape' ? 'Solo referencia'
        : item.clave === 'catastral' || item.diferencia_m2 == null ? '—'
        : `${fmt(item.diferencia_m2)} m² (${fmt(item.diferencia_pct_vs_catastral, 1)} %)`,
      item.superficie_m2 == null
        ? (item.clave === 'geometrica_inspire'
          ? 'No consta calculada en los datos guardados'
          : 'No disponible en los datos guardados; no se sustituye por otra superficie')
        : `${item.fuente}. ${String(item.metodo).replaceAll('∩', 'intersección con')}`,
    ]);
    filasContraste.splice(1, 0, [
      'Construida catastral',
      builtSurfaceM2 == null ? 'No disponible' : `${fmt(builtSurfaceM2)} m²`,
      'No comparable',
      hasConstructions ? 'Suma de unidades constructivas de Catastro' : 'Catastro: cero sin edificación; nunca es la superficie del bien',
    ]);
    table(doc, ['SUPERFICIE', 'VALOR', 'DIFERENCIA FRENTE A PARCELA CATASTRAL', 'FUENTE / MÉTODO'],
      filasContraste, [125, 85, 125, 164]);
    if (model.totales.solape_m2 != null) {
      paragraph(doc, 'Suma de solapes SIGPAC · '+m2(model.totales.solape_m2)+' m². Principal · '+safe(model.totales.principal));
      usosTabla(doc,model);
    }
    if (contraste.aviso) paragraph(doc, String(contraste.aviso).replaceAll('∩', 'intersección con').replaceAll('−', '-'), { size: 8.5, color: COLORS.amber });
    if (contraste.nota) paragraph(doc, String(contraste.nota).replaceAll('∩', 'intersección con').replaceAll('−', '-'), { size: 8, color: COLORS.muted });

    if (list(data.cadastralUnits).length) {
      subTitle(doc, 'Bienes inmuebles asociados');
      paragraph(doc, 'La columna de superficie de esta tabla es la construida catastral de cada inmueble, no la superficie de la parcela.',
        { size: 8.5, color: COLORS.muted });
      table(doc, ['REFERENCIA', 'NATURALEZA', 'USO', 'SUP. CONSTRUIDA CATASTRAL'],
        list(data.cadastralUnits).map(item => [
          item.referenceCatastral, decodeCodeText('nature', item.propertyType), item.use,
          item.surfaceM2 == null ? 'No disponible' : `${fmt(item.surfaceM2)} m²`,
        ]), [185, 95, 125, 94]);
    }
    if (hasConstructions) {
      subTitle(doc, 'Unidades constructivas');
      table(doc, ['USO', 'TIPOLOGÍA', 'SUPERFICIE CONSTRUIDA'],
        list(data.constructions).map(item => [
          item.use, item.typology,
          item.surfaceM2 == null ? 'No disponible' : `${fmt(item.surfaceM2)} m²`,
        ]), [130, 250, 119]);
    } else {
      paragraph(doc, 'Sin unidades constructivas según Catastro. Esto no acredita que no exista físicamente una construcción no catastrada.',
        { size: 8.5, color: COLORS.muted });
    }
    subTitle(doc, 'Subparcelas y cultivos catastrales');
    table(doc, ['CÓDIGO', 'CLASE / CULTIVO (DECODIFICADO)', 'INTENSIDAD PRODUCTIVA', 'SUPERFICIE'],
      list(data.subparcels).map(item => [
        item.code == null ? 'No disponible' : `${item.code} (identificador de subparcela)`,
        [item.cadastralClassification, (item.crop === 'MB' ? 'Monte bajo (MB)' : safe(item.crop))]
          .filter(value => value && value !== 'No disponible').join(' · ') || 'No disponible',
        decodeCodeText('intensity', item.productiveIntensity),
        item.surfaceM2 == null ? 'No disponible' : `${fmt(item.surfaceM2)} m²`,
      ]), [105, 190, 110, 94],
      { emptyText: 'No constan subparcelas en los datos guardados: queda como no comprobado en esta generación, no como ausencia acreditada.' });

    // --- Mapa y trazabilidad ----------------------------------------------
    if (map) ensureSpace(doc, 610); // titular + ortofoto, juntos
    sectionTitle(doc, 'Contexto cartográfico',
      'Geometría parcelaria INSPIRE y ortofotografía PNOA cuando el servicio está disponible.');
    if (map) {
      ensureSpace(doc, 530);
      const mapBox = { x: MARGIN, y: doc.y, width: CONTENT_WIDTH, height: CONTENT_WIDTH };
      doc.image(map.buffer, mapBox.x, mapBox.y, { width: mapBox.width, height: mapBox.height });
      if (geometry) drawMapOverlay(doc, { bbox: mapaInfo?.bbox || map.bbox }, geometry, [mapBox.x, mapBox.y, mapBox.width, mapBox.height]);
      drawMapDecorations(doc, mapaInfo || map, [mapBox.x, mapBox.y, mapBox.width, mapBox.height]);
      doc.y = mapBox.y + mapBox.height + 10;
      doc.x = MARGIN;
      const centroide = mapaInfo?.centroide;
      paragraph(doc, `${mapaInfo?.atribucion || '© Instituto Geográfico Nacional (IGN) / Centro Nacional de Información Geográfica (CNIG) — Ortofotografía PNOA'}. `
        + 'Contorno: cartografía catastral INSPIRE guardada en el análisis (misma geometría que SIGPAC y afecciones). '
        + (mapaInfo?.escala_texto ? `Escala aproximada ${mapaInfo.escala_texto} y escala gráfica en metros (m) sobre la imagen; norte hacia arriba. ` : 'Escala no consta en el encuadre guardado. ')
        + (centroide ? `Centroide de la parcela: lon ${fmt(centroide.lon, 6)}, lat ${fmt(centroide.lat, 6)} (CRS ${centroide.crs || 'EPSG:4326'}, lon/lat en grados decimales). ` : 'Coordenadas del centroide no constan. ')
        + `Consulta de la ortofoto: ${mapaInfo?.fecha_consulta ? formatEsDateTime(mapaInfo.fecha_consulta) : 'al generar este PDF'}; `
        + `${mapaInfo?.fecha_imagen_nota || 'el servicio WMS no aporta fecha de vuelo en la respuesta.'}`,
      { size: 7.5, color: COLORS.muted });
    } else {
      warningBox(doc, 'Mapa incompleto / no disponible: la imagen cartográfica no ha podido recuperarse durante la generación'
        + `${mapError ? ` (motivo: ${mapError})` : ''}. `
        + (geometry
          ? 'La geometría catastral se conserva en el expediente, pero el lector no puede comprobar visualmente que corresponde a la finca; por eso el informe se marca incompleto.'
          : 'Tampoco consta geometría de parcela en los datos guardados; el informe se marca incompleto.'));
    }

    sectionTitle(doc, 'Fuentes, fechas de consulta y trazabilidad',
      'Cada fuente se identifica por separado con su fecha y estado; lo no disponible no se sustituye por estimaciones.');
    const sourceRows = aggregatedSources.map(source => [
      source.name || 'Fuente no identificada',
      source.service || 'Servicio no indicado',
      source.accessedFrom && source.accessedTo && !sameMadridDay(source.accessedFrom, source.accessedTo)
        ? `${formatEsDate(source.accessedFrom)} a ${formatEsDate(source.accessedTo)}`
        : (formatEsDateTime(source.accessedAt || source.accessedTo) || 'Fecha no consta'),
      statusLabelEs(source.status),
    ]);
    if (map) {
      sourceRows.push(['Instituto Geográfico Nacional / CNIG — PNOA Máxima Actualidad',
        'WMS OI.OrthoimageCoverage', `${formatEsDateTime(generatedAt)} (al generar)`, 'Correcto']);
    }
    table(doc, ['FUENTE', 'SERVICIO', 'FECHA DE CONSULTA', 'ESTADO'], sourceRows,
      [155, 145, 115, 84],
      { emptyText: 'No constan registros de fuente con fecha en los datos guardados: la trazabilidad queda como no comprobada.' });
    for (const source of aggregatedSources) {
      // La incoherencia de unidad del MDT se convierte en limitación clara en
      // la sección de relieve; no se reproduce la nota interna de depuración.
      if (source.warning && !/unidad genérica no coherente/i.test(source.warning)) {
        paragraph(doc, `${source.name || 'Fuente'}: ${source.warning}`, { size: 8, color: COLORS.amber, gap: 0.25 });
      }
    }

    // --- SIGPAC ------------------------------------------------------------
    sectionTitle(doc, 'Información agraria y SIGPAC',
      'Recintos y declaraciones de cultivo disponibles para la geometría consultada. Uso SIGPAC y cultivo declarado son campos distintos.');
    const sigpac = data.sigpac || {};
    const isPrincipal = item => item.es_principal === true;
    // Solo intersectados reales en la tabla principal (T05): con clasificación
    // nueva, intersección de área positiva (o residual único principal);
    // datos heredados sin clasificación se conservan como guardados.
    const CLASES_FUERA = new Set(['candidato_sin_contacto', 'proximo', 'tocante_borde', 'no_calculable']);
    const intersectados = sigpacRecintos.filter(item =>
      !CLASES_FUERA.has(item.clasificacion)
      && (item.clasificacion !== 'residual_tolerancia' || isPrincipal(item)));
    const orderedRecintos = [...intersectados].sort((a, b) =>
      Number(isPrincipal(b)) - Number(isPrincipal(a))
      || (solapeM2De(b) ?? -1) - (solapeM2De(a) ?? -1));
    const recintoPrincipal = orderedRecintos.find(isPrincipal) || null;
    const descartadosTecnicos = [
      ...list(sigpac.descartados), ...list(sigpac.tocantes),
      ...list(sigpac.no_calculables),
      ...list(sigpac.residuales).filter(item =>
        !(recintoPrincipal && item.sigpacReference === recintoPrincipal.sigpacReference)),
      ...sigpacRecintos.filter(item => CLASES_FUERA.has(item.clasificacion)),
    ].filter((item, index, all) => all.findIndex(otro =>
      (otro.sigpacReference || otro.reference) === (item.sigpacReference || item.reference)
      && otro.clasificacion === item.clasificacion) === index);
    const campaign = sigpac.campana_etiqueta
      || (sigpac.campana ? `Campaña ${sigpac.campana}` : null)
      || recintoPrincipal?.campana_etiqueta || null;
    const campanaIdentificada = Boolean(sigpac.campana || recintoPrincipal?.campana || recintoPrincipal?.campana_recinto);
    const campanaTexto = !campanaIdentificada ? null
      : /^campaña/i.test(String(campaign || '')) ? campaign : `Campaña ${campaign}`;
    const datasets = sigpac.campaignMetadata?.datasets;
    const catalogYear = datasets?.recintos?.campaignYear;
    const cropCatalogYear = datasets?.cultivoDeclarado?.campaignYear;
    const sigpacFecha = sigpac.fecha_consulta || sigpac.queriedAt || null;
    const principalAtributos = recintoPrincipal;
    const faltaUso = principalAtributos && !(principalAtributos.uso_sigpac || principalAtributos.useCode || principalAtributos.useDescription);
    const faltaCampana = principalAtributos && !campanaIdentificada && !catalogYear;
    const sigpacSinAtributos = faltaUso || faltaCampana;
    const faltanAtributosSigpac = sigpacSinAtributos ? [
      faltaUso && 'uso SIGPAC',
      !cultivoDeclaradoTexto(principalAtributos).replace('No disponible', '') && 'cultivo declarado',
      faltaCampana && 'campaña',
    ].filter(Boolean) : [];
    keyValueGrid(doc, [
      ['Estado de consulta SIGPAC', sigpacSinAtributos
        ? `Parcial (geometría y solape calculados; el servicio no devolvió ${faltanAtributosSigpac.join(', ')})`
        : estadoEs(sigpac.estado || sigpac.status)],
      ['Recintos con área positiva medida', orderedRecintos.filter(r=>solapeM2De(r)>0).length],
      ['Candidatos evaluados / descartados', sigpac.candidatos_count == null
        ? 'No consta el conteo de candidatos'
        : `${fmt(sigpac.candidatos_count, 0)} evaluados · ${fmt(descartadosTecnicos.length, 0)} fuera de la tabla principal (detalle técnico)`],
      ['Declaraciones de cultivo', sigpac.cropDeclarationsCount
        ?? orderedRecintos.reduce((count, item) => count + list(item.cropDeclarations).length, 0)],
      ['Fecha de consulta SIGPAC', sigpacFecha ? formatEsDateTime(sigpacFecha) : 'No consta'],
      ['Campaña del recinto principal', campaign || 'No disponible (campaña no identificada por el servicio)'],
      ...(catalogYear ? [['Campaña de recintos · catálogo FEGA', catalogYear]] : []),
      ...(cropCatalogYear ? [['Campaña de cultivos declarados · catálogo FEGA', cropCatalogYear]] : []),
    ]);
    if (catalogYear && sigpac.campaignNotice) {
      paragraph(doc, sigpac.campaignNotice, { size: 8.5, color: COLORS.muted });
    }
    if (recintoPrincipal) {
      const principalInfo = sigpac.recinto_principal || {};
      warningBox(doc, `RECINTO PRINCIPAL: ${recintoPrincipal.sigpacReference || recintoPrincipal.reference} `
        + `(mayor solape positivo) · Solape ${solapeTexto({ ...recintoPrincipal, solape_m2: solapeM2De(recintoPrincipal) ?? principalInfo.solape_m2, solape_pct: recintoPrincipal.solape_pct ?? principalInfo.solape_pct }, parcelSurfaceM2)} `
        + `· Uso SIGPAC: ${usoSigpacTexto(recintoPrincipal)} `
        + `· Cultivo declarado: ${cultivoDeclaradoTexto(recintoPrincipal)} `
        + `· Superficie del recinto: ${superficieRecintoM2(recintoPrincipal) == null ? 'No disponible' : `${fmt(superficieRecintoM2(recintoPrincipal))} m² (${recintoPrincipal.superficie_recinto_fuente || principalInfo.superficie_recinto_fuente || 'fuente no etiquetada en datos guardados'})`} `
        + `· ${campaign || 'campaña no identificada por el servicio'}`
        + (recintoPrincipal.atributos_recinfo ? ' · Atributos ampliados por consulta oficial FEGA por código completo (recinfo).' : '')
        + `${principalInfo.es_residual_tolerancia ? ' · Principal solo residual por tolerancia (hasta 1 m²): no acredita cobertura.' : ''}`,
      { tone: 'pale' });
    } else if (orderedRecintos.length) {
      paragraph(doc, 'No se ha identificado recinto principal por mayor solape positivo en los datos guardados; '
        + 'no se atribuyen a la parcela atributos de recintos vecinos.', { size: 8.5, color: COLORS.amber });
    }
    if (sigpac.cobertura?.cobertura_pct != null) {
      const cob = sigpac.cobertura;
      paragraph(doc, `Cobertura SIGPAC sobre la superficie geométrica de la parcela (${fmt(cob.superficie_parcela_geometrica_m2)} m², denominador geométrico, no catastral): `
        + `solape total ${fmt(cob.solape_total_m2)} m² (${fmt(cob.cobertura_pct, 1)} %); `
        + (cob.superficie_no_cubierta_m2 == null
          ? 'superficie sin cubrir no calculable de forma fiable (la suma de solapes supera el área de la parcela; no se ha normalizado).'
          : `superficie sin cubrir ${fmt(cob.superficie_no_cubierta_m2)} m².`)
        + ` Método: ${String(cob.metodo || 'área geodésica de la intersección parcela con recinto; porcentaje sobre el área geométrica de la parcela.').replaceAll('∩', 'intersección con')}`,
      { size: 8.5, color: COLORS.muted });
    }
    if (orderedRecintos.length > 1 && !orderedRecintos.some(item => solapeM2De(item) != null)) {
      paragraph(doc, 'Atención: constan varios recintos y no hay superficie de solape que demuestre una intersección real de cada uno con la parcela. '
        + 'No deben presentarse todos como intersectados; el recinto principal, si se identifica, va primero y marcado.',
      { size: 8.5, color: COLORS.amber });
    }
    table(doc, ['REFERENCIA SIGPAC', 'USO SIGPAC DEL RECINTO', 'CULTIVO DECLARADO', 'SUPERFICIE DEL RECINTO', 'SOLAPE CON LA PARCELA'],
      orderedRecintos.map(item => [
        { text: `${item.sigpacReference || item.reference || 'No disponible'}${isPrincipal(item) ? ' (recinto principal)' : ''}`, bold: isPrincipal(item) },
        usoSigpacTexto(item),
        cultivoDeclaradoTexto(item),
        superficieRecintoM2(item) == null ? 'No disponible'
          : `${fmt(superficieRecintoM2(item))} m²${item.superficie_recinto_fuente ? ` (${item.superficie_recinto_fuente})` : ''}`,
        solapeTexto(item, parcelSurfaceM2),
      ]), [125, 95, 95, 95, 89],
      { emptyText: (sigpac.estado === 'no_disponible' || sigpac.status === 'unavailable')
        ? 'El servicio SIGPAC no ha devuelto datos utilizables en esta consulta: queda como no disponible, no como ausencia de aprovechamiento.'
        : 'No hay recintos SIGPAC intersectados en los datos guardados. La ausencia de resultados no acredita que la finca carezca de aprovechamiento agrícola.' });
    for (const warning of list(sigpac.warnings)) {
      paragraph(doc, warning, { size: 8.5, color: COLORS.amber, gap: 0.25 });
    }
    for (const aviso of list(sigpac.avisos)) {
      if (!list(sigpac.warnings).includes(aviso)) {
        paragraph(doc, aviso, { size: 8.5, color: COLORS.amber, gap: 0.25 });
      }
    }
    if (descartadosTecnicos.length) {
      subTitle(doc, 'Detalle técnico SIGPAC: candidatos no intersectados');
      paragraph(doc, 'Candidatos de la consulta por envolvente (bbox), tocantes, próximos o no calculables: '
        + 'no son recintos de la parcela, no se les atribuyen uso/cultivo y no constituyen afección. '
        + 'Solo constan aquí para auditar la separación candidato/intersección.',
      { size: 8.5, color: COLORS.muted });
      table(doc, ['REFERENCIA', 'CLASIFICACIÓN', 'SOLAPE', 'DISTANCIA MÍNIMA', 'DETALLE'],
        descartadosTecnicos.map(item => [
          item.sigpacReference || item.reference || 'No disponible',
          { candidato_sin_contacto: 'Candidato sin contacto', proximo: 'Próximo sin intersección',
            tocante_borde: 'Tocante en borde (solape 0)', residual_tolerancia: 'Residual por tolerancia (hasta 1 m²)',
            no_calculable: 'No calculable' }[item.clasificacion] || safe(item.clasificacion, 'Sin clasificar'),
          item.solape_m2 == null ? 'Sin solape positivo' : `${fmt(item.solape_m2)} m²`,
          item.distancia_min_m == null ? 'No consta' : `${fmt(item.distancia_min_m, 1)} m`,
          String(item.detalle_tecnico || item.detalle || '—').replaceAll('≤', 'hasta ').replaceAll('≥', 'al menos '),
        ]), [120, 110, 80, 80, 109]);
    }
    subTitle(doc, 'ALCANCE DE LA INFORMACIÓN AGRARIA');
    paragraph(doc, 'SIGPAC describe recintos y declaraciones publicadas para una campaña y fecha determinadas. '
      + 'No acredita por sí solo el cultivo realmente implantado, la titularidad o derechos de explotación, la disponibilidad legal de agua, '
      + 'los rendimientos, las ayudas percibidas ni la situación registral. '
      + 'Un uso catastral como monte bajo tampoco equivale al aprovechamiento real observado. '
      + 'Estas circunstancias requieren evidencias documentales específicas y comprobación profesional.',
    { size: 8.5, color: COLORS.muted });
    subTitle(doc, 'Alcance y limitaciones');
    paragraph(doc, 'Este dossier se limita a la descripción catastral y al contexto agrario y territorial. '
      + 'No es una certificación catastral, nota simple registral ni tasación homologada. '
      + 'No incluye titularidad ni determina por sí solo el valor de mercado. '
      + 'La valoración económica requiere metodología, evidencias de mercado y revisión técnica independiente.',
    { size: 8.5, color: COLORS.muted });

    // --- Relieve y afecciones ---------------------------------------------
    sectionTitle(doc, 'Relieve y afecciones',
      'Resultados espaciales a partir de coberturas oficiales consultadas para la geometría parcelaria.');
    const terrain = territorial.terrain || {};
    if (terrain.status === 'ok' && terrain.cobertura && terrain.unidad_verificada !== 'm') {
      paragraph(doc,terrain.limitacion_altitud || 'Cotas y pendientes pendientes de verificación de unidad.');
    } else if (terrain.status === 'ok') {
      const elevation = terrain.elevationM || terrain.altitud_m || {};
      const slope = terrain.slopeDegrees || terrain.pendiente_grados || {};
      const slopePct = (degrees) => (degrees == null ? null : Math.tan((Number(degrees) * Math.PI) / 180) * 100);
      const altitudMediana = elevation.mediana ?? elevation.median ?? terrain.altitud_m?.mediana ?? null;
      const pendienteMediana = slope.mediana ?? slope.median ?? null;
      const pendienteP90 = slope.p90 ?? slope.percentil90 ?? null;
      const pendienteTexto = (grados) => (grados == null ? 'no consta en los datos guardados'
        : `${fmt(grados, 1)}° (${fmt(slopePct(grados), 1)} %)`);
      const pctMedia = slopePct(slope.mean ?? slope.media ?? null);
      // Regla de orientación (visible en el PDF): <2 % se suprime por poco
      // significativa; 2 % a <5 % se muestra marcada poco significativa
      // (p. ej. 2,1 %); desde 5 % se muestra sin esa marca.
      const orientacionTexto = pctMedia != null && pctMedia < 2
        ? `No se muestra: poco significativa (pendiente media ${fmt(pctMedia, 1)} % < 2 %, umbral de supresión)`
        : terrain.aspectDirection && terrain.aspectDirection !== 'poco significativa'
          ? `${decodeCodeText('aspect', terrain.aspectDirection)}${terrain.aspectDegrees != null ? ` · ${fmt(terrain.aspectDegrees, 0)}°` : ''}`
            + (pctMedia != null && pctMedia < 5
              ? ` (poco significativa: pendiente media ${fmt(pctMedia, 1)} %; se muestra por superar el umbral del 2 %)`
              : pctMedia == null ? ' (significación no comprobable: no consta la pendiente media)' : '')
          : 'No definida en los datos guardados';
      keyValueGrid(doc, [
        ['Altitud mínima / media / mediana / máxima (MDT)',
          `${fmt(elevation.min, 1)} / ${fmt(elevation.mean ?? elevation.media, 1)} / `
          + `${altitudMediana == null ? 'mediana no consta en los datos guardados' : `${fmt(altitudMediana, 1)} m (mediana)`} / ${fmt(elevation.max, 1)} m`],
        ['Pendiente media / mediana / percentil 90 (p90) / máxima',
          `media ${pendienteTexto(slope.mean ?? slope.media ?? null)} · mediana ${pendienteTexto(pendienteMediana)}`
          + ` · p90 ${pendienteTexto(pendienteP90)} · máxima ${pendienteTexto(slope.max ?? null)}`],
        ['Orientación media', orientacionTexto],
        ['Resolución del MDT / celdas',
          terrain.resolutionM == null ? 'No disponible'
            : `${fmt(terrain.resolutionM)} m · ${pluralEs(terrain.sampledCells ?? 0, 'celda')} dentro de parcela`],
      ]);
      paragraph(doc, 'Las cifras son estadísticas del modelo digital del terreno, redondeadas a una precisión razonable para su resolución. '
        + 'Regla de orientación: con pendiente media < 2 % la orientación se suprime por poco significativa; '
        + 'entre 2 % y < 5 % se muestra marcada como poco significativa; desde 5 % se muestra sin esa marca. '
        + (altitudMediana == null || pendienteMediana == null || pendienteP90 == null
          ? 'La mediana de altitud o la mediana/p90 de pendiente que figuren como «no consta» no se estiman a partir de la media o la máxima: las celdas guardadas no traen ese estadístico. '
          : '')
        + (terrain.samplingMethod
          ? `Regla de muestreo: ${terrain.samplingMethod}.`
          : 'La regla de muestreo de celdas no consta en los datos guardados.'),
      { size: 8.5, color: COLORS.muted });
      if (terrain.warning) paragraph(doc, terrain.warning, { size: 8.5, color: COLORS.amber });
      if (terrain.unidad_verificada !== 'm' && terrain.source?.metadataWarning) {
        paragraph(doc, 'Limitación de metadatos: la descripción del servicio MDT presenta una incoherencia de unidad, '
          + 'por lo que las alturas deben tratarse como aproximadas hasta contrastarlas con la ficha del producto.',
        { size: 8.5, color: COLORS.amber });
      }
    } else {
      paragraph(doc, `Relieve ${terrain.status ? 'no disponible' : 'no comprobado'}: `
        + `${terrain.warning || 'no constan estadísticas del modelo digital del terreno en los datos guardados.'}`,
      { size: 9, color: COLORS.amber });
    }

    subTitle(doc, 'Afecciones ambientales, hidráulicas y pecuarias (solo capas consultadas)');
    const protection = territorial.protectedAreas || {};
    const layers = list(protection.layers);
    const intersections = list(protection.intersections);
    if (intersections.length) {
      table(doc, ['TIPO DE AFECCIÓN', 'ELEMENTO / ESPACIO', 'ÁMBITO', 'DENTRO', 'AÑO'],
        intersections.map(item => [
          friendlyLayerName(item.category || item.designation, item.designation || item.category),
          item.name, item.scope,
          item.longitud_m > 0 ? fmt(item.longitud_m,1)+' m lineales' : item.solape_m2 == null ? 'No disponible' : m2(item.solape_m2)+' m²',
          item.designationYear ?? 'No disponible',
        ]), [120, 165, 70, 80, 64]);
    } else if (protection.status === 'ok' && layers.length
      && !layers.some(layer => layer.truncated || layer.status === 'partial')) {
      paragraph(doc, 'Sin intersección detectada en estas capas concretas: '
        + `${layers.map(layer => friendlyLayerName(layer.source?.service, layer.nombre || layer.category || layer.name || layer.source?.name)).join('; ')}. `
        + 'Esta comprobación espacial no equivale a un certificado administrativo ni acredita la ausencia general de afecciones o limitaciones.',
      { size: 9 });
    } else {
      paragraph(doc, protection.status
        ? 'Consulta parcial o no disponible. No es posible concluir que la parcela carezca de afecciones en las capas consultadas.'
        : 'Afecciones no comprobadas: no consta consulta de capas en los datos guardados.',
      { size: 9, color: COLORS.amber });
    }
    const afeccionesCapas = list(protection.afecciones).length
      ? list(protection.afecciones)
      : layers.map(layer => ({
        nombre: friendlyLayerName(layer.source?.service, layer.category || layer.name || layer.source?.name || 'Capa no identificada'),
        fuente: layer.source?.name || null,
        estado: layer.estado || layer.status || layer.source?.status || null,
        resultado: layer.resultado || null,
        solape_m2: layer.solape_m2 ?? null, solape_pct: layer.solape_pct ?? null,
        longitud_m: layer.longitud_m ?? null, longitud_pct:layer.longitud_pct, longitud_fuente_m:layer.longitud_fuente_m,
        distancia_min_m: layer.distancia_min_m ?? null,
        version_capa: layer.version_capa || layer.source?.service || null,
        fecha_consulta: layer.fecha_consulta || layer.source?.accessedAt || null,
        candidatos_count: layer.candidatos_count ?? layer.matchedCount ?? layer.candidateCount ?? null,
        aviso: layer.aviso || layer.warning || null,
      }));
    if (afeccionesCapas.length) {
      table(doc, ['CAPA CONSULTADA', 'ESTADO / RESULTADO', 'SOLAPE', 'DISTANCIA MÍNIMA', 'VERSIÓN / CONSULTA'],
        afeccionesCapas.map(capa => [
          capa.nombre || 'Capa no identificada',
          `${estadoEs(capa.estado)} · ${capa.resultado ? resultadoAfeccionEs(capa.resultado) : 'resultado no cuantificado en datos guardados'}`
            + (capa.candidatos_count == null ? '' : ` · ${pluralEs(capa.candidatos_count, 'candidato')} en la envolvente consultada`),
          medida(capa),
          capa.distancia_min_m == null ? 'No calculada (sin candidatos o sin geometría)'
            : capa.distancia_min_m === 0 ? '0 m (contacto o intersección)'
            : `${fmt(capa.distancia_min_m, 1)} m`,
          `${capa.version_capa || 'Versión no indicada por el servicio'} · ${capa.fecha_consulta ? formatEsDateTime(capa.fecha_consulta) : 'fecha de consulta no consta'}`,
        ]), [135, 140, 80, 72, 72]);
      paragraph(doc, '«Candidato» es un elemento devuelto por la consulta espacial en el entorno de la parcela; '
        + 'no es una intersección confirmada sin superficie o longitud de solape y distancia mínima cuantificadas en la tabla.',
      { size: 8.5, color: COLORS.muted });
      const resumenAf = protection.resumen_alcance
        || (list(protection.afecciones).length ? resumenAfecciones(afeccionesCapas).resumen_alcance : null);
      if (resumenAf) paragraph(doc, `Resumen de alcance: ${resumenAf}`, { size: 8.5 });
      for (const capa of afeccionesCapas) {
        if (capa.aviso) paragraph(doc, `${capa.nombre}: ${capa.aviso}`, { size: 8.5, color: COLORS.amber, gap: 0.25 });
      }
    }
    subTitle(doc, 'Afecciones no comprobadas en este dossier');
    bullets(doc, list(protection.no_comprobado).length
      ? list(protection.no_comprobado) : AFECCIONES_NO_COMPROBADAS,
    { size: 8.5, color: COLORS.muted });
    paragraph(doc, 'Lo anterior no se ha comprobado salvo que conste expresamente en las capas de la tabla; '
      + 'su ausencia en este dossier no acredita que no exista la afección.',
    { size: 8.5, color: COLORS.muted });
    paragraph(doc, 'La altitud, pendiente y orientación dependen de la resolución, fecha y cobertura del MDT. '
      + 'Las intersecciones se basan en las geometrías y versiones de las capas consultadas; no sustituyen informes de afección, '
      + 'consultas sectoriales ni certificaciones de la administración competente. '
      + 'La falta de respuesta de una fuente no debe interpretarse como ausencia de afección.',
    { size: 8.5, color: COLORS.muted });

    subTitle(doc, 'Glosario breve de códigos usados');
    const glossary = new Set();
    if (primary.propertyType) glossary.add(`Naturaleza catastral: ${decodeCodeText('nature', primary.propertyType)}.`);
    for (const item of list(data.subparcels)) {
      if (item.crop) glossary.add(`Cultivo/clase de subparcela: ${(item.crop === 'MB' ? 'Monte bajo (MB)' : safe(item.crop))}.`);
      if (item.productiveIntensity != null) {
        glossary.add(`Intensidad productiva: ${decodeCodeText('intensity', item.productiveIntensity)}.`);
      }
    }
    for (const item of orderedRecintos) {
      if (item.useCode) glossary.add(`Uso SIGPAC: ${decodeCodeText('sigpacUse', item.useCode)}.`);
    }
    for (const layer of layers) {
      const name = friendlyLayerName(layer.source?.service, null);
      if (/\((DPH|ZFP|q\d+)\)/.test(name)) glossary.add(`${name}.`);
    }
    for (const [codigo, definicion] of Object.entries(protection.glosario || GLOSARIO_AFECCIONES)) {
      glossary.add(`${codigo}: ${definicion}`);
    }
    glossary.add('Estados: Correcto, Parcial, No disponible, No comprobado y No aplica describen el dato, no la finca.');
    bullets(doc, [...glossary], { size: 8.5, color: COLORS.muted });

    // --- Conclusión del dossier -------------------------------------------
    ensureSpace(doc, 198); // titular y la primera observación
    sectionTitle(doc, 'Conclusión del dossier',
      'Síntesis limitada a lo efectivamente comprobado en los datos guardados; no afirma más que las fuentes consultadas.');
    const confirmed = [];
    if (list(data.cadastralUnits).length) {
      confirmed.push(`Identificación catastral guardada: referencia ${reference}`
        + `${place ? `, ${place}` : ''}`
        + `${parcelSurfaceM2 != null ? `, superficie de parcela catastral de ${fmt(parcelSurfaceM2)} m²` : ''}`
        + `${primary.propertyType ? `, naturaleza ${decodeCodeText('nature', primary.propertyType).toLowerCase()}` : ''}.`);
    }
    if (list(data.subparcels).length) {
      confirmed.push(`Subparcelas catastrales: ${list(data.subparcels).map(item =>
        `${(item.crop === 'MB' ? 'Monte bajo (MB)' : safe(item.crop))}${item.surfaceM2 != null ? `, ${fmt(item.surfaceM2)} m²` : ''}`).join('; ')}. `
        + 'Es clasificación catastral, no aprovechamiento real observado.');
    }
    if (!hasConstructions && list(data.cadastralUnits).length) {
      confirmed.push('Sin unidades constructivas según Catastro y superficie construida catastral de '
        + `${builtSurfaceM2 == null ? 'valor no disponible' : `${fmt(builtSurfaceM2)} m²`}; no es la superficie de la parcela.`);
    }
    if (orderedRecintos.length) {
      const principal = orderedRecintos.find(isPrincipal);
      const faltanConclusion = principal ? [
        !(principal.uso_sigpac || principal.useCode || principal.useDescription) && 'uso SIGPAC',
        cultivoDeclaradoTexto(principal) === 'No disponible' && 'cultivo declarado',
        !campanaIdentificada && !catalogYear && 'campaña',
      ].filter(Boolean) : [];
      confirmed.push(`SIGPAC: ${pluralEs(orderedRecintos.length, 'recinto')} de la consulta${solapeM2De(principal || {}) != null ? ' y solape calculados' : ''} en los datos guardados`
        + `${principal ? `, con recinto principal ${principal.sigpacReference || principal.reference}` : ''}`
        + `${campanaTexto ? `, ${campanaTexto}` : ''}`
        + `${faltanConclusion.length ? `; el servicio no devolvió ${faltanConclusion.join(', ')} (atributos null), que no se atribuyen` : ''}.`);
    }
    if (protection.status === 'ok' && !intersections.length && layers.length) {
      confirmed.push('Sin intersección detectada únicamente en las capas de afecciones enumeradas, con las limitaciones indicadas.');
    }
    if (!confirmed.length) confirmed.push('Nada puede darse por confirmado con los datos guardados.');
    subTitle(doc, 'Confirmado por fuente oficial o dato guardado');
    bullets(doc, confirmed, { size: 9 });

    const derivados = [];
    if (geometricM2 != null) {
      derivados.push(`Superficie geométrica INSPIRE calculada: ${fmt(geometricM2)} m² (área geodésica sobre el contorno guardado; no es la superficie catastral oficial).`);
    }
    if (recintoPrincipal && solapeM2De(recintoPrincipal) != null) {
      derivados.push(`Solape SIGPAC del recinto principal con la parcela: ${solapeTexto(recintoPrincipal, parcelSurfaceM2)} (intersección geométrica calculada; denominador y método en la sección SIGPAC).`);
    }
    if (sigpac.cobertura?.cobertura_pct != null) {
      derivados.push(`Cobertura SIGPAC calculada: ${fmt(sigpac.cobertura.cobertura_pct, 1)} % de la superficie geométrica de la parcela.`);
    }
    if (contraste.aviso) derivados.push('Revisar el contraste de superficies y sus umbrales.');
    if (!derivados.length) derivados.push('Sin cálculos derivados cuantificados en los datos guardados (solapes, cobertura o superficie geométrica no constan calculados).');
    subTitle(doc, 'Cálculo derivado (no es dato oficial)');
    bullets(doc, derivados, { size: 9 });

    const notChecked = complete.items
      .filter(item => item.status !== 'Correcto' && item.status !== 'No aplica')
      .map(item => `${item.component}: ${item.status.toLowerCase()}. ${item.reason}`);
    if (geometricM2 == null) notChecked.push('Superficie geométrica INSPIRE: no disponible en los datos guardados, sin contraste frente a la catastral.');
    if (sigpacSurfaceM2 == null && orderedRecintos.length) {
      notChecked.push('Superficie y uso SIGPAC del recinto: no disponibles en los datos guardados.');
    }
    if (!inspectionDate) {
      notChecked.push('Inspección: no consta inspección ni visita en los datos del análisis. '
        + 'No se han comprobado sobre el terreno accesos, suelo, agua, estado ni aprovechamiento real.');
    }
    notChecked.push('Titularidad, situación registral, planeamiento y régimen del suelo: no comprobados en este dossier.');
    subTitle(doc, 'No comprobado o no disponible');
    bullets(doc, notChecked, { size: 9 });

    subTitle(doc, 'Limitaciones');
    bullets(doc, [
      staleData
        ? `Los datos se consultaron el ${formatEsDate(dates.newest)} y este PDF se generó el ${formatEsDate(generatedAt)}; pueden estar desactualizados.`
        : 'Las fechas de consulta por fuente son las de la tabla de trazabilidad; generar el PDF no las actualiza.',
      'Este documento no es certificación catastral, nota simple registral ni tasación homologada, y no contiene valor de mercado.',
      'Las conclusiones espaciales dependen de la geometría y de las versiones de capa guardadas; la ausencia de respuesta de una fuente no acredita ausencia de afección.',
      inspectionDate
        ? `Consta inspección con fecha ${formatEsDate(inspectionDate)}; su alcance es el consignado en el expediente.`
        : 'Sin inspección constatada, cualquier afirmación sobre la realidad física de la finca queda pendiente de visita.',
    ], { size: 9 });

    const pending = [];
    if (!map) pending.push('Recuperar el mapa con ortofoto y contorno, o asumir expresamente un informe sin comprobación visual.');
    if (complete.items.some(item => item.component === 'SIGPAC' && item.status !== 'Correcto')) {
      pending.push('Completar SIGPAC: recinto principal, uso, superficie, campaña y solape cuantificado con la parcela.');
    }
    if (staleData) pending.push('Actualizar las fuentes antes de usar el dossier para una finalidad actual; la actualización debe crear una versión nueva sin sobrescribir esta.');
    if (!inspectionDate) pending.push('Realizar y consignar inspección/visita si la finalidad lo requiere, con accesos, estado, agua y aprovechamiento observado.');
    pending.push('Comprobar planeamiento, clasificación del suelo y afecciones sectoriales no incluidas en las capas consultadas.');
    if (annexes.documents.some(item => item.sha256 && !isSourceDocumentAccessible(item))) {
      pending.push('Hacer accesible en el expediente todo anexo citado con huella, o retirar su pretensión de evidencia.');
    }
    if (initial.finalidad || initial.estadoCee || initial.estadoConstruccion) {
      pending.push(`Finalidad declarada: ${initial.finalidad || 'no indicada'}. `
        + (hasConstructions
          ? `Estado CEE declarado: ${initial.estadoCee || 'no indicado'} (declaración no verificada documentalmente).`
          : 'CEE: no aplica según los datos catastrales consultados, al no constar edificación; no acredita inexistencia física de construcción no catastrada.'));
    }
    if (plantillaEval.esBorrador) {
      pending.unshift(`Resolver los bloqueos de plantilla antes de entregar como final: ${plantillaEval.bloqueos.join(' ')}`);
    }
    subTitle(doc, 'Comprobaciones pendientes antes de usarlo');
    bullets(doc, pending, { size: 9 });
    paragraph(doc, `Cierre de alcance: tipo de salida ${salida.tipoSalidaEtiqueta || salida.tipoSalida}`
      + `${salida.finalidadEtiqueta || salida.finalidad ? `, finalidad ${salida.finalidadEtiqueta || salida.finalidad}` : ', sin finalidad financiera'}`
      + `. ${salida.alcance || ''} `
      + `${salida.cee?.conclusion ? `CEE: ${salida.cee.conclusion} ` : ''}`
      + `Plantilla ${plantillaEval.titulo} v${plantillaEval.version}, completitud de plantilla ${plantillaEval.etiquetaEstado} `
      + '(completitud según requisitos, no emisión: no consta como informe emitido). '
      + 'Este dossier no contiene valor ni panel de adopción.',
    { size: 8.5, color: COLORS.muted });
    renderFirma(doc, firma);

    subTitle(doc,'Ficha de comprobación · técnico y fecha ____________________________',92);
    for (const key of Object.keys(model.visita)) paragraph(doc,key+'   _____________________________________________________________________',{size:8,gap:0.1});
    // --- Anexos -------------------------------------------------------------
    sectionTitle(doc, 'Extractos y anexos de fuente',
      'Enlaces oficiales y archivos complementarios conservados para esta finca. '
      + 'Solo se llama «original» a un documento oficial íntegro; el resto son extractos derivados. '
      + '(Denominación anterior: «Documentación original y anexos de fuente».)');
    if (annexes.duplicates.length) {
      paragraph(doc, `Se ha retirado ${pluralEs(annexes.duplicates.length, 'anexo duplicado')} `
        + `(${annexes.duplicates.map(item => item.reason).join('; ')}). Se conserva una sola copia por fuente y consulta.`,
      { size: 8.5, color: COLORS.amber });
    }
    if (annexes.documents.length) {
      for (const item of annexes.documents) {
        ensureSpace(doc, 96);
        paragraph(doc, item.title || item.fileName || 'Documento de fuente',
          { size: 9, bold: true, gap: 0.12 });
        paragraph(doc, item.documentKind === 'official_original'
          ? 'ORIGINAL OFICIAL CONSERVADO'
          : 'EXTRACTO TÉCNICO DERIVADO · NO ES EL ORIGINAL OFICIAL',
        { size: 7.5, bold: true, color: COLORS.amber, gap: 0.12 });
        paragraph(doc, `${item.sourceName || 'Fuente no indicada'} · ${item.fileName || 'archivo no disponible'}`
          + ` · ${item.byteLength == null ? 'tamaño no disponible' : `${fmt(item.byteLength, 0)} bytes`}`
          + `${item.accessedAt ? ` · Consulta: ${formatEsDateTime(item.accessedAt)}` : ' · Fecha de consulta no consta'}`,
        { size: 8, color: COLORS.muted, gap: 0.12 });
        if (item.campaign || item.datasetDate) {
          paragraph(doc, `${item.campaign ? `Campaña: ${item.campaign}` : 'Campaña no consta'}`
            + `${item.datasetDate ? ` · Fecha de distribución: ${item.datasetDate}` : ''}`,
          { size: 8, color: COLORS.muted, gap: 0.12 });
        }
        paragraph(doc, item.license || item.attribution
          ? [item.license, item.attribution].filter(Boolean).join(' · ')
          : 'Licencia/atribución: no consta en los datos guardados (pendiente de verificar); no se afirma licencia libre.',
        { size: 8, color: COLORS.muted, gap: 0.12 });
        if (item.sha256 && isSourceDocumentAccessible(item)) {
          paragraph(doc, `SHA-256: ${item.sha256} (archivo conservado en el centro documental del expediente, `
            + 'descargable por usuario autorizado; la huella puede verificarse sobre ese archivo).',
          { size: 7.5, color: COLORS.muted, gap: 0.12 });
        } else if (item.sha256) {
          paragraph(doc, 'Huella no citada como evidencia: el archivo no consta accesible desde este PDF ni desde el expediente, '
            + 'así que su hash no puede verificarse por el lector.',
          { size: 8, color: COLORS.amber, gap: 0.12 });
        }
        const sourceLink = item.documentKind === 'official_original' ? item.sourceUrl : item.officialUrl;
        if (sourceLink && isLinkAllowedForTerritory(sourceLink, { province: primary.province, reference })) {
          linkLine(doc, item.documentKind === 'official_original'
            ? 'Descargar original oficial FEGA (archivo oficial enlazado)'
            : describeSourceDocumentLink(item), sourceLink);
        } else if (sourceLink) {
          paragraph(doc, 'Enlace de fuente omitido: no supera la validación para esta parcela '
            + '(destino de otra comunidad autónoma, esquema no seguro o enlace con credenciales).',
          { size: 8, color: COLORS.amber, gap: 0.2 });
        } else {
          paragraph(doc, 'Sin enlace oficial asociado en los datos guardados.',
            { size: 8, color: COLORS.muted, gap: 0.2 });
        }
        doc.moveDown(0.35);
      }
    } else {
      paragraph(doc, 'No se ha conservado ningún extracto descargable para este análisis. '
        + 'Cuando existan recintos con geometría, el centro documental podrá generar un GeoJSON derivado; '
        + 'su huella solo se citará si el archivo queda accesible en el expediente.',
      { size: 8.5, color: COLORS.muted });
    }
    for (const warning of list(data.sourceDocumentWarnings)) {
      paragraph(doc, warning, { size: 8, color: COLORS.amber, gap: 0.25 });
    }

    const overlapRecintos = orderedRecintos.filter(item =>
      isPrincipal(item) || Number(solapeM2De(item) ?? 0) > 0);
    const graphicalSource = overlapRecintos.length ? overlapRecintos : orderedRecintos;
    const graphicalPdfLinks = [...new Set(graphicalSource
      .map(item => item.sigpacReference || item.reference).filter(Boolean))]
      .map(recintoReference => ({ reference: recintoReference, url: buildSigpacGraphicalPdfUrl(recintoReference) }))
      .filter(item => item.url);
    if (graphicalPdfLinks.length) {
      subTitle(doc, 'SALIDAS GRÁFICAS OFICIALES SIGPAC (PDF)');
      paragraph(doc, 'El servicio del FEGA genera el PDF gráfico y alfanumérico del recinto al abrir cada enlace. '
        + 'El PDF se obtiene directamente del servicio oficial; no es un documento creado por esta plataforma. '
        + (overlapRecintos.length && overlapRecintos.length < orderedRecintos.length
          ? 'Solo se enlazan el recinto principal y los recintos con solape cuantificado; los vecinos sin solape demostrado no se enlazan.'
          : overlapRecintos.length ? 'Enlaces de recintos con solape positivo.' : 'El solape de cada recinto no consta cuantificado en los datos guardados.'),
      { size: 8, color: COLORS.muted });
      for (const item of graphicalPdfLinks.slice(0, 40)) {
        ensureSpace(doc, 34);
        paragraph(doc, `Recinto ${item.reference}`, { size: 8, bold: true, gap: 0.05 });
        linkLine(doc, 'Generar / descargar salida gráfica oficial en PDF (FEGA, sigpac-hubcloud.es)', item.url);
      }
      if (graphicalPdfLinks.length > 40) {
        paragraph(doc, `Se muestran 40 de ${fmt(graphicalPdfLinks.length)} recintos. Los restantes pueden consultarse desde el visor SIGPAC nacional.`,
          { size: 8, color: COLORS.muted });
      }
    }

    coverageSection(doc, list(data.lotMembers)[0]?.referenceCatastral || list(data.lotMembers)[0]?.parcelReference || reference, model, map);
    const recursosOficiales = officialResourcesFor({ province: primary.province, reference });
    const introPortales = territory.community
      ? `Recursos nacionales y de ${territory.community} para una parcela de ${territory.province || primary.province || 'provincia no consta'}; nunca se ofrecen recursos de otra comunidad autónoma. Cada enlace anuncia si es descarga, visor o portal genérico.`
      : 'Provincia no consta: se ofrecen solo recursos nacionales. Cada enlace anuncia si es descarga, visor o portal genérico.';
    const notaAutenticidad = 'La aplicación no transforma un extracto en documento oficial. Los originales se descargan del organismo emisor '
      + 'cuando este ofrece un fichero individual o un conjunto de datos. SIGPAC publica principalmente cartografía y datos geográficos '
      + 'por campaña; no debe suponerse que exista un PDF oficial individual para cada recinto. '
      + 'La consulta descriptiva y gráfica libre de Catastro no es una certificación. '
      + 'Las certificaciones protegidas solo pueden obtenerse por los canales autorizados.';
    // Evitar partir una lista corta de portales y dejar una nota o un enlace
    // aislados en la última página. Se mide el texto real, sin suprimirlo ni
    // reducir tipografía; si el bloque completo es mayor de una página, fluye.
    const medir = (text, size, bold = false, lineGap = 1.5) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
      return doc.heightOfString(text, { width: CONTENT_WIDTH, lineGap });
    };
    const medirPortales = 42 + medir(introPortales, 8.5) + 10
      + recursosOficiales.reduce((sum, resource) => sum
        + medir(`${resource.category} · ${resource.title}`, 8.5, true)
        + medir(describeResourceDestination(resource), 8.5, false, 2)
        + medir(`${resource.publisher} · Formatos: ${list(resource.formats).join(', ') || 'no indicados'}. ${resource.note || ''}`, 8)
        + 7, 0)
      + 36 + medir(notaAutenticidad, 8, false, 3);
    if (medirPortales <= CONTENT_BOTTOM - MARGIN && doc.y > MARGIN + 100) ensureSpace(doc, medirPortales);
    subTitle(doc, 'PORTALES Y DESCARGAS OFICIALES', 96);
    paragraph(doc, introPortales, { size: 8.5, color: COLORS.muted, gap: 0.25, lineGap: 1.5 });
    for (const resource of recursosOficiales) {
      ensureSpace(doc, 52);
      paragraph(doc, `${resource.category} · ${resource.title}`, { size: 8.5, bold: true, gap: 0.02, lineGap: 1.5 });
      linkLine(doc, describeResourceDestination(resource), resource.url, 0.12);
      paragraph(doc, `${resource.publisher} · Formatos: ${list(resource.formats).join(', ') || 'no indicados'}. ${resource.note || ''}`,
        { size: 8, color: COLORS.muted, gap: 0.18, lineGap: 1.5 });
    }
    subTitle(doc, 'Nota sobre autenticidad y validez', 78);
    paragraph(doc, notaAutenticidad, { size: 8, color: COLORS.muted });

    stampFooters(doc, `DOSSIER AGRARIO · DATOS Y FUENTES IDENTIFICADOS${informeId ? ` · ${informeId}` : ''}`);
    doc.end();
  });
}
