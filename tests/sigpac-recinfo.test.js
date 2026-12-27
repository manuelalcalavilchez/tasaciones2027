import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSigpacFeatures, completarRecintosRecinfo, normalizarRecinfo } from '../sigpac.js';

const key = '47/173/0/0/19/561/1';
const codes = { provincia:47, municipio:173, agregado:0, zona:0, poligono:19, parcela:561, recinto:1 };
const square = (x,y,w=0.001) => ({type:'Polygon',coordinates:[[[x,y],[x+w,y],[x+w,y+w],[x,y+w],[x,y]]]});
const parcel = square(-4.37,41.48);
const principal = { type:'Feature', properties:codes, geometry:parcel };
const other = { type:'Feature', properties:{...codes,parcela:562}, geometry:square(-4.36,41.48) };
const date = '2026-12-25T13:00:00Z';

test('recinfo FEGA: identidad exacta y conversión 0.1643 ha a 1643 m²; campaña no inventada', () => {
  const x = normalizarRecinfo([{...codes,superficie:0.1643,uso_sigpac:'FO',wkt:'private unnecessary'}],key,date);
  assert.equal(x.superficie_m2,1643);
  assert.equal(x.uso_sigpac,'FO');
  assert.equal(x.campana,null);
  assert.equal(x.url,'https://sigpac-hubcloud.es/servicioconsultassigpac/query/recinfo/'+key+'.json');
  assert.equal(x.fecha_consulta,date);
  assert.equal(Object.hasOwn(x,'wkt'),false);
  assert.equal(normalizarRecinfo([{...codes,recinto:2,uso_sigpac:'FO',superficie:.1643}],key,date),null);
  assert.equal(normalizarRecinfo([{...codes},{...codes}],key,date),null);
  assert.equal(normalizarRecinfo([{...codes,superficie:0,uso_sigpac:'not-a-code'}],key,date),null);
  assert.equal(normalizarRecinfo([{...codes,superficie:.1643}], '47/173/0/0/19/561/../1',date),null);
});

test('enriquecimiento recinfo únicamente de recintos realmente intersectados; el solape permanece idéntico',async()=>{
  const base=analyzeSigpacFeatures([principal,other],[],parcel,{fechaConsulta:date});
  const requests=[];
  const sup=await completarRecintosRecinfo([principal,other],base,async(url)=>{ requests.push(url);return [{...codes,uso_sigpac:'FO',superficie:.1643}]; });
  assert.equal(requests.length,1);
  assert.match(requests[0],/19\/561\/1\.json$/);
  assert.equal(sup.features[1],other);
  const updated=analyzeSigpacFeatures(sup.features,[],parcel,{fechaConsulta:date});
  const r=updated.recintos[0];
  assert.equal(r.uso_sigpac,'FO');
  assert.equal(r.superficie_recinto_m2,1643);
  assert.match(r.superficie_recinto_fuente,/recinfo/);
  assert.equal(r.solape_m2,base.recintos[0].solape_m2);
  assert.equal(r.cultivo_declarado,null);
  assert.equal(r.campana,null);
  assert.equal(updated.estado,'parcial');
  assert.equal(r.atributos_recinfo.url,requests[0]);
  assert.equal(sup.sources[0].status,'ok');
  assert.equal(principal.recinfo,undefined);
});

test('error o recinto distinto no altera información OGC ni inventa atributos',async()=>{
  const base=analyzeSigpacFeatures([principal],[],parcel,{fechaConsulta:date});
  for (const get of [async()=>{throw new Error('test unavailable')},async()=>[{...codes,parcela:999,uso_sigpac:'TA',superficie:1}]]) {
    const sup=await completarRecintosRecinfo([principal],base,get);
    assert.equal(sup.features[0],principal);
    assert.notEqual(sup.sources[0].status,'ok');
    assert.equal(analyzeSigpacFeatures(sup.features,[],parcel,{fechaConsulta:date}).recintos[0].uso_sigpac,null);
  }
});
