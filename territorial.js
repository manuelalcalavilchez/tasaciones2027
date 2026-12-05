import turfIntersect from '@turf/intersect';
import turfArea from '@turf/area';
import bboxClip from '@turf/bbox-clip';

const MDT_WCS = 'https://servicios.idee.es/wcs-inspire/mdt';
const RN2000_WFS = 'https://iepnb.gob.es/geoserver/RN2000/ows';
const ENP_WFS = 'https://iepnb.gob.es/geoserver/ENP/ows';
const USER_AGENT = 'TerritorialAnalysisPlatform/1.0 (+https://tecnologiaalcala.com)';
const MAX_WCS_CELLS = 180000;
const MAX_WFS_BYTES = 8 * 1024 * 1024;
const IEPNB_SOURCE_META = {
  license: 'La ficha del servicio WFS no declara una licencia específica por capa; comprobar el aviso legal MITECO y los posibles derechos de terceros antes de redistribuir.',
  licenseStatus: 'not-stated', licenseUrl: 'https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html',
  attribution: 'Ministerio para la Transición Ecológica y el Reto Demográfico (MITECO) — IEPNB', coverage: 'España; consulta espacial por BBOX de la parcela.',
  datasetDate: 'Capas rn2000_2024, enp_2024 y rgvp_2024: versión 2024 indicada en el nombre; fecha de publicación exacta no expuesta.', licenseReviewedAt: '2026-12-06',
};
const SNCZI_SOURCE_META = {
  license: 'La ficha del conjunto remite al aviso legal de MITECO; no declara una licencia CC BY específica para esta capa WFS.',
  licenseStatus: 'conditions', licenseUrl: 'https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html',
  attribution: 'MITECO — Sistema Nacional de Cartografía de Zonas Inundables (SNCZI)', coverage: 'España; consulta espacial por BBOX de la parcela.',
  datasetDate: 'El catálogo de datos registra última actualización 2022-06-02 y frecuencia trimestral; la fecha de actualización de esta capa WFS no se expone en la respuesta.', licenseReviewedAt: '2026-12-06',
};

function allCoordinates(geometry) {
  const points = [];
  const walk = (value) => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && Number.isFinite(Number(value[0])) && Number.isFinite(Number(value[1]))) points.push([Number(value[0]), Number(value[1])]);
    else value.forEach(walk);
  };
  walk(geometry?.coordinates);
  return points;
}

export function geometryBbox(geometry) {
  const points = allCoordinates(geometry);
  if (!points.length) throw new Error('La geometría parcelaria no contiene coordenadas válidas.');
  return [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
}

export function parseArcGrid(input) {
  const text = Buffer.isBuffer(input) ? input.toString('utf8') : String(input || '');
  const start = text.search(/(?:^|\n)ncols\s+/i);
  if (start < 0) throw new Error('La cobertura MDT no contiene una cabecera ASCII Grid válida.');
  const body = text.slice(start).replace(/^\s*--[^\n]*\n?/gm, '').split(/\r?\n--[^\n]*/)[0];
  const lines = body.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const header = {};
  let dataStart = 0;
  for (; dataStart < lines.length; dataStart++) {
    const match = lines[dataStart].match(/^(ncols|nrows|xllcorner|yllcorner|cellsize|dx|dy|NODATA_value)\s+([-+\d.eE]+)/i);
    if (!match) break;
    header[match[1].toLowerCase()] = Number(match[2]);
  }
  const { ncols, nrows, xllcorner, yllcorner, nodata_value: noData } = header;
  const cellsizeX = Number.isFinite(header.dx) ? header.dx : header.cellsize;
  const cellsizeY = Number.isFinite(header.dy) ? header.dy : header.cellsize;
  if (![ncols,nrows,xllcorner,yllcorner,cellsizeX,cellsizeY].every(Number.isFinite) || ncols < 2 || nrows < 2 || cellsizeX <= 0 || cellsizeY <= 0 || ncols*nrows > MAX_WCS_CELLS) throw new Error('La cabecera MDT contiene dimensiones o resolución no válidas.');
  const values = [];
  for (const line of lines.slice(dataStart)) {
    for (const token of line.split(/\s+/)) {
      const value = Number(token);
      if (Number.isFinite(value)) values.push(value);
    }
  }
  if (values.length < ncols*nrows) throw new Error(`La rejilla MDT está incompleta (${values.length}/${ncols*nrows} celdas).`);
  return { ncols, nrows, xllcorner, yllcorner, cellsize:(cellsizeX+cellsizeY)/2, cellsizeX, cellsizeY, noData: Number.isFinite(noData) ? noData : -9999, values: values.slice(0,ncols*nrows) };
}

function ringContains(point, ring) {
  const [x,y] = point; let inside = false;
  for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const [xi,yi] = ring[i]; const [xj,yj] = ring[j];
    if (((yi>y)!==(yj>y)) && x < (xj-xi)*(y-yi)/(yj-yi)+xi) inside = !inside;
  }
  return inside;
}

