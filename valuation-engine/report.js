import PDFDocument from 'pdfkit';
import {
  buildSigpacGraphicalPdfUrl, dedupeSourceDocuments, describeResourceDestination,
  describeSourceDocumentLink, isLinkAllowedForTerritory, isSourceDocumentAccessible,
  officialResourcesFor,
} from '../source-documents.js';
import {
  aggregateSourceRecords, collectSourceRecords, decodeCodeText, formatEsDate,
  formatEsDateTime, formatEsNumber, pluralEs, sameMadridDay, statusLabelEs, territoryFor,
} from '../source-metadata.js';
import { evaluarPlantilla, estadoDocumento } from '../plantillas-informe.js';
import { tablaComparacion } from './comparacion.js';
import { bloqueFirma } from '../informe-archivo.js';

// Bloque A (T01-T04) aplicado también a la hoja de valoración: pie estampado
// sin crear páginas en blanco, tablas con cabecera repetida y filas enteras,
// fechas separadas, enlaces por comunidad y anexos canónicos.

const C = { ink: '#172A35', muted: '#4E5D66', teal: '#147D78', pale: '#EAF2F1', line: '#D9E2E4', white: '#FFFFFF', amber: '#8A5A12', amberPale: '#FBF0DC' };
const MARGIN = 48;
const CONTENT_WIDTH = 499;
const CONTENT_BOTTOM = 778;
const list = (value) => (Array.isArray(value) ? value : []);
const safe = (value, fallback = 'No disponible') => (value == null || value === '' ? fallback : String(value));
const fmt = (value, decimals = 2) => formatEsNumber(value, decimals);
const eur = (value) => (value == null || value === '' ? 'No disponible' : `${fmt(value)} €`);

