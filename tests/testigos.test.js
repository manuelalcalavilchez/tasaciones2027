import test from 'node:test';
import assert from 'node:assert/strict';
import { perfil, clasificar } from '../testigos/motor.js';
import { muestra } from '../frontend/assets/js/muestra.js';
import { anexo } from '../testigos/pdf.js';
import fs from 'node:fs';

// Exclusivamente sintético. No insertar en servicios reales.
const g = {
  type: 'Polygon',
  coordinates: [
    [
      [-3, 37],
      [-2.99, 37],
      [-2.99, 37.01],
      [-3, 37.01],
      [-3, 37],
    ],
  ],
};
const row = {
  data: {
    parcelReference: 'SINTETICA',
    geometry: g,
    parcel: { areaM2: 20000 },
    subparcels: [
      { code: 'a', crop: 'ALMENDRO SECANO', surfaceM2: 10000 },
      { code: 'b', crop: 'OLIVAR REGADÍO', surfaceM2: 10000 },
    ],
  },
};
const p = perfil('SIMULACION', 'finca', [row]);
const [u, v] = p.unidades_homogeneas;
const r = {
  id: '1',
  finca: 'PRUEBA',
  tipo: 'oferta',
  fecha: '2026-01-01',
  euros: 1,
  m2: 10000,
  edad: 5,
  metros: 15,
  cultivo: 'almendro',
  regimen: 'secano',
  activa: true,
  libre: true,
  sin_conflicto: true,
  mejoras_separadas: true,
  sha256: 'a'.repeat(64),
  lon: -2.98,
  lat: 37,
};
const buscar = (rows, unidad = u) => clasificar(unidad, rows, p, 10, 365);
test('Separa unidades y no infiere agua', () => {
  assert.equal(u.superficie_total_ha, 1);
  assert.equal(v.regimen_hidrico, 'regadio');
  assert.equal(v.riego_efectivo_acreditado, false);
  assert.ok(buscar([r], v)[0].motivos.length);
});
test('No sumar referencias repetidas ni solapes', () => {
  for (const ref of ['SINTETICA', 'OTRA']) {
    const lote = perfil('TEST', 'lote', [row, { data: { ...row.data, parcelReference: ref } }]);
    assert.ok(lote.calidad_global.bloqueo);
  }
});
test('Historial de ofertas, cierres sucesivos e incompatibilidades', () => {
  const rows = buscar([
    r,
    { ...r, id: '2', fecha: '2026-01-02' },
    { ...r, id: '3', tipo: 'cierre' },
    { ...r, id: '4', tipo: 'cierre', fecha: '2026-01-03' },
  ]);
  assert.equal(rows.length, 3);
  assert.equal(rows.find((x) => x.tipo === 'oferta').historial.length, 1);
  assert.ok(rows.find((x) => x.tipo === 'oferta').motivos.length);
  assert.ok(buscar([{ ...r, libre: false }])[0].motivos.length);
  assert.ok(buscar([r, { ...r, id: '2', finca: 'otra' }]).every((x) => x.motivos.length));
});
test('Solo cuenta aceptación vigente de la misma unidad y finca distinta', () => {
  const candidatos = buscar([r]);
  const unit = { ...u, candidatos, recuperados: 1 };
  const d = { unidad: u.id_uhv, dato: '1', accion: 'Aceptar' };
  assert.match(muestra(unit, [d]).resumen, /1 aceptados/);
  assert.match(muestra(unit, [d, { ...d, accion: 'Rechazar' }]).resumen, /0 aceptados/);
  assert.match(muestra(unit, [{ ...d, unidad: v.id_uhv }]).resumen, /0 aceptados/);
});
test('PDF sin valoración con revisión simulada', async () => {
  const b = await anexo(
    {
      ...p,
      unidades_homogeneas: [{ ...u, candidatos: buscar([r]), recuperados: 1 }],
      parametros: {},
      decisiones: [],
    },
    'TEST',
  );
  assert.equal(b.subarray(0, 4).toString(), '%PDF');
});
test('Ficha de 42 preguntas', () => {
  assert.equal(
    JSON.parse(fs.readFileSync(new URL('../testigos/fuentes.json', import.meta.url))).campos.length,
    42,
  );
});
import { escalonar } from '../testigos/motor.js';
test('La ampliación no mezcla usos ni se detiene por seis filas inadecuadas', () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({
    ...r,
    id: String(i),
    finca: 'SIM-' + i,
    sha256: String(i).repeat(64),
    lon: -2.98 + i / 1000,
  }));
  assert.equal(escalonar(u, rows, p, 10, 365, true).etapas.length, 1);
  assert.equal(escalonar(v, rows, p, 10, 365, true).etapas.length, 3);
  assert.equal(escalonar(u, rows, p, 10, 365, false).etapas[0].km, 10);
  assert.ok(buscar([{ ...r, lon: -2.995, lat: 37.005 }])[0].motivos.length);
});
