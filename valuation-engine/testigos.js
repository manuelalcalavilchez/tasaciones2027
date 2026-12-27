// T11. Modelo de testigo completo y trazable (cálculo puro, sin inventar datos).
// Dato desconocido = null (se muestra «no consta»), nunca cero ni valor por defecto.

export const TIPOS_DATO_TESTIGO = Object.freeze([
  'transaccion', 'oferta', 'tasacion_anterior', 'referencia_oficial', 'declarado',
]);
export const VERIFICACIONES_TESTIGO = Object.freeze([
  'verificada_documental', 'contrastada', 'declarada', 'oferta_sin_verificar',
]);
export const AGUAS_TESTIGO = Object.freeze(['secano', 'regadio']);

const textoONulo = (v) => {
  if (v === null || v === undefined) return null;
  const t = String(v).trim();
  return t ? t : null;
};
const numeroONulo = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function errorValidacion(mensaje, errores) {
  const error = new Error(mensaje);
  error.status = 422;
  if (errores) error.errores = errores;
  return error;
}

/** Presentación de un dato: desconocido -> «no consta». */
export function mostrarDato(valor) {
  return valor === null || valor === undefined || valor === '' ? 'no consta' : valor;
}

function normalizarFecha(valor, errores) {
  const texto = textoONulo(valor);
  if (!texto) return null;
  const fecha = texto.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) {
    errores.push(`Fecha del testigo no válida: «${texto}» (se espera AAAA-MM-DD).`);
    return null;
  }
  return fecha;
}

function normalizarEnum(valor, permitidos, etiqueta, errores, alias = {}) {
  let texto = textoONulo(valor);
  if (!texto) return null;
  texto = texto.toLowerCase().replace(/[\s-]+/g, '_')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  texto = alias[texto] || texto;
  if (!permitidos.includes(texto)) {
    errores.push(`${etiqueta} no reconocido: «${valor}». Valores admitidos: ${permitidos.join(', ')}.`);
    return null;
  }
  return texto;
}

/**
 * Normaliza y valida un testigo. Precio y superficie son imprescindibles para
 * el precio unitario (> 0); el resto puede faltar (borrador) y lo lista
 * completitudTestigo(). Superficie admite superficieM2, superficieHa o
 * superficie + unidadSuperficie ('m2' | 'ha'); la conversión queda registrada.
 * Opciones: { fechaValoracion } para rechazar fechas futuras (salvo
 * fechaFuturaJustificada, p. ej. oferta programada).
 */
export function normalizarTestigo(input = {}, opciones = {}) {
  const errores = [];
  const precioTotal = numeroONulo(input.precioTotal ?? input.precioTotalEur ?? input.priceEur);
  if (precioTotal === null || precioTotal <= 0) errores.push('El precio total del testigo debe ser mayor que 0.');

  const moneda = textoONulo(input.moneda) || 'EUR';
  if (moneda.toUpperCase() !== 'EUR') errores.push(`Moneda no admitida: «${moneda}» (solo EUR).`);

  let superficieM2 = numeroONulo(input.superficieM2 ?? input.surfaceM2);
  let superficieEntrada = superficieM2 !== null ? { valor: superficieM2, unidad: 'm2' } : null;
  let conversion = null;
  const superficieHaEntrada = numeroONulo(input.superficieHa);
  const superficieGenerica = numeroONulo(input.superficie);
  const unidad = (textoONulo(input.unidadSuperficie) || '').toLowerCase();
  if (superficieM2 === null && superficieHaEntrada !== null) {
    superficieEntrada = { valor: superficieHaEntrada, unidad: 'ha' };
    superficieM2 = superficieHaEntrada * 10000;
    conversion = { factor: 10000, descripcion: '1 ha = 10.000 m²', de: 'ha', a: 'm2' };
  } else if (superficieM2 === null && superficieGenerica !== null) {
    if (unidad === 'ha') {
      superficieEntrada = { valor: superficieGenerica, unidad: 'ha' };
      superficieM2 = superficieGenerica * 10000;
      conversion = { factor: 10000, descripcion: '1 ha = 10.000 m²', de: 'ha', a: 'm2' };
    } else if (unidad === 'm2' || unidad === 'm²' || unidad === '') {
      superficieEntrada = { valor: superficieGenerica, unidad: 'm2' };
      superficieM2 = superficieGenerica;
    } else {
      errores.push(`Unidad de superficie no admitida: «${input.unidadSuperficie}» (m2 o ha).`);
    }
  }
  if (superficieM2 === null || superficieM2 <= 0) errores.push('La superficie del testigo debe ser mayor que 0.');

  const fecha = normalizarFecha(input.fecha, errores);
  const fechaValoracion = normalizarFecha(opciones.fechaValoracion, []) || new Date().toISOString().slice(0, 10);
  const fechaFuturaJustificada = textoONulo(input.fechaFuturaJustificada);
  if (fecha && fecha > fechaValoracion && !fechaFuturaJustificada) {
    errores.push(`La fecha del testigo (${fecha}) es posterior a la fecha de valoración (${fechaValoracion}); si es una oferta programada, aporta fechaFuturaJustificada.`);
  }

  const distanciaKm = numeroONulo(input.distanciaKm);
  if (distanciaKm !== null && distanciaKm < 0) errores.push('La distancia al sujeto no puede ser negativa.');

  const tipoDato = normalizarEnum(input.tipoDato, TIPOS_DATO_TESTIGO, 'Tipo de dato', errores, {
    transaccion_verificada: 'transaccion', venta: 'transaccion', otro_declarado: 'declarado',
  });
  const verificacion = normalizarEnum(input.verificacion, VERIFICACIONES_TESTIGO, 'Verificación', errores, {
    verificada: 'verificada_documental', documental: 'verificada_documental',
    contrastada_por_el_tasador: 'contrastada', declarado_sin_verificar: 'declarada',
    declarada_sin_verificar: 'declarada', sin_verificar: 'oferta_sin_verificar',
  });
  const agua = normalizarEnum(input.agua, AGUAS_TESTIGO, 'Agua (secano/regadío)', errores);

  if (errores.length) throw errorValidacion(`Testigo no válido: ${errores.join(' ')}`, errores);

  return {
    id: textoONulo(input.id) ?? (input.id ?? null),
    precioTotal,
    moneda: 'EUR',
    superficieM2,
    superficieHa: superficieM2 / 10000,
    superficieEntrada,
    conversionSuperficie: conversion,
    precioUnitario: precioTotal / superficieM2, // €/m², sin redondear
    precioUnitarioHa: (precioTotal / superficieM2) * 10000,
    fecha,
    fechaFuturaJustificada,
    tipoDato,
    fuente: textoONulo(input.fuente ?? input.source),
    enlaceDocumento: textoONulo(input.enlaceDocumento ?? input.enlace ?? input.documento),
    ubicacion: textoONulo(input.ubicacion),
    municipio: textoONulo(input.municipio),
    coordenadas: input.coordenadas ?? null,
    distanciaKm,
    // Solo se etiqueta el tipo si lo declara quien aporta el dato.
    distanciaTipo: textoONulo(input.distanciaTipo),
    cultivo: textoONulo(input.cultivo ?? input.uso),
    agua,
    regimenAgua: textoONulo(input.regimenAgua),
    acceso: textoONulo(input.acceso),
    pendiente: textoONulo(input.pendiente) ?? numeroONulo(input.pendiente),
    estado: textoONulo(input.estado),
    verificacion,
    notas: textoONulo(input.notas),
  };
}

