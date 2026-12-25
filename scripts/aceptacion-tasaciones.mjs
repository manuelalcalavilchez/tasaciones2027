// T19/T20. Aceptación completa en copia aislada (sin producción ni BD):
//  a) Dossier territorial de la parcela de control 47173A01900561 con datos
//     vivos de solo lectura (Catastro/SIGPAC/territorio/PNOA) usando las
//     funciones existentes; si un servicio falla, el PDF sale igualmente con
//     estado parcial/no disponible honesto y declarado (BORRADOR si falta un
//     requisito esencial). No se inventa valor para esta parcela.
//  b) Expediente de valoración fixture SINTÉTICO etiquetado PRUEBA, con
//     testigos (atípico incluido), capitalización con sensibilidad y flujos,
//     coste por elementos, reconciliación y adopción manual justificada.
// Verificaciones automáticas sobre ambos PDF (páginas, numeración, sin
// páginas solo-pie, sin enlaces de Andalucía en Valladolid, recinto 561/1
// principal si SIGPAC vivo respondió, sin «ok» visible, cifras del fixture).
// Uso: node scripts/aceptacion-tasaciones.mjs [directorioSalida]
//      ACEPTACION_SIN_RED=1 node scripts/aceptacion-tasaciones.mjs (sin red)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchCadastralData, contrasteSuperficiesParcela } from '../cadastre.js';
import { fetchSigpacAnalysis } from '../sigpac.js';
import { analyzeTerritorialContext } from '../territorial.js';
import { obtenerMapaParcela } from '../mapa-parcela.js';
import { buildCadastralPdf } from '../report.js';
import { buildValuationPdf } from '../valuation-engine/report.js';
import { calculateValuation } from '../valuation-engine/calculation.js';
import { verificarPdf, detectarDefectosAceptacion } from '../pdf-texto.js';
import { archivarInforme, crearIdInforme, hashPdf } from '../informe-archivo.js';
import { PLANTILLAS_VERSION } from '../plantillas-informe.js';

export const REFERENCIA_CONTROL = '47173A01900561';

const salidaDossier = {
  tipoSalida: 'dossier_sin_valor', finalidad: null, finalidadEtiqueta: null,
  tipoSalidaEtiqueta: 'Dossier territorial sin valor',
  alcance: 'Dossier territorial sin valor: no contiene valoración, no es una tasación homologada y no se le pide finalidad financiera ni CEE.',
  cee: { estado: 'no_aplica', conclusion: 'CEE no aplicable a un dossier territorial sin valor; no se pide finalidad financiera ni CEE en esta salida.' },
};

async function intentar(nombre, fn, estadoServicios) {
  try {
    const valor = await fn();
    estadoServicios[nombre] = 'respondio';
    return valor;
  } catch (error) {
    estadoServicios[nombre] = `no_disponible: ${error.message}`;
    return null;
  }
}