function pointInGeometry(point, geometry) {
  if (!geometry) return false;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  return polygons.some(rings => rings.length && ringContains(point,rings[0]) && !rings.slice(1).some(ring=>ringContains(point,ring)));
}

function orientation(a,b,c) { return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]); }
function onSegment(a,b,p) { return Math.min(a[0],b[0])-1e-10<=p[0]&&p[0]<=Math.max(a[0],b[0])+1e-10&&Math.min(a[1],b[1])-1e-10<=p[1]&&p[1]<=Math.max(a[1],b[1])+1e-10; }
function segmentsIntersect(a,b,c,d) {
  const o1=orientation(a,b,c),o2=orientation(a,b,d),o3=orientation(c,d,a),o4=orientation(c,d,b);
  if (((o1>0&&o2<0)||(o1<0&&o2>0)) && ((o3>0&&o4<0)||(o3<0&&o4>0))) return true;
  return (Math.abs(o1)<1e-10&&onSegment(a,b,c))||(Math.abs(o2)<1e-10&&onSegment(a,b,d))||(Math.abs(o3)<1e-10&&onSegment(c,d,a))||(Math.abs(o4)<1e-10&&onSegment(c,d,b));
}
function polygonParts(geometry) { return geometry?.type==='Polygon'?[geometry.coordinates]:geometry?.type==='MultiPolygon'?geometry.coordinates:[]; }
function coordinateBounds(coordinates) {
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  const visit=value=>{
    if(!Array.isArray(value))return;
    if(value.length>=2&&Number.isFinite(Number(value[0]))&&Number.isFinite(Number(value[1]))) {
      const x=Number(value[0]),y=Number(value[1]);
      minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
      return;
    }
    for(const item of value)visit(item);
  };
  visit(coordinates);
  return Number.isFinite(minX)?[minX,minY,maxX,maxY]:null;
}

function polygonIntersects(a,b) {
  const ba=coordinateBounds(a),bb=coordinateBounds(b);
  if(!ba||!bb||ba[2]<bb[0]||bb[2]<ba[0]||ba[3]<bb[1]||bb[3]<ba[1])return false;
  const ga={type:'Polygon',coordinates:a},gb={type:'Polygon',coordinates:b};
  for(const ring of a)for(const point of ring)if(pointInGeometry(point,gb))return true;
  for(const ring of b)for(const point of ring)if(pointInGeometry(point,ga))return true;
  for(const ra of a)for(const rb of b)for(let i=1;i<ra.length;i++)for(let j=1;j<rb.length;j++)if(segmentsIntersect(ra[i-1],ra[i],rb[j-1],rb[j]))return true;
  return false;
}

function lineParts(geometry) {
  if (geometry?.type === 'LineString') return [geometry.coordinates || []];
  if (geometry?.type === 'MultiLineString') return geometry.coordinates || [];
  if (geometry?.type === 'GeometryCollection') return (geometry.geometries || []).flatMap(lineParts);
  return [];
}

function lineIntersectsPolygon(line, polygon) {
  if (!line.length || !polygon.length) return false;
  const target={type:'Polygon',coordinates:polygon};
  if (line.some(point=>pointInGeometry(point,target))) return true;
  for(let i=1;i<line.length;i++) for(const ring of polygon) for(let j=1;j<ring.length;j++) {
    if(segmentsIntersect(line[i-1],line[i],ring[j-1],ring[j])) return true;
  }
  return false;
}

export function geometriesIntersect(a,b) {
  const aa=polygonParts(a),bb=polygonParts(b),la=lineParts(a),lb=lineParts(b);
  if(aa.length&&bb.length&&aa.some(pa=>bb.some(pb=>polygonIntersects(pa,pb)))) return true;
  if(la.length&&bb.length&&la.some(line=>bb.some(poly=>lineIntersectsPolygon(line,poly)))) return true;
  if(lb.length&&aa.length&&lb.some(line=>aa.some(poly=>lineIntersectsPolygon(line,poly)))) return true;
  return false;
}

