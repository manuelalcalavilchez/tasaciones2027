import test from 'node:test';
import assert from 'node:assert/strict';
import { archivarReporteDb, leerReporteDb } from '../archivo-reportes-db.js';
import { createHash } from 'node:crypto';
const bytes=Buffer.from('%PDF-1.7\nSynthetic fixture\n%%EOF');
const base={id:'apr-2',tipo:'cadastral',entidad:'an-1',usuario:12,fileName:'dossier.pdf',pdf:bytes,snapshot:{analysisId:'an-1',data:{x:1}},tipoSalida:'dossier_sin_valor'};
function fakePool({fail=false}={}) {
  const calls=[];
  const release=()=>calls.push(['release']);
  const c={release,query:async(sql,values)=>{calls.push([sql,values]);if(sql.startsWith('SELECT id, version'))return {rows:[{id:'apr-1',version:1}]};if(fail&&sql.includes('INSERT INTO informes_emitidos'))throw new Error('forced');return {rows:[],rowCount:0};}};
  return {calls,connect:async()=>c};
}
test('T18: bytes, hash, versión, snapshot y metadatos en una sola transacción', async()=>{
  const pool=fakePool();
  const out=await archivarReporteDb(pool,base);
  assert.equal(out.version,2);assert.equal(out.sustituyeA,'apr-1');
  assert.equal(out.hashSha256,createHash('sha256').update(bytes).digest('hex'));
  const entry=pool.calls.find(([sql])=>sql.includes('INSERT INTO informes_emitidos'));
  assert.ok(entry[0].includes("'borrador'"));
  assert.deepEqual(entry[1].at(-1),bytes);
  assert.equal(entry[1][11],'apr-1');
  assert.match(entry[1][16],/analysisId/);
  assert.deepEqual(pool.calls.at(-2),['COMMIT',undefined]);
  assert.deepEqual(pool.calls.at(-1),['release']);
});
test('T18: cualquier fallo en archivo revierte los registros de índice',async()=>{
  const pool=fakePool({fail:true});
  await assert.rejects(archivarReporteDb(pool,base),/forced/);
  assert.ok(pool.calls.some(([sql])=>sql==='ROLLBACK'));
  assert.ok(!pool.calls.some(([sql])=>sql==='COMMIT'));
});
test('T18: descarga utiliza bytes exactos y verifica propietario e integridad',async()=>{
  const digest=createHash('sha256').update(bytes).digest('hex');
  const pool={query:async(sql,values)=>{
    assert.match(sql,/AND generated_by=\$2/);assert.deepEqual(values,['apr-2','12']);
    return {rowCount:1,rows:[{pdf_bytes:bytes,byte_length:bytes.length,hash_sha256:digest,file_name:'dossier.pdf'}]};
  }};
  assert.deepEqual((await leerReporteDb(pool,'apr-2',12)).pdf,bytes);
  const invalid={query:async()=>({rowCount:1,rows:[{pdf_bytes:Buffer.from('corrupt'),byte_length:7,hash_sha256:digest}]})};
  await assert.rejects(leerReporteDb(invalid,'apr-2',12),e=>e.status===409);
  assert.equal(await leerReporteDb({query:async()=>({rowCount:0})},'archived-missing',12),null);
});

test('T02: conservar snapshot previo y siguiente al actualizar una fuente, sin inventar versión antigua',async()=>{
  const {versionarFuenteAnalisis}=await import('../archivo-reportes-db.js');
  const calls=[];
  const old={tipo_tasacion:'rural',sigpac:{status:'partial'},territorial:{status:'ok'}};
  const pool={connect:async()=>({release(){},query:async(sql,values)=>{
    calls.push([sql,values]);
    if(sql.startsWith('SELECT id,data'))return {rowCount:1,rows:[{id:'a',data:old,created_by:12}]};
    return {rowCount:1,rows:[]};
  }})};
  const now=await versionarFuenteAnalisis(pool,{id:'a',usuario:12,componente:'sigpac',datos:{status:'ok'}});
  assert.equal(now.data.sigpac.status,'ok');assert.equal(now.data.territorial.status,'ok');assert.ok(now.data.dataVersion);
  assert.equal(old.sigpac.status,'partial');assert.equal(old.dataVersion,undefined);
  const versions=calls.filter(([sql])=>sql.startsWith('INSERT INTO cadastral_analysis_versions'));
  assert.equal(versions.length,2);assert.equal(versions[0][1][2],null);
  assert.equal(JSON.parse(versions[0][1][5]).sigpac.status,'partial');
  assert.equal(versions[1][1][2],now.data.dataVersion);
  assert.match(calls[1][0],/AND created_by=\$2 FOR UPDATE/);
  assert.equal(calls.at(-1)[0],'COMMIT');
});
