import { productos, usos, fuentesSHA256 } from './catalogos-agrarios.js';
import { geometryAreaM2 } from './territorial.js';

const list = x => Array.isArray(x) ? x : [];
const number = x => (typeof x === 'number' || typeof x === 'string' && x.trim())
  && Number.isFinite(+x) && +x >= 0 ? +x : null;
const sum = xs => xs.length && xs.every(x => number(x) != null)
  ? Number(xs.reduce((a,b) => a + Number(b), 0).toFixed(2)) : null;
const distinct = xs => [...new Set(xs.filter(x => x != null && x !== ''))].sort();
const key = r => r.sigpacReference || r.reference || null;
const overlap = r => number(r.solape_m2 ?? r.overlapM2 ?? r.overlapAreaM2 ?? r.intersectionM2);
const groups = { CA:'Viales', ED:'Urbano y edificación', ZU:'Urbano y edificación',
  IM:'Improductivo', AG:'Agua', FO:'Forestal', MT:'Matorral', EP:'Paisaje', ZC:'Otros', ZV:'Otros' };
const group = code => groups[code] || (Object.hasOwn(usos,code) ? 'Agrario' : 'Por revisar');
const rank = (a,b) => b.solape_m2 - a.solape_m2 || String(a.referencia).localeCompare(String(b.referencia),'es',{numeric:true});

function productCodes(r) {
  return distinct([...(String(r.cultivo_declarado ?? '').split(',')),
    ...list(r.cropDeclarations).map(c => c.productCode ?? c.cropCode ?? c.cultivo_declarado)]
    .map(x => String(x ?? '').trim()).filter(Boolean));
}

function parcel(row) {
  const d = row.data || {};
  const s = d.sigpac || {};
  const geometry = row.geometry_geojson || d.geometry;
  const ref = row.parcel_reference || d.parcel?.reference || d.parcelReference || row.reference_catastral?.slice(0,14);
  const recintos = [];
  const avisos = [...list(s.warnings)];
  const seen = new Set();
  for (const r of [...list(s.recintos), ...list(s.residuales)]) {
    if (r.clasificacion && !['interseccion','residual_tolerancia'].includes(r.clasificacion)) continue;
    const referencia = key(r);
    if (referencia && seen.has(referencia)) continue;
    if (referencia) seen.add(referencia);
    const uso = r.uso_sigpac || r.useCode || null;
    const solape_m2 = overlap(r);
    if (solape_m2 === 0) continue;
    const cultivos = productCodes(r).map(codigo => ({codigo, nombre:productos[codigo] ?? null}));
    if (!referencia || solape_m2 == null || (!usos[uso] && (uso || r.clasificacion!=='residual_tolerancia')) || cultivos.some(c=>!c.nombre))
      avisos.push('Revisar identidad, medición o código de '+(referencia || 'recinto sin identificador'));
    recintos.push({ referencia, uso, descripcion:usos[uso] ?? null, grupo:group(uso), cultivos,
      campana:r.campana_recinto ?? r.campana ?? null,
      declaraciones:distinct(list(r.cropDeclarations).map(c=>c.campaignYear ?? c.campana)),
      superficie_oficial_m2:number(r.superficie_recinto_oficial_m2),
      superficie_recinto_m2:number(r.superficie_recinto_m2), fuente_superficie:r.superficie_recinto_fuente ?? null,
      solape_m2, residual:r.clasificacion === 'residual_tolerancia' });
  }
  recintos.sort(rank);
  const principal = recintos.find(r=>r.referencia && r.solape_m2 > 0 && !r.residual);
  const unidades = list(d.constructions).map(u=>({uso:u.use ?? null, tipologia:u.typology ?? null, m2:number(u.surfaceM2)}));
  const geometric = geometry ? geometryAreaM2(geometry) : number(d.parcel?.superficieGeometricaM2);
  const total = sum(recintos.map(r=>r.solape_m2));
  if (geometric && total > geometric + 1) avisos.push('Solapes por encima del área geométrica. Revisar duplicidades.');
  const sinUso = recintos.filter(r=>!r.uso && r.residual);
  if (sinUso.length) avisos.push('Sin uso devuelto en contactos residuales · '+sinUso.length+' ('+sum(sinUso.map(r=>r.solape_m2)).toLocaleString('es-ES')+' m²).');
  const metadata = s.campaignMetadata?.datasets;
  return { referencia:ref ?? null, analisis:row.id ?? null,
    catastro:{ suelo_m2:number(d.parcel?.areaM2 ?? d.property?.landSurfaceM2 ?? d.parcel?.superficieCatastralM2),
      fuente:d.parcel?.areaSource ?? null, consultas:list(d.sources).map(({name,service,accessedAt,status})=>({name,service,accessedAt,status})), inmuebles:list(d.cadastralUnits).map(u=>u.referenceCatastral).filter(Boolean),
      construida_m2:unidades.length ? sum(unidades.map(x=>x.m2)) : sum(list(d.cadastralUnits).map(x=>x.surfaceM2)),
      unidades, unidades_devueltas:Array.isArray(d.constructions) ? unidades.length : null },
    sigpac:{consulta:s.queriedAt ?? s.fecha_consulta ?? null, estado:s.status ?? s.estado ?? 'not_consulted',
      catalogo_recintos:metadata?.recintos?.campaignYear ?? null, catalogo_cultivos:metadata?.cultivoDeclarado?.campaignYear ?? null,
      recintos },
    calculo:{geometrica_m2:geometric || null, solape_m2:total, principal:principal?.referencia ?? null,
      usos:byUse(recintos)}, avisos };
}