function gridValue(grid,row,col) {
  if(row<0||col<0||row>=grid.nrows||col>=grid.ncols)return null;
  const value=grid.values[row*grid.ncols+col];
  return !Number.isFinite(value)||value===grid.noData?null:value;
}

function cardinalDirection(degrees) {
  if(degrees==null)return null;
  return ['N','NE','E','SE','S','SW','W','NW'][Math.round(degrees/45)%8];
}

export function analyzeTerrainGrid(grid, geometry) {
  const cellsizeX=grid.cellsizeX||grid.cellsize,cellsizeY=grid.cellsizeY||grid.cellsize;
  const latMean=(grid.yllcorner+grid.nrows*cellsizeY/2)*Math.PI/180;
  const dx=cellsizeX*111320*Math.max(0.05,Math.cos(latMean));
  const dy=cellsizeY*110574;
  const elevations=[],slopes=[],aspects=[];
  for(let row=0;row<grid.nrows;row++) for(let col=0;col<grid.ncols;col++) {
    const elevation=gridValue(grid,row,col);
    if(elevation==null)continue;
    const lon=grid.xllcorner+(col+0.5)*cellsizeX;
    const lat=grid.yllcorner+(grid.nrows-row-0.5)*cellsizeY;
    if(!pointInGeometry([lon,lat],geometry))continue;
    elevations.push(elevation);
    const nw=gridValue(grid,row-1,col-1),n=gridValue(grid,row-1,col),ne=gridValue(grid,row-1,col+1);
    const w=gridValue(grid,row,col-1),e=gridValue(grid,row,col+1);
    const sw=gridValue(grid,row+1,col-1),s=gridValue(grid,row+1,col),se=gridValue(grid,row+1,col+1);
    if([nw,n,ne,w,e,sw,s,se].some(v=>v==null))continue;
    const dzdx=((ne+2*e+se)-(nw+2*w+sw))/(8*dx);
    const dzdy=((nw+2*n+ne)-(sw+2*s+se))/(8*dy);
    const slope=Math.atan(Math.hypot(dzdx,dzdy))*180/Math.PI;
    slopes.push(slope);
    if(slope>=0.1)aspects.push((Math.atan2(-dzdx,-dzdy)*180/Math.PI+360)%360);
  }
  if(!elevations.length)return {status:'no_data',resolutionM:Math.round(((grid.cellsizeX||grid.cellsize)+(grid.cellsizeY||grid.cellsize))*0.5*111320),sampledCells:0,warning:'El MDT no aporta celdas válidas dentro de la geometría parcelaria.'};
  const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
  let aspect=null;
  if(aspects.length){const x=mean(aspects.map(v=>Math.cos(v*Math.PI/180))),y=mean(aspects.map(v=>Math.sin(v*Math.PI/180)));aspect=(Math.atan2(y,x)*180/Math.PI+360)%360;}
  return {
    status:'ok', resolutionM:Math.round(((cellsizeX+cellsizeY)*0.5)*111320), sampledCells:elevations.length,
    elevationM:{min:Number(Math.min(...elevations).toFixed(2)),mean:Number(mean(elevations).toFixed(2)),max:Number(Math.max(...elevations).toFixed(2))},
    slopeDegrees:slopes.length?{mean:Number(mean(slopes).toFixed(2)),max:Number(Math.max(...slopes).toFixed(2))}:null,
    aspectDegrees:aspect==null?null:Number(aspect.toFixed(1)),aspectDirection:cardinalDirection(aspect),
    warning:elevations.length<9?'Muestra reducida: la parcela contiene pocas celdas MDT a esta resolución.':null,
  };
}

async function getBytes(url, maxBytes=MAX_WFS_BYTES, timeoutMs=30000) {
  const response=await fetch(url,{headers:{'User-Agent':USER_AGENT,Accept:'application/json,application/asc,application/xml,*/*'},signal:AbortSignal.timeout(timeoutMs)});
  if(!response.ok)throw new Error(`Servicio externo HTTP ${response.status}`);
  const data=Buffer.from(await response.arrayBuffer());
  if(data.length>maxBytes)throw new Error(`La respuesta del servicio supera el límite de ${maxBytes} bytes.`);
  return {data,contentType:response.headers.get('content-type')||''};
}

