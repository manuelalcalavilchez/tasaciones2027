import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizarTestigo, validarTestigo, completitudTestigo, congelarTestigo, mostrarDato,
} from '../valuation-engine/testigos.js';
import { calcularComparacion, tablaComparacion, estadisticas, factorTemporal } from '../valuation-engine/comparacion.js';
import { calcularCapitalizacion } from '../valuation-engine/capitalizacion.js';
import { calcularCoste } from '../valuation-engine/coste.js';
import { reconciliar, adoptarValor, revisarAdopcion } from '../valuation-engine/reconciliacion.js';

const cerca = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const FECHA = '2026-01-01';
const testigoBase = (extra = {}) => ({
  id: 'A', precioTotal: 20000, superficieM2: 10000, fecha: FECHA, tipoDato: 'transaccion',
  fuente: 'Escritura contrastada', enlaceDocumento: 'doc://escritura-a', municipio: 'Ejemplo',
  cultivo: 'Olivar', agua: 'secano', acceso: 'Camino asfaltado', verificacion: 'verificada_documental',
  ...extra,
});

// ---------- T11 ----------
test('T11: conversión ha registrada y unitario calculado', () => {
  const t = normalizarTestigo(testigoBase({ superficieM2: undefined, superficie: 2, unidadSuperficie: 'ha', precioTotal: 40000 }), { fechaValoracion: FECHA });
  assert.equal(t.superficieM2, 20000);
  assert.equal(t.precioUnitario, 2);
  assert.equal(t.precioUnitarioHa, 20000);
  assert.deepEqual(t.superficieEntrada, { valor: 2, unidad: 'ha' });
  assert.equal(t.conversionSuperficie.factor, 10000);
});

test('T11: precio/superficie inválidos y fecha futura se rechazan; desconocido es null / «no consta»', () => {
  assert.equal(validarTestigo(testigoBase({ precioTotal: 0 }), { fechaValoracion: FECHA }).valido, false);
  assert.equal(validarTestigo(testigoBase({ superficieM2: -1 }), { fechaValoracion: FECHA }).valido, false);
  assert.throws(() => normalizarTestigo(testigoBase({ fecha: '2027-01-01' }), { fechaValoracion: FECHA }), /posterior/);
  const programada = normalizarTestigo(testigoBase({ fecha: '2027-01-01', tipoDato: 'oferta', fechaFuturaJustificada: 'Oferta programada documentada' }), { fechaValoracion: FECHA });
  assert.equal(programada.tipoDato, 'oferta'); // una oferta no se llama transacción
  const incompleto = normalizarTestigo({ precioTotal: 10000, superficieM2: 5000 }, { fechaValoracion: FECHA });
  assert.equal(incompleto.fuente, null);
  assert.equal(incompleto.distanciaKm, null);
  assert.equal(mostrarDato(incompleto.fuente), 'no consta');
  const completitud = completitudTestigo(incompleto);
  assert.equal(completitud.esDefendible, false);
  assert.ok(completitud.faltan.some((f) => f.campo === 'fuente'));
  assert.ok(completitud.faltan.some((f) => f.campo === 'ubicacion'));
  assert.equal(completitudTestigo(normalizarTestigo(testigoBase({ distanciaKm: 3, notas: 'x' }), { fechaValoracion: FECHA })).completa, true);
});

test('T11: copia congelada no cambia al editar el testigo original', () => {
  const t = normalizarTestigo(testigoBase(), { fechaValoracion: FECHA });
  const copia = congelarTestigo(t);
  t.precioTotal = 999999;
  assert.equal(copia.precioTotal, 20000);
  assert.throws(() => { copia.precioTotal = 1; }, TypeError);
});

