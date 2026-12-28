import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const plots=vm.runInNewContext(readFileSync('frontend/assets/js/parcel-plots.js','utf8')+';parcelPlots');
test('SIGPAC descarta líneas, anillos abiertos, ramificados o de área nula y duplicados invertidos',()=>{
  const ring=[[0,0],[1,0],[1,1],[0,1],[0,0]];
  const seen=new Set();
  for(const coordinates of [ring.slice(1),[[0,0],[1,0],[2,0],[0,0]],[...ring,[2,2],[0,0]]])
    assert.equal(plots({type:'Polygon',coordinates:[coordinates]},seen).length,0);
  assert.equal(plots({type:'LineString',coordinates:ring},seen).length,0);
  assert.equal(plots({type:'MultiPolygon',coordinates:[[ring],[ring.slice().reverse()]]},seen).length,1);
  assert.equal(plots({type:'Polygon',coordinates:[ring]},seen).length,0);
});
