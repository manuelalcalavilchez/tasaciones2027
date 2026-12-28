import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {accessLogger,historyHandler,historyQuery} from '../access-history.js';
import {dossierZip} from '../dossier-zip.js';
import {verificarPdf} from '../pdf-texto.js';
import {extensionMapa} from '../mapa-parcela.js';

test('Login fallido se registra una sola vez sin cuerpo, cookies, claves ni sesión reutilizable',async()=>{
  const results=[];
  const log=accessLogger({query:async q=>results.push(q)},'test-secret');
  const req={method:'POST',path:'/api/auth/login',sessionID:'secret-cookie',session:{},
    get:n=>({'user-agent':'Test','x-forwarded-for':'192.0.2.1, 10.1.1.1'}[n]),ip:'10.1.1.1',
    query:{token:'never-log'},body:{email:'test@example.invalid',password:'never-log'}};
  const res=Object.assign(new EventEmitter(),{statusCode:401,writableFinished:true,getHeader:()=>0});
  log(req,res,()=>{});
  res.emit('finish');res.emit('close');
  assert.equal(results.length,1);
  assert.ok(results[0].values.includes(401));
  assert.ok(results[0].values.includes('192.0.2.1'));
  assert.doesNotMatch(JSON.stringify(results),/never-log|secret-cookie/);
});

test('El histórico rechaza una cuenta sin permisos vigentes y parametriza filtros',async()=>{
  let status;
  await historyHandler({query:async()=>({rowCount:0})})({session:{user:{id:3}}},{sendStatus:s=>status=s},assert.fail);
  assert.equal(status,403);
  const q=historyQuery({q:'prueba@correo.invalid',from:'2026-01-01',to:'2026-01-31',page:'2'});
  assert.ok(!q.text.includes('@correo') && q.values.includes(50));
  assert.throws(()=>historyQuery({from:'2026-02-31'}),RangeError);
  assert.throws(()=>historyQuery({page:'-1'}),RangeError);
});

const geometry={type:'Polygon',coordinates:[[[-3,40],[-2.999,40],[-2.999,40.002],[-3,40.002],[-3,40]]]};
const row={id:'control',parcel_reference:'PRUEBA',geometry_geojson:geometry,data:{parcel:{areaM2:5},constructions:[]}};
test('ZIP multiparcela conserva PDF y geometrías aunque falle PNOA',async()=>{
  const {pdf,zip}=await dossierZip({...row,lot_type:'cadastral'},[row,{...row,parcel_reference:'PRUEBA2'}],'control',async()=>{throw Error('WMS inaccesible')});
  const files=unzipSync(zip);
  assert.ok(pdf.equals(files['dossier.pdf']));
  assert.deepEqual(verificarPdf(pdf).fallos,[]);
  const manifest=JSON.parse(Buffer.from(files['manifest.json']));
  assert.equal(manifest.ortofoto.disponible,false);
  assert.equal(manifest.ortofoto.motivo,'WMS inaccesible');
  assert.ok(files['imagenes/plano.svg'] && !files['imagenes/pnoa.png']);
  assert.equal(JSON.parse(Buffer.from(files['gis/parcelas.geojson'])).features.length,2);
  for(const entry of manifest.archivos) assert.equal(createHash('sha256').update(files[entry.nombre]).digest('hex'),entry.sha256);
});

test('ZIP individual solicita un mapa cuadrado una vez y conserva imagen, PGW y JSON',async()=>{
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  let calls=0;
  const {zip}=await dossierZip(row,undefined,'single',async(g,width,height)=>{
    calls++;
    assert.equal(width,height);
    return {buffer:png,width:1,height:1,bbox:extensionMapa(g,{ancho:width,alto:height}).bbox};
  });
  assert.equal(calls,1);
  const files=unzipSync(zip);
  assert.ok(png.equals(files['imagenes/pnoa.png']));
  assert.equal(Buffer.from(files['imagenes/pnoa.pgw']).toString().trim().split('\n').length,6);
  assert.equal(JSON.parse(Buffer.from(files['dossier.json'])).informeId,'single');
});
