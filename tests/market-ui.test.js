import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../frontend/app/mercado-agrario.html', import.meta.url), 'utf8');
const js = await readFile(new URL('../frontend/assets/js/mercado-agrario.js', import.meta.url), 'utf8');
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const dockerfile = await readFile(new URL('../Dockerfile.api', import.meta.url), 'utf8');
const marketSchema = await readFile(new URL('../market-data/schema.sql', import.meta.url), 'utf8');
const sidebars = await Promise.all(['dashboard','valoraciones','analisis-catastral','expedientes','informes'].map(name =>
  readFile(new URL('../frontend/app/' + name + '.html', import.meta.url), 'utf8')
));

test('market workspace keeps official statistics and asking-price listings visibly separate', () => {
  assert.match(html, /ESTADÍSTICA OFICIAL/);
  assert.match(html, /PRECIO DE OFERTA/);
  assert.match(html, /Anuncios registrados/);
  assert.match(html, /no equivalen al precio de cierre/i);
  assert.match(html, /Compraventas documentadas/);
});

test('market workspace reads only through the dedicated market API and preserves source links', () => {
  assert.match(js, /\/api\/market\/statistics/);
  assert.match(js, /\/api\/market\/listings/);
  assert.match(js, /source\?\.documentUrl/);
  assert.ok(server.includes("metadata->>'documentUrl' AS \"documentUrl\""));
  assert.match(html, /permiso de almacenamiento registrado/);
  assert.match(js, /No se realizan búsquedas ni scraping automático/);
  assert.ok(js.includes("rows.filter(r => r.cropGroup !== 'TOTAL')"));
  assert.ok(js.includes("populateOptions(provinceStats, $('#market-crop')"));
  assert.ok(js.includes("populateOptions(provinceStats, $('#listing-crop')"));
  assert.doesNotMatch(html, /value="national"/);
});

test('statistics import uses the matching expression index and reports inserts separately from updates', () => {
  assert.ok(server.includes('ON CONFLICT (source_id, dataset_year, geography_level,'));
  assert.ok(server.includes("(COALESCE(province_code, '')), (COALESCE(region_code, '')), crop_group)"));
  assert.ok(server.includes('RETURNING (xmax = 0) AS inserted'));
  assert.ok(server.includes('records_inserted=$2,records_updated=$3'));
});

test('public access mode is explicitly configured before auth middleware reads it', () => {
  assert.ok(server.includes("const PUBLIC_ACCESS = process.env.PUBLIC_ACCESS === 'true'"));
});

test('API startup applies the separate market schema and packages it in the runtime image', () => {
  assert.ok(server.includes("const marketSchema = fs.readFileSync('/app/market-data/schema.sql', 'utf8')"));
  assert.ok(server.includes('await migrationClient.query(marketSchema)'));
  assert.match(dockerfile, /COPY --chown=node:node market-data \.\/market-data/);
  assert.match(marketSchema, /CREATE TABLE IF NOT EXISTS market_price_statistics/);
});

test('market workspace is linked from all primary agrarian workspace sidebars', () => {
  assert.ok(sidebars.every(page => page.includes('/app/mercado-agrario.html')));
});

test('market workspace never silently fills missing official provincial values', () => {
  assert.match(html, /No se interpolan datos ausentes/);
  assert.match(js, /No se estiman valores ausentes/);
});

test('Un fallo del catálogo o de ofertas permite consultar las compraventas', async()=>{
  const {runInNewContext}=await import('node:vm');
  const nodes=new Map();
  const select=id=>{
    if(!nodes.has(id)) nodes.set(id,{value:'',classList:{toggle(){}},replaceChildren(){},addEventListener(){}});
    return nodes.get(id);
  };
  runInNewContext(js,{
    URLSearchParams, document:{querySelector:select,addEventListener:(_,fn)=>fn()},
    fetch:async url=>{
      if(url.includes('/sources')||url.includes('/listings')) throw Error('sin conexión');
      return {ok:true,json:async()=>url.includes('/transactions')?[{id:'prueba'}]:[]};
    }
  });
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(select('#market-notices').textContent,/catálogo/);
  assert.match(select('#market-transactions').innerHTML,/prueba/);
  assert.match(select('#listing-summary').textContent,/sin conexión/);
});
