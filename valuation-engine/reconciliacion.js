// T16. Reconciliación de métodos y valor adoptado exclusivamente manual.
// Ningún promedio rellena el adoptado; si un método cambia tras adoptar, la
// adopción queda pendiente de revisión sin modificar su importe.
import { errorValidacion, congelarProfundo } from './testigos.js';

const texto = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
const numero = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
export const METODOS_RECONCILIACION = Object.freeze(['comparacion', 'capitalizacion', 'coste']);
const ESTADOS = { calculado: 'calculado', aplicado: 'calculado', provisional: 'provisional', no_disponible: 'no_disponible', no_aplica: 'no_aplica', no_aplicado: 'no_aplica' };

function estable(valor) {
  if (Array.isArray(valor)) return `[${valor.map(estable).join(',')}]`;
  if (valor && typeof valor === 'object') {
    return `{${Object.keys(valor).sort().map((k) => `${JSON.stringify(k)}:${estable(valor[k])}`).join(',')}}`;
  }
  return JSON.stringify(valor) ?? 'null';
}

/** Huella determinista (FNV-1a) de entradas/resultados, para detectar cambios. */
export function firmaEntradas(valor) {
  const cadena = estable(valor);
  let hash = 0x811c9dc5;
  for (let i = 0; i < cadena.length; i += 1) {
    hash ^= cadena.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `fnv1a:${hash.toString(16).padStart(8, '0')}:${cadena.length}`;
}

function normalizarMetodos(entrada) {
  const lista = Array.isArray(entrada)
    ? entrada.map((m) => [m.metodo, m])
    : Object.entries(entrada || {});
  const porMetodo = new Map(lista.filter(([k]) => METODOS_RECONCILIACION.includes(k)));
  return METODOS_RECONCILIACION.map((metodo) => {
    const m = porMetodo.get(metodo);
    if (!m) {
      return { metodo, estado: 'no_disponible', motivo: 'Método no aportado.', valorTotal: null, valorUnitario: null, superficieM2: null, fechaDatos: null, hipotesis: null, confianza: null, firma: firmaEntradas(null) };
    }
    const valorTotal = numero(m.valorTotal ?? m.valor ?? m.valorTotalIndicativo);
    let estado = ESTADOS[texto(m.estado)?.toLowerCase().replace(/[\s-]+/g, '_')] || null;
    if (!estado) estado = valorTotal !== null ? 'calculado' : 'no_disponible';
    const superficieM2 = numero(m.superficieM2 ?? m.superficieReferencia?.m2 ?? m.superficieAdoptada?.m2);
    const valorUnitario = numero(m.valorUnitario ?? m.valorUnitarioPropuesto)
      ?? (valorTotal !== null && superficieM2 > 0 ? valorTotal / superficieM2 : null);
    return {
      metodo, estado,
      motivo: texto(m.motivo),
      valorTotal: ['calculado', 'provisional'].includes(estado) ? valorTotal : null,
      valorUnitario: ['calculado', 'provisional'].includes(estado) ? valorUnitario : null,
      superficieM2, fechaDatos: texto(m.fechaDatos ?? m.fechaValoracion),
      hipotesis: texto(m.hipotesis), confianza: texto(m.confianza),
      // La firma cubre entradas si se aportan; si no, el resultado declarado.
      firma: firmaEntradas(m.entradas ?? { estado, valorTotal, valorUnitario, superficieM2 }),
    };
  });
}

export function firmaMetodos(metodos) {
  return firmaEntradas(normalizarMetodos(metodos).map((m) => [m.metodo, m.estado, m.firma]));
}

function superficieReferenciaDe(adopcion) {
  const m2 = numero(adopcion?.superficieReferencia?.m2 ?? adopcion?.superficieReferenciaM2 ?? adopcion?.superficieM2);
  if (m2 === null || m2 <= 0) return null;
  return { m2, etiqueta: texto(adopcion?.superficieReferencia?.etiqueta ?? adopcion?.etiquetaSuperficie) || 'superficie de referencia sin etiqueta de origen' };
}

function validarAdopcion(adopcion) {
  const importe = numero(adopcion?.importe ?? adopcion?.valorAdoptado);
  const justificacion = texto(adopcion?.justificacion);
  if (importe === null || importe <= 0) throw errorValidacion('El valor adoptado manual requiere importe > 0 introducido por el tasador.');
  if (!justificacion) throw errorValidacion('El valor adoptado manual requiere justificación escrita obligatoria.');
  return { importe, justificacion };
}

/**
 * Crea la adopción manual (congelada) ligada a la firma actual de los métodos.
 * Es la única vía de fijar valorAdoptado: importe y justificación del tasador.
 */
export function adoptarValor({ importe, justificacion, fecha, superficieReferencia, superficieReferenciaM2, etiquetaSuperficie, moneda = 'EUR', redondeo = null, metodos } = {}) {
  const validada = validarAdopcion({ importe, justificacion });
  if (texto(moneda)?.toUpperCase() !== 'EUR') throw errorValidacion('Moneda del valor adoptado: solo EUR.');
  const superficie = superficieReferenciaDe({ superficieReferencia, superficieReferenciaM2, etiquetaSuperficie });
  return congelarProfundo({
    importe: validada.importe, justificacion: validada.justificacion,
    fecha: texto(fecha), moneda: 'EUR', superficieReferencia: superficie,
    valorUnitarioAdoptado: superficie ? validada.importe / superficie.m2 : null,
    redondeo, firmaMetodosAlAdoptar: metodos ? firmaMetodos(metodos) : null,
    origen: 'manual',
  });
}

/** ¿Cambió algún método desde la adopción? No toca el importe. */
export function revisarAdopcion(adopcion, metodos) {
  if (!adopcion) return { hayAdopcion: false, adopcionPendienteRevision: false, firmaActual: firmaMetodos(metodos) };
  const firmaActual = firmaMetodos(metodos);
  const firmaAlAdoptar = adopcion.firmaMetodosAlAdoptar ?? adopcion.firmaMetodos ?? null;
  return {
    hayAdopcion: true,
    adopcionPendienteRevision: firmaAlAdoptar !== null && firmaAlAdoptar !== firmaActual,
    firmaAlAdoptar, firmaActual,
    importeAdoptado: numero(adopcion.importe),
  };
}

/**
 * Entrada: { metodos:{comparacion,capitalizacion,coste} | [{metodo,...}],
 *   valorAdoptado:{importe,justificacion,fecha,superficieReferencia,
 *     firmaMetodosAlAdoptar} | null, umbralDivergenciaPct = 30 }
 * Cada método: {estado calculado|provisional|no_disponible|no_aplica, motivo,
 *   valorTotal, valorUnitario, superficieM2, fechaDatos, hipotesis, confianza,
 *   entradas (para la firma)}.
 */
export function reconciliar(input = {}) {
  const metodos = normalizarMetodos(input.metodos);
  const umbralDivergenciaPct = numero(input.umbralDivergenciaPct) ?? 30;
  const avisos = [];
  const bloqueosCierre = [];

  for (const m of metodos) {
    if (m.estado === 'no_aplica' && !m.motivo) bloqueosCierre.push(`Método ${m.metodo} marcado no aplica sin motivo.`);
    if (m.estado === 'provisional') avisos.push(`Método ${m.metodo} provisional (datos incompletos)${m.motivo ? `: ${m.motivo}` : ''}.`);
    if (['calculado', 'provisional'].includes(m.estado) && m.valorTotal === null) {
      bloqueosCierre.push(`Método ${m.metodo} ${m.estado} sin valor total: estado incoherente.`);
    }
  }

  const conValor = metodos.filter((m) => m.valorTotal !== null && m.valorTotal > 0);
  const valores = conValor.map((m) => m.valorTotal);
  const rango = valores.length ? {
    minimo: Math.min(...valores), maximo: Math.max(...valores),
    amplitud: Math.max(...valores) - Math.min(...valores),
    dispersionPctSobreMinimo: ((Math.max(...valores) - Math.min(...valores)) / Math.min(...valores)) * 100,
    ratioMaxMin: Math.max(...valores) / Math.min(...valores),
    nMetodosConValor: valores.length,
  } : null;
  const divergencia = rango !== null && valores.length > 1 && rango.dispersionPctSobreMinimo > umbralDivergenciaPct;
  if (divergencia) avisos.push(`Divergencia entre métodos: dispersión ${rango.dispersionPctSobreMinimo.toFixed(1)} % sobre el mínimo (> ${umbralDivergenciaPct} %); justificar la jerarquía, no promediar a ciegas.`);
  if (!valores.length) avisos.push('Ningún método aporta valor: no hay rango ni media de referencia.');

  // Media solo como referencia etiquetada; jamás rellena el adoptado.
  const mediaReferencia = valores.length ? {
    importe: valores.reduce((s, v) => s + v, 0) / valores.length,
    etiqueta: 'media de referencia entre métodos (NO adoptada; el valor adoptado es manual)',
    esValorAdoptado: false,
  } : null;

  let valorAdoptado = null;
  let adopcionPendienteRevision = false;
  if (input.valorAdoptado) {
    const { importe, justificacion } = validarAdopcion(input.valorAdoptado);
    const superficie = superficieReferenciaDe(input.valorAdoptado);
    const revision = revisarAdopcion(input.valorAdoptado, input.metodos);
    adopcionPendienteRevision = revision.adopcionPendienteRevision;
    valorAdoptado = {
      importe, justificacion, fecha: texto(input.valorAdoptado.fecha),
      moneda: 'EUR', superficieReferencia: superficie,
      valorUnitarioAdoptado: superficie ? importe / superficie.m2 : null,
      redondeo: input.valorAdoptado.redondeo ?? null,
      firmaMetodosAlAdoptar: input.valorAdoptado.firmaMetodosAlAdoptar ?? null,
      origen: 'manual',
    };
    const palabras = justificacion.split(/\s+/).filter(Boolean).length;
    if (justificacion.length < 20 || palabras < 4) {
      bloqueosCierre.push('Justificación del valor adoptado demasiado breve/genérica para cerrar (cita testigos, renta, coste, afecciones o limitaciones).');
    }
    if (!valorAdoptado.fecha) bloqueosCierre.push('Valor adoptado sin fecha de adopción.');
    if (!superficie) bloqueosCierre.push('Valor adoptado sin superficie de referencia: no se puede dar unitario adoptado.');
    if (adopcionPendienteRevision) {
      bloqueosCierre.push('Un método cambió tras adoptar: adopción pendiente de revisión (el importe no se ha modificado solo).');
      avisos.push('Adopción pendiente de revisión: revisar y, si procede, volver a adoptar manualmente.');
    }
    if (rango && (importe < rango.minimo || importe > rango.maximo)) {
      avisos.push('Valor adoptado fuera del rango de métodos: puede mantenerse solo con la justificación escrita que lo explique.');
    }
  } else {
    bloqueosCierre.push('Falta el valor adoptado manual con justificación: ningún promedio lo rellena.');
  }

  return {
    metodos, rango, dispersion: rango, divergencia, umbralDivergenciaPct,
    mediaReferencia, valorAdoptado, adopcionPendienteRevision,
    firmaMetodosActual: firmaMetodos(input.metodos),
    avisos, bloqueosCierre, puedeCerrar: bloqueosCierre.length === 0,
  };
}
