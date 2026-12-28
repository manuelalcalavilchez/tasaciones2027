// Derived GIS exchange formats. Input GeoJSON is WGS84 lon/lat (RFC 7946).
const XML='<?xml version="1.0" encoding="UTF-8"?>\n';
const SRS=' srsName="urn:ogc:def:crs:EPSG::4326"';
const escapeXml=value=>String(value??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function point(p) {
  if(!Array.isArray(p)||p.length<2||!Number.isFinite(p[0])||!Number.isFinite(p[1])||Math.abs(p[0])>180||Math.abs(p[1])>90) throw Error('Coordenadas WGS84 no válidas para exportación GIS');
  return p.slice(0,2);
}
const kcoords=points=>points.map(p=>point(p).join(',')).join(' ');
const gcoords=points=>points.map(p=>point(p).reverse().join(' ')).join(' ');
function ring(points,outer) {
  const values=points.map(point);
  if(values.length<3)throw Error('Anillo GIS incompleto');
  if(values[0].some((v,i)=>v!==values.at(-1)[i]))values.push(values[0]);
  const area=values.slice(1).reduce((a,p,i)=>a+values[i][0]*p[1]-p[0]*values[i][1],0);
  return (area>0)!==outer ? values.reverse() : values;
}
function kml(g) {
  switch(g.type){
    case 'Point':return '<Point><coordinates>'+kcoords([g.coordinates])+'</coordinates></Point>';
    case 'LineString':return '<LineString><coordinates>'+kcoords(g.coordinates)+'</coordinates></LineString>';
    case 'Polygon':return '<Polygon>'+g.coordinates.map((r,i)=>{
      const tag=i?'innerBoundaryIs':'outerBoundaryIs';
      return '<'+tag+'><LinearRing><coordinates>'+kcoords(ring(r,i===0))+'</coordinates></LinearRing></'+tag+'>';
    }).join('')+'</Polygon>';
    case 'MultiPoint':case 'MultiLineString':case 'MultiPolygon':
      return '<MultiGeometry>'+g.coordinates.map(c=>kml({type:g.type.slice(5),coordinates:c})).join('')+'</MultiGeometry>';
    case 'GeometryCollection':return '<MultiGeometry>'+g.geometries.map(kml).join('')+'</MultiGeometry>';
    default:throw Error('Geometría GIS no soportada: '+g.type);
  }
}
function gml(g){
  const element=(name,value)=>'<gml:'+name+SRS+'>'+value+'</gml:'+name+'>';
  const list=points=>'<gml:posList srsDimension="2">'+gcoords(points)+'</gml:posList>';
  function multi(type,member,geometries){return element(type,geometries.map(v=>'<gml:'+member+'>'+gml(v)+'</gml:'+member+'>').join(''));}
  switch(g.type){
    case 'Point':return element('Point','<gml:pos srsDimension="2">'+gcoords([g.coordinates])+'</gml:pos>');
    case 'LineString':return element('LineString',list(g.coordinates));
    case 'Polygon':return element('Polygon',g.coordinates.map((r,i)=>{
      const tag=i?'interior':'exterior';
      return '<gml:'+tag+'><gml:LinearRing>'+list(ring(r,i===0))+'</gml:LinearRing></gml:'+tag+'>';
    }).join(''));
    case 'MultiPoint':case 'MultiLineString':case 'MultiPolygon':{
      const names={MultiPoint:['MultiPoint','pointMember'],MultiLineString:['MultiCurve','curveMember'],MultiPolygon:['MultiSurface','surfaceMember']};
      return multi(...names[g.type],g.coordinates.map(c=>({type:g.type.slice(5),coordinates:c})));
    }
    case 'GeometryCollection':return multi('MultiGeometry','geometryMember',g.geometries);
    default:throw Error('Geometría GIS no soportada: '+g.type);
  }
}
export function gisExports(layer,features){
  const k=features.map(({geometry,properties={}},i)=>{
    const label=properties.referencia || properties.recinto || properties.nombre || layer+' '+(i+1);
    const data=Object.entries(properties).filter(([,v])=>v!=null).map(([key,v])=>'<Data name="'+escapeXml(key)+'"><value>'+escapeXml(v)+'</value></Data>').join('');
    return '<Placemark><name>'+escapeXml(label)+'</name><ExtendedData>'+data+'</ExtendedData>'+kml(geometry)+'</Placemark>';
  }).join('');
  const g=features.map(({geometry,properties={}},i)=>{
    const fields=Object.entries(properties).filter(([key,v])=>/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)&&v!=null).map(([key,v])=>'<ta:'+key+'>'+escapeXml(v)+'</ta:'+key+'>').join('');
    return '<gml:featureMember><ta:elemento gml:id="f'+(i+1)+'">'+fields+'<ta:geometry>'+gml(geometry)+'</ta:geometry></ta:elemento></gml:featureMember>';
  }).join('');
  return {
    kml:Buffer.from(XML+'<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>'+escapeXml(layer)+'</name>'+k+'</Document></kml>'),
    gml:Buffer.from(XML+'<ta:FeatureCollection xmlns:ta="https://tecnologiaalcala.com/gis/dossier" xmlns:gml="http://www.opengis.net/gml">'+g+'</ta:FeatureCollection>')
  };
}