// ---------- T12: caso calculado a mano, 5 testigos ----------
// Ajustados a mano: A 20000/10000=2; B 2×1,5(agua)=3; C 4; D 5; E 10.
// Todos verificados, fecha = valoración, sin distancia (neutro), similitud no
// puntuada => pesos iguales 20 %. Media ponderada = 24/5 = 4,8; mediana 4;
// Q1 3, Q3 5, IQR 2 (tipo 7). E se desvía (10-4)/4 = 150 % > 30 %: atípico
// marcado pero incluido. Total indicativo: 4,8 × 20000 m² = 96000 €.
const cincoTestigos = () => [
  testigoBase({ id: 'A', precioTotal: 20000 }),
  testigoBase({ id: 'B', precioTotal: 20000, coeficientes: { agua: { valor: 1.5, justificacion: 'Testigo de secano frente a sujeto con riego de apoyo' } } }),
  testigoBase({ id: 'C', precioTotal: 40000 }),
  testigoBase({ id: 'D', precioTotal: 50000 }),
  testigoBase({ id: 'E', precioTotal: 100000 }),
];

test('T12: caso a mano con 5 testigos (ajustados, pesos 100 %, mediana/cuartiles, atípico no excluido)', () => {
  const r = calcularComparacion({
    testigos: cincoTestigos(), fechaValoracion: FECHA,
    superficieAdoptada: { m2: 20000, etiqueta: 'superficie catastral adoptada' },
  });
  assert.deepEqual(r.filas.map((f) => f.precioUnitarioAjustado), [2, 3, 4, 5, 10]);
  for (const f of r.filas) cerca(f.peso, 0.2);
  cerca(r.resultados.sumaPesos, 1);
  cerca(r.resultados.mediaPonderada, 4.8);
  assert.equal(r.resultados.mediana, 4);
  assert.equal(r.resultados.q1, 3);
  assert.equal(r.resultados.q3, 5);
  assert.equal(r.resultados.iqr, 2);
  assert.equal(r.resultados.minimo, 2);
  assert.equal(r.resultados.maximo, 10);
  assert.equal(r.resultados.nIncluidos, 5);
  assert.equal(r.resultados.nExcluidos, 0);
  const e = r.filas.find((f) => f.id === 'E');
  assert.equal(e.atipico, true);
  assert.equal(e.incluido, true); // marcado, no excluido
  cerca(e.desviacionMedianaPct, 150);
  cerca(r.valorUnitarioPropuesto, 4.8);
  cerca(r.valorTotalIndicativo, 96000);
  assert.equal(r.valorAdoptado, null); // nunca automático
  assert.ok(r.avisos.some((a) => /atípico/i.test(a)));
});

test('T12: cuartiles con n par e impar (interpolación tipo 7)', () => {
  const par = estadisticas([4, 1, 3, 2]); // ordenados 1,2,3,4
  assert.equal(par.mediana, 2.5);
  assert.equal(par.q1, 1.75);
  assert.equal(par.q3, 3.25);
  assert.equal(par.iqr, 1.5);
  const impar = estadisticas([10, 2, 4, 5, 3]);
  assert.equal(impar.mediana, 4);
  assert.equal(impar.q1, 3);
  assert.equal(impar.q3, 5);
});

test('T12: coeficiente ≠ 1 sin justificación es error; exclusión sin motivo también', () => {
  assert.throws(() => calcularComparacion({
    testigos: [testigoBase({ coeficientes: { acceso: 1.1 } })], fechaValoracion: FECHA,
  }), /sin justificación/);
  assert.throws(() => calcularComparacion({
    testigos: [testigoBase({ excluido: true })], fechaValoracion: FECHA,
  }), /exclusión manual sin motivo/);
  const r = calcularComparacion({
    testigos: [...cincoTestigos(), testigoBase({ id: 'F', precioTotal: 30000, exclusion: { excluido: true, motivo: 'Precio entre familiares declarado por el tasador' } })],
    fechaValoracion: FECHA,
  });
  assert.equal(r.resultados.nIncluidos, 5);
  assert.equal(r.resultados.nExcluidos, 1);
  cerca(r.resultados.mediaPonderada, 4.8); // el excluido no entra
});

