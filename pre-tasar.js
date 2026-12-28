const VALID_PURPOSES = new Set(['hipotecaria', 'eco805', 'otra']);
const VALID_CONSTRUCTION_STATES = new Set(['terminado', 'en_construccion', 'sin_edificacion', 'desconocido']);
const VALID_CEE_STATES = new Set(['registrado', 'solicitud', 'no_aportado', 'no_aplica']);

export function normalizeTasacionInputs(body = {}) {
  // La plataforma admite exclusivamente tasaciones agrarias/rústicas.
  const requestedType = String(body.tipo_tasacion || 'rural').trim().toLowerCase();
  if (requestedType !== 'rural') {
    const error = new Error('Esta plataforma solo admite tasaciones agrarias y de fincas rústicas.');
    error.status = 422;
    throw error;
  }
  const tipo = 'rural';
  const source = body.initialAssumptions && typeof body.initialAssumptions === 'object' && !Array.isArray(body.initialAssumptions)
    ? body.initialAssumptions : {};
  const finalidad = String(source.finalidad || 'hipotecaria').trim().toLowerCase();
  const estadoConstruccion = String(source.estadoConstruccion || 'desconocido').trim().toLowerCase();
  const estadoCee = String(source.estadoCee || 'no_aportado').trim().toLowerCase();
  const ceeFechaRegistro = String(source.ceeFechaRegistro || '').trim();
  const legacyRating = String(source.ceeCalificacion || '').trim().toUpperCase();
  const ceeCalificacionEnergia = String(source.ceeCalificacionEnergia || legacyRating).trim().toUpperCase();
  const ceeCalificacionEmisiones = String(source.ceeCalificacionEmisiones || legacyRating).trim().toUpperCase();
  if (!VALID_PURPOSES.has(finalidad) || !VALID_CONSTRUCTION_STATES.has(estadoConstruccion) || !VALID_CEE_STATES.has(estadoCee)
    || (ceeFechaRegistro && (!Number.isFinite(Date.parse(ceeFechaRegistro + 'T00:00:00Z')) || new Date(ceeFechaRegistro + 'T00:00:00Z').toISOString().slice(0, 10) !== ceeFechaRegistro))
    || (ceeCalificacionEnergia && !/^[A-G]$/.test(ceeCalificacionEnergia))
    || (ceeCalificacionEmisiones && !/^[A-G]$/.test(ceeCalificacionEmisiones))) {
    const error = new Error('Los datos iniciales de la tasación contienen una opción no válida.');
    error.status = 422;
    throw error;
  }
  return {
    tipo_tasacion: tipo,
    initialAssumptions: { finalidad, estadoConstruccion, estadoCee, ceeFechaRegistro, ceeCalificacionEnergia, ceeCalificacionEmisiones },
  };
}

