import {createHash} from 'node:crypto';
import {zipSync} from 'fflate';
import {buildDossier} from './dossier.js';
import {fetchPnoaMap, projectToMercator, geometryPolygonRings} from './cadastre.js';
import {extensionMapa} from './mapa-parcela.js';
import {buildLotPdf, buildCadastralPdf} from './report.js';

const json = value => Buffer.from(JSON.stringify(value,null,2));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const geometryOf = row => row.geometry_geojson || row.data?.geometry;
const feature = (geometry,properties) => ({type:'Feature',geometry,properties});
const collection = features => json({type:'FeatureCollection',features});

function plano(bbox, parcels, effects) {
  const [x0,y0,x1,y1]=bbox;
  function xy(point) {
    const [x,y]=projectToMercator(point.slice(0,2));
    return ((x-x0)*1500/(x1-x0)).toFixed(2)+' '+((y1-y)*1500/(y1-y0)).toFixed(2);
  }
  function draw({geometry},color) {
    const linear=geometry.type.endsWith('LineString');
    const parts=linear ? (geometry.type==='LineString'?[geometry.coordinates]:geometry.coordinates)
      : geometryPolygonRings(geometry).flat();
    const d=parts.filter(p=>p.length>1).map(p=>'M'+p.map(xy).join('L')+(linear?'':'Z')).join(' ');
    return '<path d="'+d+'" stroke="'+color+'" stroke-width="'+(linear?7:4)+'" fill="'+(linear?'none':color)+'" fill-opacity=".09" fill-rule="evenodd"/>';
  }
  return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="1500" viewBox="0 0 1500 1500">'+
    '<rect width="100%" height="100%" fill="white"/>'+
    parcels.map(f=>draw(f,'#ad2f24')).join('')+effects.map(f=>draw(f,'#006c94')).join('')+
    '<text x="35" y="1460" font-family="sans-serif" font-size="24">Rojo · Catastro     Azul · intersecciones MITECO disponibles     Norte arriba · EPSG 3857</text></svg>');
}

export async function dossierZip(entity,members,informeId,loadMap=fetchPnoaMap) {
  const geometry=geometryOf(entity);
  const generatedAt=new Date();
  const files={};
  let map=null, mapError=geometry?null:'Sin geometría de encuadre';
  if(geometry){
    try { map=await loadMap(geometry,1500,1500); }
    catch(error){ mapError=error.message; }
  }
  const opts={informeId,generatedAt,map,mapError};
  const pdf=members ? await buildLotPdf(entity,members,opts) : await buildCadastralPdf(entity,opts);
  files['dossier.pdf']=pdf;
  const model=buildDossier(entity,members);
  files['dossier.json']=json({...model,informeId,generado:generatedAt.toISOString()});
  const rows=members ?? [entity];
  const parcels=rows.filter(geometryOf).map(r=>feature(geometryOf(r),{referencia:r.parcel_reference || r.data?.parcelReference || null}));
  const plots=rows.flatMap(r=>(r.data?.sigpac?.recintos || []).filter(x=>x.interseccion_geometria)
    .map(x=>feature(x.interseccion_geometria,{parcela:r.parcel_reference,recinto:x.sigpacReference,uso:x.uso_sigpac,solape_m2:x.solape_m2})));
  const effects=(entity.data?.territorial?.protectedAreas?.intersections || []).filter(x=>x.intersectionGeometry)
    .map(x=>feature(x.intersectionGeometry,{capa:x.category,nombre:x.name,metros:x.longitud_m,m2:x.solape_m2}));
  files['gis/parcelas.geojson']=collection(parcels);
  files['gis/solapes-sigpac.geojson']=collection(plots);
  files['gis/afecciones.geojson']=collection(effects);
  if(geometry){
    const bbox=map?.bbox || extensionMapa(geometry,{ancho:1500,alto:1500}).bbox;
    files['gis/ambito.geojson']=collection([feature(geometry,{tipo:model.tipo})]);
    files['imagenes/plano.svg']=plano(bbox,parcels,[]);
    if(effects.length) files['imagenes/afecciones.svg']=plano(bbox,parcels,effects);
    if(map?.buffer){
      const [x,y,X,Y]=bbox, dx=(X-x)/map.width,dy=(Y-y)/map.height;
      const jpeg=map.buffer[0]===255 && map.buffer[1]===216;
      files[jpeg?'imagenes/pnoa.jpg':'imagenes/pnoa.png']=map.buffer;
      files[jpeg?'imagenes/pnoa.jgw':'imagenes/pnoa.pgw']=Buffer.from([dx,0,0,-dy,x+dx/2,Y-dy/2].join('\n')+'\n');
    }
  }
  files['LEEME.txt']=Buffer.from('Dossier de comprobación previa. GeoJSON en WGS84. Ortofoto PNOA © IGN/CNIG (CC BY 4.0), si está disponible, en EPSG:3857 con fichero de georreferenciación PGW o JGW. Planos derivados de Catastro y MITECO. Solapes SIGPAC de FEGA. Una colección vacía indica que no se guardaron geometrías de ese tipo. Consulte estados y limitaciones en dossier.json.\n');
  const bytes=Object.values(files).reduce((n,b)=>n+b.length,0);
  if(bytes>64*1024*1024) throw new Error('Dossier superior a 64 MiB. Divida el lote.');
  files['manifest.json']=json({informeId,generado:generatedAt.toISOString(),ortofoto:{disponible:!!map?.buffer,motivo:mapError,consulta:map?.mapa?.fecha_consulta??null,bbox3857:map?.bbox??null},
    archivos:Object.entries(files).map(([nombre,b])=>({nombre,bytes:b.length,sha256:sha256(b)}))});
  return {pdf,zip:Buffer.from(zipSync(files,{level:0}).buffer)};
}