export async function construirDossierControl({ vivo = true } = {}) {
  const estadoServicios = {};
  let cadastral = null;
  if (vivo) {
    cadastral = await intentar('catastro', () => fetchCadastralData(REFERENCIA_CONTROL), estadoServicios);
  } else {
    estadoServicios.catastro = 'no_consultado (aceptación sin red)';
  }
  const data = cadastral ? { ...cadastral } : {
    parcelReference: REFERENCIA_CONTROL, cadastralUnits: [], constructions: [],
    subparcels: [], property: {}, parcel: {}, geometry: null, sources: [],
    warnings: ['Catastro no disponible en la aceptación: dossier parcial declarado, sin datos inventados.'],
  };
  delete data.raw;
  const geometry = data.geometry || null;
  let mapa = null;
  if (vivo && geometry) {
    data.sigpac = await intentar('sigpac', () => fetchSigpacAnalysis(geometry), estadoServicios)
      || { status: 'unavailable', estado: 'no_disponible', recintos: [], recintosCount: 0, warnings: ['SIGPAC no disponible en la aceptación.'], queriedAt: new Date().toISOString() };
    data.territorial = await intentar('territorio', () => analyzeTerritorialContext(geometry), estadoServicios)
      || { queriedAt: new Date().toISOString(), terrain: { status: 'unavailable', warning: 'Relieve no disponible en la aceptación.' }, protectedAreas: { status: 'unavailable', estado: 'no_disponible', intersections: [], layers: [], afecciones: [] } };
    mapa = await intentar('pnoa', () => obtenerMapaParcela(geometry), estadoServicios);
    if (mapa && mapa.estado !== 'correcto') estadoServicios.pnoa = `no_disponible: ${mapa.motivo}`;
  } else {
    estadoServicios.sigpac = estadoServicios.sigpac || 'no_consultado (sin geometría o sin red)';
    estadoServicios.territorio = estadoServicios.territorio || 'no_consultado (sin geometría o sin red)';
    estadoServicios.pnoa = estadoServicios.pnoa || 'no_consultado (sin geometría o sin red)';
    data.sigpac = data.sigpac || { status: 'not_consulted', estado: 'no_comprobado', recintos: [], recintosCount: 0, warnings: [] };
  }
  data.contrasteSuperficies = contrasteSuperficiesParcela({
    superficieCatastralM2: data.parcel?.areaM2 ?? data.property?.landSurfaceM2 ?? null,
    geometry, sigpac: data.sigpac,
  });
  data.initialAssumptions = {
    tipoSalida: 'dossier_sin_valor', finalidad: null,
    estadoConstruccion: (data.constructions || []).length ? 'desconocido' : 'sin_edificacion',
    estadoCee: 'no_aplica',
  };
  data.salida = salidaDossier;
  data.dataVersion = `aceptacion-${new Date().toISOString()}`;
  const analysis = {
    id: `aceptacion-${REFERENCIA_CONTROL}`,
    reference_catastral: REFERENCIA_CONTROL,
    parcel_reference: REFERENCIA_CONTROL,
    geometry_geojson: geometry,
    created_at: new Date().toISOString(),
    data,
  };
  return { analysis, mapa, estadoServicios };
}

