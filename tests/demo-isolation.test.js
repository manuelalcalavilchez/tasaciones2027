import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import session from 'express-session';
import {installDemo} from '../demo.js';

test('Demo temporal: sin privilegios, sin cruces de sesión, sin persistencia de documentos', async t=>{
  const app=express();
  app.use(express.json(),session({secret:'test-only-not-deployed',saveUninitialized:false,resave:false}));
  const previous=process.env.TASACIONES_DEMO;
  process.env.TASACIONES_DEMO='1';
  installDemo(app,{
    normaliseReference:s=>s,fetchCadastralData:async ref=>({parcelReference:ref,geometry:{type:'Polygon',coordinates:[[[0,0],[1,0],[0,1],[0,0]]]}}),
    fetchSigpacAnalysis:async geometry=>({recintos:[{geometry}]}),
    normalizeAssumptionsWithSalida:()=>({}),publicAnalysisData:d=>d,buildSalidaPayload:()=>({}),
    buildCadastralPdf:async()=>Buffer.from('test'),
  });
  if(previous===undefined) delete process.env.TASACIONES_DEMO;
  else process.env.TASACIONES_DEMO=previous;
  app.use((req,res)=>res.sendStatus(401));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await new Promise(resolve=>server.once('listening',resolve));
  function visitor(){
    let cookie='';
    return async (path,method='GET',body)=>{
      const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
        headers:{cookie,'content-type':'application/json','X-Demo':'start'},method,body:JSON.stringify(body)});
      if(r.headers.has('set-cookie')) cookie=r.headers.get('set-cookie').split(';')[0];
      return r;
    };
  }
  const a=visitor(), b=visitor();
  for(const client of [a,b]){
    assert.equal((await client('demo/start','POST')).status,204);
    assert.equal((await client('auth/verify')).status,204);
    assert.equal((await (await client('auth/me')).json()).role,'demo');
    assert.equal('token' in await (await client('map-config')).json(),false);
    for(const [path,method] of [['admin/users','GET'],['admin/users','POST'],['config','PUT'],['auth/change-password','POST'],['auth/login','POST'],['admin/map-config','GET'],['appraisals','DELETE']]){
      assert.equal((await client(path,method)).status,403);
    }
  }
  const {id}=await (await a('cadastre/analyses','POST',{referenceCatastral:'30030A04400047'})).json();
  assert.deepEqual((await (await a('cadastre/analyses?mine=1')).json()).map(x=>x.id),[id]);
  assert.deepEqual(await (await b('cadastre/analyses?mine=1')).json(),[]);
  for(const path of ['market/listings/foreign/history','admin/users','testigos/config'])
    assert.equal((await b(path)).status,403);
  assert.deepEqual(await (await a('testigos')).json(),{activo:false});
  assert.equal((await a('testigos','POST',{})).status,403);
  const path='cadastre/analyses/'+id;
  assert.equal((await a('thunderbit','POST',{id,preview:true})).status,200);
  assert.equal((await b('thunderbit','POST',{id,preview:true})).status,404);
  for(const kind of ['transactions','listings']){
    const url='market/'+kind;
    assert.equal((await a(url,'POST',{landAreaHa:2,priceEur:10000,provinceName:'Jaén',municipalityName:'Úbeda',cropGroup:'Olivar',sourceName:'Registro de prueba',sourceReference:'123',transactionDate:'2025-01-01'})).status,201);
    assert.equal((await (await a(url)).json())[0].publicSession,true);
    assert.deepEqual(await (await b(url)).json(),[]);
  }
  assert.equal((await a('market/sources','POST',{})).status,403);
  assert.equal((await b('valuations','POST',{analysisId:id})).status,404);
  const created=await (await a('valuations','POST',{analysisId:id})).json();
  const sheet='valuations/'+created.id;
  assert.deepEqual(await (await b('valuations')).json(),[]);
  for(const method of ['GET','PUT'])
    assert.equal((await b(sheet,method,method==='PUT'?{}:undefined)).status,404);
  assert.equal((await b(sheet+'/report.pdf')).status,404);
  const saved=await (await a(sheet,'PUT',{annualRentEur:1000,capitalizationRatePct:5,surfaceM2:20000})).json();
  assert.equal(saved.calculations.income.indicatedValueEur,20000);
  assert.equal((await a(sheet,'PUT',{capitalizationRatePct:110})).status,422);
  assert.equal((await (await a(sheet)).json()).data.capitalizationRatePct,5);
  const pdf=await a(sheet+'/report.pdf');
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  const [simulation]=await (await a('reports')).json();
  assert.equal(simulation.publicSession,true);
  assert.equal((await b('reports/'+simulation.id+'/download')).status,404);
  assert.equal((await a('reports/'+simulation.id+'/download')).status,200);
  assert.equal((await a('market/listings','POST',{landAreaHa:2,priceEur:100})).status,422);
  const [record]=await (await a('market/transactions')).json();
  assert.equal(record.provinceName,'Jaén');
  assert.equal(record.priceEurHa,5000);
  assert.equal(record.transactionDate,'2025-01-01');
  assert.equal((await a('market/transactions','POST',record)).status,409);
  for(let i=0;i<18;i++) assert.equal((await a('market/listings','POST',{...record,sourceReference:'oferta-'+i})).status,201);
  assert.equal((await a('market/listings','POST',{landAreaHa:2,priceEur:100})).status,429);

  assert.equal((await a(path)).status,200);
  assert.equal((await b(path)).status,404);
  assert.equal((await b(path+'/sigpac','POST')).status,404);
  assert.equal((await a(path+'/sigpac','POST',{})).status,200);
  const extract='source-documents/'+id+'/download';
  assert.equal((await b(extract)).status,404);
  assert.deepEqual(await (await b('source-documents')).json(),[]);
  assert.equal((await (await a(extract)).json()).metadata.isOfficialOriginal,false);
  const beforeJson=await (await a('reports')).json();
  const jsonPath=path+'/report.pdf?format=json';
  assert.equal((await b(jsonPath)).status,404);
  const jsonReport=await a(jsonPath);
  assert.match(jsonReport.headers.get('content-type'),/^application\/json/);
  assert.match(jsonReport.headers.get('cache-control'),/no-store/);
  assert.equal((await jsonReport.json()).parcelas[0].referencia,'30030A04400047');
  assert.deepEqual(await (await a('reports')).json(),beforeJson);
  assert.equal((await a(path+'/report.pdf')).status,200);
  const [report]=await (await a('reports')).json();
  assert.deepEqual(await (await b('reports')).json(),[]);
  assert.equal((await b('reports/'+report.id+'/download')).status,404);
  assert.equal((await a('reports/'+report.id+'/download')).status,200);
  assert.equal((await a('cadastre/batch','POST',{references:Array(21).fill('X')})).status,422);
  for(let i=0;i<2;i++) assert.equal((await a(sheet+'/report.pdf')).status,200);
  assert.equal((await a(sheet+'/report.pdf')).status,429);
  assert.equal((await a('auth/logout','POST')).status,204);
  assert.equal((await a(path)).status,401);
  const now=Date.now();
  t.mock.method(Date,'now',()=>now+1801000);
  assert.equal((await b('valuations')).status,401);
  assert.equal((await b('market/transactions')).status,401);
});

test('Acceso público apagado por defecto, sin sesión nueva', async t=>{
  const app=express();
  const previous=process.env.TASACIONES_DEMO;
  delete process.env.TASACIONES_DEMO;
  installDemo(app,{});
  if(previous!==undefined) process.env.TASACIONES_DEMO=previous;
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await new Promise(resolve=>server.once('listening',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/api/demo/';
  assert.deepEqual(await (await fetch(url+'status')).json(),{enabled:false});
  assert.equal((await fetch(url+'start',{method:'POST',headers:{'X-Demo':'start'}})).status,404);
});
