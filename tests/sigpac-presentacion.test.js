import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const script=fs.readFileSync(new URL('../frontend/assets/js/cadastre.js',import.meta.url),'utf8');
const fragment=script.slice(script.indexOf('  const sigpacEstado = '),script.indexOf('  async function loadPreTasacion'));
function render(data){
 const dom={};const ctx={document:{querySelector:key=>dom[key]??(dom[key]={})},
  number:x=>x==null?'—':String(x),esc:x=>String(x??'—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),currentGeometry:{},renderSourceLine:()=>'',payload:data};
 vm.runInNewContext(fragment+'\nrenderSigpac(payload);',ctx);
 return dom['#sigpac-summary'].innerHTML;
}
test('SIGPAC UI distingue origen de superficie, verdadero solape, campaña y unidad no confirmada',()=>{
 const html=render({estado:'parcial',campana_etiqueta:'campaña no identificada por el servicio',candidatos_count:2,recintos:[{sigpacReference:'47/173/0/0/19/561/1',clasificacion:'interseccion',es_principal:true,solape_m2:1639.49,solape_pct:99.73,superficie_recinto_m2:1643,superficie_recinto_fuente:'atributo oficial SIGPAC (recinfo; ha a m²)',uso_sigpac:'FO',pendiente_valor:0.9,altitud_valor:881,cropDeclarations:[{productCode:'<test>',campaignYear:2025}]},{sigpacReference:'vecino',clasificacion:'tocante_borde',solape_m2:0}]});
 assert.match(html,/Recinto principal/);assert.match(html,/1639.49 m² \(99.73 %\)/);
 assert.match(html,/recinfo; ha a m²/);assert.match(html,/0.9 \(unidad no confirmada\)/);
 assert.match(html,/Campaña de declaración 2025/);assert.match(html,/campaña no identificada/);
 assert.doesNotMatch(html,/\<strong>vecino|<test>/);assert.match(html,/&lt;test&gt;/);
});
test('SIGPAC UI no presenta candidatos históricos sin solape como intersectados',()=>{
 const html=render({status:'ok',recintos:[{sigpacReference:'historico-no-verificado',areaM2:12}]});
 assert.match(html,/resultados históricos sin solape verificado/);assert.doesNotMatch(html,/historico-no-verificado/);
 assert.match(html,/no equivale a ausencia de recintos/);
});

test('SIGPAC UI distingue los años de referencia FEGA del año individual', () => {
  const html = render({
    status: 'ok',
    campaignMetadata: { datasets: {
      recintos: { campaignYear: 2026 },
      cultivoDeclarado: { campaignYear: 2025 },
    } },
    campaignNotice: '1 de 1 recintos sin año de campaña del recinto publicado por el servicio.',
    recintos: [{ sigpacReference: '47/173/0/0/19/561/1', clasificacion: 'interseccion', solape_m2: 1643 }],
  });
  assert.match(html, /Campaña del recinto principal: No identificada por el servicio/);
  assert.match(html, /FEGA · Recintos 2026 · Cultivos declarados 2025/);
  assert.equal((html.match(/1 de 1 recintos sin año/g) || []).length, 1);
});
