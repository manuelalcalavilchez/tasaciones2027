// T17. Plantillas por finalidad: núcleo común + módulos por finalidad,
// configurables en código versionado (no textos sueltos en el render).
//
// Decisión D1 de Manuel PENDIENTE: solo están ACTIVADAS el dossier
// territorial sin valor y el informe de valoración genérico. Las plantillas
// legales por finalidad (particular/compraventa, fiscal, judicial/pericial,
// expropiación y garantía hipotecaria/ECO) quedan como configuración
// preparada pero NO activadas: no contienen textos legales inventados y no
// deben presentarse como plantilla legal hasta que Manuel decida D1 (y D2
// para hipotecaria/ECO). Registrar una finalidad (T10) no activa su
// plantilla legal ni promete conformidad ECO/805/2003 u homologación.
export const PLANTILLAS_VERSION = '1.0.0';

export const NUCLEO_COMUN = Object.freeze([
  'portada_finalidad_alcance', 'identificacion_referencias', 'fechas',
  'descripcion_superficies_etiquetadas', 'mapa_ortofoto', 'sigpac',
  'afecciones_comprobadas_y_no_comprobadas', 'relieve',
  'ficha_agronomica_o_no_inspeccion', 'limitaciones_hipotesis',
  'fuentes_con_fecha', 'anexos', 'firma_configurable',
]);

const preparada = (titulo, modulosPropios) => Object.freeze({
  version: PLANTILLAS_VERSION, titulo, activada: false,
  pendienteDecision: 'D1',
  aviso: 'Plantilla legal no activada: pendiente de la decisión D1 de Manuel sobre finalidades reales. Se usa el informe genérico sin textos legales específicos.',
  modulos: Object.freeze([...NUCLEO_COMUN, ...modulosPropios]),
  modulosPropios: Object.freeze(modulosPropios),
  requisitosEsenciales: Object.freeze([]),
});

export const PLANTILLAS = Object.freeze({
  dossier_sin_valor: Object.freeze({
    version: PLANTILLAS_VERSION,
    titulo: 'Dossier territorial sin valor',
    activada: true,
    pendienteDecision: null,
    aviso: 'No contiene valoración ni panel de adopción; no es una tasación homologada.',
    modulos: Object.freeze([...NUCLEO_COMUN, 'conclusion_territorial']),
    modulosPropios: Object.freeze(['conclusion_territorial']),
    // Claves del contexto de evaluarPlantilla que deben ser verdaderas.
    requisitosEsenciales: Object.freeze(['identificacion', 'geometria', 'mapa', 'sigpac']),
  }),
  informe_valoracion: Object.freeze({
    version: PLANTILLAS_VERSION,
    titulo: 'Informe de valoración genérico',
    activada: true,
    pendienteDecision: null,
    aviso: 'Informe genérico por finalidad registrada; no promete conformidad ECO/805/2003 ni tasación homologada.',
    modulos: Object.freeze([...NUCLEO_COMUN,
      'metodos_aplicados_y_no_aplicados', 'testigos', 'capitalizacion',
      'coste', 'reconciliacion', 'valor_adoptado_justificacion']),
    modulosPropios: Object.freeze([
      'metodos_aplicados_y_no_aplicados', 'testigos', 'capitalizacion',
      'coste', 'reconciliacion', 'valor_adoptado_justificacion']),
    requisitosEsenciales: Object.freeze([
      'identificacion', 'finalidad', 'fechaValoracion', 'superficieReferencia',
      'metodos', 'valorAdoptado', 'justificacionAdopcion']),
  }),
  // Configuración preparada, NO activada como plantilla legal (D1).
  particular: preparada('Particular / compraventa (preparada, no activada)', ['modulo_particular']),
  fiscal: preparada('Fiscal (preparada, no activada)', ['modulo_fiscal']),
  judicial: preparada('Judicial / pericial (preparada, no activada)', ['modulo_judicial']),
  expropiacion: preparada('Expropiación (preparada, no activada)', ['modulo_expropiacion']),
  hipotecaria: preparada('Garantía hipotecaria / ECO (preparada, no activada)', ['modulo_hipotecaria_eco']),
});

const ETIQUETA_REQUISITO = {
  identificacion: 'identificación catastral de la parcela',
  geometria: 'geometría parcelaria',
  mapa: 'mapa con ortofoto y contorno (o incompleto declarado)',
  sigpac: 'SIGPAC correcto (recinto principal con uso, superficie y campaña)',
  finalidad: 'finalidad del informe registrada',
  fechaValoracion: 'fecha de valoración consignada',
  superficieReferencia: 'superficie de referencia etiquetada',
  metodos: 'al menos un método de valoración con resultado',
  valorAdoptado: 'valor adoptado manual consignado',
  justificacionAdopcion: 'justificación escrita del valor adoptado',
};

