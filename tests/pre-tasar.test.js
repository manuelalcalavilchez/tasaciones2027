import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTasacionInputs, validatePreTasacion } from '../pre-tasar.js';

const builtProperty = (overrides = {}) => ({
  tipo_tasacion: 'rural',
  initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'terminado', estadoCee: 'no_aportado' },
  cadastralUnits: [{ propertyType: 'UR', yearBuilt: 1998 }],
  constructions: [{ surfaceM2: 96 }],
  ...overrides,
});

test('normalizes all new valuations as rural and stores initial valuation assumptions', () => {
  assert.deepEqual(normalizeTasacionInputs({
    tipo_tasacion: 'RURAL',
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'terminado', estadoCee: 'registrado', ceeFechaRegistro: '2024-12-01', ceeCalificacionEnergia: 'B', ceeCalificacionEmisiones: 'B' },
  }), {
    tipo_tasacion: 'rural',
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'terminado', estadoCee: 'registrado', ceeFechaRegistro: '2024-12-01', ceeCalificacionEnergia: 'B', ceeCalificacionEmisiones: 'B' },
  });
  assert.throws(() => normalizeTasacionInputs({ tipo_tasacion: 'urbano' }), { status: 422 });
  assert.throws(() => normalizeTasacionInputs({ tipo_tasacion: 'urbano', initialAssumptions: { ceeFechaRegistro: '2024-02-31' } }), { status: 422 });
});

test('rural checks SIGPAC and water evidence without inventing values', () => {
  const result = validatePreTasacion({ tipo_tasacion: 'rural', property: {}, constructions: [], cadastralUnits: [] });
  assert.equal(result.tipo_tasacion, 'rural');
  assert.equal(result.ok, true);
  assert.match(result.warnings.join(' '), /SIGPAC/);
  assert.match(result.warnings.join(' '), /agua/);
});

test('warns when SIGPAC is partial even if some recintos were returned', () => {
  const result = validatePreTasacion({ tipo_tasacion: 'rural', sigpac: { status: 'partial', recintosCount: 3 } });
  assert.match(result.warnings.join(' '), /SIGPAC completo/);
});

test('keeps the validation path agrarian even when legacy cadastral data contains urban classifications', () => {
  const result = validatePreTasacion({ cadastralUnits: [{ propertyType: 'UR' }], constructions: [], property: {} });
  assert.equal(result.tipo_tasacion, 'rural');
  assert.match(result.warnings.join(' '), /SIGPAC/);
  assert.match(result.warnings.join(' '), /agua/);
});

test('requires a registered CEE for a completed building in a mortgage valuation', () => {
  const result = validatePreTasacion(builtProperty());
  assert.equal(result.ok, false);
  assert.equal(result.cee.required, true);
  assert.match(result.blocked.join(' '), /debidamente registrado/);
});

test('accepts a declared registered CEE but clearly states that the platform has not verified it', () => {
  const result = validatePreTasacion(builtProperty({
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'terminado', estadoCee: 'registrado', ceeFechaRegistro: '2024-12-01', ceeCalificacionEnergia: 'B', ceeCalificacionEmisiones: 'B' },
  }));
  assert.equal(result.ok, true);
  assert.equal(result.cee.ratingEnergy, 'B');
  assert.equal(result.cee.ratingEmissions, 'B');
  assert.match(result.cee.verification, /todavía no verifica/);
});

test('accepts a declared CEE and registration request for a building under construction', () => {
  const result = validatePreTasacion(builtProperty({
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'en_construccion', estadoCee: 'solicitud' },
  }));
  assert.equal(result.ok, true);
  assert.equal(result.cee.required, true);
  assert.match(result.cee.verification, /todavía no verifica/);
});

test('rejects an expired G-rated CEE registered on or after 3 June 2021', () => {
  const result = validatePreTasacion(builtProperty({
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'terminado', estadoCee: 'registrado', ceeFechaRegistro: '2021-06-03', ceeCalificacionEnergia: 'B', ceeCalificacionEmisiones: 'G' },
  }));
  assert.equal(result.ok, false);
  assert.match(result.blocked.join(' '), /vigencia máxima/);
});

