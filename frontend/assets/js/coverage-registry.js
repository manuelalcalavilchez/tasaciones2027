'use strict';
/*
 * Registro de cobertura territorial de España para tasaciones.
 * Principio rector: una capa no conectada o no consultada es «no comprobada».
 * Nunca se convierte en «sin afección». Solo un resultado real de una fuente
 * conectada y verificada puede producir «sin afección en la capa comprobada».
 * Verificación de fuentes: 2026-12-25 (IDEE + comprobación HTTP cuando respondió).
 */
const VERIFIED_AT = '2026-12-25';

const TERRITORIES = [
  { id:'andalucia', name:'Andalucía', type:'comunidad_autonoma', priority:1, geoportal:{name:'IDEAndalucía', url:'https://www.ideandalucia.es/portal/', access:'geoportal_catalogo_wms_wfs_descarga', verification:'IDEE + HTTP 200'} },
  { id:'aragon', name:'Aragón', type:'comunidad_autonoma', priority:2, geoportal:{name:'IDE Aragón', url:'https://idearagon.aragon.es/portal/', access:'geoportal_catalogo_wms_wfs_descarga', verification:'IDEE + HTTP 200'} },
  { id:'asturias', name:'Principado de Asturias', type:'comunidad_autonoma', priority:3, geoportal:{name:'SITPA-IDEAS', url:'https://ideas.asturias.es/', access:'geoportal_catalogo', verification:'listado IDEE; HTTP directo no respondió desde el entorno de verificación'} },
  { id:'baleares', name:'Illes Balears', type:'comunidad_autonoma', insular:true, priority:3, geoportal:{name:'IDEIB', url:'https://www.ideib.cat/', access:'geoportal_catalogo_wms_wfs_descarga', verification:'listado IDEE; HTTP directo no respondió desde el entorno de verificación'} },
  { id:'canarias', name:'Canarias', type:'comunidad_autonoma', insular:true, priority:3, geoportal:{name:'IDECanarias', url:'https://www.idecanarias.es/', access:'geoportal_catalogo_wms_wfs_descarga', verification:'IDEE + HTTP 200'} },
  { id:'cantabria', name:'Cantabria', type:'comunidad_autonoma', priority:3, geoportal:{name:'IDE Cantabria', url:'https://mapas.cantabria.es/', access:'geoportal_catalogo', verification:'IDEE + HTTP 200'} },
  { id:'castilla_la_mancha', name:'Castilla-La Mancha', type:'comunidad_autonoma', priority:1, geoportal:{name:'IDE-CLM', url:'https://ide.jccm.es/', access:'geoportal_catalogo', verification:'listado IDEE; HTTP directo no respondió desde el entorno de verificación'} },
  { id:'castilla_y_leon', name:'Castilla y León', type:'comunidad_autonoma', priority:1, geoportal:{name:'IDECyL', url:'https://www.cartografia.jcyl.es/', access:'geoportal_catalogo_wms_wfs_descarga', verification:'listado IDEE; HTTP directo no respondió desde el entorno de verificación'} },
  { id:'cataluna', name:'Cataluña', type:'comunidad_autonoma', priority:2, geoportal:{name:'IDEC', url:'https://ide.cat/', access:'geoportal_catalogo_wms_wfs_descarga', verification:'IDEE + HTTP 200'} },
  { id:'comunitat_valenciana', name:'Comunitat Valenciana', type:'comunidad_autonoma', priority:1, geoportal:{name:'IDEV', url:'https://www.idev.gva.es/', access:'geoportal_catalogo_wms_wfs_descarga', verification:'listado IDEE; HTTP directo no respondió desde el entorno de verificación'} },
  { id:'extremadura', name:'Extremadura', type:'comunidad_autonoma', priority:1, geoportal:{name:'IDE Extremadura', url:'https://geoportal.ideex.es/', access:'geoportal_catalogo_wms_wfs_descarga', verification:'IDEE + HTTP 200'} },
  { id:'galicia', name:'Galicia', type:'comunidad_autonoma', priority:2, geoportal:{name:'IDEG / Mapas Xunta', url:'https://mapas.xunta.gal/gl', access:'geoportal_catalogo_wms_wfs_descarga', verification:'IDEE + HTTP 200'} },
  { id:'madrid', name:'Comunidad de Madrid', type:'comunidad_autonoma', priority:3, geoportal:{name:'IDEM', url:'https://www.madrid.org/', access:'geoportal_catalogo', verification:'listado IDEE; HTTP directo devolvió 403 al cliente de verificación'} },
  { id:'murcia', name:'Región de Murcia', type:'comunidad_autonoma', priority:1, geoportal:{name:'IDERM / SITMurcia', url:'https://www.sitmurcia.es/', access:'geoportal_catalogo_wms_wfs_descarga', verification:'listado IDEE; HTTP directo no respondió desde el entorno de verificación'} },
  { id:'navarra', name:'Comunidad Foral de Navarra', type:'comunidad_autonoma', foral:true, priority:2, geoportal:{name:'IDENA / SITNA', url:'https://idena.navarra.es/', access:'geoportal_catalogo_wms_wfs_descarga', verification:'listado IDEE; HTTP directo no respondió desde el entorno de verificación'} },
  { id:'pais_vasco', name:'País Vasco / Euskadi', type:'comunidad_autonoma', foral:true, priority:2, geoportal:{name:'Geoeuskadi', url:'https://www.geo.euskadi.eus/hasiera/', access:'geoportal_catalogo_wms_wfs_descarga', verification:'IDEE + HTTP 200'} },
  { id:'la_rioja', name:'La Rioja', type:'comunidad_autonoma', priority:3, geoportal:{name:'IDERioja', url:'https://www.iderioja.larioja.org/', access:'geoportal_catalogo', verification:'listado IDEE; HTTP directo devolvió 403 al cliente de verificación'} },
  { id:'ceuta', name:'Ciudad Autónoma de Ceuta', type:'ciudad_autonoma', priority:3, geoportal:{name:'IDECeuta', url:'https://ide.ceuta.es/wms_wfs/', access:'wms_wfs_geoportal', verification:'dominio oficial localizado; HTTP directo no respondió desde el entorno de verificación'} },
  { id:'melilla', name:'Ciudad Autónoma de Melilla', type:'ciudad_autonoma', priority:3, geoportal:{name:'Sede / transparencia urbanística de Melilla', url:'https://sede.melilla.es/', access:'portal_manual_pendiente_geoportal', verification:'HTTP 200; geoportal IDE propio pendiente de verificar'} },
];