test('T12: ajuste temporal solo con índice declarado; sin índice, 1 marcado sin ajuste', () => {
  const conIndice = calcularComparacion({
    testigos: [testigoBase({
      indiceTemporal: { fuente: 'Índice declarado por el tasador', fechaBase: '2025-01-01', indiceBase: 100, indiceValoracion: 110 },
    })],
    fechaValoracion: FECHA,
  });
  cerca(conIndice.filas[0].factorTemporal, 1.1);
  cerca(conIndice.filas[0].precioUnitarioAjustado, 2.2);
  const sinIndice = calcularComparacion({ testigos: [testigoBase()], fechaValoracion: FECHA });
  assert.equal(sinIndice.filas[0].factorTemporal, 1);
  assert.equal(sinIndice.filas[0].ajusteTemporal.etiqueta, 'sin ajuste temporal');
  assert.equal(factorTemporal(null).aplicado, false);
  assert.throws(() => factorTemporal({ indiceBase: 100, indiceValoracion: 110 }), /Índice temporal incompleto/);
});

test('T12: pesos por verificación/antigüedad/distancia/similitud y aviso n<3', () => {
  // Reciente verificado a 0 km: bruto 1×1×1×1 = 1.
  // Oferta sin verificar (0,4), 24 meses (1/2), 10 km (1/2), similitud
  // geométrica de [1, 0,25] = 0,5 => bruto 0,4×0,5×0,5×0,5 = 0,05.
  // Pesos: 1/1,05 y 0,05/1,05.
  const r = calcularComparacion({
    testigos: [
      testigoBase({ id: 'cerca', distanciaKm: 0 }),
      testigoBase({
        id: 'lejos', fecha: '2024-01-01', tipoDato: 'oferta', verificacion: 'oferta_sin_verificar',
        distanciaKm: 10, similitud: { cultivo: 1, agua: 0.25 },
      }),
    ],
    fechaValoracion: FECHA,
  });
  cerca(r.filas[1].pesoBruto, 0.05);
  cerca(r.filas[0].peso, 1 / 1.05);
  cerca(r.filas[1].peso, 0.05 / 1.05);
  cerca(r.resultados.sumaPesos, 1);
  assert.ok(r.avisos.some((a) => /Evidencia débil/.test(a)));
  assert.ok(r.avisos.some((a) => /ofertas sin verificar/i.test(a)));
});

// ---------- T13 ----------
test('T13: tabla auditable con coeficientes, pesos, excluidos y notas de fórmula', () => {
  const tabla = tablaComparacion({
    testigos: [...cincoTestigos(), testigoBase({ id: 'F', exclusion: { excluido: true, motivo: 'Duplicado de A' } })],
    fechaValoracion: FECHA, superficieAdoptada: { m2: 20000, etiqueta: 'catastral' },
  });
  assert.ok(tabla.columnas.some((c) => c.clave === 'coef_agua'));
  const b = tabla.filas.find((f) => f.id === 'B');
  assert.equal(b.coef_agua, 1.5);
  assert.match(b.justificaciones.agua, /secano/);
  cerca(b.pesoPct, 20);
  assert.equal(tabla.filas.find((f) => f.id === 'E').estado, 'atípico (incluido)');
  assert.equal(tabla.excluidos.length, 1);
  assert.match(tabla.excluidos[0].estado, /excluido: Duplicado/);
  assert.equal(tabla.resumen.valorAdoptado, null);
  assert.ok(tabla.notasPie.some((n) => /peso normalizado = peso bruto \/ suma de pesos brutos/.test(n)));
});

