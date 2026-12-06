import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTasacionInputs, validatePreTasacion } from '../pre-tasar.js';

const builtProperty = (overrides = {}) => ({
  tipo_tasacion: 'urbano',
  initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'terminado', estadoCee: 'no_aportado' },
  cadastralUnits: [{ propertyType: 'UR', yearBuilt: 1998 }],
  constructions: [{ surfaceM2: 96 }],
  ...overrides,
});

test('normalizes and stores the rural/urban type and initial valuation assumptions', () => {
  assert.deepEqual(normalizeTasacionInputs({
    tipo_tasacion: 'URBANO',
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'terminado', estadoCee: 'registrado', ceeFechaRegistro: '2024-12-01', ceeCalificacionEnergia: 'B', ceeCalificacionEmisiones: 'B' },
  }), {
    tipo_tasacion: 'urbano',
    initialAssumptions: { finalidad: 'hipotecaria', estadoConstruccion: 'terminado', estadoCee: 'registrado', ceeFechaRegistro: '2024-12-01', ceeCalificacionEnergia: 'B', ceeCalificacionEmisiones: 'B' },
  });
  assert.throws(() => normalizeTasacionInputs({ tipo_tasacion: 'industrial' }), { status: 422 });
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

test('infers the urban validation path for historical analyses without a saved type', () => {
  const result = validatePreTasacion({ cadastralUnits: [{ propertyType: 'UR' }], constructions: [], property: {} });
  assert.equal(result.tipo_tasacion, 'urbano');
  assert.match(result.warnings.join(' '), /construcciones/);
  assert.doesNotMatch(result.warnings.join(' '), /SIGPAC/);
});

test('urban checks constructed area and construction year', () => {
  const result = validatePreTasacion({
    tipo_tasacion: 'urbano',
    initialAssumptions: { finalidad: 'otra', estadoConstruccion: 'terminado', estadoCee: 'no_aplica' },
    property: {}, constructions: [{ surfaceM2: 0 }], cadastralUnits: [],
  });
  assert.match(result.warnings.join(' '), /superficie/);
  assert.match(result.warnings.join(' '), /año de construcción/);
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

[executed on device: easyoanel (d1712518-f8ff-4227-b73a-6617caae72f6)]