// Resuelve qué plantilla se aplica. Una plantilla legal solicitada pero no
// activada NO se aplica: se cae a la genérica/dossier y queda el aviso D1.
export function resolverPlantilla({ tipoSalida = null, finalidad = null, plantilla = null } = {}) {
  const solicitada = plantilla && PLANTILLAS[plantilla] ? plantilla : null;
  if (solicitada && PLANTILLAS[solicitada].activada) {
    return { clave: solicitada, solicitada, activada: true, plantilla: PLANTILLAS[solicitada], aviso: null };
  }
  const clave = tipoSalida === 'dossier_sin_valor' ? 'dossier_sin_valor' : 'informe_valoracion';
  const aviso = solicitada
    ? `Plantilla «${PLANTILLAS[solicitada].titulo}» no activada (decisión D1 pendiente): se genera con la plantilla ${PLANTILLAS[clave].titulo.toLowerCase()} y sin textos legales específicos de esa finalidad.`
    : (finalidad === 'hipotecaria' || finalidad === 'eco805')
      ? 'Finalidad registrada como contexto; la plantilla legal hipotecaria/ECO no está activada (decisiones D1/D2 pendientes) y este documento no promete conformidad ECO/805/2003 ni homologación.'
      : null;
  return { clave, solicitada, activada: PLANTILLAS[clave].activada, plantilla: PLANTILLAS[clave], aviso };
}

// Evalúa requisitos esenciales. Si falta alguno, el documento es
// BORRADOR/INCOMPLETO con bloqueos enumerados; nunca «final» silencioso.
// contexto: mapa clave->boolean (+ ceeBloquea, bloqueosExtra[]).
export function evaluarPlantilla({ tipoSalida = null, finalidad = null, plantilla = null, contexto = {} } = {}) {
  const resuelta = resolverPlantilla({ tipoSalida, finalidad, plantilla });
  const bloqueos = [];
  if (resuelta.solicitada && !PLANTILLAS[resuelta.solicitada].activada) {
    bloqueos.push(`Plantilla legal solicitada no activada (D1 pendiente): ${PLANTILLAS[resuelta.solicitada].titulo}.`);
  }
  for (const requisito of resuelta.plantilla.requisitosEsenciales) {
    if (!contexto[requisito]) {
      bloqueos.push(`Falta requisito esencial: ${ETIQUETA_REQUISITO[requisito] || requisito}.`);
    }
  }
  if (contexto.ceeBloquea) {
    bloqueos.push('CEE pertinente para la finalidad y no aportado/no comprobado con edificación presente.');
  }
  for (const extra of contexto.bloqueosExtra || []) if (extra) bloqueos.push(String(extra));
  const unico = [...new Set(bloqueos)];
  return {
    clave: resuelta.clave,
    solicitada: resuelta.solicitada,
    version: resuelta.plantilla.version,
    titulo: resuelta.plantilla.titulo,
    activada: resuelta.activada,
    modulos: resuelta.plantilla.modulos,
    aviso: resuelta.aviso,
    bloqueos: unico,
    estado: unico.length ? 'borrador' : 'completo',
    esBorrador: unico.length > 0,
    etiquetaEstado: unico.length ? 'BORRADOR / INCOMPLETO' : 'COMPLETO según requisitos de plantilla',
  };
}

// T10. Estado derivado del documento (no es un tipoSalida nuevo: mapea a los
// ya implementados sin romperlos). Defecto seguro: dossier agrario
// informativo sin valor ni CEE si no hay edificación aplicable. Cambiar la
// finalidad crea una versión nueva; nunca reinterpreta un informe emitido.
export function estadoDocumento({ tipoSalida = null, finalidad = null, valorAdoptado = null, justificacion = null, documento = null } = {}) {
  if (documento === 'dossier' || tipoSalida === 'dossier_sin_valor') {
    return tipoSalida === 'informe_valoracion'
      ? { clave: 'informe_territorial_agrario', etiqueta: 'Informe territorial agrario (dossier vinculado, sin valor en este documento)' }
      : { clave: 'dossier_informativo', etiqueta: 'Dossier agrario informativo sin valor' };
  }
  if (valorAdoptado != null && justificacion) {
    return { clave: 'tasacion_con_valor_adoptado', etiqueta: 'Valoración con valor adoptado manual justificado (sin promesa de homologación ni conformidad ECO)' };
  }
  return { clave: 'valoracion_pendiente', etiqueta: 'Valoración pendiente (sin valor adoptado manual justificado; lo indicativo no es valor adoptado)' };
}
