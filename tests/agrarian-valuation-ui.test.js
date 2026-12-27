import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

// Despliegue solo dossier (2026-12-25): la pantalla de valoración queda
// como aviso de no activado y no carga valuaciones.js. El motor y su
// script quedan dormidos en el repo para un despliegue futuro autorizado;
// el servidor bloquea crear/editar/regenerar con dossierOnlyBlock.
test('valuation UI is gated off in dossier-only deployment, engine dormant', async () => {
  const [html, script, server] = await Promise.all([
    read('../frontend/app/valoraciones.html'), read('../frontend/assets/js/valuaciones.js'), read('../server.js'),
  ]);
  assert.match(html, /Valoración no activada/);
  assert.match(html, /solo está activado el dossier territorial sin valor/);
  assert.doesNotMatch(html, /valuaciones\.js|crop-budget-rows|download-valuation-report|testigos-rows/);
  assert.match(script, /renderCropBudgets/);
  assert.match(script, /Renta neta agraria/);
  assert.match(server, /normalizeCropBudgets\(body\.cropBudgets, data\.surfaceM2\)/);
  assert.match(server, /app\.put\('\/api\/valuations\/:id', requireAuth, dossierOnlyBlock/);
});
