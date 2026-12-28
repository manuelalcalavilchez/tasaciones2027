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
    normaliseReference:s=>s,fetchCadastralData:async ref=>({parcelReference:ref}),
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
  for(const path of ['market/sources','valuations','admin/users'])
    assert.equal((await b(path)).status,403);
  const path='cadastre/analyses/'+id;
  assert.equal((await a(path)).status,200);
  assert.equal((await b(path)).status,404);
  assert.equal((await b(path+'/sigpac','POST')).status,404);
  assert.equal((await a(path+'/report.pdf')).status,200);
  const [report]=await (await a('reports')).json();
  assert.deepEqual(await (await b('reports')).json(),[]);
  assert.equal((await b('reports/'+report.id+'/download')).status,404);
  assert.equal((await a('reports/'+report.id+'/download')).status,200);
  assert.equal((await a('cadastre/batch','POST',{references:Array(21).fill('X')})).status,422);
  assert.equal((await a('auth/logout','POST')).status,204);
  assert.equal((await a(path)).status,401);
});
