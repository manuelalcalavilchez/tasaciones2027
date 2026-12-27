// T18. Archivo inmutable de informes emitidos + bloque de firma configurable.
//
// - Guardar nunca sobrescribe: escritura con flag 'wx'; si el id ya existe,
//   se rechaza. Regenerar = versión nueva con id nuevo enlazada a la anterior
//   (sustituyeA); el archivo anterior y su hash quedan intactos. El estado
//   «sustituido» se deriva al leer (otro registro lo sustituye), sin tocar
//   el registro antiguo.
// - Hash SHA-256 sobre el PDF final exacto que se descarga.
// - Sin datos personales en código: la firma llega por options.firma
//   {nombre, titulacion, colegiado, lugar, fecha} (decisión D5 pendiente de
//   Manuel). Sin configurar, líneas en blanco para firmar a mano. Es un
//   bloque de firma impreso, NO firma digital criptográfica.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ESTADOS_INFORME = Object.freeze(['borrador', 'emitido', 'sustituido']);

export function hashPdf(pdf) {
  if (!Buffer.isBuffer(pdf) || !pdf.length) throw new Error('hashPdf requiere el Buffer del PDF final.');
  return createHash('sha256').update(pdf).digest('hex');
}

const limpio = (valor, max = 120) => String(valor ?? '').trim().replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, max);

// Id de informe para portada/pie/metadatos, generado ANTES del PDF (el hash
// se calcula después sobre el archivo final que ya lo contiene).
export function crearIdInforme({ referencia = 'sin-referencia', version = 1, fecha = new Date() } = {}) {
  const dia = (fecha instanceof Date ? fecha : new Date(fecha)).toISOString().slice(0, 10).replace(/-/g, '');
  return `INF-${limpio(referencia, 24)}-${dia}-v${Math.max(1, Number(version) || 1)}-${randomUUID().slice(0, 8)}`;
}

// Líneas del bloque de firma (puro, para renderizar en cualquier plantilla).
export function bloqueFirma(firma = null) {
  const f = firma && typeof firma === 'object' ? firma : {};
  const linea = (etiqueta, valor) => `${etiqueta}: ${valor ? String(valor).trim() : '______________________________'}`;
  return {
    configurada: Boolean(f.nombre || f.titulacion || f.colegiado),
    titulo: 'Bloque de firma',
    nota: 'Bloque de firma impreso para firmar; no es firma digital criptográfica ni acredita identidad por sí solo.',
    lineas: [
      linea('Nombre', f.nombre),
      linea('Titulación', f.titulacion),
      // Colegiado opcional: solo se imprime si se configura (D5).
      ...(f.colegiado ? [linea('N.º de colegiado', f.colegiado)] : []),
      linea('Lugar', f.lugar),
      linea('Fecha', f.fecha),
      'Firma: ______________________________',
    ],
  };
}

function rutas(directorio, id) {
  const seguro = limpio(id, 160);
  if (!seguro || seguro !== String(id)) throw new Error(`Identificador de informe no válido para archivo: ${id}`);
  return {
    pdf: path.join(directorio, `${seguro}.pdf`),
    registro: path.join(directorio, `${seguro}.json`),
  };
}

// Archiva el PDF final sin sobrescribir. metadatos: {id, versionDatos,
// versionPlantilla, finalidad, tipoSalida, fechaEmision, fechaValoracion,
// estado ('borrador'|'emitido'), sustituyeA, version}. snapshot: entradas y
// cálculos necesarios para auditar (se guarda tal cual en el registro).
export function archivarInforme({ directorio, pdf, metadatos = {}, snapshot = null } = {}) {
  if (!directorio) throw new Error('archivarInforme requiere directorio de archivo.');
  const hash = hashPdf(pdf);
  const id = metadatos.id || crearIdInforme({ referencia: metadatos.referencia, version: metadatos.version });
  const estado = metadatos.estado === 'emitido' ? 'emitido' : 'borrador';
  const registro = {
    id,
    hashSha256: hash,
    bytes: pdf.length,
    estado,
    version: Math.max(1, Number(metadatos.version) || 1),
    sustituyeA: metadatos.sustituyeA || null,
    referencia: metadatos.referencia || null,
    tipoSalida: metadatos.tipoSalida || null,
    finalidad: metadatos.finalidad || null,
    versionDatos: metadatos.versionDatos ?? null,
    versionPlantilla: metadatos.versionPlantilla ?? null,
    plantilla: metadatos.plantilla || null,
    fechaEmision: metadatos.fechaEmision || new Date().toISOString(),
    fechaValoracion: metadatos.fechaValoracion || null,
    bloqueos: Array.isArray(metadatos.bloqueos) ? metadatos.bloqueos : [],
    snapshot,
  };
  fs.mkdirSync(directorio, { recursive: true });
  const { pdf: rutaPdf, registro: rutaRegistro } = rutas(directorio, id);
  // 'wx': si ya existe, EEXIST y no se toca el emitido anterior.
  fs.writeFileSync(rutaPdf, pdf, { flag: 'wx' });
  try {
    fs.writeFileSync(rutaRegistro, `${JSON.stringify(registro, null, 2)}\n`, { flag: 'wx' });
  } catch (error) {
    // Sin registro no hay informe archivado: retirar el PDF recién creado
    // (es nuestro, acaba de crearse con wx) para no dejar huérfanos.
    try { fs.unlinkSync(rutaPdf); } catch { /* ya no está */ }
    throw error;
  }
  return { ...registro, rutaPdf, rutaRegistro };
}

export function leerRegistroInforme(directorio, id) {
  const { registro } = rutas(directorio, id);
  return JSON.parse(fs.readFileSync(registro, 'utf8'));
}

// Estado efectivo: 'sustituido' si otro registro del directorio lo sustituye,
// sin modificar el archivo antiguo.
export function estadoInforme(directorio, id) {
  const registro = leerRegistroInforme(directorio, id);
  let sustituidoPor = null;
  for (const nombre of fs.readdirSync(directorio)) {
    if (!nombre.endsWith('.json')) continue;
    try {
      const otro = JSON.parse(fs.readFileSync(path.join(directorio, nombre), 'utf8'));
      if (otro.sustituyeA === id) { sustituidoPor = otro.id; break; }
    } catch { /* registro ilegible ajeno: no bloquea la lectura */ }
  }
  return { ...registro, estadoEfectivo: sustituidoPor ? 'sustituido' : registro.estado, sustituidoPor };
}

// Descarga/verificación: devuelve el archivo exacto y comprueba su hash.
export function leerInformeArchivado(directorio, id) {
  const registro = estadoInforme(directorio, id);
  const { pdf: rutaPdf } = rutas(directorio, id);
  const pdf = fs.readFileSync(rutaPdf);
  const hash = hashPdf(pdf);
  if (hash !== registro.hashSha256 || pdf.length !== registro.bytes) {
    throw new Error(`El informe archivado ${id} no supera la verificación SHA-256; no se entrega.`);
  }
  return { registro, pdf, hashSha256: hash };
}
