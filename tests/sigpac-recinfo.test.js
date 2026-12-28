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
  assert.match(updated.avisos.join(' '),/sin año de campaña del recinto/);
  assert.doesNotMatch(updated.avisos.join(' '),/sin uso|sin superficie/);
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

test('recinfo supera doce recintos, agrupa duplicados y limita la concurrencia', async () => {
  const features = Array.from({ length: 16 }, (_, index) => ({
    ...principal, properties: { ...codes, recinto: index + 1 },
  }));
  const base = analyzeSigpacFeatures(features, [], parcel);
  let active = 0;
  let peak = 0;
  let calls = 0;
  const result = await completarRecintosRecinfo(features, {
    recintos: [...base.recintos, base.recintos[0]],
  }, async url => {
    calls++;
    active++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    const recinto = Number(url.match(/\/(\d+)\.json$/)[1]);
    return [{ ...codes, recinto, uso_sigpac: 'FO' }];
  });
  assert.equal(calls, 16);
  assert.equal(peak, 4);
  assert.equal(result.skipped, 0);
  assert.ok(result.features.every((feature, index) => feature.geometry === features[index].geometry && feature.recinfo));
});

test('recinfo reintenta 429 y 503 y conserva campañas distintas separadas', async () => {
  const get = async () => {
    attempts++;
    if (attempts <= 2) throw Object.assign(new Error('SIGPAC no disponible'), { status: attempts === 1 ? 429 : 503 });
    return [{ ...codes, uso_sigpac: 'FO', anio_campana: 2025 }];
  };
  let attempts = 0;
  const result = await completarRecintosRecinfo([principal], analyzeSigpacFeatures([principal], [], parcel), get);
  assert.equal(attempts, 3);
  assert.equal(result.features[0].recinfo.campana, '2025');
  const historical = { ...principal, properties: { ...codes, campana: 2024 } };
  const mismatch = await completarRecintosRecinfo([historical], analyzeSigpacFeatures([historical], [], parcel), get);
  assert.equal(mismatch.features[0], historical);
  assert.equal(mismatch.sources[0].status, 'partial');
});

test('seis parcelas con 16 recintos y un fallo recinfo aislado conservan 95 respuestas', async()=>{
  for(let i=0;i<6;i++){
    const features=Array.from({length:16},(_,j)=>({...principal,properties:{...codes,parcela:561+i,recinto:j+1}}));
    const result=await completarRecintosRecinfo(features,analyzeSigpacFeatures(features,[],parcel),async url=>{
      const recinto=Number(url.match(/\/(\d+)\.json$/)[1]);
      if(i===2&&recinto===5) throw Error('No disponible');
      return [{...codes,parcela:561+i,recinto,uso_sigpac:'FO'}];
    });
    assert.equal(result.features.filter(x=>x.recinfo).length,i===2?15:16);
  }
});

test('un recinto secundario sin uso impide declarar completa la consulta',()=>{
  const complete={...codes,superficie:100,uso_sigpac:'FO',campana:2025};
  const result=analyzeSigpacFeatures([
    {...principal,properties:complete,geometry:square(-4.37,41.48,.00065)},
    {...principal,properties:{...complete,recinto:2,uso_sigpac:null},geometry:square(-4.3693,41.48,.00025)}
  ],[],parcel);
  assert.equal(result.recinto_principal.estado_atributos,'correcto');
  assert.equal(result.estado,'parcial');
  assert.match(result.avisos.join(' '),/1 de 2 recintos/);
});

test('la campaña FEGA se muestra como referencia y exp_ano solo se conserva en las declaraciones', () => {
  const feature = {
    ...principal,
    properties: { ...codes, dn_surface: 1643, uso_sigpac: 'FO', exp_ano: 2024 },
  };
  const crop = { ...principal, properties: { ...codes, exp_ano: 2025 } };
  const campaignMetadata = { datasets: { recintos: { campaignYear: 2026 } } };
  const result = analyzeSigpacFeatures([feature], [crop], parcel, { campaignMetadata });
  assert.equal(result.estado, 'correcto');
  assert.equal(result.recinto_principal.campana, null);
  assert.equal(result.recintos[0].campana_recinto, null);
  assert.equal(result.recintos[0].cropDeclarations[0].campaignYear, 2025);
  assert.match(result.campaignNotice, /1 de 1 recintos sin año/);
  assert.deepEqual(result.avisos, []);
  const sinCatalogo = analyzeSigpacFeatures([feature], [crop], parcel);
  assert.equal(sinCatalogo.estado, 'parcial');
  assert.deepEqual(sinCatalogo.avisos, [sinCatalogo.campaignNotice]);
  const recinfo = normalizarRecinfo([{ ...codes, exp_ano: 2025, uso_sigpac: 'FO' }], key, date);
  assert.equal(recinfo.campana, null);
  assert.equal(recinfo.superficie_m2, null);
});

test('la referencia de campaña no oculta recintos sin uso ni duplica consultas de atributos completos', async () => {
  const feature = {
    ...principal,
    properties: { ...codes, dn_surface: 1643, uso_sigpac: 'FO' },
  };
  const options = { campaignMetadata: { datasets: { recintos: { campaignYear: 2026 } } } };
  const complete = analyzeSigpacFeatures([feature], [], parcel, options);
  const recinfo = await completarRecintosRecinfo([feature], complete, () => {
    assert.fail('No se consulta Recinfo solo para buscar la campaña');
  });
  assert.deepEqual(recinfo.sources, []);
  const incomplete = analyzeSigpacFeatures([
    { ...feature, properties: { ...feature.properties, uso_sigpac: null } },
  ], [], parcel, options);
  assert.equal(incomplete.estado, 'parcial');
  assert.match(incomplete.avisos[0], /sin uso/);
});
