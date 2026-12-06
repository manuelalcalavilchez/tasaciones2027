import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { drawMapOverlay } from '../report.js';

const script = await readFile(new URL('../frontend/assets/js/cadastre.js', import.meta.url), 'utf8');
const styles = await readFile(new URL('../frontend/assets/css/main.css', import.meta.url), 'utf8');
const html = await readFile(new URL('../frontend/app/analisis-catastral.html', import.meta.url), 'utf8');
const pdfSource = await readFile(new URL('../report.js', import.meta.url), 'utf8');

test('valuation intake uses a spaced, responsive technical card rather than tightly packed controls', () => {
  assert.ok(html.includes('tasacion-data-card') && html.includes('Finalidad y documentación del inmueble') && html.includes('tasacion-inputs'));
  assert.ok(styles.includes('.tasacion-data-card') && styles.includes('border-radius: 14px'));
  assert.ok(styles.includes('grid-template-columns:repeat(2,minmax(0,1fr))'));
  assert.ok(styles.includes('@media(max-width:680px)'));
});

test('agrarian PDF includes declared valuation inputs, an indexed structure and available cartographic annexes', () => {
  assert.ok(pdfSource.includes('Finalidad y documentación de tasación'));
  assert.ok(pdfSource.includes('Estado documental CEE'));
  assert.ok(pdfSource.includes('Índice del informe y anexos'));
  assert.ok(pdfSource.includes('Plano de situación y emplazamiento'));
  assert.ok(pdfSource.includes('Plano de cartografía catastral'));
  assert.ok(pdfSource.includes('Plano de recintos SIGPAC sobre ortofoto'));
  assert.ok(pdfSource.includes('Plano de afecciones territoriales'));
  assert.ok(pdfSource.includes('drawMapFurniture'));
});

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


test('PDF parcel overlay fills polygon holes using the even-odd winding rule', () => {
  const calls = [];
  const doc = {
    save() { return this; }, rect() { calls.push(['clipRect']); return this; }, clip() { calls.push(['clip']); return this; }, lineWidth() { return this; }, strokeColor() { return this; },
    fillColor() { return this; }, fillOpacity() { return this; },
    moveTo(x, y) { calls.push(['moveTo', x, y]); return this; },
    lineTo(x, y) { calls.push(['lineTo', x, y]); return this; },
    closePath() { calls.push(['closePath']); return this; },
    fillAndStroke(rule) { calls.push(['fillAndStroke', rule]); return this; },
    restore() { return this; },
  };
  const geometry = {
    type: 'Polygon',
    coordinates: [
      [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]],
      [[0.5, 0.5], [1.5, 0.5], [1.5, 1.5], [0.5, 1.5], [0.5, 0.5]],
    ],
  };
  drawMapOverlay(doc, { bbox: [0, 0, 250000, 250000] }, geometry, [0, 0, 100, 100]);
  assert.equal(calls.filter(call => call[0] === 'clip').length, 1);
  assert.equal(calls.filter(call => call[0] === 'moveTo').length, 2);
  assert.equal(calls.filter(call => call[0] === 'closePath').length, 2);
  assert.deepEqual(calls.filter(call => call[0] === 'fillAndStroke').map(call => call[1]), ['even-odd']);
});

test('PDF map legends explain parcel, SIGPAC and environmental overlays and footer stays inside page', () => {
  assert.match(pdfSource, /function drawMapLegend/);
  assert.match(pdfSource, /Límite catastral/);
  assert.match(pdfSource, /Recintos SIGPAC/);
  assert.match(pdfSource, /Sin intersección detectada/);
  assert.match(pdfSource, /const y = 780/);
  assert.match(pdfSource, /rect\(x, y, width, height\)\.clip\(\)/);
});