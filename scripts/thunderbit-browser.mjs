import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(resolve(process.env.PRACTICE_BROWSER_DIR||'.','package.json'));
const {chromium}=require('playwright-core');
const binary=(await import(require.resolve('@sparticuz/chromium'))).default;
import express from 'express';
import session from 'express-session';
import {installDemo} from '../demo.js';
import assert from 'node:assert/strict';
const app=express();
app.use(express.json(),session({secret:'local-fixture',resave:false,saveUninitialized:false}));
process.env.TASACIONES_DEMO='1';
const geometry={type:'Polygon',coordinates:[[[-3,38],[-3.01,38],[-3.01,38.01],[-3,38.01],[-3,38]]]};
installDemo(app,{OFFICIAL_SOURCE_RESOURCES:[],analyzeTerritorialContext:async()=>({status:'partial'}),fetchSigpacAnalysis:async()=>({status:'ok',recintos:[]}),validatePreTasacion:()=>({ok:true}),normaliseReference:s=>s,fetchCadastralData:async ref=>({geometry,parcelReference:ref,parcel:{areaM2:150},cadastralUnits:[{province:'Murcia',municipality:'Villa'}],sigpac:{status:'ok',recintos:[{geometry,interseccion_geometria:geometry,solape_m2:150,clasificacion:'interseccion'}]}}),normalizeAssumptionsWithSalida:()=>({}),publicAnalysisData:d=>d,buildSalidaPayload:()=>({})});
app.use(express.static('frontend'));
const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));
const b=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args.filter(x=>x!=='--single-process')});
try{
for(const width of [1366,360]){
const page=await b.newPage({viewport:{width,height:800}});
page.on('pageerror',e=>console.log(e.message));
await page.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1')?r.continue():r.abort());
page.setDefaultTimeout(7000);
await page.goto('http://127.0.0.1:'+server.address().port);
await page.getByText('Acceso público',{exact:true}).filter({visible:true}).first().click();
await page.waitForURL('**/app/analisis-catastral.html');
await page.click('#open-history');
await page.waitForSelector('#recent-analyses td');
assert.equal(await page.locator('[data-open-analysis]').count(),0);
await page.keyboard.press('Escape');
await page.fill('#unified-references','30030A04400047');
await page.click('#unified-process');
await page.waitForSelector('#map-panel');
await page.waitForSelector('#unified-process:enabled');
await page.click('#tb-open');
await page.waitForSelector('#tb-go:enabled');
assert.match(await page.inputValue('#tb-query'),/Villa Murcia/);
await page.fill('#tb-key',' Bearer tb_'+'1'.repeat(32)+' ');
assert.equal(await page.inputValue('#tb-key'),'tb_'+'1'.repeat(32));
await page.route('**/api/thunderbit',r=>r.fulfill({json:{results:[{url:'https://example.org/',title:'Oferta',text:'Finca',read:true}],date:new Date().toISOString(),credits:2}}));
await page.click('#tb-go');
await page.waitForSelector('#tb-results a');
assert.equal(await page.inputValue('#tb-key'),'');
await page.click('#tb-close');
await page.close();
console.log('Thunderbit OK',width);
}
}finally{await b.close();server.close();}
