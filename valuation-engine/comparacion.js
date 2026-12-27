// T12/T13. Comparación homogeneizada: coeficientes justificados, ajuste
// temporal solo con índice declarado, pesos transparentes, estadística y
// tabla auditable. Cálculo puro; el valor adoptado NUNCA sale de aquí.
import { normalizarTestigo, completitudTestigo, mostrarDato, errorValidacion } from './testigos.js';

export const FACTORES_HOMOGENEIZACION = Object.freeze([
  'superficie', 'acceso', 'agua', 'cultivoEstado', 'pendiente', 'distanciaUbicacion', 'fecha',
]);
const ALIAS_FACTOR = {
  cultivo: 'cultivoEstado', estado: 'cultivoEstado', cultivo_estado: 'cultivoEstado',
  distancia: 'distanciaUbicacion', ubicacion: 'distanciaUbicacion', distancia_ubicacion: 'distanciaUbicacion',
};
export const FACTOR_VERIFICACION = Object.freeze({
  verificada_documental: 1, contrastada: 0.8, declarada: 0.6, oferta_sin_verificar: 0.4,
});
export const FORMULA_PESO = 'peso bruto = verificación × antigüedad × distancia × similitud; '
  + 'antigüedad = 1/(1+meses/24); distancia = 1/(1+km/10) (sin distancia: neutro 1, no calculado); '
  + 'similitud = media geométrica 0–1 (sin puntuaciones: 1, no puntuada); '
  + 'peso normalizado = peso bruto / suma de pesos brutos de los testigos incluidos.';
export const METODO_CUARTILES = 'Interpolación lineal tipo 7 (posición (n−1)·p sobre unitarios ajustados ordenados de incluidos; equivale a PERCENTILE.INC).';

const texto = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
const numero = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Factor temporal: solo con índice declarado completo; si no, 1 «sin ajuste». */
export function factorTemporal(indice) {
  if (!indice) return { factor: 1, aplicado: false, etiqueta: 'sin ajuste temporal', indice: null };
  const indiceBase = numero(indice.indiceBase);
  const indiceValoracion = numero(indice.indiceValoracion);
  const fuente = texto(indice.fuente);
  const fechaBase = texto(indice.fechaBase);
  if (!fuente || !fechaBase || indiceBase === null || indiceBase <= 0 || indiceValoracion === null || indiceValoracion <= 0) {
    throw errorValidacion('Índice temporal incompleto: se requieren fuente, fechaBase, indiceBase > 0 e indiceValoracion > 0; sin eso no hay ajuste temporal.');
  }
  return {
    factor: indiceValoracion / indiceBase,
    aplicado: true,
    etiqueta: `ajuste temporal ${indiceValoracion}/${indiceBase} (${fuente}, base ${fechaBase})`,
    indice: { fuente, fechaBase, indiceBase, indiceValoracion },
  };
}

function normalizarCoeficientes(entrada, justificaciones, idTestigo, errores) {
  const coeficientes = {};
  const crudos = {};
  for (const [clave, valor] of Object.entries(entrada?.coeficientes || {})) {
    crudos[ALIAS_FACTOR[clave] || clave] = valor;
  }
  for (const factor of FACTORES_HOMOGENEIZACION) {
    const crudo = crudos[factor];
    let valor = 1;
    let justificacion = texto(justificaciones?.[factor]) || texto(justificaciones?.[Object.keys(ALIAS_FACTOR).find((a) => ALIAS_FACTOR[a] === factor)]);
    if (crudo !== undefined && crudo !== null) {
      if (typeof crudo === 'object') {
        valor = numero(crudo.valor ?? crudo.coeficiente);
        justificacion = texto(crudo.justificacion) || justificacion;
      } else {
        valor = numero(crudo);
      }
    }
    if (valor === null || valor <= 0) {
      errores.push(`Testigo ${idTestigo}: coeficiente «${factor}» debe ser un número > 0.`);
      valor = 1;
    } else if (valor !== 1 && !justificacion) {
      errores.push(`Testigo ${idTestigo}: coeficiente «${factor}» = ${valor} ≠ 1,00 sin justificación escrita.`);
    }
    coeficientes[factor] = { valor, justificacion: valor === 1 ? justificacion : justificacion };
  }
  for (const clave of Object.keys(crudos)) {
    if (!FACTORES_HOMOGENEIZACION.includes(clave)) errores.push(`Testigo ${idTestigo}: factor de homogeneización no reconocido «${clave}».`);
  }
  return coeficientes;
}