test('uses ten years for G-rated certificates registered before 3 June 2021', () => {
  const result = validatePreTasacion(builtProperty({
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'terminado', estadoCee: 'registrado', ceeFechaRegistro: '2020-06-03', ceeCalificacionEnergia: 'G', ceeCalificacionEmisiones: 'B' },
  }));
  assert.equal(result.ok, true);
  assert.equal(result.cee.validUntil, '2030-06-03');
});

test('requires date and rating to calculate a registered CEE validity period', () => {
  const result = validatePreTasacion(builtProperty({
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'terminado', estadoCee: 'registrado' },
  }));
  assert.equal(result.ok, false);
  assert.match(result.blocked.join(' '), /fecha de registro y las calificaciones de consumo y emisiones/);
});

test('does not require a CEE for bare land without buildings', () => {
  const result = validatePreTasacion({
    tipo_tasacion: 'rural',
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'sin_edificacion', estadoCee: 'no_aplica' },
    property: { landSurfaceM2: 12000 }, constructions: [], cadastralUnits: [],
  });
  assert.equal(result.ok, true);
  assert.equal(result.cee.required, false);
  assert.deepEqual(result.blocked, []);
});

test('requires the CEE and registration application for a building in project or under construction', () => {
  const result = validatePreTasacion(builtProperty({
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'en_construccion', estadoCee: 'no_aportado' },
  }));
  assert.equal(result.ok, false);
  assert.match(result.blocked.join(' '), /solicitud de inscripción/);
});

test('does not let a user override a cadastral building by selecting bare land', () => {
  const result = validatePreTasacion(builtProperty({
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'sin_edificacion', estadoCee: 'no_aportado' },
  }));
  assert.equal(result.ok, false);
  assert.match(result.warnings.join(' '), /no coincide/);
});

test('detects buildings from cadastral construction year even when construction rows are missing', () => {
  const result = validatePreTasacion({
    tipo_tasacion: 'urbano',
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'desconocido', estadoCee: 'no_aportado' },
    cadastralUnits: [{ yearBuilt: 2005 }], constructions: [],
  });
  assert.equal(result.ok, false);
  assert.equal(result.cee.required, true);
});

test('applies the CEE document gate to other valuation purposes covered by ECO/805/2003', () => {
  const result = validatePreTasacion(builtProperty({
    initialAssumptions: { finalidad: 'eco805', estadoConstruccion: 'terminado', estadoCee: 'no_aportado' },
  }));
  assert.equal(result.ok, false);
  assert.equal(result.cee.required, true);
});

test('does not apply the CEE gate to a purpose outside ECO/805/2003', () => {
  const result = validatePreTasacion(builtProperty({
    initialAssumptions: { finalidad: 'otra', estadoConstruccion: 'terminado', estadoCee: 'no_aportado' },
  }));
  assert.equal(result.ok, true);
  assert.equal(result.cee.required, false);
});


test('legacy analyses explicitly marked urban are preserved but blocked from agrarian valuation', () => {
  const result = validatePreTasacion({ tipo_tasacion: 'urbano', cadastralUnits: [], constructions: [] });
  assert.equal(result.ok, false);
  assert.equal(result.tipo_tasacion, 'urbano');
  assert.match(result.blocked.join(' '), /fuera del ámbito agrario/);
});

test('dossier con edificio no hereda finalidad hipotecaria ni bloquea por el CEE', () => {
  const dossier = builtProperty({
    initialAssumptions: {
      tipoSalida: 'dossier_sin_valor', finalidad: null, estadoConstruccion: 'terminado',
      estadoCee: 'registrado', ceeFechaRegistro: '2024-12-01',
    },
  });
  const result = validatePreTasacion(dossier);
  assert.equal(result.ok, true);
  assert.equal(result.finalidad, null);
  assert.deepEqual(result.blocked, []);
  assert.equal(result.cee.required, false);
  assert.equal(result.cee.status, 'no_aplica');
  assert.equal(result.cee.registeredAt, null);
  assert.equal(result.cee.verification, null);
});

test('la salida efectiva de solo dossier prevalece sobre la finalidad hipotecaria histórica', () => {
  const result = validatePreTasacion(builtProperty(), 'dossier_sin_valor');
  assert.equal(result.ok, true);
  assert.equal(result.finalidad, null);
  assert.equal(result.cee.required, false);
  assert.equal(validatePreTasacion(builtProperty(), 'informe_valoracion').ok, false);
});
