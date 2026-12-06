import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const script = await readFile(new URL('../frontend/assets/js/cadastre.js', import.meta.url), 'utf8');
const styles = await readFile(new URL('../frontend/assets/css/main.css', import.meta.url), 'utf8');
const html = await readFile(new URL('../frontend/app/analisis-catastral.html', import.meta.url), 'utf8');

test('opening a lot hides individual report action and stale parcel details', () => {
  assert.match(script, /function renderLot\(lot\)[\s\S]*?classList\.add\('lot-map-only'\)/);
  assert.match(script, /function renderLot\(lot\)[\s\S]*?generate-analysis-report'\)\.hidden = true/);
  assert.match(styles, /#analysis-result\.lot-map-only > :not\(#map-panel\)/);
});

test('opening an individual analysis restores its report action and detail view', () => {
  assert.match(script, /function renderAnalysis\(payload\)[\s\S]*?classList\.remove\('lot-map-only'\)/);
  assert.match(script, /function renderAnalysis\(payload\)[\s\S]*?generate-analysis-report'\)\.hidden = false/);
  assert.match(script, /if \(!isLot && currentLotId\) return/);
});

test('lot report includes the aggregated source and license panel inside the printable lot result', () => {
  assert.match(html, /id="lot-result"[\s\S]*?id="lot-sources-panel"[\s\S]*?id="lot-source-list"/);
  assert.match(script, /lotSourceHost\.innerHTML = \(lot\.data\?\.sources \|\| lot\.sources \|\| \[\]\)\.map\(source => renderSourceLine\(source\)\)/);
  assert.match(script, /Array\.isArray\(data\.sources\)[\s\S]*?document\.querySelector\('#lot-source-list'\)/);
});

test('individual report source list aggregates Catastro, SIGPAC, terrain and protected-area layers', () => {
  assert.match(script, /const sourceRecords = \[[\s\S]*?data\.sources[\s\S]*?data\.sigpac\?\.sources[\s\S]*?data\.territorial\?\.terrain\?\.source[\s\S]*?protectedAreas\?\.layers/);
  assert.match(script, /uniqueSources\.map\(source => renderSourceLine\(source\)\)/);
});

test('source reports expose license, attribution, coverage and dataset date', () => {
  assert.match(script, /Licencia\/uso/);
  assert.match(script, /Atribución:/);
  assert.match(script, /Cobertura:/);
  assert.match(script, /Fecha del conjunto:/);
  assert.match(script, /licenseUrl/);
  assert.doesNotMatch(script, /Revisión de condiciones:/);
});


[executed on device: easyoanel (d1712518-f8ff-4227-b73a-6617caae72f6)]