/** Meses de calendario entre dos fechas AAAA-MM-DD (fracción por días/30,4375). */
export function mesesEntre(fecha, fechaValoracion) {
  const [a1, m1, d1] = fecha.split('-').map(Number);
  const [a2, m2, d2] = fechaValoracion.split('-').map(Number);
  return (a2 - a1) * 12 + (m2 - m1) + (d2 - d1) / 30.4375;
}

function similitud(entrada, idTestigo, errores) {
  const cruda = entrada.similitud ?? entrada.similitudPuntuaciones;
  if (cruda === null || cruda === undefined) return { valor: 1, puntuada: false, puntuaciones: null };
  const puntuaciones = typeof cruda === 'number' ? { general: cruda } : { ...cruda };
  const valores = Object.values(puntuaciones).map(numero);
  if (!valores.length || valores.some((v) => v === null || v < 0 || v > 1)) {
    errores.push(`Testigo ${idTestigo}: puntuaciones de similitud deben estar entre 0 y 1.`);
    return { valor: 1, puntuada: false, puntuaciones };
  }
  const valor = valores.some((v) => v === 0)
    ? 0
    : Math.exp(valores.reduce((s, v) => s + Math.log(v), 0) / valores.length);
  return { valor, puntuada: true, puntuaciones };
}

/** Mediana/cuartiles (tipo 7) sobre valores ya ordenables. */
export function estadisticas(valores) {
  const ordenados = [...valores].sort((a, b) => a - b);
  const n = ordenados.length;
  if (!n) return { n: 0, minimo: null, maximo: null, mediana: null, q1: null, q3: null, iqr: null };
  const cuantil = (p) => {
    const pos = (n - 1) * p;
    const base = Math.floor(pos);
    const resto = pos - base;
    return ordenados[base] + resto * ((ordenados[base + 1] ?? ordenados[base]) - ordenados[base]);
  };
  const q1 = cuantil(0.25);
  const q3 = cuantil(0.75);
  return { n, minimo: ordenados[0], maximo: ordenados[n - 1], mediana: cuantil(0.5), q1, q3, iqr: q3 - q1 };
}

/**
 * Entrada: { testigos: [{...testigo T11, coeficientes, justificaciones,
 *   indiceTemporal, similitud, excluido|exclusion:{excluido,motivo}}],
 *   fechaValoracion, superficieAdoptada:{m2,etiqueta} | superficieAdoptadaM2
 *   + etiquetaSuperficie, umbralAtipicoPct = 30, indiceTemporal (global) }
 * precioUnitarioAjustado = unitario × Π coeficientes × factorTemporal.
 * Coeficiente > 1 sube el testigo para equipararlo al sujeto; < 1 lo baja.
 * Atípico (> umbral sobre la mediana) se marca, no se excluye. La exclusión
 * es solo manual y con motivo. Lanza 422 si falta una justificación/motivo.
 */