function arcGridPayload(buffer,contentType) {
  const text=buffer.toString('utf8');
  const index=text.search(/(?:^|\n)ncols\s+/i);
  if(index<0)throw new Error('La respuesta WCS no contiene datos ASCII Grid.');
  let body=text.slice(index);
  const boundary=contentType.match(/boundary\s*=\s*"?([^";\s]+)/i)?.[1];
  if(boundary){const end=body.indexOf(`--${boundary}`);if(end>=0)body=body.slice(0,end);}
  else body=body.split(/\r?\n--[^\r\n]*/)[0];
  return body;
}

function chooseResolution(bbox) {
  const midLat=(bbox[1]+bbox[3])/2;
  const width=(bbox[2]-bbox[0])*111320*Math.cos(midLat*Math.PI/180);
  const height=(bbox[3]-bbox[1])*110574;
  const maxSpan=Math.max(width,height);
  let resolution=maxSpan<=1600?5:maxSpan<=8000?25:200;
  const approximate=()=>Math.ceil(width/resolution+4)*Math.ceil(height/resolution+4);
  while(approximate()>MAX_WCS_CELLS&&resolution<200)resolution=resolution===5?25:200;
  if(approximate()>MAX_WCS_CELLS)throw new Error('La parcela supera el tamaño máximo admitido para el análisis MDT.');
  return resolution;
}

export async function fetchTerrainAnalysis(geometry) {
  const bbox=geometryBbox(geometry);
  const resolution=chooseResolution(bbox);
  const cellDegrees=resolution/111320;
  const midLat=(bbox[1]+bbox[3])/2;
  const padLat=cellDegrees*2;
  const padLon=padLat/Math.max(0.15,Math.cos(midLat*Math.PI/180));
  const minLat=Math.max(27.63,bbox[1]-padLat),maxLat=Math.min(43.93,bbox[3]+padLat);
  const minLon=Math.max(-18.21,bbox[0]-padLon),maxLon=Math.min(4.94,bbox[2]+padLon);
  const url=new URL(MDT_WCS);
  for(const [key,value] of Object.entries({service:'WCS',version:'2.0.1',request:'GetCoverage',coverageId:`Elevacion4258_${resolution}`,format:'application/asc'}))url.searchParams.set(key,value);
  url.searchParams.append('subset',`Lat(${minLat.toFixed(8)},${maxLat.toFixed(8)})`);
  url.searchParams.append('subset',`Long(${minLon.toFixed(8)},${maxLon.toFixed(8)})`);
  const {data,contentType}=await getBytes(url.toString(),24*1024*1024,45000);
  const grid=parseArcGrid(arcGridPayload(data,contentType));
  const result=analyzeTerrainGrid(grid,geometry);
  return {...result,source:{name:'IGN / CNIG — Modelo Digital del Terreno de España',service:`WCS 2.0.1 · Elevacion4258_${resolution} · ASCII Grid`,url:MDT_WCS,accessedAt:new Date().toISOString(),license:'Creative Commons Reconocimiento 4.0 Internacional (CC BY 4.0).',licenseStatus:'verified',licenseUrl:'https://centrodedescargas.cnig.es/CentroDescargas/',attribution:'© Instituto Geográfico Nacional (IGN) / Centro Nacional de Información Geográfica (CNIG)',coverage:`España; resolución seleccionada ${resolution} m según extensión de la parcela.`,datasetDate:'MDT05 primera cobertura; la fecha de adquisición varía por hoja y no se expone en la respuesta WCS.',licenseReviewedAt:'2026-12-06',verticalReference:'Alturas ortométricas según ficha del producto MDT05',metadataWarning:'La descripción WCS del rango contiene una unidad genérica no coherente con la ficha del MDT; se conserva esta advertencia de metadatos.',status:'ok'}};
}

function wfsUrl(base,workspace,layer,bbox,count=100) {
  const url=new URL(base);
  for(const [key,value] of Object.entries({service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:`${workspace}:${layer}`,count:String(count),outputFormat:'application/json',bbox:`${bbox[0]},${bbox[1]},${bbox[2]},${bbox[3]},urn:ogc:def:crs:OGC:1.3:CRS84`}))url.searchParams.set(key,value);
  return url.toString();
}

