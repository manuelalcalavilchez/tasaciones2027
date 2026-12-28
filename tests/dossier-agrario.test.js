import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDossier, normalizarSigpac } from '../dossier.js';
import { buildLotPdf } from '../report.js';
import { verificarPdf } from '../pdf-texto.js';
import { unidadMDT, buildAfeccionCapa, contrasteSuperficies } from '../territorial.js';
import { productos, usos } from '../catalogos-agrarios.js';

const row = (ref,area) => ({parcel_reference:ref, data:{parcel:{areaM2:area+40},sigpac:{status:'ok',
  campaignMetadata:{datasets:{recintos:{campaignYear:2026}}},
  recintos:[{sigpacReference:ref,solape_m2:area,uso_sigpac:'TH',es_principal:true},
    {sigpacReference:'Z',solape_m2:40,uso_sigpac:'CI',cultivo_declarado:'206'}]}}});
const lot={id:'control',name:'Lote 25/12/2026, 11:15:00',lot_type:'cadastral'};
const rows=[row('A',50),row('B',60)];

test('Lote suma recintos compartidos y conserva ámbitos sin adoptar el año del catálogo',()=>{
  const m=buildDossier(lot,rows);
  assert.equal(m.totales.principal,'Z');
  assert.equal(m.recintos[0].solape_m2,80);
  assert.equal(m.totales.catastral_m2,190);
  assert.equal(m.totales.solape_m2,190);
  assert.equal(m.totales.construida_m2,null);
  assert.deepEqual(m.recintos[0].campanas,[]);
  assert.equal(m.parcelas[0].calculo.principal,'A');
  assert.equal(buildDossier(lot,[...rows,rows[0]]).totales.solape_m2,190);
  assert.equal(buildDossier(lot,[...rows,{data:{}}]).totales.solape_m2,null);
});

test('Marcas contradictorias y empates se resuelven sin mutar el análisis',()=>{
  const r=row('A',40);
  r.data.sigpac.recintos.reverse();
  r.data.sigpac.recintos[0].es_principal=true;
  const s=normalizarSigpac(r.data.sigpac,buildDossier(r).parcelas[0]);
  assert.deepEqual(s.recintos.filter(x=>x.es_principal).map(x=>x.sigpacReference),['A']);
  assert.ok(r.data.sigpac.recintos[0].es_principal);
  assert.equal(contrasteSuperficies({catastralM2:1000,sigpacPrincipalM2:80,sigpacTotalM2:1000}).aviso_revision,false);
});

test('Catálogos BOE y SIEX independientes',()=>{
  assert.equal(Object.keys(usos).length,32);
  assert.ok(Object.keys(productos).length>=1121);
  assert.deepEqual([usos.CI,usos.TH,productos[206],productos[326],productos[20]],
    ['Cítricos','Huerta','NARANJO','MAÍZ DULCE','BARBECHO TRADICIONAL']);
});

test('DescribeCoverage valida banda y cobertura',()=>{
  const xml='<wcs:CoverageId>X</wcs:CoverageId><swe:uom code="m"/>';
  assert.equal(unidadMDT(xml,'X').unidad_verificada,'m');
  assert.equal(unidadMDT(xml,'Y').unidad_verificada,null);
  assert.equal(unidadMDT(xml.replace('"m"','"W.m-2.Sr-1"'),'X').unidad_verificada,null);
});

test('PDF de lote evita fechas como referencia y distingue longitud de área', async()=>{
  const line={clasificacion:'interseccion',intersectionMeasure:'linear',longitud_m:25,longitud_fuente_m:100};
  const c=buildAfeccionCapa({nombre:'Vías pecuarias',elementos:[line],areaParcelaM2:190});
  assert.equal(c.solape_m2,null);
  assert.equal(c.longitud_pct,25);
  assert.equal(buildAfeccionCapa({elementos:[{...line,longitud_fuente_m:null}]}).longitud_pct,null);
  const pdf=await buildLotPdf({...lot,data:{territorial:{protectedAreas:{afecciones:[c]}}}},rows);
  const {text,fallos}=verificarPdf(pdf);
  assert.deepEqual(fallos,[]);
  assert.match(text,/25 m lineales/);
  assert.match(text,/NARANJO/);
  assert.doesNotMatch(text,/Lote 25\/12|no catalogado/);
});
