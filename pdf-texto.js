// Extractor mínimo de texto por página de los PDF generados (pdfkit),
// sin dependencias: infla los streams y lee las operaciones TJ y las
// posiciones Tm. Lo usan la aceptación T20 y los tests de paginación T01.
import { inflateSync } from 'node:zlib';

const CP1252 = { 0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡',
  0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’',
  0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š',
  0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ' };
const decodeBytes = (buffer) => [...buffer]
  .map(byte => CP1252[byte] || String.fromCharCode(byte)).join('');

export function extraerPaginasPdf(pdf) {
  const raw = Buffer.isBuffer(pdf) ? pdf.toString('latin1') : String(pdf);
  const pageCount = (raw.match(/\/Type\s*\/Page[^s]/g) || []).length;
  const pages = [];
  const posiciones = [];
  // Recorte por /Length exacto del diccionario: buscar «endstream» con
  // regex se come el último byte comprimido cuando es \r o \n, el inflate
  // falla y una página con texto parecía en blanco.
  const streams = [...raw.matchAll(/\/Length (\d+)[^>]*>>\s*stream\r?\n/g)]
    .map(match => raw.slice(match.index + match[0].length,
      match.index + match[0].length + Number(match[1])));
  const candidatos = streams.length ? streams
    : [...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map(match => match[1]);
  for (const candidato of candidatos) {
    let content;
    try { content = inflateSync(Buffer.from(candidato, 'latin1')).toString('latin1'); }
    catch { continue; }
    // Solo streams de contenido: operadores de texto reales y texto
    // imprimible. El XObject de la ortofoto también infla y puede contener
    // los bytes «BT» por azar; sin este filtro se colaba como página basura.
    if (!content.includes('BT') || !content.includes(' TJ') || !content.includes(' Tm')
      || !content.includes(' Tf')) continue;
    const imprimibles = [...content].filter(c => c >= ' ' && c <= '~' || '\n\r\t'.includes(c)).length;
    if (imprimibles / content.length < 0.9) continue;
    const lines = [];
    const pagePosiciones = [];
    let posicion = null;
    for (const token of content.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm|\[([\s\S]*?)\]\s*TJ/g)) {
      if (token[1] !== undefined) { posicion = { x: Number(token[1]), y: Number(token[2]) }; continue; }
      const fragments = [];
      for (const hex of token[3].matchAll(/<([0-9a-fA-F\s]+)>/g)) {
        const clean = hex[1].replace(/\s/g, '');
        if (clean.length % 2 === 0 && clean.length >= 2) {
          fragments.push(decodeBytes(Buffer.from(clean, 'hex')));
        }
      }
      if (fragments.length) {
        lines.push(fragments.join(''));
        if (posicion) pagePosiciones.push({ ...posicion, texto: fragments.join('') });
      }
    }
    pages.push(lines.join(' ').replace(/\s+/g, ' ').trim());
    posiciones.push(pagePosiciones);
  }
  const uris = [...raw.matchAll(/\/URI\s*\(([^)]*)\)/g)].map(match => match[1]);
  return { pageCount, pages, posiciones, uris, text: pages.join('\n'), raw };
}

// Verificación estructural T01/T20: páginas reales, numeración completa y
// ninguna página en blanco o solo con pie. Devuelve lista de fallos.
export function verificarPdf(pdf, { etiqueta = 'PDF' } = {}) {
  const { pageCount, pages, uris, text } = extraerPaginasPdf(pdf);
  const fallos = [];
  if (!(pageCount > 0)) fallos.push(`${etiqueta}: sin páginas`);
  if (pages.length !== pageCount) {
    fallos.push(`${etiqueta}: streams de texto (${pages.length}) != páginas (${pageCount}); posible página sin texto o pie que creó página extra`);
  }
  pages.forEach((page, index) => {
    if (!new RegExp(`Página ${index + 1} de ${pageCount}\\b`).test(page)) {
      fallos.push(`${etiqueta}: numeración incorrecta en página ${index + 1}`);
    }
    const body = page
      .replace(/DOSSIER AGRARIO · DATOS Y FUENTES IDENTIFICADOS( · \S+)?/g, '')
      .replace(/INFORME DE VALORACIÓN AGRARIA · TRAZABILIDAD DE EVIDENCIAS( · \S+)?/g, '')
      .replace(/HOJA DE VALORACIÓN AGRARIA · DOCUMENTO DE TRABAJO CON TRAZABILIDAD DE EVIDENCIAS/g, '')
      .replace(/Página \d+ de \d+/g, '');
    if (body.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]/g, '').length <= 40) {
      fallos.push(`${etiqueta}: página ${index + 1} en blanco o solo con pie`);
    }
  });
  if (/\b(?:ok|Ok|oK)\b/.test(text)) fallos.push(`${etiqueta}: «ok» visible como estado`);
  return { pageCount, pages, uris, text, fallos };
}