/** Versión sin excepción: { valido, errores, testigo|null }. */
export function validarTestigo(input = {}, opciones = {}) {
  try {
    return { valido: true, errores: [], testigo: normalizarTestigo(input, opciones) };
  } catch (error) {
    return { valido: false, errores: error.errores || [error.message], testigo: null };
  }
}

const CAMPOS_DEFENSA = [
  ['fuente', 'Fuente', true],
  ['fecha', 'Fecha de operación/oferta', true],
  ['tipoDato', 'Tipo de dato (transacción/oferta/…)', true],
  ['verificacion', 'Estado de verificación', true],
  ['enlaceDocumento', 'Enlace o documento asociado', true],
  ['cultivo', 'Cultivo/uso', true],
  ['agua', 'Secano/regadío', true],
  ['acceso', 'Acceso', true],
  ['distanciaKm', 'Distancia al sujeto', false],
  ['notas', 'Notas', false],
];

/**
 * Qué falta para defender el testigo en un informe. Acepta un testigo ya
 * normalizado o uno en bruto (si ni siquiera normaliza, lo dice).
 */
export function completitudTestigo(input = {}, opciones = {}) {
  let testigo = input;
  if (input.precioUnitario === undefined || input.superficieM2 === undefined) {
    const validacion = validarTestigo(input, opciones);
    if (!validacion.valido) {
      return {
        completa: false, esDefendible: false, porcentaje: 0,
        faltan: validacion.errores.map((motivo) => ({ campo: null, etiqueta: 'Datos básicos', motivo })),
      };
    }
    testigo = validacion.testigo;
  }
  const faltan = [];
  for (const [campo, etiqueta, imprescindible] of CAMPOS_DEFENSA) {
    if (testigo[campo] === null || testigo[campo] === undefined || testigo[campo] === '') {
      faltan.push({ campo, etiqueta, imprescindible, motivo: `${etiqueta}: no consta.` });
    }
  }
  if (!testigo.ubicacion && !testigo.municipio && !testigo.coordenadas) {
    faltan.push({ campo: 'ubicacion', etiqueta: 'Ubicación/municipio', imprescindible: true, motivo: 'Ubicación/municipio: no consta.' });
  }
  const total = CAMPOS_DEFENSA.length + 1;
  const imprescindiblesFaltan = faltan.filter((f) => f.imprescindible);
  return {
    completa: faltan.length === 0,
    esDefendible: imprescindiblesFaltan.length === 0,
    porcentaje: Math.round(((total - faltan.length) / total) * 100),
    faltan,
  };
}

export function congelarProfundo(valor) {
  if (valor && typeof valor === 'object' && !Object.isFrozen(valor)) {
    for (const clave of Object.keys(valor)) congelarProfundo(valor[clave]);
    Object.freeze(valor);
  }
  return valor;
}

/** Copia congelada para el informe: editar el testigo después no la altera. */
export function congelarTestigo(testigo) {
  const copia = JSON.parse(JSON.stringify(testigo));
  return congelarProfundo(copia);
}

export function congelarTestigos(testigos = []) {
  return congelarProfundo(testigos.map((t) => JSON.parse(JSON.stringify(t))));
}