// ---------- T14 ----------
// Renta a mano: 12000 − 100×12 (mensual) − 600 (vacante/riesgo) = 10200 €/año.
// V = 10200 / 0,05 = 204000 €. Sensibilidad 4/4,5/5/5,5/6 %.
const capitalizacionBase = (extra = {}) => calcularCapitalizacion({
  partidas: [
    { concepto: 'Arrendamiento', tipo: 'ingreso', importe: 12000, periodicidad: 'anual', procedencia: 'Contrato aportado', anio: 2025 },
    { concepto: 'Mantenimiento', tipo: 'gasto', importe: 100, periodicidad: 'mensual', procedencia: 'Facturas 2025' },
    { concepto: 'Vacancia/riesgo de cobro', tipo: 'vacante_riesgo', importe: 600, procedencia: 'Criterio del tasador' },
  ],
  tasa: { porcentaje: 5, fuente: 'Arrendamientos comparables citados' },
  hipotesisRentaConstanteDeclarada: true,
  ...extra,
});

test('T14: renta por partidas, perpetuidad y sensibilidad ±0,5/±1 punto', () => {
  const r = capitalizacionBase();
  assert.equal(r.rentaNeta, 10200);
  assert.equal(r.ingresosAnuales, 12000);
  assert.equal(r.gastosAnuales, 1200);
  assert.equal(r.vacantesRiesgoAnuales, 600);
  assert.equal(r.valor, 204000);
  assert.equal(r.estado, 'calculado');
  assert.deepEqual(r.sensibilidad.map((s) => s.tasaPct), [4, 4.5, 5, 5.5, 6]);
  cerca(r.sensibilidad[0].valor, 255000);
  cerca(r.sensibilidad[1].valor, 10200 / 0.045);
  cerca(r.sensibilidad[4].valor, 170000);
  assert.ok(r.sensibilidad[0].variacionPct > 0 && r.sensibilidad[4].variacionPct < 0);
});

test('T14: sin procedencia de tasa es provisional; renta negativa o sin hipótesis no da valor', () => {
  const sinFuente = capitalizacionBase({ tasa: { porcentaje: 5 } });
  assert.equal(sinFuente.estado, 'provisional');
  assert.equal(sinFuente.cerrable, false);
  assert.ok(sinFuente.faltas.some((f) => /tasa/i.test(f)));
  const negativa = calcularCapitalizacion({
    partidas: [{ concepto: 'Gasto', tipo: 'gasto', importe: 1000, procedencia: 'Factura' }],
    tasa: { porcentaje: 5, fuente: 'Referencia citada' }, hipotesisRentaConstanteDeclarada: true,
  });
  assert.equal(negativa.valor, null);
  assert.match(negativa.motivoSinValor, /no positiva/);
  const sinHipotesis = capitalizacionBase({ hipotesisRentaConstanteDeclarada: false });
  assert.equal(sinHipotesis.valor, null);
  assert.throws(() => capitalizacionBase({ tasa: { porcentaje: 0, fuente: 'x' } }), /tasa.*> 0/i);
});

test('T14: flujos descontados con residual y separación suelo/plantación', () => {
  const r = capitalizacionBase({
    flujos: [
      { anio: 2027, flujoNeto: 10000, procedencia: 'Presupuesto declarado' },
      { anio: 2028, flujoNeto: 10000, procedencia: 'Presupuesto declarado' },
    ],
    tasaDescuento: { porcentaje: 10, fuente: 'Criterio justificado del tasador' },
    valorResidual: 5000, vidaUtilRestanteAnios: 2,
    separacion: { valorSueloDeclarado: 100000, fuenteSuelo: 'Comparación de suelo desnudo' },
    mejoraTambienValoradaPorCoste: true,
  });
  // VAN = 10000/1,1 + 10000/1,21 + 5000/1,21 = 21487,6033…
  cerca(r.flujosDescontados.van, 10000 / 1.1 + 10000 / 1.21 + 5000 / 1.21, 1e-6);
  assert.equal(r.separacion.valorSueloDeclarado, 100000);
  assert.equal(r.separacion.valorPlantacionMejorasDerivado, 104000);
  assert.ok(r.avisos.some((a) => /doble cómputo/i.test(a)));
});