// Fixture sintético: cifras calculables a mano (ver tests/aceptacion.test.js).
// Comparación: unitarios ajustados 2,3,4,5,10 €/m², pesos iguales ->
// media ponderada 4,8 €/m² x 20.000 m² = 96.000 € (E atípico incluido).
// Capitalización: (6.000 - 50x12 - 600) / 0,05 = 4.800/0,05 = 96.000 €.
// Coste: balsa 20.000x(1-10/50)+1.000=17.000; riego 10.000x(1-5/20)=7.500;
// mejoras 24.500 + suelo declarado 70.000 = 94.500 €. Adoptado manual 95.500 €.
export function construirFixtureValoracion() {
  const fechaValoracion = '2026-12-20';
  const testigo = (extra) => ({
    precioTotal: 20000, superficieM2: 10000, fecha: fechaValoracion,
    tipoDato: 'transaccion', fuente: 'Fixture sintético de prueba (sin transacción real)',
    municipio: 'Municipio de prueba', cultivo: 'Cultivo de prueba', agua: 'secano',
    acceso: 'Camino de prueba', verificacion: 'verificada_documental', distanciaKm: 0,
    ...extra,
  });
  const justificacion = 'Adopción manual del fixture de prueba: convergencia de comparación (96.000 €) '
    + 'y capitalización (96.000 €), coste algo menor (94.500 €) por suelo declarado; '
    + 'se adopta 95.500 € sin promediar automáticamente ningún método.';
  const calculations = calculateValuation({
    surfaceM2: 20000,
    etiquetaSuperficie: 'superficie sintética de prueba adoptada',
    fechaValoracion,
    testigos: [
      testigo({ id: 'A' }),
      testigo({ id: 'B', coeficientes: { agua: { valor: 1.5, justificacion: 'Fixture: testigo de secano frente a sujeto con riego de apoyo' } } }),
      testigo({ id: 'C', precioTotal: 40000 }),
      testigo({ id: 'D', precioTotal: 50000 }),
      testigo({ id: 'E', precioTotal: 100000 }),
      // Excluido manual con motivo: se muestra en tabla UI/PDF con su
      // motivo y no entra en estadísticos ni altera las cifras de arriba.
      testigo({ id: 'F', excluido: true, motivoExclusion: 'Duplicado del testigo A en el fixture de prueba; excluido manualmente para no contar dos veces la misma evidencia.' }),
    ],
    capitalizacion: {
      partidas: [
        { concepto: 'Arrendamiento (fixture)', tipo: 'ingreso', importe: 6000, periodicidad: 'anual', procedencia: 'Contrato sintético de prueba', anio: 2026 },
        { concepto: 'Mantenimiento (fixture)', tipo: 'gasto', importe: 50, periodicidad: 'mensual', procedencia: 'Facturas sintéticas de prueba' },
        { concepto: 'Vacancia/riesgo (fixture)', tipo: 'vacante_riesgo', importe: 600, procedencia: 'Criterio declarado en el fixture' },
      ],
      tasa: { porcentaje: 5, fuente: 'Tasa sintética de prueba declarada en el fixture' },
      hipotesisRentaConstanteDeclarada: true,
      flujos: [
        { anio: 2027, flujoNeto: 5000, procedencia: 'Flujo sintético de prueba' },
        { anio: 2028, flujoNeto: 5000, procedencia: 'Flujo sintético de prueba' },
      ],
      tasaDescuento: { porcentaje: 10, fuente: 'Tasa de descuento sintética de prueba' },
      valorResidual: 90000, vidaUtilRestanteAnios: 2,
    },
    costeDetallado: {
      elementos: [
        { descripcion: 'Balsa (fixture)', cantidad: 1, unidad: 'ud', costeUnitario: 20000, edadAnios: 10, vidaUtilAnios: 50, residual: 1000, fuenteCoste: 'Presupuesto sintético de prueba' },
        { descripcion: 'Riego (fixture)', cantidad: 2, unidad: 'ha', costeUnitario: 5000, edadAnios: 5, vidaUtilAnios: 20, residual: 0, fuenteCoste: 'Factura sintética de prueba' },
      ],
      valorSueloDeclarado: { importe: 70000, fuente: 'Comparación de suelo desnudo del fixture sintético' },
    },
    adopcion: { importe: 95500, justificacion, fecha: fechaValoracion },
  });
  const salida = {
    tipoSalida: 'informe_valoracion', finalidad: 'otra',
    finalidadEtiqueta: 'Otra finalidad (fixture sintético de prueba)',
    tipoSalidaEtiqueta: 'Informe de valoración por finalidad',
    alcance: 'Informe de valoración genérico para otra finalidad. No implica conformidad con la Orden ECO/805/2003 ni que sea una tasación homologada.',
    cee: { estado: 'no_aplica', bloquea: false, conclusion: 'Sin edificación catastral según los datos del fixture; CEE no aplicable según los datos consultados.' },
  };
  const row = {
    id: 'fixture-valoracion-prueba', analysis_id: 'fixture-analisis-prueba',
    reference_catastral: '00000A00000000', parcel_reference: '00000A00000000',
    status: 'draft', valuation_date: fechaValoracion,
    adopted_value_eur: 95500, adopted_method: justificacion,
    data: {
      surfaceM2: 20000, inspectionDate: '2026-12-18',
      assumptions: 'EXPEDIENTE SINTÉTICO DE PRUEBA: todos los datos, testigos, rentas, costes y el valor adoptado son ficticios y solo sirven para verificar el programa. No es una tasación real ni el valor de la parcela de control.',
      cultivationNotes: 'Cultivo ficticio del fixture de prueba.',
      improvementsDescription: 'Balsa y riego ficticios del fixture de prueba.',
      reservesNotes: 'Sin reservas reales: fixture sintético de prueba.',
    },
    calculations,
    analysis_data: {
      parcelReference: '00000A00000000',
      cadastralUnits: [{
        referenceCatastral: '00000A000000000000XX', propertyType: 'RU', use: 'Agrario (fixture)',
        municipality: 'Municipio de prueba', province: 'Valladolid',
        address: 'PARAJE DE PRUEBA', paraje: 'Prueba', polygon: '1', parcel: '1', surfaceM2: 0,
      }],
      constructions: [], subparcels: [],
      property: { landSurfaceM2: 20000 }, parcel: { areaM2: 20000 },
      initialAssumptions: { tipoSalida: 'informe_valoracion', finalidad: 'otra', estadoConstruccion: 'sin_edificacion', estadoCee: 'no_aplica' },
      salida, sources: [], sigpac: { status: 'not_consulted', estado: 'no_comprobado', recintos: [] },
      dataVersion: 'fixture-prueba-v1',
    },
    salida,
  };
  return { row, calculations, justificacion, fechaValoracion };
}

