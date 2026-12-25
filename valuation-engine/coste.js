// T15. Método del coste por elementos y depreciación visible.
// Sin coste, edad o vida útil declarados no se inventa: elemento incompleto.
import { errorValidacion } from './testigos.js';

const texto = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
const numero = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * Entrada: { elementos:[{descripcion, cantidad, unidad, costeUnitario,
 *   edadAnios|edad, vidaUtilAnios|vidaUtil, estado, factorEstado (def. 1,
 *   ≠1 exige justificacionFactorEstado), depreciacionDeclaradaPct |
 *   depreciacionDeclaradaImporte, ajusteManual:{valor,justificacion},
 *   residual, fuenteCoste, comprobado}],
 *   valorSueloDeclarado:{importe,fuente}|número + fuenteSuelo,
 *   valorComparacionTotal, umbralAlertaComparacionPct = 20 }
 * valorDepreciado = cantidad×costeUnitario×(1−min(edad/vidaUtil,1))×factorEstado
 *   + residual. El total solo suma suelo si hay valor de suelo declarado.
 */
export function calcularCoste(input = {}) {
  const faltas = [];
  const avisos = [];
  const elementos = (Array.isArray(input.elementos) ? input.elementos : []).map((e, i) => {
    const descripcion = texto(e.descripcion) || `Elemento ${i + 1}`;
    const cantidad = numero(e.cantidad);
    const costeUnitario = numero(e.costeUnitario);
    const edad = numero(e.edadAnios ?? e.edad);
    const vidaUtil = numero(e.vidaUtilAnios ?? e.vidaUtil);
    const residual = numero(e.residual) ?? 0;
    const factorEstado = numero(e.factorEstado) ?? 1;
    const justificacionFactorEstado = texto(e.justificacionFactorEstado);
    const depreciacionDeclaradaPct = numero(e.depreciacionDeclaradaPct);
    const depreciacionDeclaradaImporte = numero(e.depreciacionDeclaradaImporte ?? e.depreciacionDeclarada);
    const ajusteManual = e.ajusteManual && numero(e.ajusteManual.valor) !== null
      ? { valor: numero(e.ajusteManual.valor), justificacion: texto(e.ajusteManual.justificacion) } : null;
    const comprobado = e.comprobado !== false;
    const fuenteCoste = texto(e.fuenteCoste ?? e.fuente);

    if (cantidad !== null && cantidad < 0) throw errorValidacion(`«${descripcion}»: cantidad negativa.`);
    if (costeUnitario !== null && costeUnitario < 0) throw errorValidacion(`«${descripcion}»: coste unitario negativo.`);
    if (edad !== null && edad < 0) throw errorValidacion(`«${descripcion}»: edad negativa.`);
    if (vidaUtil !== null && vidaUtil <= 0) throw errorValidacion(`«${descripcion}»: vida útil debe ser > 0 si se declara.`);
    if (residual < 0) throw errorValidacion(`«${descripcion}»: residual negativo.`);
    if (factorEstado < 0 || factorEstado > 1) throw errorValidacion(`«${descripcion}»: factor de estado fuera de rango declarado 0–1.`);
    if (factorEstado !== 1 && !justificacionFactorEstado) {
      throw errorValidacion(`«${descripcion}»: factor de estado ${factorEstado} ≠ 1,00 sin justificación.`);
    }
    if (depreciacionDeclaradaPct !== null && (depreciacionDeclaradaPct < 0 || depreciacionDeclaradaPct > 100)) {
      throw errorValidacion(`«${descripcion}»: depreciación declarada % fuera de 0–100.`);
    }
    if (ajusteManual && !ajusteManual.justificacion) {
      throw errorValidacion(`«${descripcion}»: ajuste manual sin justificación (el cálculo base no se oculta).`);
    }

    const faltanElemento = [];
    if (!texto(e.descripcion)) faltanElemento.push('descripción');
    if (cantidad === null) faltanElemento.push('cantidad');
    if (costeUnitario === null) faltanElemento.push('coste unitario de reposición');
    const tieneDepreciacionDeclarada = depreciacionDeclaradaPct !== null || depreciacionDeclaradaImporte !== null;
    if (!tieneDepreciacionDeclarada && !ajusteManual) {
      if (edad === null) faltanElemento.push('edad');
      if (vidaUtil === null) faltanElemento.push('vida útil');
    }
    if (!fuenteCoste) faltas.push(`«${descripcion}» sin fuente del coste.`);
    if (!comprobado) faltas.push(`«${descripcion}» no comprobado: no entra como coste cero confirmado.`);

    const costeReposicion = cantidad !== null && costeUnitario !== null ? cantidad * costeUnitario : null;
    let factorEdad = null;
    let depreciacion = null;
    let metodoDepreciacion = null;
    let valorDepreciadoBase = null;
    if (costeReposicion !== null && faltanElemento.length === 0) {
      if (depreciacionDeclaradaImporte !== null) {
        depreciacion = depreciacionDeclaradaImporte;
        factorEdad = costeReposicion > 0 ? depreciacion / costeReposicion : null;
        metodoDepreciacion = 'declarada (importe)';
        valorDepreciadoBase = (costeReposicion - depreciacion) * factorEstado + residual;
      } else if (depreciacionDeclaradaPct !== null) {
        factorEdad = depreciacionDeclaradaPct / 100;
        depreciacion = costeReposicion * factorEdad;
        metodoDepreciacion = 'declarada (%)';
        valorDepreciadoBase = costeReposicion * (1 - factorEdad) * factorEstado + residual;
      } else if (edad !== null && vidaUtil !== null) {
        factorEdad = Math.min(edad / vidaUtil, 1);
        depreciacion = costeReposicion * factorEdad;
        metodoDepreciacion = 'lineal edad/vida útil';
        valorDepreciadoBase = costeReposicion * (1 - factorEdad) * factorEstado + residual;
      } else if (ajusteManual) {
        metodoDepreciacion = 'ajuste manual justificado (sin base edad/vida útil)';
      }
    }
    if (residual > 0 && costeReposicion !== null && residual > costeReposicion) {
      avisos.push(`«${descripcion}»: residual mayor que el coste de reposición; revisar (no se corrige solo).`);
    }
    const incompleto = faltanElemento.length > 0 || costeReposicion === null
      || (valorDepreciadoBase === null && !ajusteManual);
    const valorDepreciado = !comprobado || incompleto ? null
      : (ajusteManual ? ajusteManual.valor : valorDepreciadoBase);
    if (incompleto && comprobado) faltas.push(`«${descripcion}» incompleto (falta: ${faltanElemento.join(', ') || 'base de depreciación'}): no se inventa su valor.`);

    return {
      descripcion, cantidad, unidad: texto(e.unidad), costeUnitario, costeReposicion,
      edadAnios: edad, vidaUtilAnios: vidaUtil, estado: texto(e.estado),
      factorEstado, justificacionFactorEstado, factorEdad, depreciacion,
      metodoDepreciacion, residual, fuenteCoste, comprobado,
      ajusteManual, valorDepreciadoBase, valorDepreciado,
      incompleto, faltan: faltanElemento,
      formula: 'valor = cantidad×costeUnitario×(1−min(edad/vidaUtil,1))×factorEstado + residual',
    };
  });

  // Elemento/residual duplicado exacto (misma descripción, cantidad, coste,
  // edad, vida útil y residual): se detecta y deja el método provisional;
  // no se suma dos veces como si fueran dos elementos acreditados (T15/D20).
  const vistosCoste = new Map();
  for (const e of elementos) {
    const clave = [e.descripcion.toLowerCase(), e.cantidad, e.costeUnitario, e.edadAnios, e.vidaUtilAnios, e.residual].join('|');
    if (vistosCoste.has(clave)) {
      faltas.push(`Elemento duplicado detectado: «${e.descripcion}» aparece más de una vez con idénticos coste/edad/vida útil/residual; confirmar si es doble cómputo (incluido el residual) antes de cerrar.`);
    } else vistosCoste.set(clave, e);
  }

  const incluidos = elementos.filter((e) => e.valorDepreciado !== null);
  const valorMejorasDepreciado = incluidos.length
    ? incluidos.reduce((s, e) => s + e.valorDepreciado, 0) : null;
  const costeReposicionTotal = incluidos.reduce((s, e) => s + (e.costeReposicion || 0), 0);

  const sueloEntrada = input.valorSueloDeclarado;
  const valorSuelo = numero(typeof sueloEntrada === 'object' && sueloEntrada !== null ? sueloEntrada.importe : sueloEntrada);
  const fuenteSuelo = texto((typeof sueloEntrada === 'object' && sueloEntrada !== null ? sueloEntrada.fuente : null) ?? input.fuenteSuelo);
  if (valorSuelo !== null && valorSuelo < 0) throw errorValidacion('Valor del suelo declarado negativo.');
  if (valorSuelo !== null && !fuenteSuelo) faltas.push('Valor del suelo sin fuente/identificación.');
  if (valorSuelo === null) avisos.push('Sin valor de suelo declarado: se muestra solo mejoras depreciadas, no un total del método del coste.');

  const valorTotal = valorMejorasDepreciado !== null && valorSuelo !== null
    ? valorSuelo + valorMejorasDepreciado : null;

  const umbral = numero(input.umbralAlertaComparacionPct) ?? 20;
  const valorComparacion = numero(input.valorComparacionTotal);
  let alertaComparacion = null;
  if (valorTotal !== null && valorComparacion !== null && valorComparacion > 0) {
    const excesoPct = ((valorTotal - valorComparacion) / valorComparacion) * 100;
    alertaComparacion = { valorComparacionTotal: valorComparacion, excesoPct, umbralPct: umbral, supera: excesoPct > umbral };
    if (alertaComparacion.supera) {
      avisos.push(`Coste depreciado + suelo supera la comparación en un ${excesoPct.toFixed(1)} % (> ${umbral} %): señal de sobreinversión o testigo inadecuado; no se corrige ninguna cifra.`);
    }
  }

  const estado = !elementos.length || valorMejorasDepreciado === null ? 'no_disponible'
    : (faltas.length || valorTotal === null ? 'provisional' : 'calculado');
  return {
    estado, cerrable: estado === 'calculado', faltas, avisos, elementos,
    nElementos: elementos.length, nIncluidos: incluidos.length,
    nIncompletos: elementos.filter((e) => e.incompleto).length,
    nNoComprobados: elementos.filter((e) => !e.comprobado).length,
    costeReposicionTotal: incluidos.length ? costeReposicionTotal : null,
    valorMejorasDepreciado, valorSueloDeclarado: valorSuelo, fuenteSuelo,
    valorTotal, alertaComparacion,
  };
}
