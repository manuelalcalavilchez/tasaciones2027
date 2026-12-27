import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('valuation entry opens the rural editor when enabled and retains the dossier-only gate', async () => {
  const [html, script, server, app, rural] = await Promise.all([
    read('../frontend/app/valoraciones.html'), read('../frontend/assets/js/valuaciones.js'), read('../server.js'),
    read('../frontend/assets/js/app.js'), read('../frontend/app/valoracion-rural.html'),
  ]);
  assert.match(html, /Valoración no activada/);
  assert.match(html, /solo está activado el dossier territorial sin valor/);
  assert.doesNotMatch(html, /valuaciones\.js|crop-budget-rows|download-valuation-report|testigos-rows/);
  assert.match(script, /renderCropBudgets/);
  assert.match(script, /Renta neta agraria/);
  assert.match(server, /normalizeCropBudgets\(body\.cropBudgets, data\.surfaceM2\)/);
  assert.match(server, /app\.put\('\/api\/valuations\/:id', requireAuth, dossierOnlyBlock/);
  assert.match(html, /data-valuation-disabled hidden/);
  assert.match(app, /location\.pathname === '\/app\/valoraciones\.html'[\s\S]+user\.dossierOnly === false[\s\S]+location\.replace\('\/app\/valoracion-rural\.html'/);
  assert.match(rural, /id="valuation-editor"/);
});