function ensureSpace(doc, needed) {
  if (doc.y + needed > CONTENT_BOTTOM) { doc.addPage(); doc.x = MARGIN; doc.y = MARGIN; }
}
function heading(doc, title, subtitle = '') {
  ensureSpace(doc, subtitle ? 72 : 52); // alto real del encabezado + 2 líneas; 92/118 dejaba páginas casi vacías
  try { doc.outline.addItem(title); } catch { /* marcadores opcionales */ }
  doc.moveDown(0.6).fillColor(C.teal).font('Helvetica-Bold').fontSize(10)
    .text(title.toUpperCase(), MARGIN, doc.y, { width: CONTENT_WIDTH, characterSpacing: 1.2 });
  if (subtitle) {
    doc.moveDown(0.25).fillColor(C.muted).font('Helvetica').fontSize(9)
      .text(subtitle, MARGIN, doc.y, { width: CONTENT_WIDTH, lineGap: 2 });
  }
  doc.moveDown(0.4).strokeColor(C.line).moveTo(MARGIN, doc.y).lineTo(MARGIN + CONTENT_WIDTH, doc.y).stroke();
  doc.moveDown(0.7);
  doc.x = MARGIN;
}
function paragraph(doc, text, { size = 9, color = C.ink, bold = false, gap = 0.45 } = {}) {
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
  const altoBloque = doc.heightOfString(String(text), { width: CONTENT_WIDTH, lineGap: 3 });
  if (altoBloque > CONTENT_BOTTOM - doc.y && altoBloque < CONTENT_BOTTOM - MARGIN) {
    doc.addPage(); doc.x = MARGIN; doc.y = MARGIN;
  } else ensureSpace(doc, 30);
  doc.fillColor(color).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size)
    .text(String(text), MARGIN, doc.y, { width: CONTENT_WIDTH, lineGap: 3 });
  doc.moveDown(gap);
  doc.x = MARGIN;
}
function warningBox(doc, text) {
  const width = CONTENT_WIDTH - 28;
  doc.font('Helvetica-Bold').fontSize(9);
  const height = doc.heightOfString(String(text), { width, lineGap: 3 }) + 22;
  ensureSpace(doc, height + 10);
  const y = doc.y;
  doc.roundedRect(MARGIN, y, CONTENT_WIDTH, height, 4).fill(C.amberPale);
  doc.fillColor(C.amber).font('Helvetica-Bold').fontSize(9)
    .text(String(text), MARGIN + 14, y + 11, { width, lineGap: 3 });
  doc.y = y + height + 10;
  doc.x = MARGIN;
}
function cellText(cell) {
  return cell && typeof cell === 'object' ? safe(cell.text, '—') : safe(cell, '—');
}
function drawTable(doc, headers, rows, widths, options = {}) {
  if (!rows.length) {
    paragraph(doc, options.emptyText || 'Sin datos en esta tabla: no consta ninguna fila en los datos guardados.',
      { size: 8.5, color: C.muted });
    return;
  }
  const totalWidth = widths.reduce((a, b) => a + b, 0);
  const drawHeader = () => {
    doc.font('Helvetica-Bold').fontSize(7.5);
    const height = Math.max(...headers.map((header, i) =>
      doc.heightOfString(String(header), { width: widths[i] - 12, lineGap: 1 }))) + 11;
    ensureSpace(doc, height + 30);
    const y = doc.y;
    doc.save().fillColor(C.ink).rect(MARGIN, y, totalWidth, height).fill().restore();
    let cx = MARGIN;
    headers.forEach((header, i) => {
      doc.fillColor(C.white).font('Helvetica-Bold').fontSize(7.5)
        .text(String(header), cx + 6, y + 5.5, { width: widths[i] - 12, lineGap: 1 });
      cx += widths[i];
    });
    doc.y = y + height;
    doc.x = MARGIN;
  };
  drawHeader();
  rows.forEach((row, index) => {
    doc.font('Helvetica').fontSize(8);
    const height = Math.max(...row.map((cell, i) =>
      doc.heightOfString(cellText(cell), { width: widths[i] - 12, lineGap: 1 }))) + 11;
    if (doc.y + height > CONTENT_BOTTOM) {
      doc.addPage(); doc.x = MARGIN; doc.y = MARGIN; drawHeader();
    }
    const y = doc.y;
    if (index % 2 === 0) doc.save().fillColor('#F4F7F7').rect(MARGIN, y, totalWidth, height).fill().restore();
    let cx = MARGIN;
    row.forEach((cell, i) => {
      const isLink = cell && typeof cell === 'object' && cell.link;
      doc.fillColor(isLink ? C.teal : C.ink).font('Helvetica').fontSize(8)
        .text(cellText(cell), cx + 6, y + 5.5, {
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
function linkLine(doc, label, url) {
  ensureSpace(doc, 26);
  doc.fillColor(C.teal).font('Helvetica').fontSize(8.5)
    .text(label, MARGIN, doc.y, { width: CONTENT_WIDTH, link: url, underline: true, lineGap: 2 });
  doc.moveDown(0.3);
  doc.x = MARGIN;
}
function drawFooter(doc, page, total, label) {
  doc.page.margins.bottom = 18; // el pie no debe generar páginas en blanco
  const bottom = doc.page.height - 52;
  doc.save().strokeColor(C.line).lineWidth(0.6)
    .moveTo(MARGIN, bottom).lineTo(MARGIN + CONTENT_WIDTH, bottom).stroke().restore();
  doc.fillColor(C.muted).font('Helvetica').fontSize(7)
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
function renderFirma(doc, firma) {
  const bloque = bloqueFirma(firma);
  ensureSpace(doc, 155); // la firma completa en una página
  heading(doc, bloque.titulo);
  paragraph(doc, bloque.nota, { size: 8, color: C.muted, gap: 0.3 });
  for (const linea of bloque.lineas) paragraph(doc, linea, { size: 9, gap: 0.35 });
}
const ESTADO_METODO_ES = {
  calculado: 'Calculado', provisional: 'Provisional', no_disponible: 'No disponible',
  no_aplica: 'No aplica', correcto: 'Correcto', parcial: 'Parcial',
};
const estadoMetodoEs = (v) => ESTADO_METODO_ES[String(v || '').toLowerCase()] || statusLabelEs(v);

export async function buildValuationPdf(row, comparables = [], options = {}) {
  const data = row.data || {};
  const calc = row.calculations || {};
  const generatedAt = options.generatedAt ? new Date(options.generatedAt) : new Date();
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: MARGIN, bottom: 64, left: MARGIN, right: MARGIN },
      bufferPages: true,
      info: {
        Title: `Informe de valoración agraria ${row.reference_catastral || ''}${options.informeId ? ` · ${options.informeId}` : ''}`.trim(),
        Author: options.firma?.nombre ? String(options.firma.nombre) : '',
        Subject: 'Valoración económica documentada por finalidad; sin promesa de conformidad ECO ni homologación',
        CreationDate: generatedAt,
      },
    });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    const analysisData = row.analysis_data || {};
    const primary = analysisData.cadastralUnits?.[0] || {};
    const initial = analysisData.initialAssumptions || {};
    const place = [primary.municipality, primary.province].filter(Boolean).join(' · ');
    const territory = territoryFor({ province: primary.province, reference: row.reference_catastral });
    const annexes = dedupeSourceDocuments(list(analysisData.sourceDocuments));
    const sources = aggregateSourceRecords(collectSourceRecords(analysisData));
    const sourceDates = sources.flatMap(source =>
      [source.accessedFrom, source.accessedTo, source.accessedAt])
      .map(value => (value ? new Date(value) : null))
      .filter(date => date && !Number.isNaN(date.getTime()))
      .sort((a, b) => a - b);
    const newestSource = sourceDates[sourceDates.length - 1] || null;
    const staleData = newestSource && !sameMadridDay(newestSource, generatedAt);
    const analysisId = row.analysis_id ?? analysisData.analysisId ?? null;
    const dataVersion = analysisData.dataVersion ?? analysisData.version ?? row.data_version ?? null;
    const valuationDate = row.valuation_date ?? data.valuationDate ?? initial.valuationDate ?? null;
    const inspectionDate = data.inspectionDate ?? analysisData.inspectionDate
      ?? initial.inspectionDate ?? initial.fechaInspeccion ?? null;
    const hasConstructions = list(analysisData.constructions).length > 0;
    const methodCount = [calc.comparison, calc.income, calc.agrarianIncome, calc.cost,
      calc.comparacion?.valorTotalIndicativo != null ? calc.comparacion : null,
      calc.capitalizacion?.valor != null ? calc.capitalizacion : null,
      calc.costeDetallado?.valorTotal != null ? calc.costeDetallado : null].filter(Boolean).length;
    const salida = analysisData.salida || row.salida || null;
    const finalidadEtiqueta = salida?.finalidadEtiqueta
      || (initial.finalidad && !['hipotecaria', 'eco805', 'otra'].includes(initial.finalidad)
        ? initial.finalidad : null)
      || ({ hipotecaria: 'Garantía hipotecaria', eco805: 'Otra finalidad ECO (distinta de garantía hipotecaria)', otra: 'Otra finalidad (compraventa, fiscal, judicial, expropiación u otra)' }[salida?.finalidad || initial.finalidad] || null);
    const alcance = salida?.alcance
      || 'Informe de valoración para la finalidad registrada. No implica conformidad con la Orden ECO/805/2003 ni que sea una tasación homologada.';
    const adopcion = calc.reconciliacion?.valorAdoptado || null;
    const adoptedValue = row.adopted_value_eur ?? adopcion?.importe ?? null;
    const adoptedJustification = adopcion?.justificacion || row.adopted_method || null;
    const informeId = options.informeId || options.informe?.id || row.informe_id || analysisData.informeId || null;
    const firma = options.firma || data.firma || null;
    const plantillaEval = evaluarPlantilla({
      tipoSalida: 'informe_valoracion',
      finalidad: salida?.finalidad || initial.finalidad || null,
      plantilla: options.plantilla || null,
      contexto: {
        identificacion: Boolean(row.reference_catastral || analysisData.parcelReference),
        finalidad: Boolean(finalidadEtiqueta),
        fechaValoracion: Boolean(valuationDate),
        superficieReferencia: Boolean(data.surfaceM2 || adopcion?.superficieReferencia?.m2),
        metodos: methodCount > 0,
        valorAdoptado: adoptedValue != null,
        justificacionAdopcion: Boolean(adoptedJustification),
        ceeBloquea: Boolean(salida?.cee?.bloquea),
        bloqueosExtra: [
          ...(salida?.tipoSalida === 'dossier_sin_valor'
            ? ['El tipo de salida registrado es dossier territorial sin valor: este informe con valor no debe emitirse como final sin cambiar la salida y elegir finalidad.'] : []),
          ...list(calc.reconciliacion?.bloqueosCierre),
        ],
      },
    });
    const incomplete = plantillaEval.esBorrador;

    // Portada
    doc.rect(0, 0, 595.28, 245).fill(C.ink);
    doc.fillColor('#8ED4C9').font('Helvetica-Bold').fontSize(9)
      .text('PLATAFORMA DE ANÁLISIS TERRITORIAL', MARGIN, 48, { characterSpacing: 1.5 });
    doc.fillColor(C.white).font('Helvetica').fontSize(28)
      .text('Hoja de valoración agraria', MARGIN, 94, { width: 499 });
    doc.fillColor('#D6E4E5').fontSize(11)
      .text('Métodos, evidencias, hipótesis y conciliación profesional', MARGIN, 137, { width: 499 });
    doc.fillColor('#8ED4C9').font('Helvetica-Bold').fontSize(8)
      .text('REFERENCIA CATASTRAL', MARGIN, 190, { characterSpacing: 1.2 });
    doc.fillColor(C.white).fontSize(18)
      .text(safe(row.reference_catastral, 'Sin referencia'), MARGIN, 205, { width: 499 });
    doc.y = 262;
    doc.x = MARGIN;
    paragraph(doc, place || 'Localización no disponible', { size: 10, bold: true, gap: 0.15 });
    const estadoHoja = statusLabelEs(row.status || 'draft');
    const hojaEnBorrador = String(row.status || 'draft').toLowerCase() === 'draft';
    paragraph(doc, `PDF generado el ${formatEsDateTime(generatedAt)} (Europe/Madrid) · Estado de la hoja: ${estadoHoja}`
      + `${hojaEnBorrador ? ' (borrador no emitido)' : ''} — es el estado de emisión, no el de completitud de plantilla. `
      + `Identificador de la hoja: ${row.id ?? 'no registrado'} · Identificador de informe: ${informeId ?? 'no registrado'} · Análisis vinculado: ${analysisId ?? 'no registrado'} · `
      + `Versión de datos: ${dataVersion ?? 'no registrada'} · Plantilla: ${plantillaEval.titulo} v${plantillaEval.version}. `
      + `Fecha de valoración: ${valuationDate ? formatEsDate(valuationDate) : 'no consta (no se rellena con la de generación)'}. `
      + `Inspección: ${inspectionDate ? formatEsDate(inspectionDate) : 'no consta inspección'}.`,
    { size: 8.5, color: C.muted, gap: 0.35 });
    paragraph(doc, `Estado del documento: ${estadoDocumento({ tipoSalida: salida?.tipoSalida || 'informe_valoracion', finalidad: salida?.finalidad || initial.finalidad, valorAdoptado: adoptedValue, justificacion: adoptedJustification }).etiqueta}. `
      + `Tipo de salida: ${salida?.tipoSalidaEtiqueta || 'Informe de valoración por finalidad'}. `
      + `Finalidad: ${finalidadEtiqueta || 'no indicada'}. Alcance: ${alcance} `
      + (salida?.cee?.conclusion ? `CEE: ${salida.cee.conclusion}` : ''),
    { size: 8.5, gap: 0.5 });
    if (plantillaEval.aviso) paragraph(doc, plantillaEval.aviso, { size: 8.5, color: C.amber });
    if (staleData) {
      warningBox(doc, `AVISO DE ANTIGÜEDAD: Datos consultados el ${formatEsDate(newestSource)}; `
        + `PDF generado el ${formatEsDate(generatedAt)}. Generar este PDF no ha vuelto a consultar las fuentes.`);
    } else if (!newestSource) {
      warningBox(doc, 'AVISO: no consta la fecha de consulta de las fuentes del análisis vinculado; '
        + 'este PDF no debe parecer recién consultado.');
    }
    if (incomplete) {
      warningBox(doc, `BORRADOR / INCOMPLETO — Informe incompleto (completitud de plantilla incompleta): no debe entregarse como valoración terminada. `
        + `«Borrador/incompleto» describe la completitud (requisitos esenciales sin cumplir o plantilla legal no activada, según los bloqueos); `
        + `el estado de emisión es el de la hoja (${estadoHoja}${hojaEnBorrador ? ', no emitida' : ''}). `
        + `Bloqueos: ${plantillaEval.bloqueos.join(' ')}`);
    } else {
      paragraph(doc, `Completitud de plantilla: ${plantillaEval.etiquetaEstado} (${plantillaEval.titulo} v${plantillaEval.version}). `
        + '«Completo según requisitos» solo dice que constan los requisitos esenciales de la plantilla: no significa emitido ni final'
        + `${hojaEnBorrador ? ' (esta hoja sigue en borrador, no emitida, aunque la plantilla esté completa)' : ''}, `
        + 'y no implica homologación ni conformidad ECO.',
      { size: 8.5, color: C.muted });
    }
    ensureSpace(doc, 112);
    const boxY = doc.y;
    doc.roundedRect(MARGIN, boxY, CONTENT_WIDTH, 100, 5).fill(C.pale);
    doc.fillColor(C.muted).font('Helvetica-Bold').fontSize(8)
      .text('VALOR ADOPTADO (DECISIÓN MANUAL)', 66, boxY + 16, { width: 455 });
    doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(25)
      .text(eur(adoptedValue), 66, boxY + 38, { width: 455 });
    doc.fillColor(C.muted).font('Helvetica').fontSize(8)
      .text(`Justificación manual: ${adoptedJustification || 'No consignada'}`
        + (adopcion?.superficieReferencia
          ? ` · Superficie de referencia: ${fmt(adopcion.superficieReferencia.m2, 0)} m² (${adopcion.superficieReferencia.etiqueta})`
            + (adopcion.valorUnitarioAdoptado != null ? ` · Unitario adoptado: ${fmt(adopcion.valorUnitarioAdoptado)} €/m²` : '')
          : ''),
      66, boxY + 70, { width: 455, height: 28 });
    doc.y = boxY + 114;
    doc.x = MARGIN;

    heading(doc, 'Datos de partida',
      'Superficie etiquetada y parámetros económicos con su origen: si la hoja clásica no los trae, se toman del método que los calcula; '
      + 'un campo heredado sin uso se etiqueta como tal, no como «No disponible» a secas.');
    const parcelSurface = analysisData.parcel?.areaM2 ?? analysisData.property?.landSurfaceM2 ?? null;
    // Renta/tasa/coste: primero hoja clásica si consta; si no, el método
    // (capitalización por partidas T14 / coste por elementos T15), para que
    // «Datos de partida» no contradiga los resultados de los métodos.
    const rentaPartida = data.annualRentEur ?? calc.capitalizacion?.rentaNeta
      ?? calc.income?.annualRentEur ?? calc.agrarianIncome?.netAnnualIncomeEur ?? null;
    const rentaEtiqueta = data.annualRentEur != null ? 'Renta anual arrendaticia (hoja clásica)'
      : calc.capitalizacion?.rentaNeta != null ? 'Renta neta (capitalización por partidas)'
        : calc.agrarianIncome?.netAnnualIncomeEur != null ? 'Renta neta agraria media (presupuestos verificados)'
          : 'Renta (campo heredado, sin uso en los métodos)';
    const tasaPartida = data.capitalizationRatePct ?? calc.capitalizacion?.tasa?.porcentaje
      ?? calc.income?.capitalizationRatePct ?? calc.agrarianIncome?.capitalizationRatePct ?? null;
    const tasaEtiqueta = data.capitalizationRatePct != null ? 'Tasa de capitalización (hoja clásica)'
      : tasaPartida != null ? 'Tasa de capitalización (método de capitalización)'
        : 'Tasa de capitalización (campo heredado, sin uso en los métodos)';
    const costeDetPartida = calc.costeDetallado && !calc.costeDetallado.error ? calc.costeDetallado : null;
    const filaCoste = data.replacementCostEur != null || data.improvementsCostEur != null
      ? ['Coste de reposición (hoja clásica)', eur(data.replacementCostEur),
        'Coste de mejoras (hoja clásica)', eur(data.improvementsCostEur)]
      : costeDetPartida
        ? ['Coste total por elementos (método de coste)',
          costeDetPartida.valorTotal == null ? 'Sin total (falta suelo declarado o mejoras calculables)' : eur(costeDetPartida.valorTotal),
          'Mejoras depreciadas + suelo declarado',
          `${eur(costeDetPartida.valorMejorasDepreciado)} + ${eur(costeDetPartida.valorSueloDeclarado)}`]
        : ['Coste (campo heredado, sin uso en los métodos)', 'No consta (ningún método de coste aporta importe)',
          'Coste de mejoras (campo heredado, sin uso)', 'No consta (no usado)'];
    const depreciacionPartida = data.depreciationPct != null
      ? ['Depreciación (hoja clásica)', `${fmt(data.depreciationPct)} %`]
      : costeDetPartida
        ? ['Depreciación (método de coste)', 'Por elemento: edad/vida útil, factor de estado y residual (ver sección de coste)']
        : ['Depreciación (campo heredado, sin uso en los métodos)', 'No consta (no usada)'];
    drawTable(doc, ['PARÁMETRO', 'VALOR', 'PARÁMETRO', 'VALOR'], [
      ['Superficie objeto de valoración (declarada)', data.surfaceM2 == null ? 'No disponible' : `${fmt(data.surfaceM2)} m²`,
        'Superficie objeto en hectáreas', data.surfaceM2 == null ? 'No disponible' : `${fmt(Number(data.surfaceM2) / 10000, 4)} ha`],
      ['Superficie de parcela catastral (análisis vinculado)', parcelSurface == null ? 'No disponible' : `${fmt(parcelSurface)} m²`,
        'Superficie construida catastral', hasConstructions
          ? `${fmt(list(analysisData.constructions).reduce((sum, item) => sum + (Number(item.surfaceM2) || 0), 0))} m²`
          : `${fmt(primary.surfaceM2 ?? 0)} m² (sin edificación; no es la superficie del bien)`],
      [rentaEtiqueta, rentaPartida == null ? 'No consta (ningún método aporta renta)' : `${eur(rentaPartida)} / año`,
        tasaEtiqueta, tasaPartida == null ? 'No consta (ningún método declara tasa)' : `${fmt(tasaPartida)} %`],
      filaCoste,
      [...depreciacionPartida,
        'Estado de la hoja (emisión)', hojaEnBorrador ? 'Borrador (no emitido)' : estadoHoja],
    ], [135, 115, 135, 114]);

    heading(doc, 'Documentación y estado de las edificaciones',
      'Datos declarados en la identificación inicial de la finca.');
    drawTable(doc, ['ASPECTO', 'DECLARACIÓN', 'ASPECTO', 'DECLARACIÓN'], [
      ['Ámbito', 'Agrario / finca rústica', 'Finalidad', finalidadEtiqueta || 'No indicada'],
      ['Estado constructivo', ({ sin_edificacion: 'Sin edificación catastral declarada', terminado: 'Terminado', en_construccion: 'En construcción', desconocido: 'No determinado' }[initial.estadoConstruccion] || initial.estadoConstruccion || (hasConstructions ? 'No indicado' : 'Sin edificación catastral')),
        'Estado CEE', salida?.cee?.conclusion
          || (!hasConstructions && list(analysisData.cadastralUnits).length
            ? 'No aplica (sin edificación catastral)'
            : (initial.estadoCee || 'No indicado'))],
      ['Fecha de registro CEE', initial.ceeFechaRegistro || 'No indicada',
        'Calificación consumo / emisiones',
        [initial.ceeCalificacionEnergia, initial.ceeCalificacionEmisiones].filter(Boolean).join(' / ') || 'No indicadas'],
      ['Inspección / visita', inspectionDate ? formatEsDate(inspectionDate) : 'No consta inspección',
        'Fecha de valoración', valuationDate ? formatEsDate(valuationDate) : 'No consta'],
    ], [110, 140, 110, 139]);
    paragraph(doc, 'Las declaraciones sobre el certificado de eficiencia energética y su registro no constituyen una verificación documental '
      + 'ni una consulta al registro autonómico por parte de la plataforma. '
      + (hasConstructions ? '' : 'Sin edificación catastral, el CEE se marca «No aplica» según los datos consultados; '
        + 'ello no acredita la inexistencia física de una construcción no catastrada.'),
    { size: 8, color: C.amber });

    heading(doc, 'Métodos y resultados',
      'Los cálculos se limitan a los datos aportados y a las reglas expresadas en esta versión del motor.');
    const methodRows = [];
    if (calc.comparison) {
      methodRows.push(['Comparación', `${pluralEs(calc.comparison.sampleCount ?? 0, 'comparable verificado', 'comparables verificados')}`,
        `${eur(calc.comparison.unitValueEurHa ?? (calc.comparison.unitValueEurM2 == null ? null : Number(calc.comparison.unitValueEurM2) * 10000))} / ha`,
        eur(calc.comparison.indicatedValueEur)]);
    }
    if (calc.income) {
      methodRows.push(['Capitalización de renta arrendaticia',
        `${eur(calc.income.annualRentEur)} anuales · ${fmt(calc.income.capitalizationRatePct)} %`, '—',
        eur(calc.income.indicatedValueEur)]);
    }
    if (calc.agrarianIncome) {
      methodRows.push(['Renta neta agraria',
        `${pluralEs(calc.agrarianIncome.cropCount ?? 0, 'cultivo')} · ${pluralEs(calc.agrarianIncome.campaignCount ?? 0, 'campaña')} · ${eur(calc.agrarianIncome.netAnnualIncomeEur)} netos/año`,
        calc.agrarianIncome.capitalizationRatePct == null ? 'Sin tasa' : `${fmt(calc.agrarianIncome.capitalizationRatePct)} %`,
        eur(calc.agrarianIncome.indicatedValueEur)]);
    }
    if (calc.cost) {
      methodRows.push(['Coste depreciado',
        `Reposición ${eur(calc.cost.replacementCostEur)} + mejoras ${eur(calc.cost.improvementsCostEur)}`,
        `Depreciación ${fmt(calc.cost.depreciationPct)} %`, eur(calc.cost.indicatedValueEur)]);
    }
    if (calc.comparacion?.valorTotalIndicativo != null) {
      methodRows.push(['Comparación homogeneizada', `${calc.comparacion.resultados?.nIncluidos ?? 0} testigos incluidos`, `${fmt(calc.comparacion.valorUnitarioPropuesto)} €/m²`, eur(calc.comparacion.valorTotalIndicativo)]);
    }
    if (calc.capitalizacion?.valor != null) {
      methodRows.push(['Capitalización (partidas)', `Renta neta ${eur(calc.capitalizacion.rentaNeta)}/año`, `${fmt(calc.capitalizacion.tasa?.porcentaje)} %`, eur(calc.capitalizacion.valor)]);
    }
    if (calc.costeDetallado?.valorTotal != null) {
      methodRows.push(['Coste por elementos', `Mejoras ${eur(calc.costeDetallado.valorMejorasDepreciado)} + suelo ${eur(calc.costeDetallado.valorSueloDeclarado)}`, estadoMetodoEs(calc.costeDetallado.estado), eur(calc.costeDetallado.valorTotal)]);
    }
    drawTable(doc, ['MÉTODO', 'BASE / PARÁMETROS', 'INDICADOR', 'VALOR INDICADO'], methodRows,
      [105, 170, 105, 119],
      { emptyText: 'No hay datos suficientes para obtener resultados mediante los métodos configurados: valoración no comprobada por ningún método.' });


    // --- Métodos T11-T16 cableados (si el expediente los aporta) ----------
    const comp = calc.comparacion;
    if (comp && !comp.error) {
      heading(doc, 'Comparación homogeneizada (testigos)',
        'Testigos con coeficientes justificados, pesos y atípicos marcados sin excluirlos solos. El valor adoptado sigue siendo manual.');
      // T13: única fuente de datos de la tabla, la misma que alimenta la UI.
      const tabla = tablaComparacion(comp);
      const ajustesTexto = (fila) => {
        const partes = Object.entries(fila.coeficientes || {})
          .filter(([, valor]) => valor !== 1)
          .map(([clave, valor]) => `${clave} ×${fmt(valor)}`);
        if (fila.factorTemporal !== 1) partes.push(`temporal ×${fmt(fila.factorTemporal)}`);
        return partes.length ? partes.join(' · ') : 'Sin ajustes';
      };
      drawTable(doc, ['ID', 'FUENTE / FECHA / UBICACIÓN', 'SUPERFICIE / PRECIO', 'UNITARIO', 'AJUSTES', 'UNIT. HOMOG.', 'PESO / ESTADO'],
        tabla.filas.map(fila => [
          fila.id,
          `${fila.tipoDato} · ${fila.fuente} · ${fila.fecha} · ${fila.municipio}`,
          `${fmt(fila.superficieM2, 0)} m² · ${eur(fila.precioTotal)}`,
          `${fmt(fila.precioUnitario)} €/m²`,
          ajustesTexto(fila),
          `${fmt(fila.precioUnitarioAjustado)} €/m²`,
          `${fila.pesoPct == null ? '—' : `${fmt(fila.pesoPct, 1)} %`} · ${fila.incluido ? (fila.atipico ? 'Atípico (incluido)' : 'Incluido') : 'Excluido (ver motivo)'}`,
        ]), [40, 140, 78, 62, 62, 68, 49],
        { emptyText: 'Sin testigos válidos registrados: comparación no comprobada, sin testigos inventados.' });
      // Una justificación larga no debe crear una columna de una palabra por
      // línea: se muestra completa, por identificador, junto a la tabla.
      for (const fila of tabla.excluidos) {
        paragraph(doc, `Excluido: ${fila.id} · ${fila.motivoExclusion || 'Motivo no consignado'}`,
          { size: 8.5, color: C.amber, gap: 0.25 });
      }
      // Justificación de cada coeficiente distinto de 1, visible junto a la tabla
      // (el motor ya la exige; aquí no puede quedar oculta tras el ajuste).
      const justificacionesAjustes = tabla.filas.flatMap(fila => [
        ...Object.entries(fila.coeficientes || {})
          .filter(([, valor]) => valor !== 1)
          .map(([clave, valor]) => `${fila.id} · ${clave} ×${fmt(valor)}: `
            + `${fila.justificaciones?.[clave] || 'SIN JUSTIFICACIÓN CONSIGNADA (ajuste no defendible tal como consta)'}`),
        ...(fila.factorTemporal !== 1
          ? [`${fila.id} · temporal ×${fmt(fila.factorTemporal)}: ${fila.ajusteTemporal || 'SIN JUSTIFICACIÓN CONSIGNADA'}`]
          : []),
      ]);
      paragraph(doc, justificacionesAjustes.length
        ? `Justificación de coeficientes distintos de 1: ${justificacionesAjustes.join(' · ')}.`
        : 'Sin coeficientes distintos de 1: ningún ajuste de homogeneización requiere justificación.',
      { size: 8.5, color: justificacionesAjustes.some(texto => texto.includes('SIN JUSTIFICACIÓN')) ? C.amber : C.muted });
      const r = comp.resultados || {};
      paragraph(doc, `Incluidos: ${r.nIncluidos ?? 0} · Excluidos: ${r.nExcluidos ?? 0} · `
        + `Media ponderada ${fmt(r.mediaPonderada)} €/m² · Mediana ${fmt(r.mediana)} €/m² · `
        + `Q1 ${fmt(r.q1)} · Q3 ${fmt(r.q3)} · IQR ${fmt(r.iqr)} €/m² · `
        + `Mínimo ${fmt(r.minimo)} · Máximo ${fmt(r.maximo)} €/m² · Suma de pesos ${fmt((r.sumaPesos ?? 0) * 100, 1)} %. `
        + `Valor unitario propuesto por el cálculo: ${fmt(comp.valorUnitarioPropuesto)} €/m²`
        + (comp.valorTotalIndicativo != null
          ? ` · Valor total indicativo: ${eur(comp.valorTotalIndicativo)} sobre ${fmt(comp.superficieAdoptada?.m2, 0)} m² (${comp.superficieAdoptada?.etiqueta || 'superficie adoptada'}).`
          : ' · Sin total indicativo (superficie del sujeto sin elegir/etiquetar).'),
      { size: 8.5 });
      if ((r.nIncluidos ?? 0) < 3) {
        paragraph(doc, 'Evidencia insuficiente: con menos de 3 testigos incluidos no se presenta horquilla representativa ni se fuerza un valor; lo indicativo no es valor adoptado.', { size: 8.5, color: C.amber });
      }
      for (const aviso of list(comp.avisos)) paragraph(doc, aviso, { size: 8.5, color: C.amber, gap: 0.25 });
      paragraph(doc, `${comp.direccionCoeficientes || ''} Pesos: ${comp.formulaPeso || ''} Cuartiles: ${comp.metodoCuartiles || ''}`
        .replaceAll('Π', 'producto de').replaceAll('−', '-'),
        { size: 7.5, color: C.muted });
    } else if (comp?.error) {
      heading(doc, 'Comparación homogeneizada (testigos)');
      paragraph(doc, `Comparación no disponible: ${comp.error}`, { size: 9, color: C.amber });
    }

    const cap = calc.capitalizacion;
    if (cap && !cap.error) {
      heading(doc, 'Capitalización de rentas',
        'Renta neta por partidas con procedencia, tasa declarada con fuente y sensibilidad. Perpetuidad solo con hipótesis de renta constante declarada.');
      if (list(cap.partidas).length) {
        drawTable(doc, ['PARTIDA', 'TIPO', 'IMPORTE ANUAL', 'PROCEDENCIA'],
          list(cap.partidas).map(partida => [
            partida.concepto,
            { ingreso: 'Ingreso', gasto: 'Gasto', vacante_riesgo: 'Vacancia / riesgo' }[partida.tipo] || partida.tipo,
            eur(partida.importeAnual), partida.procedencia || 'Sin procedencia consignada',
          ]), [150, 90, 95, 164]);
      }
      paragraph(doc, `Estado: ${estadoMetodoEs(cap.estado)} · Renta neta: ${cap.rentaNeta == null ? 'no disponible' : `${eur(cap.rentaNeta)} / año`}`
        + (cap.procedenciaRenta ? ` (${cap.procedenciaRenta})` : '')
        + ` · Tasa: ${cap.tasa ? `${fmt(cap.tasa.porcentaje)} % (fuente: ${cap.tasa.fuente || 'sin procedencia consignada'})` : 'no declarada'}`
        + ` · Hipótesis de renta constante: ${cap.hipotesisRentaConstanteDeclarada ? 'declarada' : 'no declarada'}`
        + ` · Valor capitalizado: ${eur(cap.valor)}. ${cap.formula || ''}`
        + (cap.motivoSinValor ? ` Sin valor: ${cap.motivoSinValor}` : ''),
      { size: 8.5 });
      if (list(cap.sensibilidad).length) {
        paragraph(doc, 'Sensibilidad: escenarios sobre la tasa declarada (±0,5 y ±1 punto); no son valores de mercado ni tipos precargados.', { size: 8, color: C.muted, gap: 0.25 });
        drawTable(doc, ['TASA DE CAPITALIZACIÓN', 'VALOR', 'VARIACIÓN FRENTE A LA TASA CENTRAL'],
          list(cap.sensibilidad).map(item => [
            `${fmt(item.tasaPct)} %`, item.valor == null ? 'No calculable' : eur(item.valor),
            item.variacionPct == null ? '—' : `${fmt(item.variacionPct, 1)} %`,
          ]), [150, 150, 199]);
      }
      if (cap.flujosDescontados) {
        paragraph(doc, `Flujos descontados: VAN ${eur(cap.flujosDescontados.van)} · ${String(cap.flujosDescontados.formula).replaceAll('Σ', 'suma de')} · `
          + `residual ${eur(cap.flujosDescontados.valorResidual)} en el año ${cap.flujosDescontados.n}.`,
        { size: 8.5 });
      }
      if (cap.separacion) {
        paragraph(doc, `Separación suelo / plantación-mejoras: suelo declarado ${eur(cap.separacion.valorSueloDeclarado)}`
          + (cap.separacion.fuenteSuelo ? ` (${cap.separacion.fuenteSuelo})` : '')
          + ` · plantación/mejoras derivada del total capitalizado: ${eur(cap.separacion.valorPlantacionMejorasDerivado)}. `
          + 'No sumar dos veces una mejora incluida en la renta y valorada también por coste.',
        { size: 8.5, color: C.muted });
      }
      for (const falta of list(cap.faltas)) paragraph(doc, `Falta: ${falta}`, { size: 8.5, color: C.amber, gap: 0.25 });
      for (const aviso of list(cap.avisos)) paragraph(doc, aviso, { size: 8.5, color: C.amber, gap: 0.25 });
    } else if (cap?.error) {
      heading(doc, 'Capitalización de rentas');
      paragraph(doc, `Capitalización no disponible: ${cap.error}`, { size: 9, color: C.amber });
    }

    const costeDet = calc.costeDetallado;
    if (costeDet && !costeDet.error) {
      heading(doc, 'Coste depreciado por elementos',
        'Depreciación por elemento con fuente de coste; lo incompleto o no comprobado no entra como cero confirmado. Suelo y mejoras separados.');
      drawTable(doc, ['ELEMENTO', 'REPOSICIÓN', 'DEPRECIACIÓN', 'VALOR DEPRECIADO', 'FUENTE / ESTADO'],
        list(costeDet.elementos).map(elemento => [
          `${elemento.descripcion}${elemento.cantidad != null ? ` · ${fmt(elemento.cantidad)} ${elemento.unidad || ''}`.trimEnd() : ''}`,
          elemento.costeReposicion == null ? 'No disponible' : eur(elemento.costeReposicion),
          elemento.metodoDepreciacion
            ? `${elemento.metodoDepreciacion}${elemento.depreciacion != null ? ` · ${eur(elemento.depreciacion)}` : ''}`
            : 'Sin base de depreciación',
          elemento.valorDepreciado == null ? 'No calculado (incompleto o no comprobado)' : eur(elemento.valorDepreciado),
          `${elemento.fuenteCoste || 'Sin fuente de coste'}${elemento.comprobado ? '' : ' · No comprobado'}${elemento.incompleto ? ` · Incompleto: falta ${list(elemento.faltan).join(', ')}` : ''}`,
        ]), [130, 85, 110, 90, 84],
        { emptyText: 'Método de coste no procede / no disponible: sin construcciones, instalaciones o plantaciones acreditadas no se inventa ningún elemento ni valor.' });
      paragraph(doc, `Estado: ${estadoMetodoEs(costeDet.estado)} · Mejoras depreciadas: ${eur(costeDet.valorMejorasDepreciado)} · `
        + `Suelo declarado: ${eur(costeDet.valorSueloDeclarado)}${costeDet.fuenteSuelo ? ` (${costeDet.fuenteSuelo})` : ''} · `
        + `Valor total por coste: ${costeDet.valorTotal == null ? 'sin total (falta suelo declarado o mejoras calculables)' : eur(costeDet.valorTotal)}.`,
      { size: 8.5 });
      for (const falta of list(costeDet.faltas)) paragraph(doc, `Falta: ${falta}`, { size: 8.5, color: C.amber, gap: 0.25 });
      for (const aviso of list(costeDet.avisos)) paragraph(doc, aviso, { size: 8.5, color: C.amber, gap: 0.25 });
    } else if (costeDet?.error) {
      heading(doc, 'Coste depreciado por elementos');
      paragraph(doc, `Coste detallado no disponible: ${costeDet.error}`, { size: 9, color: C.amber });
    }

    const rec = calc.reconciliacion;
    if (rec && !rec.error) {
      heading(doc, 'Reconciliación y adopción manual',
        'Ningún promedio rellena el valor adoptado: la media entre métodos es solo referencia etiquetada.');
      drawTable(doc, ['MÉTODO', 'ESTADO', 'VALOR TOTAL', 'HIPÓTESIS / MOTIVO'],
        list(rec.metodos).map(metodo => [
          { comparacion: 'Comparación', capitalizacion: 'Capitalización', coste: 'Coste' }[metodo.metodo] || metodo.metodo,
          ({ calculado: 'Disponible (calculado)', provisional: 'Provisional', no_disponible: 'No disponible', no_aplica: 'No procede' }[metodo.estado] || estadoMetodoEs(metodo.estado)),
          metodo.valorTotal == null ? '—' : eur(metodo.valorTotal),
          metodo.hipotesis || metodo.motivo || '—',
        ]), [110, 90, 110, 189]);
      paragraph(doc, rec.rango
        ? `Rango de métodos con valor: ${eur(rec.rango.minimo)} a ${eur(rec.rango.maximo)} `
          + `(dispersión ${fmt(rec.rango.dispersionPctSobreMinimo, 1)} % sobre el mínimo${rec.divergencia ? '; divergencia por encima del umbral declarado' : ''}). `
        : 'Sin rango: ningún método aporta valor. ',
      { size: 8.5, gap: 0.25 });
      if (rec.mediaReferencia) {
        paragraph(doc, `Media de referencia entre métodos: ${eur(rec.mediaReferencia.importe)} — ${rec.mediaReferencia.etiqueta}.`,
          { size: 8.5, color: C.muted });
      }
      paragraph(doc, rec.valorAdoptado
        ? `Valor adoptado manual: ${eur(rec.valorAdoptado.importe)}`
          + (rec.valorAdoptado.fecha ? ` con fecha ${formatEsDate(rec.valorAdoptado.fecha)}` : '')
          + (rec.valorAdoptado.superficieReferencia
            ? ` sobre ${fmt(rec.valorAdoptado.superficieReferencia.m2, 0)} m² (${rec.valorAdoptado.superficieReferencia.etiqueta})`
              + (rec.valorAdoptado.valorUnitarioAdoptado != null ? ` = ${fmt(rec.valorAdoptado.valorUnitarioAdoptado)} €/m²` : '')
            : '')
          + `. Justificación: ${rec.valorAdoptado.justificacion}`
          + (rec.adopcionPendienteRevision ? ' ADOPCIÓN PENDIENTE DE REVISIÓN: un método cambió tras adoptar; el importe no se ha modificado solo.' : '')
        : 'Sin valor adoptado manual: ningún promedio lo rellena.',
      { size: 9 });
      for (const aviso of list(rec.avisos)) paragraph(doc, aviso, { size: 8.5, color: C.amber, gap: 0.25 });
      for (const bloqueo of list(rec.bloqueosCierre)) {
        paragraph(doc, `Bloqueo de cierre: ${bloqueo}`, { size: 8.5, color: C.amber, gap: 0.25 });
      }
    } else if (rec?.error) {
      heading(doc, 'Reconciliación y adopción manual');
      paragraph(doc, `Reconciliación no disponible: ${rec.error}`, { size: 9, color: C.amber });
    }

    const rural = calc.ruralArticle49;
    if (rural) {
      doc.addPage();
      heading(doc,'Índice del informe de valoración rural');
      paragraph(doc,'Artículo 49 · Identificación y documentación · Clases de tierra y testigos · Flujos de explotación · Construcciones · Requisitos y advertencias.');
      heading(doc, 'Valoración de finca rústica · artículo 49', 'Estructura de cálculo conforme a la Sección 3.ª de la Orden ECO/805/2003.');
      const stateLabel = rural.status === 'incomplete' ? 'INCOMPLETA · NO SE EMITE VALOR CONFORME' : 'CÁLCULO REALIZADO · PENDIENTE DE REVISIÓN PROFESIONAL';
      doc.fillColor(rural.status === 'incomplete' ? C.amber : C.teal).font('Helvetica-Bold').fontSize(10).text(stateLabel, 48, doc.y, { width: 499 });
      doc.moveDown(.6);
      drawTable(doc, ['COMPONENTE ART. 49', 'VALOR'], [
        ['a) Tierra: menor entre comparación y actualización', eur(rural.article49.landValueEur)],
        ['b) Otras explotaciones económicas (máx. VRN)', eur(rural.article49.otherEconomicBuildingsValueEur)],
        ['c) Otros edificios (método según finalidad)', eur(rural.article49.otherBuildingsValueEur)],
        ['TOTAL ARTÍCULO 49', eur(rural.article49.totalValueEur)],
      ], [345, 154]);
      const rp = data.ruralProfile || {};
      heading(doc, 'Identificación, superficies, explotación y documentación', 'Contenido específico de finca rústica · artículos 67 a 73 y 78.');
      drawTable(doc, ['DATO', 'INFORMACIÓN DOCUMENTADA', 'DATO', 'INFORMACIÓN DOCUMENTADA'], [
        ['Cliente / finalidad', `${rp.clientName || '—'} · ${initial.finalidad || '—'}`, 'Nivel II / clasificación', `${rp.urbanisticLevel || '—'} · ${rp.landClassification || '—'} · ${rp.protectionRegime || '—'}`],
        ['Paraje / finca registral', rp.placeAndRegistryName || '—', 'Visita / inspector', `${rp.inspectionDate || '—'} · ${rp.inspectorName || '—'}`],
        ['Superficie comprobada', `${fmt(rp.surfaceCheckedM2)} m² · ${rp.surfaceCheckMethod || '—'}`, 'Superficie Catastro / Registro', `${fmt(rp.cadastreSurfaceM2)} / ${fmt(rp.registrySurfaceM2)} m²`],
        ['Régimen explotación', rp.exploitationRegime || '—', 'Ocupación / tenencia', `${rp.occupancyStatus || '—'} · ${rp.occupancyTitle || '—'}`],
        ['Procedencia del agua', rp.waterSource || '—', 'Caudal / calidad', `${rp.waterFlow || '—'} · ${rp.waterQuality || '—'}`],
        ['Extracción / distribución', rp.extractionAndDistribution || '—', 'Infraestructuras', rp.infrastructure || '—'],
        ['Rotaciones / características', `${rp.rotationSystem || '—'} · ${rp.specialCharacteristics || '—'}`, 'Entorno / mercado', `${rp.environmentDescription || '—'} · ${rp.marketAnalysis || '—'}`],
        ['Suelo / clase agrológica', `${rp.soilTexture || '—'} · ${rp.soilDepth || '—'} · ${rp.agrologicalClass || '—'}`, 'Pedregosidad / salinidad / pendiente', `${rp.stoniness || '—'} · ${rp.salinity || '—'} · ${rp.slope || '—'}`],
      ], [105, 145, 105, 144]);
      doc.moveDown(.4).fillColor(C.muted).font('Helvetica').fontSize(7.5).text(`Documentación registral: ${rp.documentsRegistry || 'No identificada'} · expedición ${rp.documentsRegistryDate || '—'}\nDocumentación catastral: ${rp.documentsCadastre || 'No identificada'} · obtención ${rp.documentsCadastreDate || '—'}\nDocumento gráfico catastral: ${rp.documentsCadastralGraphic || 'No identificado'}\nPlano a escala / croquis acotado: ${rp.scaledPlanOrSketch || 'No identificado'}\nRégimen de explotación: ${rp.exploitationDocuments || 'No identificado'}\nRendimiento: ${rp.documentsYield || 'No identificado'}\nDerecho de riego: ${rp.documentsWaterRight || rp.waterRightDocument || 'No identificado'}\nBalance y cuentas últimos tres años: ${rp.accountsLast3Years || 'No identificados'}\nEntorno rural: ${rp.environmentDescription || 'No descrito'}\nAnálisis de mercado: ${rp.marketAnalysis || 'No descrito'}\nEvolución del mercado: ${rp.marketTrendEvidence || 'No identificada'}\nCiclo de precios: ${rp.marketCycleAnalysis || 'No analizado'}\nHomogeneización: ${rp.comparisonHomogenizationMethod || 'No indicada'} · ${rp.comparisonHomogenizationJustification || 'No justificada'}\nRotaciones: ${rp.rotationSystem || 'No descritas'}\nCaracterísticas especiales: ${rp.specialCharacteristics || 'No descritas'}`, { width: 499, lineGap: 2 });
      heading(doc, 'Artículo 49.a · Valoración de la tierra', 'La comparación se desglosa por clases de tierra y la actualización por flujos operativos y reversión.');
      drawTable(doc, ['CLASE', 'USO', 'RÉGIMEN', 'HA', 'TESTIGOS', '€/HA', 'VALOR'], (rural.land.classes || []).map(x => [x.className, x.use, x.irrigationType, fmt(x.areaHa), String(x.comparableCount), eur(x.unitValueEurHa), eur(x.indicatedValueEur)]), [75, 88, 55, 42, 48, 85, 106]);
      for (const landClass of (rural.land.classes || [])) {
        const evidence = landClass.comparables || [];
        if (evidence.length) {
          heading(doc, `Testigos de mercado · ${landClass.className}`, 'Fuente, fecha, municipio, superficie, precio contado, visita y homogeneización utilizados para el valor unitario.');
          drawTable(doc, ['FUENTE / REF.', 'FECHA / UBIC.', 'TIPO / VISITA', 'HA', 'OFERTA', 'NETO CONTADO', 'DESC. / COSTES', 'AJUSTE / MOTIVO', '€/HA'], evidence.map(x => [`${x.source} · ${x.reference}`, `${x.date} · ${x.province}/${x.municipality}`, `${x.priceType} · ${x.visitStatus}`, fmt(x.areaHa), eur(x.offeredPriceEur), eur(x.priceEur), `${fmt(x.negotiationDiscountPct)} % · ${eur(x.brokerageEur)} · ${eur(x.otherAdjustmentsEur)}`, `${fmt(x.adjustmentPct)} % · ${x.adjustmentNotes}`, eur(x.adjustedEurHa)]), [62, 60, 55, 30, 48, 55, 68, 80, 41]);
        }
      }
      drawTable(doc, ['ACTUALIZACIÓN', 'IMPORTE'], [
        ['Valor actual de los flujos operativos', eur(rural.land.presentValueOfFlowsEur)],
        ['Valor actual de reversión', eur(rural.land.presentValueOfReversionEur)],
        ['Tipo nominal / tipo libre de riesgo', `${fmt(rural.land.nominalDiscountRatePct)} % / ${fmt(rural.land.riskFreeRatePct)} % · vencimiento ${fmt(rural.land.riskFreeRateMaturityYears,0)} años · media ${fmt(rural.land.riskFreeRatePeriodMonths,0)} meses`],
        ['Inflación esperada / tipo real derivado', `${fmt(rural.land.expectedInflationPct)} % / ${fmt(rural.land.derivedRealRatePct)} %`],
        ['Base de los flujos / tipo aplicado', `${rural.land.discountRateType || '—'} · ${fmt(rural.land.discountRatePct)} %`],
        ['Fuente y justificación del tipo', `${data.riskFreeRateSource || 'No indicada'} · ${data.discountRateSource || 'No indicada'}`],
        ['Valor actualizado de la explotación', eur(rural.land.updatedExploitationValueEur)],
      ], [345, 154]);
      if ((rural.land.cashFlows || []).length) drawTable(doc, ['AÑO', 'FLUJO OPERATIVO NETO', 'FUENTE'], rural.land.cashFlows.map(x => [String(x.year), eur(x.netOperatingCashFlowEur), x.source]), [70, 160, 269]);
      heading(doc, 'Edificios e instalaciones · artículos 49.b y 49.c', 'Se separan las instalaciones no agrarias y los demás edificios. Las instalaciones agrarias necesarias quedan integradas en el componente tierra y no se suman de nuevo.');
      if ((rural.buildings.assets || []).length) {
        drawTable(doc, ['ELEMENTO', 'TIPO / TRATAMIENTO', 'MÉTODO', 'VRB', 'DEP. FÍSICA', 'DEP. FUNCIONAL', 'VRN', 'VALOR'], rural.buildings.assets.map(x => [x.name, `${x.category} · ${x.treatment}`, x.valuationMethod === 'coste_explotacion' ? 'Coste / explotación' : x.valuationMethod || 'Incluida en tierra', eur(x.replacementGrossEur), eur(x.physicalDepreciationEur), eur(x.functionalDepreciationEur), eur(x.replacementNetEur), eur(x.adoptedValueEur)]), [62, 85, 55, 55, 58, 60, 55, 40]);
        drawTable(doc, ['SUPERFICIE', 'DESCRIPCIÓN', 'ADECUACIÓN', 'ANTIGÜEDAD', 'VIDA ÚTIL', 'CONSERVACIÓN', 'USO'], rural.buildings.assets.map(x => [`${fmt(x.areaM2)} m²`, x.constructionDescription, x.adequacySufficiency, `${fmt(x.antiquityYears,0)} años`, `${fmt(x.usefulLifeYears,0)} años`, x.conservationState, x.use]), [55, 95, 78, 60, 55, 75, 52]);
      }
      else doc.fillColor(C.muted).font('Helvetica').fontSize(8).text('No se han declarado edificios o instalaciones. Debe constar la confirmación del inventario.', 48, doc.y, { width: 499 });
      doc.moveDown(.4).fillColor(C.muted).font('Helvetica').fontSize(7.5).text(`Inspección: ${rp.inspectionDate || 'No indicada'} · ${rp.inspectorName || 'Inspector no identificado'} (${rp.inspectorQualification || 'Titulación no indicada'}). Responsable que suscribe: ${rp.signatoryName || 'No identificado'} (${rp.signatoryQualification || 'Cargo/titulación no indicada'}).`, { width: 499, lineGap: 2 });
      heading(doc, 'Control de suficiencia documental y metodológica');
      if (rural.blockers.length) {
        doc.fillColor(C.amber).font('Helvetica-Bold').fontSize(8).text('BLOQUEOS · NO DEBE PRESENTARSE COMO TASACIÓN CONFORME', 48, doc.y, { width: 499 });
        doc.moveDown(.3).fillColor(C.ink).font('Helvetica').fontSize(8).text(rural.blockers.map((x,i)=>`${i+1}. ${x}`).join('\n'), { width: 499, lineGap: 3 });
      } else {
        doc.fillColor(C.teal).font('Helvetica-Bold').fontSize(8).text('No hay bloqueos automáticos en los datos aportados. El cálculo sigue pendiente de comprobación documental, inspección y revisión profesional.', 48, doc.y, { width: 499 });
      }
      if (rural.warnings.length) {
        doc.moveDown(.6).fillColor(C.amber).font('Helvetica-Bold').fontSize(8).text('ADVERTENCIAS', 48, doc.y, { width: 499 });
        doc.moveDown(.25).fillColor(C.muted).font('Helvetica').fontSize(7.5).text(rural.warnings.map((x,i)=>`${i+1}. ${x}`).join('\n'), { width: 499, lineGap: 2 });
      }
      doc.moveDown(.7).fillColor(C.muted).font('Helvetica').fontSize(7.5).text('El programa no es una sociedad de tasación homologada ni certifica por sí mismo la suficiencia de los documentos, la autenticidad de testigos, la inspección física, los derechos de agua o la adecuación jurídica del inmueble. La marca de verificación corresponde al técnico responsable. La aplicación del método y la firma del informe requieren revisión profesional y cumplimiento íntegro de la normativa aplicable.', { width: 499, lineGap: 3 });
    }
    const cropBudgets = list(data.cropBudgets);
    if (cropBudgets.length) {
      heading(doc, 'Presupuestos agrarios por cultivo y campaña',
        'Entradas aportadas por el técnico; solo las líneas marcadas como verificadas intervienen en el cálculo.');
      drawTable(doc, ['CULTIVO', 'CAMPAÑA', 'HA', 'PRODUCCIÓN / HA', 'PRECIO / UNIDAD', 'COSTES / HA', 'AYUDAS / HA', 'FUENTE / ESTADO'],
        cropBudgets.map(item => [
          item.cropName, item.campaign || 'No indicada', fmt(item.areaHa, 4),
          `${fmt(item.productionPerHa)} ${item.productionUnit || ''}`.trim(),
          `${eur(item.priceEurPerUnit)} / ${item.productionUnit || 'unidad'}`,
          eur((Number(item.variableCostEurHa) || 0) + (Number(item.fixedCostEurHa) || 0)),
          eur(item.subsidyEurHa),
          `${item.source || 'No indicada'} · ${item.verified ? 'Marcada verificada' : 'No verificada'}`,
        ]), [65, 48, 38, 62, 62, 52, 48, 124]);
      paragraph(doc, 'Trazabilidad de las fuentes de los presupuestos: '
        + cropBudgets.map((item, index) => `${index + 1}. ${item.cropName} · ${item.campaign || 'Sin campaña'} · `
          + `${item.verified ? 'Marcada verificada' : 'No verificada'} · Fuente: ${item.source || 'No indicada'}`).join('  '),
      { size: 8, color: C.muted });
      if (calc.agrarianIncome) {
        heading(doc, 'Renta neta media por campaña',
          'La renta anual utilizada es la media aritmética de las campañas verificadas, no la suma de ejercicios distintos.');
        drawTable(doc, ['CAMPAÑA', 'SUPERFICIE', 'INGRESOS', 'COSTES VARIABLES', 'COSTES FIJOS', 'AYUDAS', 'RENTA NETA'],
          list(calc.agrarianIncome.campaigns).map(item => [
            item.campaign, `${fmt(item.areaHa, 4)} ha`, eur(item.grossRevenueEur),
            eur(item.variableCostsEur), eur(item.fixedCostsEur), eur(item.subsidiesEur),
            eur(item.netAnnualIncomeEur),
          ]), [58, 64, 76, 80, 68, 66, 87]);
        paragraph(doc, `Renta neta media anual: ${eur(calc.agrarianIncome.netAnnualIncomeEur)} · `
          + `Valor capitalizado: ${eur(calc.agrarianIncome.indicatedValueEur)}`,
        { size: 8.5, bold: true });
      }
      paragraph(doc, 'La marca «verificada» es una declaración del técnico. La plataforma no comprueba automáticamente cuadernos de explotación, '
        + 'facturas, rendimientos, precios, costes ni ayudas. SIGPAC y Catastro no se utilizan para inferirlos.',
      { size: 8, color: C.amber });
    }

    const subparcels = list(analysisData.subparcels);
    if (subparcels.length) {
      heading(doc, 'Subparcelas y aprovechamientos catastrales',
        'Descripción catastral de partida; no acredita rendimientos ni explotación efectiva. Un cultivo como monte bajo no equivale al aprovechamiento real observado.');
      drawTable(doc, ['CÓDIGO', 'CLASE / CULTIVO (DECODIFICADO)', 'INTENSIDAD PRODUCTIVA', 'SUPERFICIE'],
        subparcels.map(item => [
          item.code == null ? 'No disponible' : `${item.code} (identificador de subparcela)`,
          [item.cadastralClassification, decodeCodeText('sigpacUse', item.crop)]
            .filter(value => value && value !== 'No disponible').join(' · ') || 'No disponible',
          decodeCodeText('intensity', item.productiveIntensity),
          item.surfaceM2 == null ? 'No disponible' : `${fmt(item.surfaceM2)} m²`,
        ]), [105, 190, 110, 94]);
    }

    heading(doc, 'Comparables y evidencias',
      'Los comparables no verificados se muestran como referencia documental, pero no intervienen en el cálculo por comparación. '
      + 'Las URL largas se muestran como enlace corto con su dominio.');
    drawTable(doc, ['FUENTE', 'FECHA', 'MUNICIPIO', 'SUPERFICIE', 'PRECIO', 'AJUSTE', 'ESTADO'],
      list(comparables).map(item => {
        let host = null;
        try { host = item.source_url ? new URL(item.source_url).hostname : null; } catch { host = null; }
        const sourceCell = host && isLinkAllowedForTerritory(item.source_url,
          { province: primary.province, reference: row.reference_catastral })
          ? { text: `${item.source || 'Fuente'} (ver en ${host})`, link: item.source_url }
          : `${item.source || 'Fuente no indicada'}${item.source_url ? ' (enlace omitido: no supera la validación)' : ''}`;
        return [
          sourceCell,
          item.transaction_date ? formatEsDate(item.transaction_date) : 'No consta',
          item.municipality || 'No disponible',
          item.surface_m2 == null ? 'No disponible' : `${fmt(item.surface_m2)} m²`,
          eur(item.price_eur),
          item.adjustment_pct == null ? 'No disponible' : `${fmt(item.adjustment_pct)} %`,
          item.verified ? 'Verificado' : 'No verificado',
        ];
      }), [135, 72, 75, 65, 68, 42, 42],
      { emptyText: calc.comparacion ? 'Sin comparables de la hoja clásica; la comparación homogeneizada consta en la sección de testigos.' : 'No se han incorporado comparables: el método de comparación queda no comprobado.' });

    ensureSpace(doc, 125); // titular junto a la primera hipótesis
    heading(doc, 'Hipótesis, trazabilidad y revisión');
    const notes = [
      ['Cultivos y aprovechamientos', data.cultivationNotes
        || 'No se han consignado rendimientos o datos económicos de cultivos. La información catastral de subparcelas se conserva en el análisis vinculado.'],
      ['Mejoras e instalaciones', data.improvementsDescription || 'No se han descrito mejoras o instalaciones adicionales.'],
      ['Reservas y afecciones', data.reservesNotes || 'No se han consignado reservas o afecciones adicionales.'],
      ['Observaciones y limitaciones', data.assumptions || 'No se han consignado hipótesis ni observaciones adicionales.'],
      ['Reglas de cálculo',
        'Comparación homogeneizada (testigos): unitario ajustado = precio unitario × producto de coeficientes de homogeneización '
        + '(superficie, acceso, agua, cultivo/estado, pendiente, distancia/ubicación y fecha; todo coeficiente distinto de 1 exige justificación escrita visible en la tabla) '
        + '× factor temporal, que solo se aplica con índice declarado con fuente y fecha base (sin índice, factor 1). '
        + 'El valor unitario propuesto es la media ponderada homogeneizada de los testigos incluidos, con pesos normalizados '
        + '(verificación × antigüedad × distancia × similitud); se consignan mediana, cuartiles e IQR, y los atípicos '
        + '(desviación de la mediana por encima del umbral declarado) se marcan y siguen incluidos salvo exclusión manual motivada. '
        + 'El total indicativo es esa media ponderada por la superficie de referencia etiquetada. '
        + 'Si además consta la comparación de la hoja clásica heredada, es otra cosa: comparables verificados con ajuste porcentual declarado '
        + 'promediados aritméticamente, sin coeficientes ni pesos; no debe confundirse con la homogeneizada. '
        + 'Capitalización: renta neta por partidas anualizadas (ingresos menos gastos y vacancia/riesgo, con procedencia), o renta declarada, '
        + 'o media por campaña de presupuestos de cultivo verificados (ingresos más ayudas menos costes); '
        + 'valor = renta neta / tasa solo como perpetuidad con hipótesis de renta constante declarada, renta positiva y tasa declarada con fuente, '
        + 'con sensibilidad sobre la tasa; si constan flujos, VAN = suma de flujo de cada año descontado a la tasa de descuento declarada '
        + 'más residual descontado. La capitalización arrendaticia de la hoja clásica, si consta, es renta anual / tasa. '
        + 'Coste por elementos: cada elemento vale cantidad × coste unitario × (1 - mínimo(edad/vida útil, 1)) × factor de estado + residual '
        + '(o la depreciación declarada si se aporta), con fuente de coste y factor de estado distinto de 1 justificado; '
        + 'el total suma mejoras depreciadas y suelo declarado por separado, y sin suelo declarado no hay total. '
        + 'El coste global de la hoja clásica, si consta, es (reposición + mejoras) × (1 - depreciación). '
        + 'Ningún coeficiente es automático: sin justificación consignada no se aplica ajuste alguno.'],
      ['Alcance', 'Este documento es una hoja de cálculo y documentación técnica. No constituye una tasación homologada ni certificación administrativa. '
        + 'La aplicación no verifica la realidad de los precios, transacciones, rentas o costes aportados. '
        + 'El valor adoptado es una decisión manual que debe ser justificada y revisada por un técnico competente. '
        + 'La referencia catastral por sí sola no determina el valor de mercado.'],
      ['Conclusión y pendientes', [
        methodCount ? `Confirmado: ${pluralEs(methodCount, 'método')} con resultado en esta hoja.` : 'No comprobado: ningún método ha producido resultado.',
        list(comparables).length ? `${pluralEs(list(comparables).length, 'comparable')} incorporado(s), con su estado de verificación.` : 'No comprobado: sin comparables incorporados.',
        inspectionDate ? `Inspección consignada el ${formatEsDate(inspectionDate)}.` : 'No consta inspección ni visita; no se ha comprobado la realidad física de la finca.',
        staleData ? `Pendiente: actualizar las fuentes consultadas el ${formatEsDate(newestSource)} antes de usar la hoja para una finalidad actual.` : 'Pendiente: revisar hipótesis y evidencias antes de adoptar el valor.',
      ].join(' ')],
    ];
    for (const [title, text] of notes) {
      ensureSpace(doc, 64);
      paragraph(doc, title.toUpperCase(), { size: 8.5, bold: true, gap: 0.15 });
      paragraph(doc, text, { size: 8.5, color: C.muted, gap: 0.7 });
    }

    heading(doc, 'Conclusión, alcance y firma');
    paragraph(doc, `Finalidad: ${finalidadEtiqueta || 'no indicada'}. Alcance: ${alcance} `
      + (salida?.cee?.conclusion ? `CEE: ${salida.cee.conclusion} ` : '')
      + `Plantilla ${plantillaEval.titulo} v${plantillaEval.version}, completitud de plantilla ${plantillaEval.etiquetaEstado} `
      + `(completitud según requisitos, no emisión; estado de la hoja: ${estadoHoja}${hojaEnBorrador ? ', no emitida' : ''})`
      + (plantillaEval.bloqueos.length ? `. Bloqueos: ${plantillaEval.bloqueos.join(' ')}` : '.')
      + (adoptedValue != null
        ? ` Valor adoptado manual que se concluye: ${eur(adoptedValue)} (el mismo de portada y reconciliación).`
        : ' Sin valor adoptado manual concluido.'),
    { size: 8.5, color: C.muted });
    renderFirma(doc, firma);

    heading(doc, 'Extractos y anexos de fuente',
      'Anexos documentales conservados y enlaces a los organismos emisores. '
      + 'Solo se llama «original» a un documento oficial íntegro. '
      + '(Denominación anterior: «Documentación original y fuentes oficiales».)');
    if (annexes.duplicates.length) {
      paragraph(doc, `Se ha retirado ${pluralEs(annexes.duplicates.length, 'anexo duplicado')} `
        + `(${annexes.duplicates.map(item => item.reason).join('; ')}). Se conserva una sola copia por fuente y consulta.`,
      { size: 8.5, color: C.amber });
    }
    if (annexes.documents.length) {
      for (const item of annexes.documents) {
        ensureSpace(doc, 96);
        paragraph(doc, item.title || item.fileName || 'Documento de fuente', { size: 9, bold: true, gap: 0.12 });
        paragraph(doc, item.documentKind === 'official_original'
          ? 'ORIGINAL OFICIAL CONSERVADO'
          : 'EXTRACTO TÉCNICO DERIVADO · NO ES EL ORIGINAL OFICIAL',
        { size: 7.5, bold: true, color: C.amber, gap: 0.12 });
        paragraph(doc, `${item.sourceName || 'Fuente no indicada'} · ${item.fileName || 'archivo no disponible'}`
          + ` · ${item.byteLength == null ? 'tamaño no disponible' : `${fmt(item.byteLength, 0)} bytes`}`
          + `${item.accessedAt ? ` · Consulta: ${formatEsDateTime(item.accessedAt)}` : ' · Fecha de consulta no consta'}`,
        { size: 8, color: C.muted, gap: 0.12 });
        if (item.campaign || item.datasetDate) {
          paragraph(doc, `${item.campaign ? `Campaña: ${item.campaign}` : 'Campaña no consta'}`
            + `${item.datasetDate ? ` · Fecha de distribución: ${item.datasetDate}` : ''}`,
          { size: 8, color: C.muted, gap: 0.12 });
        }
        paragraph(doc, item.license || item.attribution
          ? [item.license, item.attribution].filter(Boolean).join(' · ')
          : 'Licencia/atribución: no consta en los datos guardados (pendiente de verificar); no se afirma licencia libre.',
        { size: 8, color: C.muted, gap: 0.12 });
        if (item.sha256 && isSourceDocumentAccessible(item)) {
          paragraph(doc, `SHA-256: ${item.sha256} (archivo conservado en el centro documental del expediente, descargable por usuario autorizado).`,
            { size: 7.5, color: C.muted, gap: 0.12 });
        } else if (item.sha256) {
          paragraph(doc, 'Huella no citada como evidencia: el archivo no consta accesible desde este PDF ni desde el expediente.',
            { size: 8, color: C.amber, gap: 0.12 });
        }
        const sourceLink = item.documentKind === 'official_original' ? item.sourceUrl : item.officialUrl;
        if (sourceLink && isLinkAllowedForTerritory(sourceLink, { province: primary.province, reference: row.reference_catastral })) {
          linkLine(doc, item.documentKind === 'official_original'
            ? 'Descargar original oficial FEGA (archivo oficial enlazado)'
            : describeSourceDocumentLink(item), sourceLink);
        } else if (sourceLink) {
          paragraph(doc, 'Enlace de fuente omitido: no supera la validación para esta parcela '
            + '(destino de otra comunidad autónoma, esquema no seguro o enlace con credenciales).',
          { size: 8, color: C.amber, gap: 0.2 });
        }
        doc.moveDown(0.35);
      }
    } else {
      paragraph(doc, 'No se ha conservado ningún extracto SIGPAC descargable para este análisis.',
        { size: 8.5, color: C.muted });
    }
    for (const warning of list(analysisData.sourceDocumentWarnings)) {
      paragraph(doc, warning, { size: 8, color: C.amber, gap: 0.25 });
    }

    const graphicalPdfLinks = [...new Set(list(analysisData.sigpac?.recintos)
      .map(item => item.sigpacReference || item.reference).filter(Boolean))]
      .map(recintoReference => ({ reference: recintoReference, url: buildSigpacGraphicalPdfUrl(recintoReference) }))
      .filter(item => item.url);
    if (graphicalPdfLinks.length) {
      ensureSpace(doc, 80);
      paragraph(doc, 'SALIDAS GRÁFICAS OFICIALES SIGPAC (PDF)', { size: 8.5, bold: true, gap: 0.15 });
      paragraph(doc, 'El FEGA genera la salida gráfica y alfanumérica oficial de cada recinto al abrir el enlace. '
        + 'El PDF procede directamente del servicio SIGPAC.',
      { size: 8, color: C.muted, gap: 0.3 });
      for (const item of graphicalPdfLinks.slice(0, 40)) {
        ensureSpace(doc, 34);
        paragraph(doc, `Recinto ${item.reference}`, { size: 8, bold: true, gap: 0.05 });
        linkLine(doc, 'Generar / descargar salida gráfica oficial en PDF (FEGA, sigpac-hubcloud.es)', item.url);
      }
      if (graphicalPdfLinks.length > 40) {
        paragraph(doc, `Se muestran 40 de ${fmt(graphicalPdfLinks.length, 0)} recintos.`, { size: 8, color: C.muted });
      }
    }

    ensureSpace(doc, 64);
    paragraph(doc, 'PORTALES Y DESCARGAS OFICIALES', { size: 8.5, bold: true, gap: 0.15 });
    paragraph(doc, territory.community
      ? `Recursos nacionales y de ${territory.community}; nunca de otra comunidad autónoma. Cada enlace anuncia si es descarga, visor o portal genérico.`
      : 'Provincia no consta: solo recursos nacionales. Cada enlace anuncia si es descarga, visor o portal genérico.',
    { size: 8.5, color: C.muted, gap: 0.35 });
    for (const resource of officialResourcesFor({ province: primary.province, reference: row.reference_catastral })) {
      ensureSpace(doc, 50);
      paragraph(doc, `${resource.category} · ${resource.title}`, { size: 8.5, bold: true, gap: 0.08 });
      linkLine(doc, describeResourceDestination(resource), resource.url);
      paragraph(doc, `${resource.publisher} · Formatos: ${list(resource.formats).join(', ') || 'no indicados'}. ${resource.note || ''}`,
        { size: 8, color: C.muted, gap: 0.18 });
    }

    ensureSpace(doc, 54);
    paragraph(doc, 'AUTENTICIDAD', { size: 8.5, bold: true, gap: 0.08 });
    paragraph(doc, 'Un extracto GeoJSON generado por la plataforma no es un original oficial ni una certificación. '
      + 'SIGPAC publica principalmente cartografía y datos geográficos por campaña; no debe suponerse que exista un PDF oficial individual para cada recinto. '
      + 'La consulta descriptiva y gráfica libre de Catastro no es una certificación. '
      + 'Las certificaciones protegidas solo pueden obtenerse por los canales autorizados.',
    { size: 7.5, color: C.muted, gap: 0.2 });

    stampFooters(doc, `INFORME DE VALORACIÓN AGRARIA · TRAZABILIDAD DE EVIDENCIAS${informeId ? ` · ${informeId}` : ''}`);
    doc.end();
  });
}