test('T14: reutiliza presupuestos de cultivo verificados (agrarian-income)', () => {
  const r = calcularCapitalizacion({
    superficieM2: 10000,
    cropBudgets: [{ cropName: 'Olivar', campaign: '2025', areaHa: 1, productionPerHa: 1000, productionUnit: 'kg', priceEurPerUnit: 1, variableCostEurHa: 400, fixedCostEurHa: 100, subsidyEurHa: 0, source: 'Cuaderno', verified: true }],
    tasa: { porcentaje: 5, fuente: 'Referencia citada' }, hipotesisRentaConstanteDeclarada: true,
  });
  assert.equal(r.rentaNeta, 500);
  assert.equal(r.valor, 10000);
});

// ---------- T15 ----------
// Balsa: 100000×(1−10/50)+5000 = 85000. Riego: 2×10000×(1−20/20)+2000 = 2000.
// Mejoras 87000 + suelo declarado 50000 = 137000 (> comparación 100000 +20 %).
test('T15: depreciación por elemento, incompleto señalado y alerta frente a comparación', () => {
  const r = calcularCoste({
    elementos: [
      { descripcion: 'Balsa', cantidad: 1, unidad: 'ud', costeUnitario: 100000, edadAnios: 10, vidaUtilAnios: 50, residual: 5000, fuenteCoste: 'Presupuesto instalador' },
      { descripcion: 'Riego', cantidad: 2, unidad: 'ha', costeUnitario: 10000, edadAnios: 20, vidaUtilAnios: 20, residual: 2000, fuenteCoste: 'Factura' },
      { descripcion: 'Invernadero', cantidad: 1, edadAnios: 5, vidaUtilAnios: 15 },
      { descripcion: 'Cerramiento no comprobado', cantidad: 1, costeUnitario: 8000, edadAnios: 1, vidaUtilAnios: 20, comprobado: false, fuenteCoste: 'Declarado' },
    ],
    valorSueloDeclarado: { importe: 50000, fuente: 'Comparación de suelo' },
    valorComparacionTotal: 100000,
  });
  assert.equal(r.elementos[0].valorDepreciado, 85000);
  assert.equal(r.elementos[1].valorDepreciado, 2000); // agotado: solo residual
  assert.equal(r.elementos[2].incompleto, true);
  assert.equal(r.elementos[2].valorDepreciado, null); // no se inventa
  assert.equal(r.elementos[3].valorDepreciado, null); // no comprobado ≠ cero confirmado
  assert.equal(r.valorMejorasDepreciado, 87000);
  assert.equal(r.valorTotal, 137000);
  assert.equal(r.estado, 'provisional');
  assert.equal(r.alertaComparacion.supera, true);
  assert.ok(r.avisos.some((a) => /supera la comparación/.test(a)));
});

test('T15: sin suelo declarado no hay total; factor de estado ≠1 exige justificación', () => {
  const sinSuelo = calcularCoste({
    elementos: [{ descripcion: 'Balsa nueva', cantidad: 1, costeUnitario: 50000, edadAnios: 0, vidaUtilAnios: 50, fuenteCoste: 'Presupuesto' }],
  });
  assert.equal(sinSuelo.valorMejorasDepreciado, 50000);
  assert.equal(sinSuelo.valorTotal, null);
  assert.throws(() => calcularCoste({
    elementos: [{ descripcion: 'Balsa', cantidad: 1, costeUnitario: 50000, edadAnios: 25, vidaUtilAnios: 50, factorEstado: 0.9, fuenteCoste: 'x' }],
  }), /sin justificación/);
  const conEstado = calcularCoste({
    elementos: [{ descripcion: 'Balsa', cantidad: 1, costeUnitario: 50000, edadAnios: 25, vidaUtilAnios: 50, factorEstado: 0.9, justificacionFactorEstado: 'Fisuras observadas en visita', fuenteCoste: 'Presupuesto' }],
    valorSueloDeclarado: { importe: 10000, fuente: 'Comparación' },
  });
  assert.equal(conEstado.valorMejorasDepreciado, 22500); // 50000×0,5×0,9
  assert.equal(conEstado.valorTotal, 32500);
  assert.equal(conEstado.estado, 'calculado');
});