export function clipGeometryToBbox(geometry,bbox) {
  if(!geometry)return null;
  if(geometry.type==='GeometryCollection') {
    const geometries=(geometry.geometries||[]).map(item=>clipGeometryToBbox(item,bbox)).filter(Boolean);
    return geometries.length?{type:'GeometryCollection',geometries}:null;
  }
  const clipped=bboxClip({type:'Feature',properties:{},geometry},bbox)?.geometry;
  if(!clipped)return null;
  if(clipped.type==='Polygon')return clipped.coordinates?.[0]?.length>=4?clipped:null;
  if(clipped.type==='MultiPolygon') {
    const polygons=(clipped.coordinates||[]).filter(polygon=>polygon?.[0]?.length>=4);
    if(!polygons.length)return null;
    return polygons.length===1?{type:'Polygon',coordinates:polygons[0]}:{type:'MultiPolygon',coordinates:polygons};
  }
  if(clipped.type==='LineString')return clipped.coordinates?.length>=2?clipped:null;
  if(clipped.type==='MultiLineString') {
    const lines=(clipped.coordinates||[]).filter(line=>line?.length>=2);
    if(!lines.length)return null;
    return lines.length===1?{type:'LineString',coordinates:lines[0]}:{type:'MultiLineString',coordinates:lines};
  }
  return clipped;
}

export function intersectionDetails(parcelGeometry, sourceGeometry) {
  const polygonal=['Polygon','MultiPolygon'].includes(sourceGeometry?.type);
  if(polygonal && ['Polygon','MultiPolygon'].includes(parcelGeometry?.type)) {
    try {
      const clipped=turfIntersect({type:'FeatureCollection',features:[
        {type:'Feature',properties:{},geometry:parcelGeometry},
        {type:'Feature',properties:{},geometry:sourceGeometry},
      ]});
      if(clipped?.geometry) return {geometry:clipped.geometry,areaM2:Number(turfArea(clipped).toFixed(2)),measure:'area'};
    } catch { /* Invalid overlay geometry must not be assigned a fabricated area. */ }
    return {geometry:null,areaM2:null,measure:'area'};
  }
  if(lineParts(sourceGeometry).length && ['Polygon','MultiPolygon'].includes(parcelGeometry?.type)) {
    return {geometry:sourceGeometry,areaM2:null,measure:'linear'};
  }
  return {geometry:null,areaM2:null,measure:'unknown'};
}

function protectedFeature(feature,category,parcelGeometry) {
  const sourceGeometry=feature.geometry;
  const overlap=intersectionDetails(parcelGeometry,sourceGeometry);
  const p=feature.properties||{};
  const rawYear=p.anio_alta||p.fecha_apro||p.fecha||p.fecha_reso||p.fc_clasif||null;
  const yearMatch=String(rawYear||'').match(/(?:19|20)\d{2}/);
  const area=Number(p.superficie_ha);
  const areaFromShape=Number(p.shape_area);
  return {
    category,
    reference:p.id_ref_es||p.id_ref||p.id_zona||p.id_cod_vp||null,
    name:p.nombre||p.zona||p.nb_via||p.rio||null,
    designation:p.desc_figura||p.nombre_figura_proteccion_pda||p.figura||p.tipo_zona||p.nb_tipo_vp||p.nb_est_vp||null,
    scope:p.ambito||p.demarcacio||p.pro_n_ine||null,
    areaHa:Number.isFinite(area)&&area>0?area:Number.isFinite(areaFromShape)&&areaFromShape>0?areaFromShape/10000:null,
    designationYear:Number.isFinite(Number(p.anio_alta))?Number(p.anio_alta):yearMatch?Number(yearMatch[0]):null,
    authority:p.nombre_organismo||p.organismo||null,
    geometryType:feature.sourceGeometryType||sourceGeometry?.type||null,
    intersectionGeometry:overlap.geometry,
    intersectionAreaM2:overlap.areaM2,
    intersectionMeasure:overlap.measure,
  };
}

async function queryProtectedLayer({base,workspace,layer,category,bbox,geometry,count=100,maxBytes=MAX_WFS_BYTES,sourceName='Ministerio para la Transición Ecológica y el Reto Demográfico — IEPNB'}) {
  const url=wfsUrl(base,workspace,layer,bbox,count);
  const {data}=await getBytes(url,maxBytes,18000);
  let payload;
  try{payload=JSON.parse(data.toString('utf8'));}catch{throw new Error('La respuesta WFS no es GeoJSON válido.');}
  const features=Array.isArray(payload.features)?payload.features:[];
  const intersecting=features.flatMap(feature=>{
    if(!feature.geometry)return [];
    const sourceGeometryType=feature.geometry.type;
    const clippedGeometry=clipGeometryToBbox(feature.geometry,bbox);
    if(!clippedGeometry||!geometriesIntersect(geometry,clippedGeometry))return [];
    return [protectedFeature({...feature,geometry:clippedGeometry,sourceGeometryType},category,geometry)];
  });
  const matched=Number(payload.numberMatched);
  return {
    status:!Number.isFinite(matched)||matched>features.length?'partial':'ok',
    candidateCount:features.length,
    matchedCount:Number.isFinite(matched)?matched:features.length,
    truncated:!Number.isFinite(matched)||matched>features.length,
    intersections:intersecting,
    source:{name:sourceName,service:`WFS 2.0.0 · ${workspace}:${layer}`,url:base,accessedAt:new Date().toISOString(),status:'ok',...(base.includes('gis.miteco.gob.es')?SNCZI_SOURCE_META:IEPNB_SOURCE_META)},
  };
}

