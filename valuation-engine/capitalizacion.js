// T14. Capitalización de rentas por partidas, sensibilidad y flujos.
// Ninguna renta, gasto ni tasa se precarga: todo declarado y con procedencia.
// Reutiliza agrarian-income.js (normalizeCropBudgets) para presupuestos de cultivo.
import { normalizeCropBudgets } from './agrarian-income.js';
import { errorValidacion } from './testigos.js';

const texto = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
const numero = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const FACTOR_PERIODICIDAD = { anual: 1, semestral: 2, trimestral: 4, mensual: 12 };

/** Tasa explícita: { valorDecimal } o { porcentaje } o número decimal. */
export function normalizarTasa(entrada, fuenteAlternativa) {
  if (entrada === null || entrada === undefined) return null;
  let valorDecimal = null;
  let fuente = texto(fuenteAlternativa);
  if (typeof entrada === 'object') {
    if (numero(entrada.valorDecimal) !== null) valorDecimal = numero(entrada.valorDecimal);
    else if (numero(entrada.porcentaje) !== null) valorDecimal = numero(entrada.porcentaje) / 100;
    else if (numero(entrada.valor) !== null && entrada.unidad === 'porcentaje') valorDecimal = numero(entrada.valor) / 100;
    else if (numero(entrada.valor) !== null && entrada.unidad === 'decimal') valorDecimal = numero(entrada.valor);
    fuente = texto(entrada.fuente ?? entrada.procedencia) || fuente;
  } else {
    valorDecimal = numero(entrada); // número suelto = decimal (0,04), documentado
  }
  if (valorDecimal === null) throw errorValidacion('Tasa ambigua: indica valorDecimal (0,04) o porcentaje (4), con su fuente.');
  return { valorDecimal, porcentaje: valorDecimal * 100, fuente };
}

function anualizarPartidas(partidas, faltas) {
  return partidas.map((p, i) => {
    const concepto = texto(p.concepto) || `Partida ${i + 1}`;
    const tipo = texto(p.tipo)?.toLowerCase();
    if (!['ingreso', 'gasto', 'vacante_riesgo', 'vacancia_riesgo', 'riesgo'].includes(tipo || '')) {
      throw errorValidacion(`Partida «${concepto}»: tipo debe ser ingreso, gasto o vacante_riesgo.`);
    }
    const importe = numero(p.importe);
    if (importe === null || importe < 0) throw errorValidacion(`Partida «${concepto}»: importe declarado ≥ 0 (el signo lo da el tipo).`);
    const periodicidad = (texto(p.periodicidad) || 'anual').toLowerCase();
    let factorAnual;
    let conversion;
    if (periodicidad === 'plurianual') {
      const anios = numero(p.anios ?? p.anos);
      if (anios === null || anios <= 0) throw errorValidacion(`Partida «${concepto}»: periodicidad plurianual requiere anios > 0.`);
      factorAnual = 1 / anios;
      conversion = `${importe} € / ${anios} años`;
    } else if (FACTOR_PERIODICIDAD[periodicidad]) {
      factorAnual = FACTOR_PERIODICIDAD[periodicidad];
      conversion = factorAnual === 1 ? `${importe} €/año` : `${importe} € × ${factorAnual} (${periodicidad} → anual)`;
    } else {
      throw errorValidacion(`Partida «${concepto}»: periodicidad no admitida «${periodicidad}».`);
    }
    const procedencia = texto(p.procedencia ?? p.fuente);
    if (!procedencia) faltas.push(`Partida «${concepto}» sin procedencia/fuente.`);
    const importeAnual = importe * factorAnual;
    const esIngreso = tipo === 'ingreso';
    return {
      concepto, tipo: esIngreso ? 'ingreso' : (tipo === 'gasto' ? 'gasto' : 'vacante_riesgo'),
      importe, periodicidad, factorAnual, conversion, importeAnual,
      aportacionRentaNeta: esIngreso ? importeAnual : -importeAnual,
      procedencia, anio: p.anio ?? p.ano ?? null,
    };
  });
}

