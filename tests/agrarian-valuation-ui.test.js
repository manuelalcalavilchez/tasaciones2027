import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('agrarian valuation UI supports sourced and verified crop budgets', async () => {
  const [html, script, server] = await Promise.all([
    read('../frontend/app/valoraciones.html'), read('../frontend/assets/js/valuaciones.js'), read('../server.js'),
  ]);
  assert.match(html, /Presupuesto agrario por cultivo o aprovechamiento/);
  assert.match(html, /id="crop-budget-rows"/);
  assert.match(html, /id="add-crop-budget"/);
  assert.match(script, /renderCropBudgets/);
  assert.match(script, /cropBudgets,\s*comparables,/);
  assert.match(script, /Renta neta agraria/);
  assert.match(server, /normalizeCropBudgets\(body\.cropBudgets, data\.surfaceM2\)/);
});
