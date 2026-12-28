import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {XMLParser, XMLValidator} from 'fast-xml-parser';
import {gisExports} from '../gis-export.js';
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
  for(const layer of ['parcelas','solapes-sigpac','afecciones','ambito']) {
    for(const format of ['gml','kml']) {
      const name='gis/'+layer+'.'+format;
      assert.ok(files[name],name);
      assert.equal(XMLValidator.validate(Buffer.from(files[name]).toString()),true);
      assert.ok(manifest.archivos.some(e=>e.nombre===name));
    }
  }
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

test('GML y KML conservan multipolígonos, huecos, líneas, atributos y los ejes correctos',()=>{
  const inner=[[-2.9998,40.0002],[-2.9992,40.0002],[-2.9992,40.001],[-2.9998,40.001],[-2.9998,40.0002]];
  const features=[
    {geometry:{type:'MultiPolygon',coordinates:[[geometry.coordinates[0],inner],geometry.coordinates]},properties:{referencia:'A<&>"'}},
    {geometry:{type:'MultiLineString',coordinates:[[[-3,40],[-2,41]],[[-4,39],[-5,38]]]},properties:{metros:20}},
    {geometry:{type:'Point',coordinates:[-3,40]},properties:{nombre:'P'}}
  ];
  const exports=gisExports('prueba',features);
  const parser=new XMLParser({ignoreAttributes:false,parseTagValue:false});
  for(const file of Object.values(exports)) assert.equal(XMLValidator.validate(file.toString()),true);
  const k=parser.parse(exports.kml.toString()).kml.Document.Placemark;
  assert.equal(k.length,3);
  assert.equal(k[0].name,'A<&>"');
  assert.equal(k[0].MultiGeometry.Polygon.length,2);
  assert.ok(k[0].MultiGeometry.Polygon[0].innerBoundaryIs);
  assert.equal(k[1].MultiGeometry.LineString[0].coordinates,'-3,40 -2,41');
  assert.equal(k[2].Point.coordinates,'-3,40');
  const g=parser.parse(exports.gml.toString())['ta:FeatureCollection']['gml:featureMember'];
  const first=g[0]['ta:elemento']['ta:geometry']['gml:MultiSurface'];
  assert.equal(first['gml:surfaceMember'].length,2);
  assert.ok(first['gml:surfaceMember'][0]['gml:Polygon']['gml:interior']);
  const line=g[1]['ta:elemento']['ta:geometry']['gml:MultiCurve']['gml:curveMember'][0]['gml:LineString'];
  assert.equal(line['@_srsName'],'urn:ogc:def:crs:EPSG::4326');
  assert.equal(line['gml:posList']['#text'],'40 -3 41 -2');
  assert.throws(()=>gisExports('bad',[{geometry:{type:'Point',coordinates:[999,0]}}]),/WGS84/);
});

test('ZIP incluye imágenes individuales de afecciones con leyenda y norte',async()=>{
  const data={...row.data,territorial:{protectedAreas:{status:'ok',intersections:[
    {category:'Vía pecuaria & segura',name:'A',longitud_m:15,intersectionGeometry:{type:'LineString',coordinates:[[-3,40],[-2.999,40.002]]}},
    {category:'Zona inundable · T=10 años',name:'B',solape_m2:20,intersectionGeometry:geometry}
  ]}}};
  const {zip}=await dossierZip({...row,data},undefined,'effects',async()=>{throw Error('Sin ortofoto')});
  const files=unzipSync(zip);
  const individual=Object.keys(files).filter(name=>name.startsWith('imagenes/afecciones/'));
  assert.equal(individual.length,2);
  for(const name of ['imagenes/plano.svg','imagenes/afecciones.svg',...individual]){
    const svg=Buffer.from(files[name]).toString();
    assert.equal(XMLValidator.validate(svg),true);
    assert.match(svg,/perímetro catastral/);
    assert.match(svg,/Norte arriba/);
  }
  assert.match(Buffer.from(files[individual[0]]).toString(),/Vía pecuaria &amp; segura/);
  assert.match(Buffer.from(files[individual[1]]).toString(),/Zona inundable/);
});
