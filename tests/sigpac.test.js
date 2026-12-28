import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSigpacFeatures, sigpacInternals } from '../sigpac.js';

const square=(x1,y1,x2,y2)=>({type:'Polygon',coordinates:[[[x1,y1],[x2,y1],[x2,y2],[x1,y2],[x1,y1]]]});

test('SIGPAC intersects parcel recintos and joins declared crops by official SIGPAC identity',()=>{
  const parcel=square(0,0,1,1);
  const recinto={type:'Feature',id:11,properties:{provincia:4,municipio:1,agregado:0,zona:0,poligono:2,parcela:3,recinto:1,superficie:12000,uso_sigpac:'FY',pendiente_media:25,altitud:110,coef_regadio:0.5},geometry:square(.2,.2,.8,.8)};
  const outside={...recinto,id:12,geometry:square(2,2,3,3)};
  const crop={type:'Feature',id:21,properties:{provincia:4,municipio:1,agregado:0,zona:0,poligono:2,parcela:3,recinto:1,parc_supcult:40,parc_sistexp:'R',parc_producto:'OL'},geometry:{type:'LineString',coordinates:[[.1,.5],[.9,.5]]}};
  const result=normalizeSigpacFeatures([recinto,outside],[crop],parcel);
  assert.equal(result.length,1);
  assert.equal(result[0].sigpacReference,'4/1/0/0/2/3/1');
  assert.equal(result[0].areaM2,12000);
  assert.deepEqual(result[0].geometry, recinto.geometry);
  assert.equal(result[0].cropDeclarations.length,1);
  assert.equal(result[0].cropDeclarations[0].declaredAreaM2,null);
  assert.equal(result[0].cropDeclarations[0].declaredAreaRaw,40);
  assert.equal(result[0].cropDeclarations[0].declaredAreaUnit,null);
  assert.equal(result[0].cropDeclarations[0].exploitationSystem,'R');
});

test('SIGPAC preserves official codes and does not invent code descriptions',()=>{
  const item=sigpacInternals.normalizeRecinto({id:9,properties:{superficie:'1500',uso_sigpac:'TA',pendiente_media:'12'}});
  assert.equal(item.areaM2,1500);assert.equal(item.useCode,'TA');assert.equal(item.slopePermille,12);
});