// Verificador de aceptación T19/T20: caza defectos de presentación en un PDF
// ya generado (páginas en blanco/solo pie, numeración alterada, texto fuera
// de márgenes, enlaces de otra comunidad, valor/testigos en un dossier sin
// valor, ausencia general de afecciones, firma digital prometida y cifras
// esperadas/prohibidas UI≠PDF). Devuelve [{codigo, detalle}]; vacío = sin
// defectos detectados por este verificador (no sustituye revisión visual).
export function detectarDefectosAceptacion(pdf, {
  provincia = null, dossierSinValor = false,
  textosEsperados = [], textosProhibidos = [],
} = {}) {
  const defectos = [];
  const { fallos, text, uris } = verificarPdf(pdf, { etiqueta: 'aceptación' });
  for (const fallo of fallos) {
    const codigo = /en blanco o solo con pie/.test(fallo) ? 'pagina_en_blanco_o_solo_pie'
      : /numeración incorrecta/.test(fallo) ? 'numeracion_incorrecta'
      : /streams de texto/.test(fallo) ? 'pagina_sin_texto_o_pie_extra'
      : /«ok» visible/.test(fallo) ? 'ok_visible_como_estado'
      : 'estructura_pdf';
    defectos.push({ codigo, detalle: fallo });
  }
  const { posiciones, pages, pageCount } = extraerPaginasPdf(pdf);
  // Última página casi vacía: solo una nota corta de cierre (p. ej. la de
  // autenticidad) tras un salto evitable. Se mide el cuerpo sin pie:
  // pocos caracteres y poca altura ocupada (y crece hacia arriba; el pie
  // queda por debajo de y=70). Una página final con contenido real supera
  // ambos umbrales con margen.
  if (pageCount > 1 && pages.length === pageCount) {
    const ultima = pages[pageCount - 1]
      .replace(/DOSSIER AGRARIO · DATOS Y FUENTES IDENTIFICADOS( · \S+)?/g, '')
      .replace(/INFORME DE VALORACIÓN AGRARIA · TRAZABILIDAD DE EVIDENCIAS( · \S+)?/g, '')
      .replace(/HOJA DE VALORACIÓN AGRARIA · DOCUMENTO DE TRABAJO CON TRAZABILIDAD DE EVIDENCIAS/g, '')
      .replace(/Página \d+ de \d+/g, '');
    const caracteres = ultima.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]/g, '').length;
    const ys = (posiciones[pageCount - 1] || []).map(pos => pos.y).filter(y => y > 70);
    const altoOcupado = ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
    if (caracteres < 700 && altoOcupado < 100) {
      defectos.push({
        codigo: 'ultima_pagina_casi_vacia',
        detalle: `última página (${pageCount}) casi vacía: ${caracteres} caracteres de cuerpo en ${Math.round(altoOcupado)} pt de alto; probable nota corta empujada por una reserva de espacio excesiva`,
      });
    }
  }
  posiciones.forEach((pagina, indice) => {
    for (const pos of pagina) {
      if (pos.x < 35 || pos.x > 565 || pos.y < 15 || pos.y > 835) {
        defectos.push({
          codigo: 'texto_fuera_de_margenes',
          detalle: `página ${indice + 1}: texto en x=${pos.x} y=${pos.y} «${String(pos.texto).slice(0, 40)}»`,
        });
      }
    }
  });
  if (/valladolid|castilla/i.test(String(provincia || ''))
    && (/andaluc/i.test(text) || uris.some(uri => /andaluc/i.test(uri)))) {
    defectos.push({ codigo: 'enlace_otra_comunidad', detalle: 'texto o URI de Andalucía en documento de Valladolid/Castilla y León' });
  }
  if (dossierSinValor && (/VALOR ADOPTADO/.test(text)
    || /valor adoptado[:\s]+[\d.]/i.test(text)
    || /testigos? de (mercado|comparaci)/i.test(text)
    || /renta neta de [\d.]+ ?€/i.test(text))) {
    defectos.push({ codigo: 'valor_en_dossier_sin_valor', detalle: 'panel de adopción, testigos o renta en un dossier que no debe contener valor' });
  }
  if (/(^|\.\s)Sin afecciones\b|carece de afecciones|no existen afecciones|libre de afecciones/i.test(text)) {
    defectos.push({ codigo: 'ausencia_general_afecciones', detalle: 'se afirma ausencia general de afecciones; solo cabe «sin intersección detectada en las capas comprobadas: [lista]»' });
  }
  if (/firmado digitalmente|firma digital (criptográfica )?(válida|verificable)|certificado digital (válido|verificable)/i.test(text)) {
    defectos.push({ codigo: 'firma_digital_prometida', detalle: 'se presenta el bloque impreso como firma digital criptográfica, que no existe' });
  }
  for (const esperado of textosEsperados) {
    const patron = esperado instanceof RegExp ? esperado : new RegExp(String(esperado).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!patron.test(text)) {
      defectos.push({ codigo: 'cifra_o_texto_esperado_ausente', detalle: `no aparece «${esperado}» (posible UI≠PDF o cifra alterada)` });
    }
  }
  for (const prohibido of textosProhibidos) {
    const patron = prohibido instanceof RegExp ? prohibido : new RegExp(String(prohibido).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    if (patron.test(text)) {
      defectos.push({ codigo: 'texto_prohibido_presente', detalle: `aparece texto prohibido «${prohibido}»` });
    }
  }
  return defectos;
}