// ---------- T16 ----------
const metodosBase = () => ({
  comparacion: { estado: 'calculado', valorTotal: 200000, superficieM2: 20000, fechaDatos: FECHA, hipotesis: '5 testigos, media ponderada', confianza: 'media' },
  capitalizacion: { estado: 'calculado', valorTotal: 204000, superficieM2: 20000, fechaDatos: FECHA, hipotesis: 'Renta constante declarada', confianza: 'media' },
  coste: { estado: 'no_aplica', motivo: 'Sin mejoras relevantes comprobadas' },
});
const JUSTIFICACION = 'Se adopta por convergencia de comparación y capitalización, con testigos verificados y renta documentada.';

test('T16: sin adopción manual no se rellena el valor (la media es solo referencia)', () => {
  const r = reconciliar({ metodos: metodosBase() });
  assert.equal(r.valorAdoptado, null);
  assert.equal(r.mediaReferencia.importe, 202000);
  assert.equal(r.mediaReferencia.esValorAdoptado, false);
  assert.match(r.mediaReferencia.etiqueta, /NO adoptada/);
  assert.equal(r.puedeCerrar, false);
  assert.equal(r.rango.minimo, 200000);
  assert.equal(r.rango.maximo, 204000);
  cerca(r.rango.dispersionPctSobreMinimo, 2);
  assert.equal(r.divergencia, false);
  assert.throws(() => reconciliar({ metodos: metodosBase(), valorAdoptado: { importe: 202000 } }), /justificación/);
});

test('T16: adopción manual justificada cierra; cambiar un método marca revisión sin tocar el importe', () => {
  const adopcion = adoptarValor({
    importe: 202000, justificacion: JUSTIFICACION, fecha: FECHA,
    superficieReferencia: { m2: 20000, etiqueta: 'superficie catastral adoptada' },
    metodos: metodosBase(),
  });
  cerca(adopcion.valorUnitarioAdoptado, 10.1);
  const ok = reconciliar({ metodos: metodosBase(), valorAdoptado: adopcion });
  assert.equal(ok.puedeCerrar, true);
  assert.equal(ok.adopcionPendienteRevision, false);

  const cambiados = metodosBase();
  cambiados.comparacion = { ...cambiados.comparacion, valorTotal: 280000 };
  const revision = revisarAdopcion(adopcion, cambiados);
  assert.equal(revision.adopcionPendienteRevision, true);
  assert.equal(revision.importeAdoptado, 202000);
  const r = reconciliar({ metodos: cambiados, valorAdoptado: adopcion });
  assert.equal(r.adopcionPendienteRevision, true);
  assert.equal(r.valorAdoptado.importe, 202000); // intacto
  assert.equal(r.puedeCerrar, false);
  assert.equal(r.divergencia, true); // (280000−204000)/204000 ≈ 37,3 % > 30 %
});

test('T16: divergencia y adoptado fuera de rango avisan; no_aplica sin motivo bloquea', () => {
  const r = reconciliar({
    metodos: {
      comparacion: { estado: 'calculado', valorTotal: 100000 },
      capitalizacion: { estado: 'provisional', valorTotal: 200000, motivo: 'Tasa sin procedencia' },
      coste: { estado: 'no_aplica' },
    },
    valorAdoptado: { importe: 250000, justificacion: JUSTIFICACION, fecha: FECHA, superficieReferenciaM2: 10000 },
  });
  assert.equal(r.divergencia, true);
  assert.ok(r.avisos.some((a) => /fuera del rango/.test(a)));
  assert.ok(r.bloqueosCierre.some((b) => /no aplica sin motivo/.test(b)));
  assert.equal(r.puedeCerrar, false);
});