// Código INE de provincia -> [provincia, territorio]
const PROVINCES = {
  '01':['Álava/Araba','pais_vasco'],'02':['Albacete','castilla_la_mancha'],'03':['Alicante/Alacant','comunitat_valenciana'],
  '04':['Almería','andalucia'],'05':['Ávila','castilla_y_leon'],'06':['Badajoz','extremadura'],'07':['Illes Balears','baleares'],
  '08':['Barcelona','cataluna'],'09':['Burgos','castilla_y_leon'],'10':['Cáceres','extremadura'],'11':['Cádiz','andalucia'],
  '12':['Castellón/Castelló','comunitat_valenciana'],'13':['Ciudad Real','castilla_la_mancha'],'14':['Córdoba','andalucia'],
  '15':['A Coruña','galicia'],'16':['Cuenca','castilla_la_mancha'],'17':['Girona','cataluna'],'18':['Granada','andalucia'],
  '19':['Guadalajara','castilla_la_mancha'],'20':['Gipuzkoa','pais_vasco'],'21':['Huelva','andalucia'],'22':['Huesca','aragon'],
  '23':['Jaén','andalucia'],'24':['León','castilla_y_leon'],'25':['Lleida','cataluna'],'26':['La Rioja','la_rioja'],
  '27':['Lugo','galicia'],'28':['Madrid','madrid'],'29':['Málaga','andalucia'],'30':['Murcia','murcia'],
  '31':['Navarra','navarra'],'32':['Ourense','galicia'],'33':['Asturias','asturias'],'34':['Palencia','castilla_y_leon'],
  '35':['Las Palmas','canarias'],'36':['Pontevedra','galicia'],'37':['Salamanca','castilla_y_leon'],
  '38':['Santa Cruz de Tenerife','canarias'],'39':['Cantabria','cantabria'],'40':['Segovia','castilla_y_leon'],
  '41':['Sevilla','andalucia'],'42':['Soria','castilla_y_leon'],'43':['Tarragona','cataluna'],'44':['Teruel','aragon'],
  '45':['Toledo','castilla_la_mancha'],'46':['Valencia/València','comunitat_valenciana'],'47':['Valladolid','castilla_y_leon'],
  '48':['Bizkaia','pais_vasco'],'49':['Zamora','castilla_y_leon'],'50':['Zaragoza','aragon'],'51':['Ceuta','ceuta'],'52':['Melilla','melilla'],
};
const FORAL_PROVINCES = new Set(['01','20','31','48']);
const COASTAL_TERRITORIES = new Set(['andalucia','asturias','baleares','canarias','cantabria','cataluna','comunitat_valenciana','galicia','murcia','pais_vasco','ceuta','melilla']);