function byUse(rows) {
  const codes = [...new Set(rows.map(r=>r.uso))];
  return codes.map(uso=>({uso, nombre:usos[uso] ?? null, grupo:group(uso),
    m2:sum(rows.filter(r=>r.uso===uso).map(r=>r.solape_m2))}));
}

export function normalizarSigpac(s, p) {
  if (!s) return s;
  const winner = p.calculo.principal;
  const rows = list(s.recintos);
  const index = winner ? rows.findIndex(r=>key(r)===winner)
    : -1;
  const recintos = rows.map((r,i)=>({...r,es_principal:i===index}));
  const main = recintos[index] ?? null;
  return {...s,recintos,recinto_principal:main,campana:main?.campana_recinto ?? main?.campana ?? null,
    campana_etiqueta:main?.campana_etiqueta ?? null};
}

export function buildDossier(entity, members) {
  const rows = members ?? [entity];
  const avisos = [];
  const seen = new Set();
  const parcelas = rows.map(parcel).sort((a,b)=>String(a.analisis).localeCompare(String(b.analisis))).filter(p=>{
    if (p.referencia && seen.has(p.referencia)) {
      avisos.push('Referencia repetida '+p.referencia+'. Se contabiliza una vez. Revisar versiones.');
      return false;
    }
    seen.add(p.referencia);
    return true;
  });
  const all = parcelas.flatMap(p=>p.sigpac.recintos);
  const totals = new Map();
  for (const r of all) {
    if (!r.referencia) continue;
    const parts = totals.get(r.referencia) || [];
    parts.push(r);
    totals.set(r.referencia, parts);
  }
  const recintos = Array.from(totals, ([referencia, parts])=>{
    const codes = distinct(parts.map(r=>r.uso));
    if (codes.length>1) avisos.push('Usos incompatibles para '+referencia);
    return {referencia, solape_m2:sum(parts.map(r=>r.solape_m2)), residual:parts.every(r=>r.residual),
      usos:codes, productos:distinct(parts.flatMap(r=>r.cultivos.map(c=>c.codigo))),
      campanas:distinct(parts.map(r=>r.campana)), parcelas:parts.length};
  }).sort(rank);
  const main = recintos.find(r=>r.solape_m2>0 && !r.residual);
  const territorial = entity.data?.territorial || {};
  const t = territorial.terrain || {};
  const capas = list(territorial.protectedAreas?.afecciones).map(c => c.longitud_m>0 && !c.solape_m2
    ? {...c,solape_m2:null,solape_pct:null,longitud_pct:c.longitud_pct ?? null} : c);
  const total = sum(parcelas.map(p=>p.calculo.solape_m2));
  const suelo = sum(parcelas.map(p=>p.catastro.suelo_m2));
  const geom = entity.geometry_geojson || entity.data?.geometry;
  const superficie = geom ? geometryAreaM2(geom) : number(entity.area_m2);
  if (entity.lot_type==='sigpac') avisos.push('Mapa y afecciones sobre la unión de recintos seleccionados. Contraste sobre parcelas catastrales de origen.');
  if (total==null || parcelas.some(p=>p.avisos.some(a=>!a.startsWith('Sin uso devuelto')) || !['ok','correcto'].includes(p.sigpac.estado)))
    avisos.push('Cobertura parcial o incidencias SIGPAC. Revisar las parcelas de origen.');
  if (entity.lot_type!=='sigpac' && superficie && total > superficie+1) avisos.push('Suma superior al contorno. Comprobar solapes entre parcelas.');
  return {version:1, id:entity.id ?? null, tipo:entity.lot_type || 'parcela', parcelas, recintos,
    criterio:'Mayor suma de solapes positivos por referencia en parcelas distintas, excluidos recintos solo residuales. Desempate por referencia natural.',
    totales:{catastral_m2:suelo, construida_m2:sum(parcelas.map(p=>p.catastro.construida_m2)),
      unidades:sum(parcelas.map(p=>p.catastro.unidades_devueltas)), geometrica_m2:superficie || null,
      solape_m2:total, diferencia_catastro_menos_solape_m2:suelo!=null && total!=null ? +(suelo-total).toFixed(2) : null,
      principal:main?.referencia ?? null, usos:byUse(all)},
    ortofoto:{fecha_vuelo:null,motivo:'La respuesta de imagen WMS no aporta fecha de vuelo.'},
    capas, relieve:{estado:t.status ?? null, fuente:t.source ?? null, unidad:t.unidad_verificada ?? null,
      unidad_publicada:t.unidad_publicada ?? null, limitacion:t.limitacion_altitud || t.source?.metadataWarning || t.warning || null,
      elevacion:t.elevationM ?? null, pendiente_pct:t.slopePercent ?? t.pendiente_pct ?? null},
    visita:Object.fromEntries(['Accesos y servidumbres','Agua, riego y derechos','Plantaciones y estado','Construcciones y estado','Planeamiento municipal','Observaciones del técnico']
      .map(k=>[k,{estado:k==='Planeamiento municipal'?'Revisar':'Pendiente de visita',valor:null}])),
    avisos, fuentesSHA256 };
}
