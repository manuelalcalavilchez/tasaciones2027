import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const script = await readFile(new URL('../frontend/assets/js/cadastre.js', import.meta.url), 'utf8');
const styles = await readFile(new URL('../frontend/assets/css/main.css', import.meta.url), 'utf8');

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

[executed on device: easyoanel (d1712518-f8ff-4227-b73a-6617caae72f6)]