const FORAL_CADASTRE_SOURCES = {
  '01': { name:'GeoAraba — WFS Parcelas catastrales INSPIRE', url:'https://geo.araba.eus/WFS_INSPIRE_CP', access:'wfs_vectorial', verification:'página oficial de servicios GeoAraba localizada 2026-12-25' },
  '20': { name:'Diputación Foral de Gipuzkoa — WFS parcelas catastrales INSPIRE', url:'https://b5m.gipuzkoa.eus/inspire/wfs/gipuzkoa_wfs_cp', access:'wfs_vectorial', verification:'IDEE INSPIRE + GetCapabilities HTTP 200 XML 2026-12-25' },
  '31': { name:'Gobierno de Navarra — WFS parcelas catastrales INSPIRE', url:'https://inspire.navarra.es/services/CP/wfs', access:'wfs_vectorial', verification:'listado IDEE INSPIRE; GetCapabilities no respondió desde el entorno de verificación' },
  '48': { name:'GeoBizkaia — servicios de Catastro', url:'https://geo.bizkaia.eus/arcgisserverinspire/rest/services/Catastro_O4_ServiciosMapas', access:'arcgis_rest_wms_wfs_por_confirmar_capa', verification:'directorio oficial localizado 2026-12-25; capa INSPIRE CP exacta pendiente de confirmar' },
};

const NATIONAL_CHECKS = [
  { id:'catastro_parcela', label:'Parcela y geometría catastral', scope:'nacional', source:{name:'Dirección General del Catastro — INSPIRE WFS parcelas', url:'https://ovc.catastro.meh.es/INSPIRE/wfsCP.aspx', access:'wfs_vectorial'}, status:'conectada_verificada', limitations:'Solo régimen catastral común. Álava, Bizkaia, Gipuzkoa y Navarra usan catastro foral.' },
  { id:'sigpac', label:'Recintos y uso SIGPAC', scope:'nacional', source:{name:'FEGA / MAPA — SIGPAC', url:'https://sigpac.mapa.gob.es/', access:'visor_servicios_web_descarga'}, status:'conectada_verificada', limitations:'Uso SIGPAC no equivale a cultivo declarado ni a clasificación urbanística.' },
  { id:'pnoa', label:'Ortofoto PNOA', scope:'nacional', source:{name:'IGN/CNIG — PNOA', url:'https://www.ign.es/', access:'wms_wmts_descarga'}, status:'conectada_verificada', limitations:'Fecha de vuelo variable por zona; contrastar fecha de la ortofoto.' },
  { id:'relieve', label:'Relieve MDT/LiDAR y visor 3D', scope:'nacional', source:{name:'IGN/CNIG — MDT, PNOA-LiDAR', url:'https://www.ign.es/', access:'wms_wcs_descarga'}, status:'conectada_verificada', limitations:'Cobertura y resolución LiDAR variables por cobertura y territorio.' },
  { id:'planeamiento_siu', label:'Planeamiento municipal resumido (SIU)', scope:'nacional_municipal', source:{name:'Ministerio de Vivienda y Agenda Urbana — Sistema de Información Urbana', url:'https://www.mivau.gob.es/SIU', access:'visor_wms_wfs_descarga'}, status:'oficial_disponible_no_conectada', limitations:'Aproximación homogénea, no sustituye plan vigente, modificaciones ni informe municipal. Cobertura municipal incompleta.' },
  { id:'inundabilidad_snczi', label:'Inundabilidad y dominio público hidráulico (SNCZI)', scope:'nacional_cuenca', source:{name:'MITECO — SNCZI', url:'https://www.miteco.gob.es/es/agua/temas/gestion-de-los-riesgos-de-inundacion/snczi.html', access:'visor_descarga_servicios'}, status:'oficial_disponible_no_conectada', limitations:'Solo tramos estudiados e integrados; ausencia de lámina no prueba ausencia de riesgo ni de DPH.' },
  { id:'red_natura', label:'Red Natura 2000', scope:'nacional_autonomico', source:{name:'MITECO — Red Natura 2000 WMS', url:'https://wms.mapama.gob.es/sig/Biodiversidad/RedNatura', access:'wms_visual'}, status:'oficial_disponible_no_conectada', limitations:'WMS visual no basta para superficie de solape; conectar vectorial o descarga para cálculo.' },
];