export function validatePreTasacion(data = {}, tipoSalida = data.initialAssumptions?.tipoSalida) {
  const storedType = String(data.tipo_tasacion || 'rural').trim().toLowerCase();
  const tipo = storedType;
  const assumptions = data.initialAssumptions && typeof data.initialAssumptions === 'object'
    ? data.initialAssumptions : {};
  const esDossier = tipoSalida === 'dossier_sin_valor';
  const finalidad = esDossier ? null : (VALID_PURPOSES.has(assumptions.finalidad) ? assumptions.finalidad : 'hipotecaria');
  const estadoConstruccion = VALID_CONSTRUCTION_STATES.has(assumptions.estadoConstruccion)
    ? assumptions.estadoConstruccion : 'desconocido';
  const estadoCee = VALID_CEE_STATES.has(assumptions.estadoCee) ? assumptions.estadoCee : 'no_aportado';
  const ceeFechaRegistro = String(assumptions.ceeFechaRegistro || '');
  const legacyRating = String(assumptions.ceeCalificacion || '').toUpperCase();
  const ceeCalificacionEnergia = String(assumptions.ceeCalificacionEnergia || legacyRating).toUpperCase();
  const ceeCalificacionEmisiones = String(assumptions.ceeCalificacionEmisiones || legacyRating).toUpperCase();
  const warnings = [];
  const blocked = [];
  if (tipo !== 'rural') {
    blocked.push('Este análisis histórico está clasificado como ' + tipo + ' y queda fuera del ámbito agrario. Se conserva para consulta, pero no puede actualizarse ni utilizarse para crear una tasación agraria.');
  }
  const constructions = Array.isArray(data.constructions) ? data.constructions : [];
  const units = Array.isArray(data.cadastralUnits) ? data.cadastralUnits : [];
  const hasCadastralBuildings = constructions.length > 0 || units.some(unit => Number(unit.yearBuilt) > 0);

  if (!data.sigpac || data.sigpac.status !== 'ok' || !Number(data.sigpac.recintosCount || 0)) {
    warnings.push('No consta un cruce SIGPAC completo. Comprueba recintos, usos y aprovechamientos antes de valorar la finca.');
    }
  warnings.push('No hay una fuente de calidad/disponibilidad de agua registrada en este análisis; incorpora evidencia específica si afecta al valor.');
  const buildingExpected = hasCadastralBuildings
    || estadoConstruccion === 'terminado' || estadoConstruccion === 'en_construccion';
  const ceeRequired = ['hipotecaria', 'eco805'].includes(finalidad) && buildingExpected;
  if (hasCadastralBuildings && estadoConstruccion === 'sin_edificacion') {
    warnings.push('La declaración de suelo sin edificación no coincide con los datos de construcciones/año de Catastro; revisa la identificación antes de continuar.');
  }
  let ceeValidUntil = null;
  let ceeDateError = null;
  if (ceeRequired && estadoCee === 'registrado') {
    if (!ceeFechaRegistro || !/^[A-G]$/.test(ceeCalificacionEnergia) || !/^[A-G]$/.test(ceeCalificacionEmisiones)) {
      ceeDateError = 'Para comprobar la vigencia del CEE indica la fecha de registro y las calificaciones de consumo y emisiones (A–G).';
    } else {
      const registeredDate = new Date(ceeFechaRegistro + 'T00:00:00Z');
      const registeredDay = Number.isFinite(registeredDate.getTime()) ? registeredDate.toISOString().slice(0, 10) : '';
      if (!registeredDay || registeredDay !== ceeFechaRegistro || registeredDay > new Date().toISOString().slice(0, 10)) {
        ceeDateError = 'La fecha de registro del CEE no es válida o está en el futuro.';
      } else {
        // RD 390/2021 art. 13 and MITECO FAQ: G in either indicator (consumption or emissions) is five-year only from 2021-06-03.
        const fiveYearG = (ceeCalificacionEnergia === 'G' || ceeCalificacionEmisiones === 'G') && registeredDay >= '2021-06-03';
        const expiryDate = new Date(registeredDate);
        expiryDate.setUTCFullYear(expiryDate.getUTCFullYear() + (fiveYearG ? 5 : 10));
        ceeValidUntil = expiryDate.toISOString().slice(0, 10);
        if (new Date().toISOString().slice(0, 10) > ceeValidUntil) {
          ceeDateError = 'El CEE declarado ha superado su vigencia máxima; fecha límite calculada: ' + ceeValidUntil + '.';
        }
      }
    }
  }
  if (ceeRequired) {
    const ceeAccepted = estadoConstruccion === 'en_construccion'
      ? estadoCee === 'solicitud' || (estadoCee === 'registrado' && !ceeDateError)
      : estadoCee === 'registrado' && !ceeDateError;
    if (!ceeAccepted) {
      blocked.push(ceeDateError || (estadoConstruccion === 'en_construccion'
        ? 'Para una tasación hipotecaria de un edificio en construcción o proyecto, incorpora el CEE y la copia de la solicitud de inscripción en el registro.'
        : 'Para una tasación hipotecaria de un edificio terminado, incorpora el certificado de eficiencia energética debidamente registrado.'));
    }
  } else if (['hipotecaria', 'eco805'].includes(finalidad) && estadoConstruccion === 'desconocido' && !hasCadastralBuildings) {
    warnings.push('No se ha podido determinar si el inmueble incluye un edificio. Confirma el estado de construcción para aplicar la comprobación documental del CEE.');
  }

  return {
    ok: blocked.length === 0,
    tipo_tasacion: tipo,
    finalidad,
    warnings,
    blocked,
    cee: {
      required: ceeRequired,
      status: esDossier ? 'no_aplica' : estadoCee,
      registeredAt: esDossier ? null : ceeFechaRegistro || null,
      ratingEnergy: esDossier ? null : ceeCalificacionEnergia || null,
      ratingEmissions: esDossier ? null : ceeCalificacionEmisiones || null,
      validUntil: ceeValidUntil,
      verification: !esDossier && (estadoCee === 'registrado' || estadoCee === 'solicitud')
        ? 'Estado declarado por el usuario; la plataforma todavía no verifica el documento ni su asiento registral.'
        : null,
    },
    message: blocked.length
      ? 'La preparación de la tasación está bloqueada hasta completar la documentación obligatoria indicada.'
      : esDossier
        ? 'Dossier territorial sin valor. Revisa las advertencias antes de generar el informe.'
        : 'No se han detectado bloqueos documentales con los datos declarados. Revisa las advertencias antes de valorar.',
  };
}
