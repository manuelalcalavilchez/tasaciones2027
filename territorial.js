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
  datasetDate: 'Capas rn2000_2024, enp_2024 y rgvp_2024: versión 2024 indicada en el nombre; fecha de publicación exacta no expuesta.',
};
const SNCZI_SOURCE_META = {
  license: 'La ficha del conjunto remite al aviso legal de MITECO; no declara una licencia CC BY específica para esta capa WFS.',
  licenseStatus: 'conditions', licenseUrl: 'https://www.datosabiertos.miteco.gob.es/es/aviso-legal.html',
  attribution: 'MITECO — Sistema Nacional de Cartografía de Zonas Inundables (SNCZI)', coverage: 'España; consulta espacial por BBOX de la parcela.',
  datasetDate: 'El catálogo de datos registra última actualización 2022-06-02 y frecuencia trimestral; la fecha de actualización de esta capa WFS no se expone en la respuesta.',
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

const redondea1 = (v) => v == null || !Number.isFinite(v) ? null : Number(v.toFixed(1));
function percentil(valores, p) {
  if (!valores.length) return null;
  const ordenados = [...valores].sort((a, b) => a - b);
  const indice = Math.min(ordenados.length - 1, Math.max(0, Math.ceil(p / 100 * ordenados.length) - 1));
  return ordenados[indice];
}
function mediana(valores) {
  if (!valores.length) return null;
  const o = [...valores].sort((a, b) => a - b);
  const mitad = Math.floor(o.length / 2);
  return o.length % 2 ? o[mitad] : (o[mitad - 1] + o[mitad]) / 2;
}
const DIRECCIONES_ES = ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'];
export function direccionEspanol(grados) {
  if (grados == null || !Number.isFinite(grados)) return null;
  return DIRECCIONES_ES[Math.round(((grados % 360) + 360) % 360 / 45) % 8];
}
const pendientePctDeGrados = (grados) => grados == null ? null : 100 * Math.tan(grados * Math.PI / 180);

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
  const resolucionM=Math.round(((cellsizeX+cellsizeY)*0.5)*111320);
  const muestreoBase={
    regla_seleccion:'Celdas cuyo centro cae dentro de la geometría parcelaria; pendiente por método de Horn (3×3) solo en celdas con los 8 vecinos válidos.',
    resolucion_m:resolucionM,
    area_nominal_celda_m2:resolucionM*resolucionM,
    nota:'El área nominal de las celdas usadas puede superar la superficie de la parcela porque se selecciona por centro de celda, no por fracción de celda dentro del contorno.',
  };
  if(!elevations.length)return {status:'no_data',estado:'no_disponible',resolutionM:resolucionM,sampledCells:0,celdas_usadas:0,muestreo:{...muestreoBase,celdas_usadas:0,celdas_pendiente:0},warning:'El MDT no aporta celdas válidas dentro de la geometría parcelaria.'};
  const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
  let aspect=null;
  if(aspects.length){const x=mean(aspects.map(v=>Math.cos(v*Math.PI/180))),y=mean(aspects.map(v=>Math.sin(v*Math.PI/180)));aspect=(Math.atan2(y,x)*180/Math.PI+360)%360;}
  const elevMedia=mean(elevations), elevMediana=mediana(elevations);
  const pendienteMedia=slopes.length?mean(slopes):null;
  const pendienteMediana=slopes.length?mediana(slopes):null;
  const pendienteP90=slopes.length?percentil(slopes,90):null;
  const pendienteMax=slopes.length?Math.max(...slopes):null;
  const pendienteMediaPct=pendientePctDeGrados(pendienteMedia);
  const orientacionSignificativa=pendienteMediaPct!=null&&pendienteMediaPct>=2&&aspect!=null;
  const orientacion={
    grados:orientacionSignificativa?redondea1(aspect):null,
    direccion:orientacionSignificativa?direccionEspanol(aspect):null,
    significativa:orientacionSignificativa,
    etiqueta:pendienteMediaPct!=null&&pendienteMediaPct<2?'poco significativa':aspect==null?'no definida':orientacionSignificativa?direccionEspanol(aspect):'poco significativa',
    umbral_pendiente_media_pct:2,
    nota:orientacionSignificativa?null:'Orientación poco significativa: la pendiente media es inferior al 2 %.',
  };
  const bloquePendiente=(media,med,p90,max)=>slopes.length?{
    media:redondea1(media),mean:redondea1(media),mediana:redondea1(med),p90:redondea1(p90),max:redondea1(max),
  }:null;
  return {
    status:'ok', estado:'correcto', resolutionM:resolucionM, sampledCells:elevations.length,
    celdas_usadas:elevations.length, celdas_pendiente:slopes.length,
    muestreo:{...muestreoBase,celdas_usadas:elevations.length,celdas_pendiente:slopes.length,
      area_nominal_celdas_usadas_m2:elevations.length*resolucionM*resolucionM},
    elevationM:{min:redondea1(Math.min(...elevations)),mediana:redondea1(elevMediana),media:redondea1(elevMedia),mean:redondea1(elevMedia),max:redondea1(Math.max(...elevations))},
    altitud_m:{min:redondea1(Math.min(...elevations)),mediana:redondea1(elevMediana),media:redondea1(elevMedia),max:redondea1(Math.max(...elevations))},
    estado_altitud:'parcial',
    limitacion_altitud:'La descripción WCS no confirma la unidad del rango; los valores se interpretan en metros según la ficha del MDT05 del IGN/CNIG. Tratar la altitud como parcial hasta confirmar la unidad en metadatos.',
    slopeDegrees:bloquePendiente(pendienteMedia,pendienteMediana,pendienteP90,pendienteMax),
    pendiente_grados:bloquePendiente(pendienteMedia,pendienteMediana,pendienteP90,pendienteMax),
    pendiente_pct:bloquePendiente(pendientePctDeGrados(pendienteMedia),pendientePctDeGrados(pendienteMediana),pendientePctDeGrados(pendienteP90),pendientePctDeGrados(pendienteMax)),
    metodo_pendiente:'Pendiente en grados por Horn 3×3; porcentaje = 100·tan(grados) aplicado a cada estadístico. Redondeo a 0,1° / 0,1 %; altitud a 0,1 m.',
    aspectDegrees:orientacion.grados,
    aspectDirection:orientacion.etiqueta,
    orientacion,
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

export function terrainPreview(grid) {
  const stride=Math.max(1,Math.ceil(Math.max(grid.ncols,grid.nrows)/256));
  const width=Math.ceil(grid.ncols/stride), height=Math.ceil(grid.nrows/stride);
  if (width<2 || height<2) return null;
  const values=[];
  for(let y=0;y<height;y++) for(let x=0;x<width;x++){
    const value=gridValue(grid,y*stride,x*stride);
    if(value===null) return null;
    values.push(value);
  }
  return {width,height,values,west:grid.xllcorner+grid.cellsizeX/2,
    north:grid.yllcorner+(grid.nrows-.5)*grid.cellsizeY,
    dx:grid.cellsizeX*stride,dy:grid.cellsizeY*stride};
}

export function unidadMDT(xml, id) {
  const coverage = xml.match(/<(?:\w+:)?CoverageId\b[^>]*>\s*([^<]+?)\s*</)?.[1];
  const fields = [...xml.matchAll(/<(?:\w+:)?uom\b[^>]*\bcode=["']([^"']+)["']/g)];
  const code = coverage === id && fields.length === 1 ? fields[0][1] : null;
  const verified = ['m','metre','meter','urn:ogc:def:uom:EPSG::9001'].includes(code);
  return {
    cobertura: id, unidad_publicada: code, unidad_verificada: verified ? 'm' : null,
    estado_altitud: verified ? 'correcto' : 'parcial',
    limitacion_altitud: verified ? null : code
      ? 'DescribeCoverage devuelve '+code+'. Unidad incompatible con elevación. Verificar cotas y pendientes.'
      : 'DescribeCoverage sin unidad inequívoca para '+id+'. Verificar cotas y pendientes.',
  };
}

async function consultarUnidad(id) {
  const url = new URL(MDT_WCS);
  url.search = new URLSearchParams({service:'WCS', version:'2.0.1', request:'DescribeCoverage', coverageId:id});
  try {
    const {data} = await getBytes(url, 512000, 8000);
    return unidadMDT(data.toString(), id);
  } catch (error) {
    return {...unidadMDT('',id), motivo_consulta:error.message};
  }
}

export async function fetchTerrainAnalysis(geometry, preview=false) {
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
  const [{data,contentType}, unidad] = await Promise.all([getBytes(url.toString(),24*1024*1024,45000), consultarUnidad(url.searchParams.get("coverageId"))]);
  const grid=parseArcGrid(arcGridPayload(data,contentType));
  const result=analyzeTerrainGrid(grid,geometry);
  if(preview && result.status==='ok') result.preview=terrainPreview(grid);
  return {...result,...(result.status==='ok' ? unidad : {}),source:{name:'IGN / CNIG — Modelo Digital del Terreno de España',service:`WCS 2.0.1 · Elevacion4258_${resolution} · ASCII Grid`,url:MDT_WCS,accessedAt:new Date().toISOString(),license:'Creative Commons Reconocimiento 4.0 Internacional (CC BY 4.0).',licenseStatus:'verified',licenseUrl:'https://centrodedescargas.cnig.es/CentroDescargas/',attribution:'© Instituto Geográfico Nacional (IGN) / Centro Nacional de Información Geográfica (CNIG)',coverage:`España; resolución seleccionada ${resolution} m según extensión de la parcela.`,datasetDate:'Fecha de adquisición no expuesta en la rejilla.',metadataWarning:unidad.limitacion_altitud,status:'ok'}};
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

// ---------- Relación geométrica real parcela ↔ elemento (T05/T08) ----------
export function geometryAreaM2(geometry) {
  if (!['Polygon', 'MultiPolygon'].includes(geometry?.type)) return null;
  try {
    const area = turfArea({ type: 'Feature', properties: {}, geometry });
    return Number.isFinite(area) ? Number(area.toFixed(2)) : null;
  } catch { return null; }
}

function proyectorLocal(parcelGeometry) {
  let latMedia = 40;
  try { const b = geometryBbox(parcelGeometry); latMedia = (b[1] + b[3]) / 2; } catch { /* latitud peninsular por defecto */ }
  const kx = 111320 * Math.max(0.05, Math.cos(latMedia * Math.PI / 180));
  const ky = 110574;
  return ([lon, lat]) => [lon * kx, lat * ky];
}
function segmentosDe(geometry) {
  const segmentos = [];
  const anadirLinea = (linea) => { for (let i = 1; i < (linea || []).length; i++) segmentos.push([linea[i - 1], linea[i]]); };
  for (const poligono of polygonParts(geometry)) for (const anillo of poligono || []) anadirLinea(anillo);
  for (const linea of lineParts(geometry)) anadirLinea(linea);
  if (geometry?.type === 'Point') segmentos.push([geometry.coordinates, geometry.coordinates]);
  if (geometry?.type === 'MultiPoint') for (const p of geometry.coordinates || []) segmentos.push([p, p]);
  if (geometry?.type === 'GeometryCollection') for (const g of geometry.geometries || []) segmentos.push(...segmentosDe(g));
  return segmentos;
}
function distanciaPuntoSegmento(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const longitud2 = dx * dx + dy * dy;
  const t = longitud2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / longitud2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
function distanciaSegmentos(a, b, c, d) {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(distanciaPuntoSegmento(a, c, d), distanciaPuntoSegmento(b, c, d), distanciaPuntoSegmento(c, a, b), distanciaPuntoSegmento(d, a, b));
}
// Distancia mínima sobre la geometría real (nunca sobre el bbox), en metros
// con proyección local equirrectangular centrada en la latitud de la parcela.
export function distanciaMinimaM(parcelGeometry, otraGeometry) {
  if (!parcelGeometry || !otraGeometry) return null;
  if (geometriesIntersect(parcelGeometry, otraGeometry)) return 0;
  const proyectar = proyectorLocal(parcelGeometry);
  const segParcela = segmentosDe(parcelGeometry).map(([a, b]) => [proyectar(a), proyectar(b)]);
  const segOtra = segmentosDe(otraGeometry).map(([a, b]) => [proyectar(a), proyectar(b)]);
  if (!segParcela.length || !segOtra.length) return null;
  let minima = Infinity;
  for (const [a, b] of segParcela) for (const [c, d] of segOtra) {
    // Poda por bbox del segmento frente a la mejor distancia conocida.
    const dx = Math.max(0, Math.max(Math.min(a[0], b[0]) - Math.max(c[0], d[0]), Math.min(c[0], d[0]) - Math.max(a[0], b[0])));
    const dy = Math.max(0, Math.max(Math.min(a[1], b[1]) - Math.max(c[1], d[1]), Math.min(c[1], d[1]) - Math.max(a[1], b[1])));
    if (Math.hypot(dx, dy) >= minima) continue;
    minima = Math.min(minima, distanciaSegmentos(a, b, c, d));
    if (minima === 0) return 0;
  }
  return Number.isFinite(minima) ? Number(minima.toFixed(1)) : null;
}
function puntoEnBorde(punto, parcelGeometry) {
  const proyectar = proyectorLocal(parcelGeometry);
  const p = proyectar(punto);
  return segmentosDe(parcelGeometry).some(([a, b]) => distanciaPuntoSegmento(p, proyectar(a), proyectar(b)) < 0.01);
}
function subsegmentosDentro(parcelGeometry, linea) {
  const dentro = [];
  const anillos = polygonParts(parcelGeometry).flat();
  for (let i = 1; i < linea.length; i++) {
    const a = linea[i - 1], b = linea[i];
    const cortes = [0, 1];
    for (const anillo of anillos) for (let j = 1; j < anillo.length; j++) {
      const c = anillo[j - 1], d = anillo[j];
      const denom = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
      if (!denom) continue;
      const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / denom;
      const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / denom;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cortes.push(t);
    }
    cortes.sort((x, y) => x - y);
    for (let k = 1; k < cortes.length; k++) {
      const t0 = cortes[k - 1], t1 = cortes[k];
      if (t1 - t0 < 1e-12) continue;
      const medio = [a[0] + (b[0] - a[0]) * (t0 + t1) / 2, a[1] + (b[1] - a[1]) * (t0 + t1) / 2];
      if (pointInGeometry(medio, parcelGeometry) && !puntoEnBorde(medio, parcelGeometry)) {
        dentro.push([[a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]]);
      }
    }
  }
  return dentro;
}
export function longitudDentroParcelaM(parcelGeometry, lineaGeometry) {
  const proyectar = proyectorLocal(parcelGeometry);
  let total = 0;
  for (const linea of lineParts(lineaGeometry)) {
    for (const [a, b] of subsegmentosDentro(parcelGeometry, linea)) {
      const pa = proyectar(a), pb = proyectar(b);
      total += Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
    }
  }
  return Number(total.toFixed(1));
}
function geometriaLineaDentro(parcelGeometry, lineaGeometry) {
  const partes = [];
  for (const linea of lineParts(lineaGeometry)) partes.push(...subsegmentosDentro(parcelGeometry, linea));
  if (!partes.length) return null;
  return partes.length === 1 ? { type: 'LineString', coordinates: partes[0] } : { type: 'MultiLineString', coordinates: partes };
}

// Clasifica un candidato: interseccion | residual_tolerancia | tocante_borde |
// proximo | candidato_sin_contacto | no_calculable. Nunca llama intersectado
// a un vecino de bbox con solape 0.
export function relacionGeometrica(parcelGeometry, otraGeometry, { toleranciaM2 = 1, umbralProximidadM = 100 } = {}) {
  const areaParcela = geometryAreaM2(parcelGeometry);
  const base = { tolerancia_m2: toleranciaM2, area_parcela_m2: areaParcela, metodo: 'Intersección geométrica real parcela ∩ elemento; área geodésica (@turf/area, WGS84); distancia/longitud en proyección local en metros sobre la geometría real.' };
  if (!otraGeometry || !otraGeometry.type) return { ...base, clasificacion: 'no_calculable', solape_m2: null, solape_pct: null, longitud_m: null, distancia_min_m: null, interseccion_geometria: null, toca_borde: false, detalle: 'Elemento sin geometría: no se puede calcular el solape.' };
  if (['Polygon', 'MultiPolygon'].includes(otraGeometry.type)) {
    let interseccion = null;
    try {
      interseccion = turfIntersect({ type: 'FeatureCollection', features: [
        { type: 'Feature', properties: {}, geometry: parcelGeometry },
        { type: 'Feature', properties: {}, geometry: otraGeometry },
      ] });
    } catch (error) {
      return { ...base, clasificacion: 'no_calculable', solape_m2: null, solape_pct: null, longitud_m: null, distancia_min_m: null, interseccion_geometria: null, toca_borde: false, detalle: `Geometría no calculable: ${error.message}` };
    }
    const solape = interseccion?.geometry ? Number(turfArea(interseccion).toFixed(2)) : 0;
    const pct = areaParcela ? Number((100 * solape / areaParcela).toFixed(2)) : null;
    if (solape > toleranciaM2) return { ...base, clasificacion: 'interseccion', solape_m2: solape, solape_pct: pct, longitud_m: null, distancia_min_m: 0, interseccion_geometria: interseccion.geometry, toca_borde: false, detalle: 'Intersección con área positiva.' };
    if (solape > 0) return { ...base, clasificacion: 'residual_tolerancia', solape_m2: solape, solape_pct: pct, longitud_m: null, distancia_min_m: 0, interseccion_geometria: interseccion.geometry, toca_borde: false, detalle: `Solape residual por tolerancia (≤${toleranciaM2} m²): no se presenta como afección/recinto sustancial.` };
    if (geometriesIntersect(parcelGeometry, otraGeometry)) return { ...base, clasificacion: 'tocante_borde', solape_m2: 0, solape_pct: 0, longitud_m: null, distancia_min_m: 0, interseccion_geometria: null, toca_borde: true, detalle: 'Colindante/tocante: contacto solo en borde o punto, solape 0 m².' };
    const distancia = distanciaMinimaM(parcelGeometry, otraGeometry);
    const proximo = distancia != null && distancia <= umbralProximidadM;
    return { ...base, clasificacion: proximo ? 'proximo' : 'candidato_sin_contacto', solape_m2: 0, solape_pct: 0, longitud_m: null, distancia_min_m: distancia, interseccion_geometria: null, toca_borde: false, detalle: proximo ? `Elemento próximo sin intersección: distancia mínima ${distancia} m al borde de la parcela.` : 'Candidato descartado: solape 0 m² (devuelto por la consulta bbox, sin contacto con la parcela).' };
  }
  if (lineParts(otraGeometry).length) {
    const longitud = longitudDentroParcelaM(parcelGeometry, otraGeometry);
    if (longitud > 0) return { ...base, clasificacion: 'interseccion', solape_m2: null, solape_pct: null, longitud_m: longitud, distancia_min_m: 0, interseccion_geometria: geometriaLineaDentro(parcelGeometry, otraGeometry), toca_borde: false, detalle: 'Elemento lineal que atraviesa la parcela.' };
    if (geometriesIntersect(parcelGeometry, otraGeometry)) return { ...base, clasificacion: 'tocante_borde', solape_m2: null, solape_pct: null, longitud_m: 0, distancia_min_m: 0, interseccion_geometria: null, toca_borde: true, detalle: 'Elemento lineal que solo toca el borde: longitud dentro de la parcela 0 m.' };
    const distancia = distanciaMinimaM(parcelGeometry, otraGeometry);
    const proximo = distancia != null && distancia <= umbralProximidadM;
    return { ...base, clasificacion: proximo ? 'proximo' : 'candidato_sin_contacto', solape_m2: null, solape_pct: null, longitud_m: 0, distancia_min_m: distancia, interseccion_geometria: null, toca_borde: false, detalle: proximo ? `Elemento lineal próximo sin intersección: distancia mínima ${distancia} m.` : 'Candidato descartado: sin contacto con la parcela.' };
  }
  return { ...base, clasificacion: 'no_calculable', solape_m2: null, solape_pct: null, longitud_m: null, distancia_min_m: distanciaMinimaM(parcelGeometry, otraGeometry), interseccion_geometria: null, toca_borde: false, detalle: `Tipo de geometría no soportado para solape: ${otraGeometry.type}.` };
}
export const classifyGeometryRelation = relacionGeometrica;

export function intersectionDetails(parcelGeometry, sourceGeometry) {
  const polygonal=['Polygon','MultiPolygon'].includes(sourceGeometry?.type);
  if(polygonal && ['Polygon','MultiPolygon'].includes(parcelGeometry?.type)) {
    const relacion = relacionGeometrica(parcelGeometry, sourceGeometry);
    if (relacion.clasificacion === 'no_calculable') return {geometry:null,areaM2:null,measure:'area',...relacion};
    return {geometry:relacion.interseccion_geometria,areaM2:relacion.solape_m2,measure:'area',...relacion};
  }
  if(lineParts(sourceGeometry).length && ['Polygon','MultiPolygon'].includes(parcelGeometry?.type)) {
    const relacion = relacionGeometrica(parcelGeometry, sourceGeometry);
    return {geometry:sourceGeometry,areaM2:null,measure:'linear',...relacion};
  }
  return {geometry:null,areaM2:null,measure:'unknown'};
}

// ---------- Contraste de superficies (T09) ----------
export function contrasteSuperficies({ catastralM2 = null, geometricaInspireM2 = null, sigpacPrincipalM2 = null, sigpacSolapeM2 = null, sigpacTotalM2 = null, fechaConsulta = null, umbralPct = 2, umbralM2 = 50 } = {}) {
  const definiciones = [
    { clave: 'catastral', nombre: 'Superficie catastral', valor: catastralM2, fuente: 'Dirección General del Catastro (Consulta_DNPRC / INSPIRE)', metodo: 'Atributo oficial de superficie de la parcela.' },
    { clave: 'geometrica_inspire', nombre: 'Superficie geométrica INSPIRE', valor: geometricaInspireM2, fuente: 'Geometría INSPIRE de parcela (Catastro WFS GetParcel)', metodo: 'Área geodésica calculada (@turf/area, WGS84) sobre el contorno INSPIRE.' },
    { clave: 'sigpac_principal', nombre: 'Superficie del recinto SIGPAC principal', valor: sigpacPrincipalM2, fuente: 'SIGPAC (FEGA), recinto de mayor solape', metodo: 'Atributo oficial del recinto o, si falta, área calculada desde su geometría (etiquetada en el bloque SIGPAC).' },
    { clave: 'sigpac_solape', nombre: 'Solape SIGPAC principal ∩ parcela', valor: sigpacSolapeM2, fuente: 'Cálculo propio sobre geometrías INSPIRE y SIGPAC', metodo: 'Área geodésica de la intersección geométrica parcela ∩ recinto principal.' },
    ...(sigpacTotalM2 == null ? [] : [{clave:'sigpac_total', nombre:'Suma de solapes SIGPAC', valor:sigpacTotalM2,
      fuente:'Cálculo propio', metodo:'Suma de intersecciones de todos los recintos, incluidos residuales.'}]),
  ];
  const superficies = definiciones.map(def => {
    // Sin redondeo intermedio a 0,1 m²: 1.639,49 -> 1.639,5 -> 1.640 al
    // presentar, mientras el resto del informe redondeaba el valor crudo
    // a 1.639. Se conserva el valor calculado (2 decimales) y la
    // presentación hace un único redondeo a 1 m² en todas las secciones.
    const valor = Number.isFinite(Number(def.valor)) && def.valor != null ? Number(Number(def.valor).toFixed(2)) : null;
    const comparable = sigpacTotalM2 == null || !['sigpac_principal','sigpac_solape'].includes(def.clave);
    const diferencia = comparable && valor != null && catastralM2 ? Number((valor - catastralM2).toFixed(2)) : null;
    const diferenciaPct = diferencia != null && catastralM2 ? Number((100 * diferencia / catastralM2).toFixed(2)) : null;
    const aviso = def.clave !== 'catastral' && diferencia != null && (Math.abs(diferenciaPct) > umbralPct || Math.abs(diferencia) > umbralM2);
    return {
      clave: def.clave, nombre: def.nombre, superficie_m2: valor, fuente: def.fuente, metodo: def.metodo,
      fecha_consulta: fechaConsulta,
      diferencia_m2: diferencia, diferencia_abs_m2: diferencia == null ? null : Math.abs(diferencia),
      diferencia_pct_vs_catastral: diferenciaPct,
      estado: valor == null ? 'no_disponible' : 'correcto',
      aviso_revision: Boolean(aviso),
    };
  });
  const conAviso = superficies.filter(s => s.aviso_revision);
  return {
    superficies,
    umbrales: { diferencia_pct: umbralPct, diferencia_m2: umbralM2 },
    aviso_revision: conAviso.length > 0,
    aviso: conAviso.length ? `Revisar: ${conAviso.map(s => `${s.nombre} difiere de la catastral en ${Math.round(s.diferencia_abs_m2)} m² (${String(s.diferencia_pct_vs_catastral.toFixed(1)).replace('.', ',')} %)`).join('; ')}. Supera el umbral (>${umbralPct} % o >${umbralM2} m²); no se declara automáticamente cuál es la superficie verdadera.` : null,
    nota: 'Diferencia % = 100 × (superficie comparada − superficie catastral) / superficie catastral. Superficies sin redondeo intermedio en el cálculo y presentadas a 1 m² con un único redondeo desde el valor calculado, el mismo en resumen, contraste, tabla SIGPAC y conclusión.',
  };
}

// ---------- Afecciones por capa (T08) ----------
export const AFECCIONES_NO_COMPROBADAS = [
  'Planeamiento urbanístico y ordenación del territorio',
  'Carreteras y zonas de protección viaria',
  'Ferrocarril y zonas de protección ferroviaria',
  'Servidumbres (paso, acueducto, tendidos y otras)',
  'Montes catalogados y montes de utilidad pública',
  'Patrimonio cultural y arqueológico',
  'Infraestructuras de energía (líneas eléctricas, gasoductos, oleoductos)',
  'Limitaciones forestales',
];
export const GLOSARIO_AFECCIONES = {
  DPH: 'Dominio público hidráulico: cauces y terrenos de dominio público junto a ríos y arroyos; su ocupación está muy limitada.',
  ZFP: 'Zona de flujo preferente: zona inundable donde el agua puede circular con mayor velocidad o calado; con limitaciones urbanísticas reforzadas.',
  q10: 'Lámina de inundación para un periodo de retorno de 10 años: probabilidad aproximada del 10 % en cada año. No es una predicción de fecha.',
  q50: 'Lámina de inundación para un periodo de retorno de 50 años: probabilidad aproximada del 2 % en cada año. No es una predicción de fecha.',
  q100: 'Lámina de inundación para un periodo de retorno de 100 años: probabilidad aproximada del 1 % en cada año. No es una predicción de fecha.',
  q500: 'Lámina de inundación para un periodo de retorno de 500 años: probabilidad aproximada del 0,2 % en cada año. No es una predicción de fecha.',
};

export function buildAfeccionCapa({ nombre, fuente, estadoServicio = 'ok', elementos = [], version_capa = null, fecha_consulta = null, error = null, areaParcelaM2 = null } = {}) {
  const intersectados = elementos.filter(e => e.clasificacion === 'interseccion');
  const residuales = elementos.filter(e => e.clasificacion === 'residual_tolerancia');
  const tocantes = elementos.filter(e => e.clasificacion === 'tocante_borde');
  const proximos = elementos.filter(e => e.clasificacion === 'proximo');
  const noCalculables = elementos.filter(e => e.clasificacion === 'no_calculable');
  let estado = estadoServicio === 'unavailable' ? 'no_disponible' : estadoServicio === 'partial' || noCalculables.length ? 'parcial' : 'correcto';
  let resultado;
  if (estado === 'no_disponible') resultado = 'no_comprobado_por_fallo_de_capa';
  else if (intersectados.length) resultado = 'interseccion_detectada';
  else if (residuales.length) resultado = 'contacto_residual_por_tolerancia';
  else if (tocantes.length) resultado = 'contacto_en_borde_sin_solape';
  else if (proximos.length) resultado = 'elemento_proximo_sin_interseccion';
  else resultado = 'sin_interseccion_en_capa_comprobada';
  const solape = [...intersectados, ...residuales].reduce((s, e) => s + (e.solape_m2 || 0), 0);
  const longitud = intersectados.reduce((s, e) => s + (e.longitud_m || 0), 0);
  const lineas = intersectados.filter(e => e.longitud_m > 0);
  const lineal = elementos.length > 0 && elementos.every(e => e.intersectionMeasure === 'linear' || e.longitud_m != null && e.solape_m2 == null);
  const total = lineas.length && lineas.every(e => e.longitud_fuente_m > 0)
    ? lineas.reduce((sum,e) => sum + e.longitud_fuente_m, 0) : null;
  const distancias = elementos.map(e => e.distancia_min_m).filter(v => v != null);
  return {
    nombre, fuente, estado, resultado,
    solape_m2: lineal || estado === 'no_disponible' ? null : Number(solape.toFixed(2)),
    solape_pct: lineal || estado === 'no_disponible' || !areaParcelaM2 ? null : Number((100 * solape / areaParcelaM2).toFixed(2)),
    longitud_fuente_m: total,
    longitud_pct: total ? Number((100 * longitud / total).toFixed(2)) : null,
    longitud_m: estado === 'no_disponible' ? null : Number(longitud.toFixed(1)),
    distancia_min_m: estado === 'no_disponible' ? null : (intersectados.length || tocantes.length || residuales.length ? 0 : distancias.length ? Math.min(...distancias) : null),
    distancia_nota: estado !== 'no_disponible' && !elementos.length ? 'Sin candidatos en el bbox consultado; la distancia al elemento más próximo de la capa no se ha calculado.' : 'Distancia mínima sobre la geometría real del elemento al borde de la parcela.',
    version_capa: version_capa || 'no indicada por el servicio consultado',
    fecha_consulta,
    candidatos_count: elementos.length,
    intersectados_count: intersectados.length,
    tocantes_count: tocantes.length,
    proximos_count: proximos.length,
    residuales_count: residuales.length,
    error: error || null,
    aviso: estado === 'no_disponible' ? `Capa no disponible (${error || 'fallo del servicio'}): no puede afirmarse ausencia de afección en esta capa.` : estado === 'parcial' ? 'Capa parcial: la conclusión de esta capa queda limitada a los elementos calculables recuperados.' : null,
  };
}

export function resumenAfecciones(afecciones = []) {
  const comprobadas = afecciones.filter(a => a.estado !== 'no_disponible');
  const fallidas = afecciones.filter(a => a.estado === 'no_disponible');
  const parciales = afecciones.filter(a => a.estado === 'parcial');
  const conInterseccion = afecciones.filter(a => a.resultado === 'interseccion_detectada');
  let resumen;
  if (conInterseccion.length) {
    resumen = `Intersección detectada en: ${conInterseccion.map(a => a.nombre).join(', ')}. Capas comprobadas: ${comprobadas.map(a => a.nombre).join(', ') || 'ninguna'}.`;
  } else if (comprobadas.length && !fallidas.length && !parciales.length) {
    resumen = `Sin intersección detectada en las capas comprobadas: ${comprobadas.map(a => a.nombre).join(', ')}.`;
  } else {
    resumen = `Sin intersección detectada en las capas comprobadas correctamente: ${comprobadas.filter(a => a.estado === 'correcto').map(a => a.nombre).join(', ') || 'ninguna'}. No puede afirmarse ausencia de afección en las capas parciales o no disponibles: ${[...parciales, ...fallidas].map(a => a.nombre).join(', ') || 'ninguna'}.`;
  }
  return { resumen_alcance: resumen, no_comprobado: [...AFECCIONES_NO_COMPROBADAS], glosario: GLOSARIO_AFECCIONES };
}

export function longitudFuenteM(parcel, geometry) {
  const project = proyectorLocal(parcel);
  let length = 0;
  for (const line of lineParts(geometry)) {
    for (let i=1; i<line.length; i++) {
      const [x,y] = project(line[i-1]);
      const [u,v] = project(line[i]);
      length += Math.hypot(u-x,v-y);
    }
  }
  return length || null;
}

function protectedFeature(feature,category,parcelGeometry) {
  const sourceGeometry=feature.geometry;
  const relacion=relacionGeometrica(parcelGeometry,sourceGeometry);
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
    intersectionGeometry:relacion.interseccion_geometria,
    intersectionAreaM2:relacion.solape_m2,
    intersectionMeasure:lineParts(sourceGeometry).length?'linear':'area',
    clasificacion:relacion.clasificacion,
    solape_m2:relacion.solape_m2,
    solape_pct:relacion.solape_pct,
    longitud_m:relacion.longitud_m,
    longitud_fuente_m:longitudFuenteM(parcelGeometry,sourceGeometry),
    distancia_min_m:relacion.distancia_min_m,
    toca_borde:relacion.toca_borde,
    detalle:relacion.detalle,
  };
}

async function queryProtectedLayer({base,workspace,layer,category,nombre,versionCapa,bbox,geometry,count=100,maxBytes=MAX_WFS_BYTES,sourceName='Ministerio para la Transición Ecológica y el Reto Demográfico — IEPNB'}) {
  const url=wfsUrl(base,workspace,layer,bbox,count);
  const {data}=await getBytes(url,maxBytes,18000);
  let payload;
  try{payload=JSON.parse(data.toString('utf8'));}catch{throw new Error('La respuesta WFS no es GeoJSON válido.');}
  const features=Array.isArray(payload.features)?payload.features:[];
  const fechaConsulta=new Date().toISOString();
  const elementos=features.filter(feature=>feature.geometry).map(feature=>protectedFeature({...feature,sourceGeometryType:feature.geometry.type},category,geometry));
  const matched=Number(payload.numberMatched);
  const truncated=!Number.isFinite(matched)||matched>features.length;
  const status=truncated?'partial':'ok';
  const afeccion=buildAfeccionCapa({
    nombre:nombre||category, fuente:`${sourceName} · WFS 2.0.0 · ${workspace}:${layer}`,
    estadoServicio:status, elementos, version_capa:versionCapa, fecha_consulta:fechaConsulta,
    areaParcelaM2:geometryAreaM2(geometry),
  });
  return {
    status,
    candidateCount:features.length,
    matchedCount:Number.isFinite(matched)?matched:features.length,
    truncated,
    intersections:elementos.filter(e=>e.clasificacion==='interseccion'),
    elementos,
    ...afeccion,
    source:{name:sourceName,service:`WFS 2.0.0 · ${workspace}:${layer}`,url:base,accessedAt:fechaConsulta,status,...(base.includes('gis.miteco.gob.es')?SNCZI_SOURCE_META:IEPNB_SOURCE_META)},
  };
}

export async function fetchProtectedAreaAnalysis(geometry) {
  const bbox=geometryBbox(geometry);
  const definitions=[
    {base:RN2000_WFS,workspace:'RN2000',layer:'rn2000_2024',category:'Red Natura 2000',nombre:'Red Natura 2000',versionCapa:'rn2000_2024 (versión 2024 indicada en el nombre de la capa)',count:100},
    {base:ENP_WFS,workspace:'ENP',layer:'enp_2024',category:'Espacio natural protegido',nombre:'Espacios naturales protegidos',versionCapa:'enp_2024 (versión 2024 indicada en el nombre de la capa)',count:100},
    {base:'https://iepnb.gob.es/geoserver/vias_pecuarias/ows',workspace:'vias_pecuarias',layer:'rgvp_2024',category:'Vía pecuaria clasificada',nombre:'Vías pecuarias clasificadas',versionCapa:'rgvp_2024 (versión 2024 indicada en el nombre de la capa)',count:50},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'DPH_Deslindado',category:'Dominio público hidráulico deslindado',nombre:'Dominio público hidráulico (DPH) deslindado',versionCapa:null,count:30,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'DPH_Estimado',category:'Dominio público hidráulico cartográfico estimado',nombre:'Dominio público hidráulico (DPH) cartográfico estimado',versionCapa:null,count:30,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'ZI_Laminas_ZFP',category:'Zona de flujo preferente',nombre:'Zona de flujo preferente (ZFP)',versionCapa:null,count:20,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'Zi_laminas_q10',category:'Zona inundable · T=10 años',nombre:'Zona inundable q10 (periodo de retorno 10 años)',versionCapa:null,count:20,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'Zi_laminas_q50',category:'Zona inundable · T=50 años',nombre:'Zona inundable q50 (periodo de retorno 50 años)',versionCapa:null,count:20,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'Zi_laminas_q100',category:'Zona inundable · T=100 años',nombre:'Zona inundable q100 (periodo de retorno 100 años)',versionCapa:null,count:20,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
    {base:'https://gis.miteco.gob.es/geoserver/agua/ows',workspace:'agua',layer:'Zi_laminas_q500',category:'Zona inundable · T=500 años',nombre:'Zona inundable q500 (periodo de retorno 500 años)',versionCapa:null,count:20,maxBytes:16*1024*1024,sourceName:'MITECO — Sistema Nacional de Cartografía de Zonas Inundables'},
  ];
  const results=new Array(definitions.length);let cursor=0;
  async function worker(){
    while(true){
      const index=cursor++;if(index>=definitions.length)return;
      const def=definitions[index];
      try{results[index]=await queryProtectedLayer({...def,bbox,geometry});}
      catch(error){
        const fechaConsulta=new Date().toISOString();
        const afeccion=buildAfeccionCapa({nombre:def.nombre||def.category,fuente:`${def.sourceName||'Ministerio para la Transición Ecológica y el Reto Demográfico — IEPNB'} · WFS 2.0.0 · ${def.workspace}:${def.layer}`,estadoServicio:'unavailable',elementos:[],version_capa:def.versionCapa,fecha_consulta:fechaConsulta,error:error.message,areaParcelaM2:geometryAreaM2(geometry)});
        results[index]={status:'unavailable',candidateCount:0,matchedCount:null,truncated:false,intersections:[],elementos:[],warning:error.message,...afeccion,source:{name:def.sourceName||'Ministerio para la Transición Ecológica y el Reto Demográfico — IEPNB',service:`WFS 2.0.0 · ${def.workspace}:${def.layer}`,url:def.base,accessedAt:fechaConsulta,status:'unavailable',...(def.base.includes('gis.miteco.gob.es')?SNCZI_SOURCE_META:IEPNB_SOURCE_META)}};
      }
    }
  }
  await Promise.all(Array.from({length:4},worker));
  const parcelAreaM2=geometryAreaM2(geometry);
  const intersections=results.flatMap(r=>r.intersections).map(item=>({...item,intersectionPercent:item.intersectionAreaM2==null||!parcelAreaM2?null:Number((item.intersectionAreaM2/parcelAreaM2*100).toFixed(3))}));
  const afecciones=results.map(({nombre,fuente,estado,resultado,solape_m2,solape_pct,longitud_m,longitud_fuente_m,longitud_pct,distancia_min_m,distancia_nota,version_capa,fecha_consulta,candidatos_count,intersectados_count,tocantes_count,proximos_count,residuales_count,error,aviso})=>({nombre,fuente,estado,resultado,solape_m2,solape_pct,longitud_m,longitud_fuente_m,longitud_pct,distancia_min_m,distancia_nota,version_capa,fecha_consulta,candidatos_count,intersectados_count,tocantes_count,proximos_count,residuales_count,error,aviso}));
  const resumen=resumenAfecciones(afecciones);
  const status=results.every(r=>r.status==='ok')?'ok':'partial';
  return {status,estado:status==='ok'?'correcto':'parcial',intersections,layers:results,afecciones,...resumen,queriedBbox:bbox,parcelAreaM2,fecha_consulta:new Date().toISOString()};
}

export async function analyzeTerritorialContext(geometry, preview=false) {
  const [terrain,protectedAreas]=await Promise.all([
    fetchTerrainAnalysis(geometry,preview).catch(error=>({status:'unavailable',warning:error.message,source:{name:'IGN / CNIG — Modelo Digital del Terreno',service:'WCS MDT',url:MDT_WCS,accessedAt:new Date().toISOString(),status:'unavailable',license:'Creative Commons Reconocimiento 4.0 Internacional (CC BY 4.0).',licenseStatus:'verified',licenseUrl:'https://centrodedescargas.cnig.es/CentroDescargas/',attribution:'© IGN/CNIG',coverage:'España; resolución según extensión de la parcela.',datasetDate:'MDT05 primera cobertura; fecha por hoja no expuesta por el WCS.'}})),
    fetchProtectedAreaAnalysis(geometry).catch(error=>({status:'unavailable',intersections:[],layers:[],warning:error.message,queriedBbox:null})),
  ]);
  return {queriedAt:new Date().toISOString(),terrain,protectedAreas};
}

