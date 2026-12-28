import test from 'node:test';
import assert from 'node:assert/strict';
import {queries,thunderbit} from '../testigos/thunderbit.js';
const finca=province=>({data:{cadastralUnits:[{province,municipality:'Villa'}],subparcels:[{crop:'Olivar secano'}]}});
const rows=[finca('Jaén'),finca('Granada'),finca('Jaén'),finca(null)];
test('Separa provincias, evita duplicados y excluye datos incompletos',()=>{
 const {options,missing}=queries(rows);
 assert.equal(missing,1); assert.equal(options.length,4);
 assert.match(options[0],/Olivar secano Villa Jaén/); assert.match(options[3],/Granada/);
});
test('Solo consulta perfiles propios, filtra enlaces y no devuelve la clave',async()=>{
 const key='tb_'+'1'.repeat(32);
 const req={body:{key,query:'otra'}};
 const res={status(n){this.code=n;return this},json(x){return x}};
 await thunderbit(req,res,rows,()=>assert.fail());
 assert.equal(res.code,400);
 req.body.query=queries(rows).options[0];
 const result=await thunderbit(req,res,rows,async(url,o)=>{
  assert.equal(o.headers.Authorization,'Bearer '+key);
  assert.equal(JSON.parse(o.body).query,req.body.query);
  return Response.json({data:{results:[{url:'javascript:alert(1)'},{url:'https://example.org/?utm_medium=x'},{url:'https://example.org/'}]}});
 });
 assert.equal(result.results.length,1); assert.ok(!JSON.stringify(result).includes(key));
 await thunderbit(req,res,rows,async()=>new Response(null,{status:401}));
 assert.equal(res.code,422);
});
test('Autorización externa: conserva diagnóstico y descarta datos sensibles',async()=>{
 const key='tb_'+'a'.repeat(32);
 const req={body:{key,query:queries(rows).options[0]}};
 const res={status(n){assert.equal(n,422);return this},json(x){return x}};
 for (const [status,error,expected] of [[401,{code:'API_KEY_NOT_FOUND'},'API_KEY_NOT_FOUND'],[401,{status:'API_KEY_REVOKED'},'API_KEY_REVOKED'],[403,{code:key},'THUNDERBIT_AUTH'],[401,null,'THUNDERBIT_AUTH']]) {
   const result=await thunderbit(req,res,rows,async(url,o)=>{
     assert.equal(o.headers.Authorization,'Bearer '+key);
     return error?Response.json({error:{...error,message:key}},{status}):new Response(null,{status});
   });
   assert.equal(result.code,expected);
   assert.equal(result.providerStatus,status);
   assert.ok(!JSON.stringify(result).includes(key));
 }
});
