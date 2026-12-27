import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const source = await readFile(new URL('../server.js',import.meta.url),'utf8');
const cleanup = source.slice(source.indexOf('async function purgeSessionWorkspace'),source.indexOf("app.post('/api/auth/logout'"));
const create = new Function('pool','retireGuests',cleanup+';return purgeSessionWorkspace;');

for (const [scenario,lots,protectedCount,expected] of [
  ['temporal aislado',[{id:'lot',member_analysis_ids:['temp']}],0,true],
  ['lote mixto',[{id:'lot',member_analysis_ids:['temp','privado']}],0,false],
  ['lote con propietario',[{id:'lot',member_analysis_ids:['temp'],created_by:2}],0,false],
  ['informe emitido o documento privado',[],1,false]
]) test('Retirada heredada · '+scenario,async()=>{
  const commands=[];
  const client={release(){},async query(sql){
    commands.push(sql);
    if(sql.startsWith('SELECT id FROM cadastral_analyses')){
      assert.match(sql,/created_by IS NULL FOR UPDATE/);
      return {rows:[{id:'temp'}]};
    }
    if(sql.includes('FROM cadastral_lots WHERE member_analysis_ids'))return {rows:lots};
    if(sql.includes('FROM informes_emitidos'))return {rowCount:protectedCount};
    return {rows:[]};
  }};
  const pool={connect:async()=>client};
  await create(pool,false)('session');
  assert.equal(commands.length,0);
  await create(pool,true)('session');
  assert.equal(commands.some(c=>c.startsWith('DELETE')),expected);
  assert.equal(commands.at(-1),expected?'COMMIT':'ROLLBACK');
});
