import {createHash} from 'node:crypto';
import {zipSync} from 'fflate';
import {gisExports} from './gis-export.js';
import {buildDossier} from './dossier.js';
import {fetchPnoaMap, projectToMercator, geometryPolygonRings} from './cadastre.js';
import {extensionMapa} from './mapa-parcela.js';
import {buildLotPdf, buildCadastralPdf} from './report.js';

const json = value => Buffer.from(JSON.stringify(value,null,2));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const geometryOf = row => row.geometry_geojson || row.data?.geometry;
const feature = (geometry,properties) => ({type:'Feature',geometry,properties});
const collection = features => json({type:'FeatureCollection',features});

const xml = value => String(value??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function plano(bbox, parcels, effects, title='Plano catastral') {
  const [x0,y0,x1,y1]=bbox;
  // Keep the square view, but reserve a separate footer for the legend.
  const scale=Math.min(1370/(x1-x0),1280/(y1-y0));
  const left=(1500-(x1-x0)*scale)/2,top=55+(1280-(y1-y0)*scale)/2;
  function xy(point) {
    const [x,y]=projectToMercator(point.slice(0,2));
    return (left+(x-x0)*scale).toFixed(2)+' '+(top+(y1-y)*scale).toFixed(2);
  }
  function draw({geometry},color) {
    if(geometry.type==='GeometryCollection')return geometry.geometries.map(g=>draw({geometry:g},color)).join('');
    if(geometry.type==='Point'||geometry.type==='MultiPoint'){
      const points=geometry.type==='Point'?[geometry.coordinates]:geometry.coordinates;
      return points.map(p=>{const [cx,cy]=xy(p).split(' ');return '<circle cx="'+cx+'" cy="'+cy+'" r="7" fill="'+color+'"/>';}).join('');
    }
    const linear=geometry.type.endsWith('LineString');
    const parts=linear ? (geometry.type==='LineString'?[geometry.coordinates]:geometry.coordinates)
      : geometryPolygonRings(geometry).flat();
    const d=parts.filter(p=>p.length>1).map(p=>'M'+p.map(xy).join('L')+(linear?'':'Z')).join(' ');
    return '<path d="'+d+'" stroke="'+color+'" stroke-width="'+(linear?7:4)+'" fill="'+(linear?'none':color)+'" fill-opacity="'+(linear?0:.18)+'" fill-rule="evenodd"/>';
  }
  const legend=effects.length?'<line x1="38" y1="1427" x2="105" y2="1427" stroke="#006c94" stroke-width="8"/><text x="120" y="1435">Azul: '+xml(title==='Afecciones disponibles'?'intersecciones MITECO disponibles':title)+'</text>':'';
  return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="1500" viewBox="0 0 1500 1500">'+
    '<title>'+xml(title)+'</title><rect width="100%" height="100%" fill="white"/>'+
    '<g font-family="sans-serif" font-size="26" fill="#263238"><text x="35" y="38">'+xml(title)+'</text>'+
    '<path d="M1430 94 L1430 49 L1415 72 M1430 49 L1445 72" fill="none" stroke="#263238" stroke-width="5"/><text x="1420" y="35" font-weight="bold">N</text></g>'+
    parcels.map(f=>draw(f,'#ad2f24')).join('')+effects.map(f=>draw(f,'#006c94')).join('')+
    '<g font-family="sans-serif" font-size="23" fill="#263238"><rect x="16" y="1350" width="1468" height="134" rx="8" fill="#f3f5f4" stroke="#aab5b0"/>'+
    '<line x1="38" y1="1387" x2="105" y2="1387" stroke="#ad2f24" stroke-width="5"/><text x="120" y="1395">Rojo: perímetro catastral</text>'+
    legend+'<text x="38" y="1470" font-size="19">Norte arriba · EPSG:3857 · Catastro / MITECO · Solo geometrías disponibles, consulte dossier.json</text></g></svg>');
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
  function addLayer(name,features){
    files['gis/'+name+'.geojson']=collection(features);
    const exports=gisExports(name,features);
    files['gis/'+name+'.gml']=exports.gml;
    files['gis/'+name+'.kml']=exports.kml;
  }
  addLayer('parcelas',parcels);
  addLayer('solapes-sigpac',plots);
  addLayer('afecciones',effects);
  if(geometry){
    const bbox=map?.bbox || extensionMapa(geometry,{ancho:1500,alto:1500}).bbox;
    addLayer('ambito',[feature(geometry,{tipo:model.tipo})]);
    files['imagenes/plano.svg']=plano(bbox,parcels,[]);
    if(effects.length) {
      files['imagenes/afecciones.svg']=plano(bbox,parcels,effects,'Afecciones disponibles');
      const groups=new Map();
      for(const effect of effects){
        const layer=String(effect.properties.capa||'Capa no identificada');
        if(!groups.has(layer))groups.set(layer,[]);
        groups.get(layer).push(effect);
      }
      let i=0;
      for(const [layer,features] of groups){
        const slug=layer.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,65)||'capa';
        files['imagenes/afecciones/'+String(++i).padStart(2,'0')+'-'+slug+'.svg']=plano(bbox,parcels,features,layer);
      }
    }
    if(map?.buffer){
      const [x,y,X,Y]=bbox, dx=(X-x)/map.width,dy=(Y-y)/map.height;
      const jpeg=map.buffer[0]===255 && map.buffer[1]===216;
      files[jpeg?'imagenes/pnoa.jpg':'imagenes/pnoa.png']=map.buffer;
      files[jpeg?'imagenes/pnoa.jgw':'imagenes/pnoa.pgw']=Buffer.from([dx,0,0,-dy,x+dx/2,Y-dy/2].join('\n')+'\n');
    }
  }
  files['LEEME.txt']=Buffer.from('Dossier de comprobación previa. GeoJSON y KML en WGS84 (longitud, latitud); GML en EPSG:4326 (latitud, longitud según el identificador OGC). Los GML son exportaciones derivadas del análisis, no certificados GML oficiales del Catastro. Ortofoto PNOA © IGN/CNIG (CC BY 4.0), si está disponible, en EPSG:3857 con fichero de georreferenciación PGW o JGW. Planos derivados de Catastro y MITECO, con leyenda y un plano separado por tipo de afección con geometría disponible. Solapes SIGPAC de FEGA. Una colección vacía indica que no se guardaron geometrías de ese tipo. Consulte estados y limitaciones en dossier.json.\n');
  const bytes=Object.values(files).reduce((n,b)=>n+b.length,0);
  if(bytes>64*1024*1024) throw new Error('Dossier superior a 64 MiB. Divida el lote.');
  files['manifest.json']=json({informeId,generado:generatedAt.toISOString(),ortofoto:{disponible:!!map?.buffer,motivo:mapError,consulta:map?.mapa?.fecha_consulta??null,bbox3857:map?.bbox??null},
    archivos:Object.entries(files).map(([nombre,b])=>({nombre,bytes:b.length,sha256:sha256(b)}))});
  return {pdf,zip:Buffer.from(zipSync(files,{level:0}).buffer)};
}