const REGIONAL_CATEGORIES = [
  ['planeamiento_autonomico','Planeamiento y clasificación/calificación del suelo'],
  ['vias_pecuarias','Vías pecuarias y caminos públicos'],
  ['espacios_naturales','Espacios naturales protegidos autonómicos'],
  ['montes','Montes y montes de utilidad pública'],
  ['agua_autonomica','Aguas, cauces y afecciones de cuenca autonómica/insular'],
  ['costas','Costas y dominio público marítimo-terrestre'],
  ['carreteras','Carreteras autonómicas, provinciales e insulares'],
  ['patrimonio','Patrimonio cultural y arqueológico'],
  ['riesgos','Riesgos geológicos, erosión e incendio forestal'],
  ['regadio','Regadío, comunidades de regantes e infraestructuras agrarias'],
];

function territoryById(id){ return TERRITORIES.find(t=>t.id===id) || null; }
function normaliseProvinceCode(input){
  if(input == null) return null;
  const s = String(input).trim().toUpperCase().replace(/[\s-]/g,'');
  if(/^\d{1,2}$/.test(s)) return s.padStart(2,'0');
  // Referencia catastral común: los dos primeros caracteres son la provincia.
  if(/^[0-9]{2}[0-9A-Z]{12,18}$/.test(s)) return s.slice(0,2);
  return null;
}
function resolveTerritory(input){
  const provinceCode = normaliseProvinceCode(input && typeof input==='object' ? (input.provinceCode || input.reference || input.referencia) : input);
  if(!provinceCode || !PROVINCES[provinceCode]) {
    return { ok:false, provinceCode, error:'No se ha podido resolver la provincia. Indica código INE de provincia o referencia catastral común; en territorio foral el identificador puede tener otro formato.' };
  }
  const [provinceName, territoryId] = PROVINCES[provinceCode];
  const territory = territoryById(territoryId);
  const foral = FORAL_PROVINCES.has(provinceCode);
  return {
    ok:true, provinceCode, provinceName, territory,
    cadastralRegime: foral ? 'foral' : 'comun',
    insular: Boolean(territory.insular),
    coastalTerritory: COASTAL_TERRITORIES.has(territoryId),
    foralCadastreSource: foral ? FORAL_CADASTRE_SOURCES[provinceCode] : null,
    message: foral
      ? `Territorio foral (${provinceName}): la parcela no se consulta en el Catastro estatal. Fuente foral catalogada, pendiente de conectar: ${FORAL_CADASTRE_SOURCES[provinceCode].name}.`
      : `Régimen catastral común en ${provinceName} (${territory.name}).`,
  };
}
function checksForTerritory(resolved){
  if(!resolved || !resolved.ok) return [];
  const territory = resolved.territory;
  const national = NATIONAL_CHECKS.map(c=>{
    if(c.id==='catastro_parcela' && resolved.cadastralRegime==='foral'){
      return { ...c, status:'oficial_disponible_no_conectada', source:resolved.foralCadastreSource,
        limitations:'Conector foral catalogado pero no conectado todavía. No usar el Catastro estatal para esta parcela.' };
    }
    return { ...c };
  });
  const regional = REGIONAL_CATEGORIES.map(([key,label])=>{
    if(key==='costas' && !resolved.coastalTerritory){
      return { id:`${territory.id}_${key}`, label, scope:'autonomico_municipal', territoryId:territory.id,
        source:territory.geoportal, status:'no_aplica', layerVerified:false, verifiedAt:VERIFIED_AT,
        limitations:'Territorio sin costa; no aplica dominio público marítimo-terrestre.' };
    }
    return { id:`${territory.id}_${key}`, label, scope:'autonomico_municipal', territoryId:territory.id,
      source:territory.geoportal, status:'oficial_disponible_no_conectada', layerVerified:false, verifiedAt:VERIFIED_AT,
      limitations:'Geoportal oficial catalogado como ruta de consulta. Capa concreta, vigencia y servicio vectorial pendientes de verificar/conectar para esta categoría; hasta entonces: no comprobada.' };
  });
  return [...national, ...regional].map(c=>({ verifiedAt:VERIFIED_AT, layerVerified:c.status==='conectada_verificada', ...c }));
}
const RESULT_LABELS = {
  comprobada_con_afeccion:'Comprobada: con afección en la capa consultada',
  comprobada_sin_afeccion:'Comprobada: sin afección en la capa consultada',
  no_comprobada:'No comprobada',
  no_aplica:'No aplica',
};
function buildCoverageReport(input, results={}){
  const resolved = resolveTerritory(input);
  if(!resolved.ok) return { ok:false, resolved, checks:[], summary:null };
  const checks = checksForTerritory(resolved).map(check=>{
    const result = results[check.id];
    let outcome = 'no_comprobada'; let warning = null;
    if(check.status==='no_aplica') outcome='no_aplica';
    else if(result && check.status==='conectada_verificada' && ['con_afeccion','sin_afeccion'].includes(result.outcome)){
      outcome = result.outcome==='con_afeccion' ? 'comprobada_con_afeccion' : 'comprobada_sin_afeccion';
    } else if(result && check.status!=='conectada_verificada'){
      warning='Resultado ignorado: la fuente no está conectada y verificada; no puede afirmarse afección ni ausencia de afección.';
    }
    return { ...check, outcome, outcomeLabel:RESULT_LABELS[outcome], resultSource:result&&result.source||null, checkedAt:result&&result.checkedAt||null, warning };
  });
  const summary = checks.reduce((acc,c)=>{ acc[c.outcome]=(acc[c.outcome]||0)+1; return acc; },
    { comprobada_con_afeccion:0, comprobada_sin_afeccion:0, no_comprobada:0, no_aplica:0 });
  return { ok:true, resolved, checks, summary,
    headline:`Cobertura territorial: ${resolved.provinceName} · ${resolved.territory.name} · régimen catastral ${resolved.cadastralRegime}`,
    disclaimer:'«No comprobada» significa que la capa no se ha consultado o no está conectada. No significa «sin afección».' };
}
function escapeHtml(s){ return String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
function renderCoverageText(report){
  if(!report.ok) return `Cobertura territorial\n${report.resolved.error}`;
  const lines=[report.headline, report.resolved.message, report.disclaimer, ''];
  for(const c of report.checks){
    lines.push(`- ${c.label}: ${c.outcomeLabel}. Fuente: ${c.source?c.source.name:'pendiente de verificar'}${c.source&&c.source.url?' ('+c.source.url+')':''}. Estado del conector: ${c.status}. ${c.limitations||''}`);
  }
  return lines.join('\n');
}
function renderCoverageHtml(report){
  if(!report.ok) return `<section class="coverage"><h3>Cobertura territorial</h3><p>${escapeHtml(report.resolved.error)}</p></section>`;
  const rows=report.checks.map(c=>`<tr><td>${escapeHtml(c.label)}</td><td>${escapeHtml(c.outcomeLabel)}</td><td>${c.source&&c.source.url?`<a href="${escapeHtml(c.source.url)}" rel="noopener noreferrer">${escapeHtml(c.source.name)}</a>`:escapeHtml(c.source?c.source.name:'Pendiente de verificar')}</td><td>${escapeHtml(c.limitations||'')}</td></tr>`).join('');
  return `<section class="coverage"><h3>Cobertura territorial</h3><p><strong>${escapeHtml(report.headline)}</strong></p><p>${escapeHtml(report.resolved.message)}</p><p>${escapeHtml(report.disclaimer)}</p><table><thead><tr><th>Comprobación</th><th>Estado</th><th>Fuente oficial</th><th>Limitaciones</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}
const api={VERIFIED_AT,TERRITORIES,PROVINCES,FORAL_PROVINCES,FORAL_CADASTRE_SOURCES,NATIONAL_CHECKS,REGIONAL_CATEGORIES,resolveTerritory,checksForTerritory,buildCoverageReport,renderCoverageText,renderCoverageHtml};
if(typeof module!=='undefined' && module.exports) module.exports=api;
if(typeof globalThis!=='undefined') globalThis.TasacionesCoverage=api;