function guardarPdf(directorio, nombre, pdf, verificacion, extra = {}) {
  fs.mkdirSync(directorio, { recursive: true });
  const rutaPdf = path.join(directorio, nombre);
  fs.writeFileSync(rutaPdf, pdf);
  const hash = hashPdf(pdf);
  const rutaTxt = rutaPdf.replace(/\.pdf$/i, '.txt');
  const texto = [
    `Archivo: ${nombre}`,
    `Páginas: ${verificacion.pageCount}`,
    `Tamaño: ${pdf.length} bytes`,
    `SHA-256: ${hash}`,
    ...Object.entries(extra).map(([clave, valor]) => `${clave}: ${typeof valor === 'string' ? valor : JSON.stringify(valor)}`),
    '',
    ...verificacion.pages.flatMap((page, index) => [`--- Página ${index + 1} de ${verificacion.pageCount} ---`, page, '']),
  ].join('\n');
  fs.writeFileSync(rutaTxt, texto);
  return { rutaPdf, rutaTxt, hashSha256: hash, paginas: verificacion.pageCount, bytes: pdf.length };
}

export async function generarAceptacion({ directorioSalida, vivo = true } = {}) {
  const directorio = directorioSalida
    || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const fallos = [];

  const { analysis, mapa, estadoServicios } = await construirDossierControl({ vivo });
  const informeDossierId = crearIdInforme({ referencia: REFERENCIA_CONTROL });
  const pdfDossier = await buildCadastralPdf(analysis, {
    informeId: informeDossierId,
    map: mapa ? (mapa.estado === 'correcto' ? { buffer: mapa.buffer, bbox: mapa.bbox, mapa } : mapa) : undefined,
    skipMap: !mapa,
  });
  const verDossier = verificarPdf(pdfDossier, { etiqueta: 'dossier' });
  fallos.push(...verDossier.fallos);
  if (/andaluc/i.test(verDossier.text) || verDossier.uris.some(uri => /andaluc/i.test(uri))) {
    fallos.push('dossier Valladolid: enlace o texto de Andalucía');
  }
  const principal = analysis.data.sigpac?.recinto_principal;
  if (principal && !verDossier.text.includes(principal.sigpacReference)) {
    fallos.push(`dossier: recinto principal ${principal.sigpacReference} no aparece en el PDF`);
  }
  if (principal?.sigpacReference?.endsWith('/19/561/1')
    && !/561\/1 \(recinto principal\)/.test(verDossier.text)) {
    fallos.push('dossier: recinto 561/1 no destacado como principal');
  }
  if (/VALOR ADOPTADO/.test(verDossier.text)) fallos.push('dossier sin valor: aparece panel de adopción');
  // Verificador T19: blanco/solo pie, numeración, márgenes, otra comunidad,
  // valor en dossier sin valor, ausencia general, firma digital prometida.
  for (const d of detectarDefectosAceptacion(pdfDossier, { provincia: 'Valladolid', dossierSinValor: true })) {
    if (!fallos.some(f => f.includes(d.detalle))) fallos.push(`dossier defecto ${d.codigo}: ${d.detalle}`);
  }
  const dossier = guardarPdf(directorio, `aceptacion-dossier-${REFERENCIA_CONTROL}.pdf`,
    pdfDossier, verDossier, { informeId: informeDossierId, estadoServicios, principalSigpac: principal || null });
  const archivoDossier = archivarInforme({
    directorio: path.join(directorio, 'aceptacion-archivo'), pdf: pdfDossier,
    metadatos: {
      id: informeDossierId, referencia: REFERENCIA_CONTROL, tipoSalida: 'dossier_sin_valor',
      finalidad: null, versionDatos: analysis.data.dataVersion,
      versionPlantilla: PLANTILLAS_VERSION, plantilla: 'dossier_sin_valor',
      estado: /BORRADOR \/ INCOMPLETO/.test(verDossier.text) ? 'borrador' : 'emitido',
    },
    snapshot: { estadoServicios, principalSigpac: principal || null, contraste: analysis.data.contrasteSuperficies },
  });

  const { row, calculations } = construirFixtureValoracion();
  const informeFixtureId = crearIdInforme({ referencia: 'FIXTURE-PRUEBA' });
  const pdfFixture = await buildValuationPdf(row, [], { informeId: informeFixtureId });
  const verFixture = verificarPdf(pdfFixture, { etiqueta: 'fixture valoración' });
  fallos.push(...verFixture.fallos);
  for (const esperado of ['PRUEBA', '96.000', '94.500', '95.500', 'Atípico', 'Media ponderada', 'Sensibilidad'.toLowerCase()]) {
    const patron = esperado === 'sensibilidad' ? /tasa de capitalización/i : new RegExp(esperado.replace('.', '\\.'));
    if (!patron.test(verFixture.text)) fallos.push(`fixture: no aparece «${esperado}» en el PDF`);
  }
  for (const d of detectarDefectosAceptacion(pdfFixture, { textosEsperados: ['96.000', '94.500', '95.500'] })) {
    if (!fallos.some(f => f.includes(d.detalle))) fallos.push(`fixture defecto ${d.codigo}: ${d.detalle}`);
  }
  const fixture = guardarPdf(directorio, 'aceptacion-valoracion-fixture.pdf',
    pdfFixture, verFixture, { informeId: informeFixtureId, etiqueta: 'fixture sintético PRUEBA' });
  const archivoFixture = archivarInforme({
    directorio: path.join(directorio, 'aceptacion-archivo'), pdf: pdfFixture,
    metadatos: {
      id: informeFixtureId, referencia: 'FIXTURE-PRUEBA', tipoSalida: 'informe_valoracion',
      finalidad: 'otra', versionDatos: 'fixture-prueba-v1',
      versionPlantilla: PLANTILLAS_VERSION, plantilla: 'informe_valoracion',
      fechaValoracion: row.valuation_date,
      estado: /BORRADOR \/ INCOMPLETO/.test(verFixture.text) ? 'borrador' : 'emitido',
    },
    snapshot: { calculations },
  });

  return {
    dossier: { ...dossier, informeId: informeDossierId, estadoServicios, principalSigpac: principal || null, archivo: archivoDossier.rutaPdf },
    fixture: { ...fixture, informeId: informeFixtureId, archivo: archivoFixture.rutaPdf },
    fallos,
  };
}

const esPrincipal = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (esPrincipal) {
  const directorioSalida = process.argv[2] || '/home/arny/tasaciones-agrario-fix';
  const resultado = await generarAceptacion({
    directorioSalida, vivo: process.env.ACEPTACION_SIN_RED !== '1',
  });
  console.log(JSON.stringify(resultado, null, 2));
  if (resultado.fallos.length) process.exitCode = 1;
}