export async function fetchProtectedAreaAnalysis(geometry) {
  const bbox=geometryBbox(geometry);
  const definitions=[
    {base:RN2000_WFS,workspace:'RN2000',layer:'rn2000_2024',category:'Red Natura 2000',count:100},
    {base:ENP_WFS,workspace:'ENP',layer:'enp_2024',category:'Espacio natural protegido',count:100},
    {base:'https://iepnb.gob.es/geoserver/vias_pecuarias/ows',workspace:'vias_pecuarias',layer:'rgvp_2024',category:'Vía pecuaria clasificada',count:50},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'DPH_Deslindado',category:'Dominio público hidráulico deslindado',count:30,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'DPH_Estimado',category:'Dominio público hidráulico cartográfico estimado',count:30,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'ZI_Laminas_ZFP',category:'Zona de flujo preferente',count:20,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'Zi_laminas_q10',category:'Zona inundable · T=10 años',count:20,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'Zi_laminas_q50',category:'Zona inundable · T=50 años',count:20,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'Zi_laminas_q100',category:'Zona inundable · T=100 años',count:20,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'Zi_laminas_q500',category:'Zona inundable · T=500 años',count:20,maxBytes:16*1024*1024,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
  ];
  const results=new Array(definitions.length);let cursor=0;
  async function worker(){
    while(true){
      const index=cursor++;if(index>=definitions.length)return;
      const def=definitions[index];
      try{results[index]=await queryProtectedLayer({...def,bbox,geometry});}
      catch(error){results[index]={status:'unavailable',candidateCount:0,matchedCount:null,truncated:false,intersections:[],warning:error.message,source:{name:def.sourceName||'Ministerio para la Transición Ecológica y el Reto Demográfico — IEPNB',service:`WFS 2.0.0 · ${def.workspace}:${def.layer}`,url:def.base,accessedAt:new Date().toISOString(),status:'unavailable',...(def.base.includes('gis.miteco.gob.es')?SNCZI_SOURCE_META:IEPNB_SOURCE_META)}};}
    }
  }
  await Promise.all(Array.from({length:4},worker));
  const parcelAreaM2=Number(turfArea({type:'Feature',properties:{},geometry}).toFixed(2));
  const intersections=results.flatMap(r=>r.intersections).map(item=>({...item,intersectionPercent:item.intersectionAreaM2==null||!parcelAreaM2?null:Number((item.intersectionAreaM2/parcelAreaM2*100).toFixed(3))}));
  return {status:results.every(r=>r.status==='ok')?'ok':'partial',intersections,layers:results,queriedBbox:bbox,parcelAreaM2};
}

export async function analyzeTerritorialContext(geometry) {
  const [terrain,protectedAreas]=await Promise.all([
    fetchTerrainAnalysis(geometry).catch(error=>({status:'unavailable',warning:error.message,source:{name:'IGN / CNIG — Modelo Digital del Terreno',service:'WCS MDT',url:MDT_WCS,accessedAt:new Date().toISOString(),status:'unavailable',license:'Creative Commons Reconocimiento 4.0 Internacional (CC BY 4.0).',licenseStatus:'verified',licenseUrl:'https://centrodedescargas.cnig.es/CentroDescargas/',attribution:'© IGN/CNIG',coverage:'España; resolución según extensión de la parcela.',datasetDate:'MDT05 primera cobertura; fecha por hoja no expuesta por el WCS.',licenseReviewedAt:'2026-12-06'}})),
    fetchProtectedAreaAnalysis(geometry).catch(error=>({status:'unavailable',intersections:[],layers:[],warning:error.message,queriedBbox:null})),
  ]);
  return {queriedAt:new Date().toISOString(),terrain,protectedAreas};
}