function rentaDesdeCultivos(input, faltas) {
  if (!Array.isArray(input.cropBudgets) || !input.cropBudgets.length) return null;
  const filas = normalizeCropBudgets(input.cropBudgets, input.superficieM2 ?? null)
    .filter((c) => c.verified);
  if (!filas.length) { faltas.push('Presupuestos de cultivo sin líneas verificadas: no aportan renta.'); return null; }
  const porCampana = new Map();
  for (const c of filas) {
    const neta = c.areaHa * (c.productionPerHa * c.priceEurPerUnit + c.subsidyEurHa - c.variableCostEurHa - c.fixedCostEurHa);
    porCampana.set(c.campaign, (porCampana.get(c.campaign) || 0) + neta);
  }
  const campanas = [...porCampana.entries()].map(([campana, rentaNeta]) => ({ campana, rentaNeta }));
  const rentaNeta = campanas.reduce((s, c) => s + c.rentaNeta, 0) / campanas.length;
  return { rentaNeta, campanas, procedencia: 'Presupuestos de cultivo verificados (media por campaña, agrarian-income.js)' };
}

/**
 * Entrada: { partidas:[{concepto,tipo,importe,periodicidad,procedencia,anio}],
 *   rentaNetaDeclarada:{importe,procedencia} (alternativa a partidas),
 *   cropBudgets+superficieM2 (alternativa, reutiliza agrarian-income),
 *   tasa:{valorDecimal|porcentaje,fuente} | tasaCapitalizacionPct+fuenteTasa,
 *   hipotesisRentaConstanteDeclarada: bool, flujos:[{t|anio,flujoNeto,procedencia}],
 *   tasaDescuento, valorResidual, vidaUtilRestanteAnios,
 *   separacion:{valorSueloDeclarado,fuenteSuelo,valorPlantacionDeclarado},
 *   mejoraTambienValoradaPorCoste: bool }
 * V = renta/tasa solo con renta > 0, tasa > 0 declarada e hipótesis de renta
 * constante declarada; sin procedencia de la tasa: provisional, no cerrable.
 */
