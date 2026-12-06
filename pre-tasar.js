const VALID_TYPES = new Set(['rural', 'urbano']);
const VALID_PURPOSES = new Set(['hipotecaria', 'eco805', 'otra']);
const VALID_CONSTRUCTION_STATES = new Set(['terminado', 'en_construccion', 'sin_edificacion', 'desconocido']);
const VALID_CEE_STATES = new Set(['registrado', 'solicitud', 'no_aportado', 'no_aplica']);

export function normalizeTasacionInputs(body = {}) {
  const tipo = String(body.tipo_tasacion || 'rural').trim().toLowerCase();
  if (!VALID_TYPES.has(tipo)) {
    const error = new Error('El tipo de tasación debe ser rural o urbano.');
    error.status = 422;
    throw error;
  }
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

export function validatePreTasacion(data = {}) {
  const inferredType = data.cadastralUnits?.[0]?.propertyType === 'UR' ? 'urbano' : 'rural';
  const tipo = VALID_TYPES.has(String(data.tipo_tasacion || '').toLowerCase())
    ? String(data.tipo_tasacion).toLowerCase() : inferredType;
  const assumptions = data.initialAssumptions && typeof data.initialAssumptions === 'object'
    ? data.initialAssumptions : {};
  const finalidad = VALID_PURPOSES.has(assumptions.finalidad) ? assumptions.finalidad : 'hipotecaria';
  const estadoConstruccion = VALID_CONSTRUCTION_STATES.has(assumptions.estadoConstruccion)
    ? assumptions.estadoConstruccion : 'desconocido';
  const estadoCee = VALID_CEE_STATES.has(assumptions.estadoCee) ? assumptions.estadoCee : 'no_aportado';
  const ceeFechaRegistro = String(assumptions.ceeFechaRegistro || '');
  const legacyRating = String(assumptions.ceeCalificacion || '').toUpperCase();
  const ceeCalificacionEnergia = String(assumptions.ceeCalificacionEnergia || legacyRating).toUpperCase();
  const ceeCalificacionEmisiones = String(assumptions.ceeCalificacionEmisiones || legacyRating).toUpperCase();
  const warnings = [];
  const blocked = [];
  const constructions = Array.isArray(data.constructions) ? data.constructions : [];
  const units = Array.isArray(data.cadastralUnits) ? data.cadastralUnits : [];
  const property = data.property || {};
  const hasCadastralBuildings = constructions.length > 0 || units.some(unit => Number(unit.yearBuilt) > 0);

  if (tipo === 'rural') {
    if (!data.sigpac || data.sigpac.status !== 'ok' || !Number(data.sigpac.recintosCount || 0)) {
      warnings.push('No consta un cruce SIGPAC completo. Comprueba recintos, usos y aprovechamientos antes de valorar la finca.');
    }
    warnings.push('No hay una fuente de calidad/disponibilidad de agua registrada en este análisis; incorpora evidencia específica si afecta al valor.');
  } else {
    const builtArea = constructions.reduce((sum, item) => sum + (Number(item.surfaceM2) || 0), 0);
    if (hasCadastralBuildings && builtArea <= 0) {
      warnings.push('Catastro identifica edificación, pero no consta una superficie construida utilizable.');
    }
    if (!hasCadastralBuildings && estadoConstruccion !== 'sin_edificacion') {
      warnings.push('No constan construcciones en los datos catastrales; confirma si se valora un solar o un inmueble edificado.');
    }
    if (!hasCadastralBuildings && property.landSurfaceM2 == null && property.solarSurfaceM2 == null) {
      warnings.push('No consta una superficie de suelo suficientemente identificada.');
    }
    if (hasCadastralBuildings && !units.some(unit => Number(unit.yearBuilt) > 0)) {
      warnings.push('No consta año de construcción en los datos catastrales disponibles.');
    }
  }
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
      status: estadoCee,
      registeredAt: ceeFechaRegistro || null,
      ratingEnergy: ceeCalificacionEnergia || null,
      ratingEmissions: ceeCalificacionEmisiones || null,
      validUntil: ceeValidUntil,
      verification: estadoCee === 'registrado' || estadoCee === 'solicitud'
        ? 'Estado declarado por el usuario; la plataforma todavía no verifica el documento ni su asiento registral.'
        : null,
    },
    message: blocked.length
      ? 'La preparación de la tasación está bloqueada hasta completar la documentación obligatoria indicada.'
      : 'No se han detectado bloqueos documentales con los datos declarados. Revisa las advertencias antes de valorar.',
  };
}

[executed on device: easyoanel (d1712518-f8ff-4227-b73a-6617caae72f6)]