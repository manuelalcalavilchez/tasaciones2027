import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { drawMapOverlay } from '../report.js';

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


test('PDF parcel overlay fills polygon holes using the even-odd winding rule', () => {
  const calls = [];
  const doc = {
    save() { return this; }, lineWidth() { return this; },
    strokeColor(color) { calls.push(['strokeColor', color]); return this; },
    strokeOpacity() { return this; }, stroke() { calls.push(['stroke']); return this; },
    fillColor(color) { calls.push(['fillColor', color]); return this; }, fillOpacity() { return this; },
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
  // Dos pasadas (halo claro + rojo), cada una con exterior y hueco cerrados.
  assert.equal(calls.filter(call => call[0] === 'moveTo').length, 4);
  assert.equal(calls.filter(call => call[0] === 'closePath').length, 4);
  assert.deepEqual(calls.filter(call => call[0] === 'fillAndStroke').map(call => call[1]), ['even-odd']);
  assert.ok(calls.some(call => call[0] === 'strokeColor' && call[1] === '#FFFFFF'));
  assert.ok(calls.some(call => call[0] === 'strokeColor' && call[1] === '#DC2626'));
  assert.ok(calls.some(call => call[0] === 'fillColor' && call[1] === '#DC2626'));
});


test('mapa 2D: parcelas cerradas en rojo con halo, leyenda y lote por parcelas individuales', () => {
  assert.match(script, /color: '#dc2626', weight: 4/);
  assert.match(script, /color: '#ffffff', weight: 8/);
  assert.match(script, /fillColor: '#dc2626', fillOpacity: 0\.08/);
  assert.match(script, /Parcela catastral \(GML\/KML cerrado\)/);
  assert.match(script, /Lote: \$\{memberGeometries\.length\} parcelas catastrales cerradas/);
  assert.match(script, /Perímetro unión del lote \(opcional\)/);
  assert.match(script, /memberGeometries: lot\.memberGeometries/);
  assert.match(script, /bindTooltip\(esc\(props\.label\)/);
  assert.match(styles, /\.parcel-map-legend/);
  assert.match(styles, /\.parcel-map-label/);
  assert.match(html, /kml-export\.js\?v=kml-parcelas-v1/);
  assert.match(html, /cadastre\.js\?v=mapa-rojo-lote-kml-3d-v3/);
});

test('pantalla completa 3D ocupa todo el alto y redimensiona Cesium', async () => {
  const relieveJs = await readFile(new URL('../frontend/assets/js/relieve3d.js', import.meta.url), 'utf8');
  assert.match(styles, /#cesium-container:fullscreen \{ width:100%; height:100%; min-height:0;/);
  assert.match(relieveJs, /fullscreenchange[\s\S]*viewer\.resize\(\)/);
  assert.match(html, /relieve3d\.js\?v=parcelas-rojas-3d-v3/);
});