export function calcularComparacion(input = {}) {
  const fechaValoracion = texto(input.fechaValoracion) || new Date().toISOString().slice(0, 10);
  const umbralAtipicoPct = numero(input.umbralAtipicoPct) ?? 30;
  if (umbralAtipicoPct < 0) throw errorValidacion('El umbral de atípico no puede ser negativo.');
  const superficieM2 = numero(input.superficieAdoptada?.m2 ?? input.superficieAdoptadaM2 ?? input.superficieSujetoM2);
  const superficieAdoptada = superficieM2 !== null && superficieM2 > 0
    ? { m2: superficieM2, etiqueta: texto(input.superficieAdoptada?.etiqueta ?? input.etiquetaSuperficie) || 'superficie adoptada sin etiqueta de origen' }
    : null;

  const errores = [];
  const filas = (Array.isArray(input.testigos) ? input.testigos : []).map((entrada, indice) => {
    const testigo = normalizarTestigo(entrada, { fechaValoracion });
    const id = testigo.id ?? `T${indice + 1}`;
    const coeficientes = normalizarCoeficientes(entrada, entrada.justificaciones, id, errores);
    const temporal = factorTemporal(entrada.indiceTemporal ?? input.indiceTemporal ?? null);
    const productoCoeficientes = FACTORES_HOMOGENEIZACION.reduce((p, f) => p * coeficientes[f].valor, 1);
    const precioUnitarioAjustado = testigo.precioUnitario * productoCoeficientes * temporal.factor;

    const exclusion = entrada.exclusion || {};
    const excluido = entrada.excluido === true || exclusion.excluido === true;
    const motivoExclusion = texto(exclusion.motivo ?? entrada.motivoExclusion);
    if (excluido && !motivoExclusion) errores.push(`Testigo ${id}: exclusión manual sin motivo; un atípico no se excluye solo.`);

    const notasPeso = [];
    let factorVerificacion = FACTOR_VERIFICACION[testigo.verificacion];
    if (factorVerificacion === undefined) {
      factorVerificacion = FACTOR_VERIFICACION.oferta_sin_verificar;
      notasPeso.push('verificación no consta: se aplica el factor menor (0,40) de forma provisional y visible');
    }
    let factorAntiguedad = 1;
    let mesesAntiguedad = null;
    if (testigo.fecha) {
      mesesAntiguedad = Math.max(0, mesesEntre(testigo.fecha, fechaValoracion));
      factorAntiguedad = 1 / (1 + mesesAntiguedad / 24);
    } else notasPeso.push('fecha no consta: antigüedad neutra (1), no calculada');
    let factorDistancia = 1;
    let distanciaCalculada = false;
    if (testigo.distanciaKm !== null) {
      factorDistancia = 1 / (1 + testigo.distanciaKm / 10);
      distanciaCalculada = true;
    } else notasPeso.push('distancia no consta: factor neutro (1), no calculado');
    const sim = similitud(entrada, id, errores);
    if (!sim.puntuada) notasPeso.push('similitud no puntuada (1,00)');
    const pesoBruto = factorVerificacion * factorAntiguedad * factorDistancia * sim.valor;

    return {
      id, testigo, completitud: completitudTestigo(testigo),
      coeficientes, productoCoeficientes,
      factorTemporal: temporal.factor, ajusteTemporal: temporal,
      precioUnitario: testigo.precioUnitario, precioUnitarioAjustado,
      incluido: !excluido, excluido, motivoExclusion: excluido ? motivoExclusion : null,
      atipico: false, desviacionMedianaPct: null,
      factoresPeso: {
        verificacion: factorVerificacion, antiguedad: factorAntiguedad, mesesAntiguedad,
        distancia: factorDistancia, distanciaCalculada,
        similitud: sim.valor, similitudPuntuada: sim.puntuada, puntuacionesSimilitud: sim.puntuaciones,
        notas: notasPeso,
      },
      pesoBruto, peso: null, pesoPct: null,
    };
  });
  if (errores.length) throw errorValidacion(`Comparación no cerrable: ${errores.join(' ')}`, errores);

  const incluidos = filas.filter((f) => f.incluido);
  const sumaPesosBrutos = incluidos.reduce((s, f) => s + f.pesoBruto, 0);
  for (const fila of filas) {
    fila.peso = fila.incluido && sumaPesosBrutos > 0 ? fila.pesoBruto / sumaPesosBrutos : (fila.incluido ? null : 0);
    fila.pesoPct = fila.peso === null ? null : fila.peso * 100;
  }
  const stats = estadisticas(incluidos.map((f) => f.precioUnitarioAjustado));
  for (const fila of incluidos) {
    if (stats.mediana > 0) {
      fila.desviacionMedianaPct = ((fila.precioUnitarioAjustado - stats.mediana) / stats.mediana) * 100;
      fila.atipico = Math.abs(fila.desviacionMedianaPct) > umbralAtipicoPct;
    }
  }
  const mediaPonderada = incluidos.length && sumaPesosBrutos > 0
    ? incluidos.reduce((s, f) => s + f.precioUnitarioAjustado * f.peso, 0) : null;
  const mediaSimple = incluidos.length
    ? incluidos.reduce((s, f) => s + f.precioUnitarioAjustado, 0) / incluidos.length : null;

  const avisos = [];
  if (!incluidos.length) avisos.push('Sin testigos incluidos: no hay valor de comparación (no se inventa).');
  if (incluidos.length > 0 && incluidos.length < 3) avisos.push(`Evidencia débil: solo ${incluidos.length} testigo(s) incluido(s) (n < 3); la dispersión no es representativa.`);
  if (incluidos.some((f) => f.atipico)) avisos.push(`Testigo(s) atípico(s) marcados (desviación de la mediana > ${umbralAtipicoPct} %): siguen incluidos salvo exclusión manual motivada.`);
  if (incluidos.some((f) => f.testigo.tipoDato === 'oferta' || f.testigo.verificacion === 'oferta_sin_verificar')) avisos.push('Hay ofertas sin verificar entre los incluidos: no son transacciones.');
  if (incluidos.some((f) => !f.factoresPeso.distanciaCalculada)) avisos.push('Distancia no consta en algún testigo: su factor de distancia es neutro y está marcado como no calculado.');
  if (incluidos.some((f) => !f.ajusteTemporal.aplicado)) avisos.push('Sin ajuste temporal en algún testigo (no hay índice declarado): factor temporal 1,00.');
  if (stats.mediana > 0 && stats.iqr / stats.mediana > 0.3) avisos.push('Dispersión alta: IQR superior al 30 % de la mediana.');
  if (!superficieAdoptada) avisos.push('Superficie del sujeto sin elegir/etiquetar: no se calcula total indicativo.');

  return {
    fechaValoracion, umbralAtipicoPct, superficieAdoptada,
    filas,
    resultados: {
      nIncluidos: incluidos.length, nExcluidos: filas.length - incluidos.length,
      mediaPonderada, mediaSimple, mediana: stats.mediana, q1: stats.q1, q3: stats.q3,
      iqr: stats.iqr, minimo: stats.minimo, maximo: stats.maximo,
      sumaPesos: incluidos.reduce((s, f) => s + (f.peso || 0), 0),
    },
    // Propuesto por el cálculo; el adoptado es siempre manual (T16).
    valorUnitarioPropuesto: mediaPonderada,
    valorTotalIndicativo: mediaPonderada !== null && superficieAdoptada ? mediaPonderada * superficieAdoptada.m2 : null,
    valorAdoptado: null,
    avisos, formulaPeso: FORMULA_PESO, metodoCuartiles: METODO_CUARTILES,
    direccionCoeficientes: 'precioUnitarioAjustado = precioUnitario × Π coeficientes × factorTemporal; coeficiente > 1 sube el testigo para equipararlo al sujeto, < 1 lo baja.',
  };
}

