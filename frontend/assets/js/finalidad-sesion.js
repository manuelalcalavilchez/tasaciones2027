// T10 (finalidad/CEE) + sesión caducada: lógica pura compartida por el
// formulario. Sin DOM al cargar: también se prueba en Node (vm) desde
// tests/finalidad-sesion.test.js. server.js espeja esta decisión en
// buildSalidaPayload() porque la imagen de la API no incluye frontend/.
(function (global) {
  'use strict';

  var TIPOS_SALIDA = ['dossier_sin_valor', 'informe_valoracion'];
  var FINALIDADES = ['hipotecaria', 'eco805', 'otra'];
  var ESTADOS_CEE = ['registrado', 'solicitud', 'no_aportado', 'no_aplica', 'no_comprobado'];

  var FINALIDAD_ETIQUETAS = {
    hipotecaria: 'Garantía hipotecaria',
    eco805: 'Otra finalidad ECO (distinta de garantía hipotecaria)',
    otra: 'Otra finalidad (compraventa, fiscal, judicial, expropiación u otra)',
  };
  var TIPO_SALIDA_ETIQUETAS = {
    dossier_sin_valor: 'Dossier territorial sin valor',
    informe_valoracion: 'Informe de valoración por finalidad',
  };
  // Ningún texto promete conformidad ECO ni homologación: se dice el alcance real.
  var ALCANCE_POR_SALIDA = {
    dossier_sin_valor: 'Dossier territorial sin valor: no contiene valoración, no es una tasación homologada y no se le pide finalidad financiera ni CEE.',
    hipotecaria: 'Informe de valoración con finalidad de garantía hipotecaria. Elegir esta finalidad no implica conformidad con la Orden ECO/805/2003 ni que sea una tasación homologada.',
    eco805: 'Informe de valoración para otra finalidad ECO, separada de la garantía hipotecaria. No implica conformidad con la Orden ECO/805/2003 ni que sea una tasación homologada.',
    otra: 'Informe de valoración para otra finalidad. No implica conformidad con la Orden ECO/805/2003 ni que sea una tasación homologada.',
  };
  var REGLA_CEE = 'Regla CEE: solo se pide cuando hay edificación (catastral, declarada u observada no catastrada) y la finalidad lo hace pertinente (garantía hipotecaria u otra finalidad ECO; en otra finalidad se registra si se aporta, sin bloquear). Sin edificación catastral no se pide. «No aportado», «no aplica» y «no comprobado» son estados distintos.';
  var CONCLUSION_SIN_EDIFICACION = 'Sin edificación catastral según Catastro; CEE no aplicable según los datos consultados';
  var MENSAJE_SESION_CADUCADA = 'Sesión caducada, vuelve a iniciar sesión';

  function texto(valor) { return String(valor == null ? '' : valor).trim(); }
  function numeroONulo(valor) {
    if (valor == null || valor === '') return null;
    var n = Number(valor);
    return Number.isFinite(n) ? n : null;
  }

  // Compatibilidad: análisis existentes sin tipoSalida pero con finalidad
  // declarada se tratan como informe; sin finalidad, como dossier.
  function derivarTipoSalida(assumptions) {
    var a = assumptions || {};
    if (TIPOS_SALIDA.indexOf(a.tipoSalida) >= 0) return a.tipoSalida;
    return FINALIDADES.indexOf(a.finalidad) >= 0 ? 'informe_valoracion' : 'dossier_sin_valor';
  }

  // Normaliza lo que se guarda en initialAssumptions (JSON existente, sin
  // migración). Dossier: finalidad null y CEE no_aplica, sin exigir nada.
  function normalizarSalida(input) {
    var src = input || {};
    var tipoSalida = derivarTipoSalida(src);
    var manual = src.edificacionObservadaNoCatastrada === true;
    var nota = texto(src.notaEdificacionManual).slice(0, 500);
    var fecha = texto(src.fechaCorreccionManual);
    if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      var errFecha = new Error('La fecha de la corrección manual no es válida.');
      errFecha.status = 422; throw errFecha;
    }
    if (tipoSalida === 'dossier_sin_valor') {
      return {
        tipoSalida: tipoSalida, finalidad: null, estadoCee: 'no_aplica',
        ceeFechaRegistro: '', ceeCalificacionEnergia: '', ceeCalificacionEmisiones: '',
        edificacionObservadaNoCatastrada: false,
        notaEdificacionManual: null, fechaCorreccionManual: null,
      };
    }
    var finalidad = texto(src.finalidad).toLowerCase();
    if (FINALIDADES.indexOf(finalidad) < 0) {
      var errFin = new Error('Elige la finalidad del informe de valoración.');
      errFin.status = 422; throw errFin;
    }
    if (manual && !nota) {
      var errNota = new Error('La corrección manual de edificación observada no catastrada requiere una nota.');
      errNota.status = 422; throw errNota;
    }
    var estadoCee = texto(src.estadoCee).toLowerCase() || 'no_aportado';
    if (ESTADOS_CEE.indexOf(estadoCee) < 0) {
      var errCee = new Error('El estado del CEE no es válido.');
      errCee.status = 422; throw errCee;
    }
    return {
      tipoSalida: tipoSalida, finalidad: finalidad, estadoCee: estadoCee,
      edificacionObservadaNoCatastrada: manual,
      notaEdificacionManual: manual ? nota : null,
      fechaCorreccionManual: manual ? (fecha || null) : null,
    };
  }

  // Decisión CEE. unidadesConstructivas/superficieConstruidaM2: null = aún
  // no consultado (antes del análisis); 0 = Catastro no consta edificación.
  function decidirCee(input) {
    var src = input || {};
    var tipoSalida = derivarTipoSalida(src);
    var finalidad = tipoSalida === 'dossier_sin_valor' ? null : (texto(src.finalidad).toLowerCase() || null);
    var estadoConstruccion = texto(src.estadoConstruccion).toLowerCase() || 'desconocido';
    var estadoDeclarado = texto(src.estadoCee).toLowerCase() || 'no_aportado';
    var unidades = numeroONulo(src.unidadesConstructivas);
    var construida = numeroONulo(src.superficieConstruidaM2);
    var manual = src.edificacionObservadaNoCatastrada === true;
    var nota = texto(src.notaEdificacionManual);
    var fecha = texto(src.fechaCorreccionManual);
    var base = {
      tipoSalida: tipoSalida, finalidad: finalidad,
      finalidadEtiqueta: finalidad ? FINALIDAD_ETIQUETAS[finalidad] : null,
      tipoSalidaEtiqueta: TIPO_SALIDA_ETIQUETAS[tipoSalida],
      alcance: tipoSalida === 'dossier_sin_valor' ? ALCANCE_POR_SALIDA.dossier_sin_valor : (ALCANCE_POR_SALIDA[finalidad] || ALCANCE_POR_SALIDA.otra),
      regla: REGLA_CEE,
      edificacion: {
        unidadesConstructivas: unidades, superficieConstruidaM2: construida,
        estadoConstruccion: estadoConstruccion,
        observadaNoCatastrada: manual,
        notaEdificacionManual: manual ? (nota || null) : null,
        fechaCorreccionManual: manual ? (fecha || null) : null,
      },
    };
    function resultado(estado, pedirCee, pendiente, bloquea, conclusion) {
      return Object.assign({}, base, {
        estado: estado, estadoDeclarado: estadoDeclarado,
        aplicable: estado !== 'no_aplica', pedirCee: pedirCee,
        pendiente: pendiente, bloquea: bloquea, conclusion: conclusion,
      });
    }

    if (tipoSalida === 'dossier_sin_valor') {
      return resultado('no_aplica', false, false, false,
        'CEE no aplicable a un dossier territorial sin valor; no se pide finalidad financiera ni CEE en esta salida.');
    }

    var hayEdificacionCatastral = (unidades != null && unidades > 0) || (construida != null && construida > 0);
    var sinEdificacionCatastral = unidades === 0 && !(construida != null && construida > 0);
    var declarada = estadoConstruccion === 'terminado' || estadoConstruccion === 'en_construccion';
    var hayEdificacion = hayEdificacionCatastral || manual || declarada;
    var pertinente = finalidad === 'hipotecaria' || finalidad === 'eco805';

    if (!hayEdificacion) {
      if (sinEdificacionCatastral || estadoConstruccion === 'sin_edificacion') {
        // «No determinado» no se convierte en «sin edificación»: si Catastro
        // dice cero pero el tasador no lo ha determinado, queda pendiente
        // visible de confirmar edificación no catastrada, sin pedir CEE.
        var pendienteConfirmar = sinEdificacionCatastral && estadoConstruccion === 'desconocido';
        return resultado('no_aplica', false, pendienteConfirmar, false,
          CONCLUSION_SIN_EDIFICACION + (pendienteConfirmar
            ? '. Pendiente visible: el estado de edificación está «no determinado»; confirma si existe edificación observada no catastrada.'
            : '.'));
      }
      return resultado('no_comprobado', false, true, false,
        'Edificación no determinada: no puede concluirse «sin edificación». CEE no comprobado; pendiente de comprobación antes de concluir sobre el CEE.');
    }

    // Hay edificación: el CEE se muestra/pide; bloquea solo si la finalidad
    // lo hace pertinente y no consta aportado (registrado o solicitud).
    var origen = manual && !hayEdificacionCatastral
      ? 'Edificación observada no catastrada (corrección manual' + (fecha ? ' de ' + fecha : '') + (nota ? ': ' + nota : '') + '). '
      : '';
    if (estadoDeclarado === 'registrado' || estadoDeclarado === 'solicitud') {
      return resultado(estadoDeclarado, true, false, false,
        origen + 'CEE declarado como ' + (estadoDeclarado === 'registrado' ? 'registrado' : 'registrado con solicitud de inscripción') + '; declaración pendiente de revisión documental, no verificada por la plataforma.');
    }
    if (estadoDeclarado === 'no_aplica') {
      return resultado('no_comprobado', true, true, pertinente,
        origen + 'Se declaró «CEE no aplicable» pero consta edificación: estado no comprobado, pendiente de comprobación; «no aplica» no se da por válido con edificación presente.');
    }
    var estado = estadoDeclarado === 'no_comprobado' ? 'no_comprobado' : 'no_aportado';
    return resultado(estado, true, true, pertinente,
      origen + (estado === 'no_comprobado'
        ? 'Hay edificación y el CEE está no comprobado: pendiente de comprobación.'
        : 'Hay edificación y el CEE está no aportado: pendiente de aportación.')
      + (pertinente ? ' La finalidad elegida lo hace pertinente para continuar la valoración.' : ' En esta finalidad se registra si se aporta, sin bloquear.'));
  }

  // --- Sesión caducada -----------------------------------------------------
  function esPaginaLogin(pathname) { return /\/app\/login\.html$/.test(String(pathname || '')); }
  function esPaginaPrivada(pathname) {
    var p = String(pathname || '');
    return p.indexOf('/app/') === 0 && !esPaginaLogin(p);
  }
  function urlLoginCaducada() { return '/app/login.html?motivo=sesion-caducada'; }
  // Solo redirige ante 401 de la API en página privada; nunca en login
  // (sin bucle) ni ante el 401 de credenciales del propio login.
  function debeRedirigirPor401(datos) {
    var d = datos || {};
    if (Number(d.status) !== 401) return false;
    if (!esPaginaPrivada(d.pathname)) return false;
    var url = String(d.url || '');
    var path = url;
    try { path = new URL(url, 'http://local').pathname; } catch (e) { /* ruta relativa */ }
    if (path.indexOf('/api/') !== 0) return false;
    if (path === '/api/auth/login') return false;
    return true;
  }

  global.TasacionesT10 = {
    TIPOS_SALIDA: TIPOS_SALIDA, FINALIDADES: FINALIDADES, ESTADOS_CEE: ESTADOS_CEE,
    FINALIDAD_ETIQUETAS: FINALIDAD_ETIQUETAS, TIPO_SALIDA_ETIQUETAS: TIPO_SALIDA_ETIQUETAS,
    ALCANCE_POR_SALIDA: ALCANCE_POR_SALIDA, REGLA_CEE: REGLA_CEE,
    CONCLUSION_SIN_EDIFICACION: CONCLUSION_SIN_EDIFICACION,
    MENSAJE_SESION_CADUCADA: MENSAJE_SESION_CADUCADA,
    derivarTipoSalida: derivarTipoSalida, normalizarSalida: normalizarSalida,
    decidirCee: decidirCee, esPaginaLogin: esPaginaLogin,
    esPaginaPrivada: esPaginaPrivada, urlLoginCaducada: urlLoginCaducada,
    debeRedirigirPor401: debeRedirigirPor401,
  };
})(typeof window !== 'undefined' ? window : globalThis);