export function calcularCapitalizacion(input = {}) {
  const faltas = [];
  const avisos = [];
  const partidas = Array.isArray(input.partidas) && input.partidas.length ? anualizarPartidas(input.partidas, faltas) : [];
  let rentaNeta = null;
  let procedenciaRenta = null;
  let detalleCultivos = null;
  if (partidas.length) {
    rentaNeta = partidas.reduce((s, p) => s + p.aportacionRentaNeta, 0);
    procedenciaRenta = 'Suma de partidas declaradas (ver detalle)';
  } else if (input.rentaNetaDeclarada) {
    rentaNeta = numero(input.rentaNetaDeclarada.importe ?? input.rentaNetaDeclarada.rentaNeta);
    procedenciaRenta = texto(input.rentaNetaDeclarada.procedencia ?? input.rentaNetaDeclarada.fuente);
    if (rentaNeta === null) throw errorValidacion('rentaNetaDeclarada requiere importe numérico.');
    if (!procedenciaRenta) faltas.push('Renta neta declarada sin procedencia.');
  } else {
    detalleCultivos = rentaDesdeCultivos(input, faltas);
    if (detalleCultivos) { rentaNeta = detalleCultivos.rentaNeta; procedenciaRenta = detalleCultivos.procedencia; }
  }
  // Duplicados exactos (concepto+tipo+importe anual): se detectan y dejan el
  // método provisional; no se borran en silencio ni se cuentan como dos
  // gastos/ingresos acreditados sin que el tasador lo confirme.
  const vistos = new Map();
  for (const partida of partidas) {
    const clave = `${partida.concepto.toLowerCase()}|${partida.tipo}|${partida.importeAnual}`;
    if (vistos.has(clave)) {
      faltas.push(`Partida duplicada detectada: «${partida.concepto}» (${partida.tipo}, ${partida.importeAnual} €/año) aparece más de una vez; confirmar si es doble cómputo antes de cerrar.`);
    } else vistos.set(clave, partida);
  }
  const ingresos = partidas.filter((p) => p.tipo === 'ingreso').reduce((s, p) => s + p.importeAnual, 0);
  const gastos = partidas.filter((p) => p.tipo === 'gasto').reduce((s, p) => s + p.importeAnual, 0);
  const vacantesRiesgo = partidas.filter((p) => p.tipo === 'vacante_riesgo').reduce((s, p) => s + p.importeAnual, 0);

  const tasaEntrada = input.tasa ?? (numero(input.tasaCapitalizacionPct) !== null
    ? { porcentaje: numero(input.tasaCapitalizacionPct), fuente: input.fuenteTasa }
    : (input.tasaCapitalizacion ?? null));
  const tasa = normalizarTasa(tasaEntrada, input.fuenteTasa);
  if (tasa && tasa.valorDecimal <= 0) throw errorValidacion('La tasa de capitalización debe ser > 0.');
  if (tasa && !tasa.fuente) faltas.push('Tasa de capitalización sin procedencia (comparables, referencia oficial citada o criterio justificado).');
  if (!tasa) faltas.push('Sin tasa de capitalización declarada: no se calcula valor capitalizado.');

  const hipotesisDeclarada = input.hipotesisRentaConstanteDeclarada === true;
  let valor = null;
  let motivoSinValor = null;
  if (rentaNeta === null) motivoSinValor = 'Sin renta neta declarada por partidas, renta declarada ni cultivos verificados: no se inventa.';
  else if (rentaNeta <= 0) motivoSinValor = `Renta neta no positiva (${rentaNeta} €/año): no se presenta valor positivo por capitalización.`;
  else if (!tasa) motivoSinValor = 'Falta la tasa declarada.';
  else if (!hipotesisDeclarada) motivoSinValor = 'Perpetuidad no calculada: falta declarar la hipótesis de renta constante.';
  else valor = rentaNeta / tasa.valorDecimal;
  if (motivoSinValor) avisos.push(motivoSinValor);

  const sensibilidad = valor !== null
    ? [-0.01, -0.005, 0, 0.005, 0.01].map((delta) => {
      const t = tasa.valorDecimal + delta;
      return t > 0
        ? { deltaPuntos: delta * 100, tasaDecimal: t, tasaPct: Math.round(t * 100 * 1e10) / 1e10, valor: rentaNeta / t, variacionPct: ((rentaNeta / t) / valor - 1) * 100, calculable: true }
        : { deltaPuntos: delta * 100, tasaDecimal: t, tasaPct: Math.round(t * 100 * 1e10) / 1e10, valor: null, variacionPct: null, calculable: false, motivo: 'tasa ≤ 0' };
    })
    : null;

  // Flujos descontados: VAN = Σ flujo_t/(1+i)^t + residual/(1+i)^n, t desde 1.
  let flujosDescontados = null;
  if (Array.isArray(input.flujos) && input.flujos.length) {
    const tasaDesc = normalizarTasa(input.tasaDescuento ?? null, input.fuenteTasaDescuento) || tasa;
    if (!tasaDesc || tasaDesc.valorDecimal <= 0) throw errorValidacion('Flujos descontados requieren tasa de descuento > 0 declarada (o tasa de capitalización declarada).');
    if (!input.tasaDescuento) avisos.push('Flujos descontados con la tasa de capitalización por no declararse tasa de descuento separada.');
    const anios = input.flujos.map((f) => numero(f.anio ?? f.ano)).filter((a) => a !== null);
    const primerAnio = anios.length ? Math.min(...anios) : null;
    const detalle = input.flujos.map((f, i) => {
      const flujoNeto = numero(f.flujoNeto ?? f.flujo);
      if (flujoNeto === null) throw errorValidacion(`Flujo ${i + 1} sin importe numérico declarado.`);
      let t = numero(f.t);
      if (t === null && numero(f.anio ?? f.ano) !== null && primerAnio !== null) t = numero(f.anio ?? f.ano) - primerAnio + 1;
      if (t === null || t < 1) throw errorValidacion(`Flujo ${i + 1}: indica t ≥ 1 o anio (t empieza en 1).`);
      const procedencia = texto(f.procedencia ?? f.fuente);
      if (!procedencia) faltas.push(`Flujo t=${t} sin procedencia.`);
      return { t, anio: f.anio ?? f.ano ?? null, flujoNeto, procedencia, valorActual: flujoNeto / (1 + tasaDesc.valorDecimal) ** t };
    }).sort((a, b) => a.t - b.t);
    if (new Set(detalle.map((d) => d.t)).size !== detalle.length) throw errorValidacion('Flujos con t repetido: revisa años/t.');
    const n = Math.max(...detalle.map((d) => d.t));
    const valorResidual = numero(input.valorResidual) ?? 0;
    if (input.valorResidual === undefined || input.valorResidual === null) avisos.push('Sin valor residual declarado: se descuenta residual 0 y queda dicho.');
    const residualActual = valorResidual / (1 + tasaDesc.valorDecimal) ** n;
    flujosDescontados = {
      tasaDescuento: tasaDesc, detalle, n, valorResidual, residualActual,
      vidaUtilRestanteAnios: numero(input.vidaUtilRestanteAnios),
      van: detalle.reduce((s, d) => s + d.valorActual, 0) + residualActual,
      formula: 'VAN = suma de flujo_t/(1+i)^t + residual/(1+i)^n (t desde 1)',
    };
  }

  // Separación suelo / plantación-mejoras (sin mezclar ni duplicar).
  let separacion = null;
  const sep = input.separacion || {};
  const valorSuelo = numero(sep.valorSueloDeclarado ?? input.valorSueloDeclarado);
  const valorPlantacionDeclarado = numero(sep.valorPlantacionDeclarado);
  if (valorSuelo !== null || valorPlantacionDeclarado !== null) {
    if (valorSuelo !== null && !texto(sep.fuenteSuelo ?? input.fuenteSuelo)) faltas.push('Valor del suelo declarado sin fuente.');
    separacion = {
      valorSueloDeclarado: valorSuelo,
      fuenteSuelo: texto(sep.fuenteSuelo ?? input.fuenteSuelo),
      valorPlantacionDeclarado,
      valorTotalCapitalizado: valor,
      valorPlantacionMejorasDerivado: valor !== null && valorSuelo !== null ? valor - valorSuelo : null,
    };
    if (separacion.valorPlantacionMejorasDerivado !== null && separacion.valorPlantacionMejorasDerivado < 0) {
      avisos.push('El suelo declarado supera el total capitalizado: plantación/mejoras derivada negativa; revisar hipótesis.');
    }
    if (valor !== null && valorSuelo !== null && valorPlantacionDeclarado !== null
      && Math.abs(valorSuelo + valorPlantacionDeclarado - valor) > 0.01) {
      avisos.push('Suelo + plantación declarados no suman el total capitalizado: diferencia visible, no se ajusta sola.');
    }
  }
  if (input.mejoraTambienValoradaPorCoste === true) {
    avisos.push('Posible doble cómputo: una mejora incluida en la renta también se valora por coste; no sumarla dos veces en la reconciliación.');
  }

  const estado = rentaNeta === null ? 'no_disponible'
    : (valor === null && !flujosDescontados ? 'provisional'
      : (faltas.length ? 'provisional' : 'calculado'));
  return {
    estado, cerrable: estado === 'calculado', faltas, avisos, motivoSinValor,
    partidas, ingresosAnuales: partidas.length ? ingresos : null,
    gastosAnuales: partidas.length ? gastos : null,
    vacantesRiesgoAnuales: partidas.length ? vacantesRiesgo : null,
    rentaNeta, procedenciaRenta, detalleCultivos,
    tasa, hipotesisRentaConstanteDeclarada: hipotesisDeclarada,
    valor, formula: 'V = renta neta / i (perpetuidad, solo con renta constante declarada)',
    sensibilidad, flujosDescontados, separacion,
  };
}