/**
 * T13. Estructura de tabla auditable lista para pantalla/PDF (el render lo
 * hace otro agente): columnas, filas planas con coeficientes, justificaciones,
 * pesos, estado en texto (nunca solo color), excluidos con motivo y notas al
 * pie con fórmulas. Acepta la salida de calcularComparacion o su entrada.
 */
export function tablaComparacion(resultadoOEntrada = {}) {
  const r = Array.isArray(resultadoOEntrada.filas) ? resultadoOEntrada : calcularComparacion(resultadoOEntrada);
  const columnas = [
    ['id', 'Testigo'], ['precioTotal', 'Precio total (€)'], ['superficieM2', 'Superficie (m²)'],
    ['precioUnitario', 'Unitario (€/m²)'], ['fecha', 'Fecha'], ['tipoDato', 'Tipo de dato'],
    ['verificacion', 'Verificación'], ['fuente', 'Fuente'], ['enlaceDocumento', 'Enlace/documento'],
    ['municipio', 'Municipio/ubicación'], ['distanciaKm', 'Distancia (km)'],
    ...FACTORES_HOMOGENEIZACION.map((f) => [`coef_${f}`, `Coef. ${f}`]),
    ['factorTemporal', 'Factor temporal'], ['precioUnitarioAjustado', 'Unitario ajustado (€/m²)'],
    ['pesoPct', 'Peso (%)'], ['estado', 'Estado'],
  ].map(([clave, etiqueta]) => ({ clave, etiqueta }));

  const filas = r.filas.map((f) => {
    const t = f.testigo;
    const fila = {
      id: f.id, precioTotal: t.precioTotal, superficieM2: t.superficieM2,
      superficieEntrada: t.superficieEntrada, conversionSuperficie: t.conversionSuperficie,
      precioUnitario: f.precioUnitario, fecha: mostrarDato(t.fecha), tipoDato: mostrarDato(t.tipoDato),
      verificacion: mostrarDato(t.verificacion), fuente: mostrarDato(t.fuente),
      enlaceDocumento: mostrarDato(t.enlaceDocumento),
      municipio: mostrarDato(t.municipio || t.ubicacion), distanciaKm: mostrarDato(t.distanciaKm),
      coeficientes: Object.fromEntries(FACTORES_HOMOGENEIZACION.map((k) => [k, f.coeficientes[k].valor])),
      justificaciones: Object.fromEntries(FACTORES_HOMOGENEIZACION.map((k) => [k, f.coeficientes[k].justificacion])),
      factorTemporal: f.factorTemporal, ajusteTemporal: f.ajusteTemporal.etiqueta,
      precioUnitarioAjustado: f.precioUnitarioAjustado,
      peso: f.peso, pesoPct: f.pesoPct, factoresPeso: f.factoresPeso,
      atipico: f.atipico, desviacionMedianaPct: f.desviacionMedianaPct,
      incluido: f.incluido, motivoExclusion: f.motivoExclusion,
      estado: f.excluido ? `excluido: ${f.motivoExclusion}` : (f.atipico ? 'atípico (incluido)' : 'incluido'),
      faltanParaDefenderlo: f.completitud.faltan.map((x) => x.etiqueta),
    };
    for (const k of FACTORES_HOMOGENEIZACION) fila[`coef_${k}`] = f.coeficientes[k].valor;
    return fila;
  });

  return {
    columnas, filas,
    excluidos: filas.filter((f) => !f.incluido),
    resumen: {
      ...r.resultados, valorUnitarioPropuesto: r.valorUnitarioPropuesto,
      valorTotalIndicativo: r.valorTotalIndicativo, superficieAdoptada: r.superficieAdoptada,
      valorAdoptado: null, // manual, T16; esta tabla no lo rellena
    },
    avisos: r.avisos,
    notasPie: [
      r.direccionCoeficientes, `Pesos: ${r.formulaPeso}`, `Cuartiles: ${r.metodoCuartiles}`,
      `Atípico: desviación de la mediana > ${r.umbralAtipicoPct} % (se marca, no se excluye).`,
      'Los excluidos se muestran con su motivo; las ofertas no son transacciones; «no consta» = dato desconocido.',
      'Pesos en % suman 100 salvo redondeo de presentación; el cálculo interno no redondea.',
    ],
  };
}
