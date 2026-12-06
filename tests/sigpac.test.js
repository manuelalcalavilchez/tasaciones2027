import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchSigpacAnalysis, normalizeSigpacFeatures, sigpacInternals } from '../sigpac.js';

test('PARC_SUPCULT y DN_SURFACE se conservan en metros cuadrados sin multiplicar', () => {
  const crop = sigpacInternals.normalizeCrop({
    id: 7,
    properties: { provincia: 23, municipio: 45, agregado: 0, zona: 0, poligono: 8, parcela: 575, recinto: 10, parc_supcult: 524900, dn_surface: 523410.5 }
  });
  assert.equal(crop.declaredAreaM2, 524900);
  assert.equal(crop.graphicAreaM2, 523410.5);
  assert.equal(crop.declaredAreaSourceField, 'parc_supcult');
});

test('dos colecciones correctas sin recintos coincidentes producen no_coverage, no error', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ type: 'FeatureCollection', features: [], numberMatched: 0, links: [] }), {
    status: 200, headers: { 'content-type': 'application/geo+json' }
  });
  try {
    const geometry = { type: 'Polygon', coordinates: [[[-3.1, 37.1], [-3.099, 37.1], [-3.099, 37.101], [-3.1, 37.101], [-3.1, 37.1]]] };
    const result = await fetchSigpacAnalysis(geometry);
    assert.equal(result.status, 'no_coverage');
    assert.equal(result.recintosCount, 0);
    assert.equal(result.sources.every(source => source.status === 'ok'), true);
    assert.match(result.warnings.join(' '), /no se han encontrado recintos/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('las intersecciones marginales se separan y no reciben cultivos de otro recinto', async () => {
  const originalFetch = globalThis.fetch;
  const parcel = { type: 'Polygon', coordinates: [[[0,0],[0.01,0],[0.01,0.01],[0,0.01],[0,0]]] };
  const main = { type: 'Feature', properties: { provincia:23, municipio:45, agregado:0, zona:0, poligono:8, parcela:275, recinto:14, pendiente_media:20, altitud:700 }, geometry: parcel };
  const sliverGeometry = { type: 'Polygon', coordinates: [[[0,0],[0.000001,0],[0.000001,0.001],[0,0.001],[0,0]]] };
  const sliver = { type: 'Feature', properties: { provincia:23, municipio:45, agregado:0, zona:0, poligono:8, parcela:575, recinto:10, pendiente_media:40, altitud:760 }, geometry: sliverGeometry };
  const crop = { type: 'Feature', properties: { provincia:23, municipio:45, agregado:0, zona:0, poligono:8, parcela:575, recinto:10, parc_supcult:524900, exp_ano:2025 }, geometry: sliverGeometry };
  globalThis.fetch = async url => {
    const isCrop = String(url).includes('/cultivo_declarado/items');
    const features = isCrop ? [crop] : [main, sliver];
    return new Response(JSON.stringify({ type:'FeatureCollection', features, numberMatched:features.length, links:[] }), { status:200, headers:{'content-type':'application/geo+json'} });
  };
  try {
    const result = await fetchSigpacAnalysis(parcel);
    assert.equal(result.recintosCount, 1);
    assert.equal(result.edgeIntersectionsCount, 1);
    assert.equal(result.cropDeclarationsCount, 0);
    assert.equal(result.unmatchedCropDeclarationsCount, 0);
    assert.equal(result.marginalCropDeclarationsCount, 1);
    assert.equal(result.recintos[0].sigpacReference, '23/45/0/0/8/275/14');
    assert.ok(result.edgeIntersections[0].parcelIntersectionAreaM2 < 100);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('los recintos sin geometría se conservan aparte y no se cuentan como coincidencia', async () => {
  const originalFetch = globalThis.fetch;
  const parcel = { type:'Polygon', coordinates:[[[0,0],[0.01,0],[0.01,0.01],[0,0.01],[0,0]]] };
  const missing = { type:'Feature', properties:{provincia:30,municipio:30,agregado:0,zona:0,poligono:44,parcela:47,recinto:99} };
  globalThis.fetch = async url => {
    const features = String(url).includes('/recintos/items') ? [missing] : [];
    return new Response(JSON.stringify({type:'FeatureCollection',features,numberMatched:features.length,links:[]}),{status:200,headers:{'content-type':'application/geo+json'}});
  };
  try {
    const result = await fetchSigpacAnalysis(parcel);
    assert.equal(result.recintosCount,0);
    assert.equal(result.unlocatedRecintosCount,1);
    assert.equal(result.status,'partial');
  } finally { globalThis.fetch=originalFetch; }
});


test('la normalización SIGPAC conserva unidades oficiales en m² y calcula áreas sin multiplicar', () => {
  const crop = sigpacInternals.normalizeCrop({
    id: 1881812317,
    properties: { provincia:23, municipio:45, agregado:0, zona:0, poligono:8, parcela:575, recinto:10, parc_supcult:524900, dn_surface:524879.2358849796, exp_ano:2025 }
  });
  assert.equal(crop.declaredAreaM2, 524900);
  assert.equal(crop.declaredAreaAre, 5249);
  assert.equal(crop.graphicAreaM2, 524879.2358849796);
});

test('el catálogo FEGA selecciona las campañas más recientes y enlaza el GeoPackage oficial', () => {
  const xml = '<?xml version="1.0"?><feed><updated>2026-01-26T09:31:37+01:00</updated>' +
    '<entry><title>Recintos SIGPAC de 2026</title><updated>2026-01-26T09:31:37+01:00</updated><link rel="enclosure" href="https://www.fega.gob.es/atom/es.fega.sigpac.rec.2026.xml"/></entry>' +
    '<entry><title>Recintos SIGPAC de 2025</title><updated>2026-01-07T23:01:46+01:00</updated><link rel="enclosure" href="https://www.fega.gob.es/atom/es.fega.sigpac.rec.2025.xml"/></entry>' +
    '<entry><title>Cultivo declarado SIGC de 2025</title><updated>2026-01-07T23:01:46+01:00</updated><link rel="enclosure" href="https://www.fega.gob.es/atom/es.fega.sigpac.cd.2025.xml"/></entry>' +
    '<entry><title>Cultivo declarado SIGC de 2024</title><updated>2025-01-07T23:01:46+01:00</updated><link rel="enclosure" href="https://www.fega.gob.es/atom/es.fega.sigpac.cd.2024.xml"/></entry></feed>';
  const result = sigpacInternals.parseFegaCampaignFeed(xml);
  assert.equal(result.datasets.recintos.campaignYear, 2026);
  assert.equal(result.datasets.cultivoDeclarado.campaignYear, 2025);
  assert.equal(result.datasets.recintos.feedUrl, 'https://www.fega.gob.es/atom/es.fega.sigpac.rec.2026.xml');
  assert.equal(result.license, 'CC BY 4.0');
  const child = '<feed><updated>2026-01-26T09:31:37+01:00</updated><entry><link rel="enclosure" type="geopackage+vnd.sqlite3" href="https://www.fega.gob.es/atom/2026/rec_2026"/></entry></feed>';
  assert.equal(sigpacInternals.parseFegaDatasetFeed(child).downloadIndexUrl, 'https://www.fega.gob.es/atom/2026/rec_2026');
});


const square = (x1,y1,x2,y2) => ({type:'Polygon',coordinates:[[[x1,y1],[x2,y1],[x2,y2],[x1,y2],[x1,y1]]]});

test('normalizeSigpacFeatures conserva el contrato de array y une cultivos por clave oficial', () => {
  const parcel=square(0,0,1,1);
  const recinto={type:'Feature',id:11,properties:{provincia:4,municipio:1,agregado:0,zona:0,poligono:2,parcela:3,recinto:1,superficie:12000,uso_sigpac:'FY',pendiente_media:25,altitud:110,coef_regadio:0.5},geometry:square(.2,.2,.8,.8)};
  const crop={type:'Feature',id:21,properties:{provincia:4,municipio:1,agregado:0,zona:0,poligono:2,parcela:3,recinto:1,parc_supcult:4000,parc_sistexp:'R',parc_producto:'OL'},geometry:{type:'LineString',coordinates:[[.1,.5],[.9,.5]]}};
  const result=normalizeSigpacFeatures([recinto],[crop],parcel);
  assert.equal(Array.isArray(result),true);
  assert.equal(result.length,1);
  assert.equal(result[0].areaM2,12000);
  assert.equal(result[0].useCode,'FY');
  assert.equal(result[0].cropDeclarations[0].declaredAreaM2,4000);
  assert.equal(result[0].cropDeclarations[0].geometryType,'LineString');
  assert.equal(result[0].cropDeclarations[0].declaredAreaAre,40);
});

test('las coincidencias marginales no se cuentan ni reciben cultivos de otra parcela', () => {
  const parcel=square(0,0,1,1);
  const main={type:'Feature',properties:{provincia:23,municipio:45,agregado:0,zona:0,poligono:8,parcela:275,recinto:14},geometry:square(.2,.2,.8,.8)};
  const sliverGeometry=square(0,0,.000001,.001);
  const sliver={type:'Feature',properties:{provincia:23,municipio:45,agregado:0,zona:0,poligono:8,parcela:575,recinto:10},geometry:sliverGeometry};
  const crop={type:'Feature',properties:{provincia:23,municipio:45,agregado:0,zona:0,poligono:8,parcela:575,recinto:10,parc_supcult:524900},geometry:sliverGeometry};
  const result=normalizeSigpacFeatures([main,sliver],[crop],parcel);
  assert.equal(result.length,1);
  assert.equal(result[0].sigpacReference,'23/45/0/0/8/275/14');
  assert.equal(result[0].cropDeclarations.length,0);
  assert.equal(result.edgeIntersections.length,1);
  assert.equal(result.unmatchedCropDeclarations.length,0);
    assert.equal(result.marginalCropDeclarations.length,1);
});


test('FEGA campaign metadata is cached and concurrent lookups share one official feed fetch', async () => {
  const originalFetch=globalThis.fetch;
  let calls=0;
  const root='<?xml version="1.0"?><feed><updated>2026-01-26T09:31:37+01:00</updated>' +
    '<entry><title>Recintos SIGPAC de 2026</title><updated>2026-01-26T09:31:37+01:00</updated><link rel="enclosure" href="https://www.fega.gob.es/atom/es.fega.sigpac.rec.2026.xml"/></entry>' +
    '<entry><title>Cultivo declarado SIGC de 2025</title><updated>2026-01-07T23:01:46+01:00</updated><link rel="enclosure" href="https://www.fega.gob.es/atom/es.fega.sigpac.cd.2025.xml"/></entry></feed>';
  const child='<feed><updated>2026-01-26T09:31:37+01:00</updated><entry><link rel="enclosure" type="geopackage+vnd.sqlite3" href="https://www.fega.gob.es/atom/2026/rec_2026"/></entry></feed>';
  globalThis.fetch=async url=>{calls++;return new Response(String(url).endsWith('es.fega.sigpac.xml')?root:child,{status:200,headers:{'content-type':'application/atom+xml'}})};
  try{
    sigpacInternals.clearFegaCampaignMetadataCache();
    const [a,b]=await Promise.all([sigpacInternals.fetchFegaCampaignMetadata(),sigpacInternals.fetchFegaCampaignMetadata()]);
    assert.equal(a.datasets.recintos.campaignYear,2026);
    assert.equal(a.datasets.cultivoDeclarado.campaignYear,2025);
    assert.equal(calls,3);
    const c=await sigpacInternals.fetchFegaCampaignMetadata();
    assert.equal(c,a);
    assert.equal(calls,3);
  }finally{
    sigpacInternals.clearFegaCampaignMetadataCache();
    globalThis.fetch=originalFetch;
  }
});


test('GeoPackage recinto fields DN_SURFACE and CSP normalize without inventing OGC fields', () => {
  const item=sigpacInternals.normalizeRecinto({id:9,properties:{dn_surface:34733.3410478131,uso_sigpac:'FO',pendiente_media:267,altitud:774,csp:50}});
  assert.equal(item.areaM2,34733.3410478131);
  assert.equal(item.useCode,'FO');
  assert.equal(item.slopePermille,267);
  assert.equal(item.altitudeM,774);
  assert.equal(item.pastureEligibilityPct,50);
});

test('unmatched crop declarations prevent a false no_coverage status', async () => {
  const originalFetch=globalThis.fetch;
  const parcel=square(0,0,1,1);
  const crop={type:'Feature',properties:{provincia:23,municipio:45,agregado:0,zona:0,poligono:8,parcela:575,recinto:10,parc_supcult:524900},geometry:square(.2,.2,.3,.3)};
  globalThis.fetch=async url=>{
    const isCrop=String(url).includes('/cultivo_declarado/items');
    const features=isCrop?[crop]:[];
    return new Response(JSON.stringify({type:'FeatureCollection',features,numberMatched:features.length,links:[]}),{status:200,headers:{'content-type':'application/geo+json'}});
  };
  try{
    sigpacInternals.clearFegaCampaignMetadataCache();
    const result=await fetchSigpacAnalysis(parcel);
    assert.equal(result.recintosCount,0);
    assert.equal(result.unmatchedCropDeclarationsCount,1);
    assert.equal(result.status,'partial');
  }finally{
    sigpacInternals.clearFegaCampaignMetadataCache();
    globalThis.fetch=originalFetch;
  }
});


test('MVT enriches OGC recintos with the official use code before agrarian classification', async () => {
  const originalFetch=globalThis.fetch;
  const parcel=square(-3.708,40.414,-3.7075,40.4145);
  const props={provincia:23,municipio:45,agregado:0,zona:0,poligono:8,parcela:275,recinto:14};
  const recinto={type:'Feature',properties:props,geometry:parcel};
  globalThis.fetch=async url=>{
    const value=String(url);
    if(value.includes('/mvt/recinto@3857@geojson/')) return new Response(JSON.stringify({type:'FeatureCollection',features:[{type:'Feature',properties:{...props,uso_sigpac:'FO',pendiente_media:267,altitud:774,coef_regadio:0}}]}),{status:200,headers:{'content-type':'application/geo+json'}});
    if(value.includes('/cultivo_declarado/items')) return new Response(JSON.stringify({type:'FeatureCollection',features:[],numberMatched:0,links:[]}),{status:200,headers:{'content-type':'application/geo+json'}});
    if(value.includes('/recintos/items')) return new Response(JSON.stringify({type:'FeatureCollection',features:[recinto],numberMatched:1,links:[]}),{status:200,headers:{'content-type':'application/geo+json'}});
    return new Response('<feed/>',{status:200,headers:{'content-type':'application/atom+xml'}});
  };
  try{
    sigpacInternals.clearFegaCampaignMetadataCache();
    sigpacInternals.clearSigpacMvtCache();
    const result=await fetchSigpacAnalysis(parcel);
    assert.equal(result.recintosCount,1);
    assert.equal(result.recintos[0].useCode,'FO');
    assert.equal(result.recintos[0].slopePermille,267);
    assert.equal(result.agrarianCoverageStatus,'covered');
  }finally{
    sigpacInternals.clearFegaCampaignMetadataCache();
    sigpacInternals.clearSigpacMvtCache();
    globalThis.fetch=originalFetch;
  }
});

test('SIGPAC use ZU is separated from agrarian coverage instead of counted as a rural recinto', async () => {
  const originalFetch=globalThis.fetch;
  const parcel=square(-3.708,40.414,-3.7075,40.4145);
  const props={provincia:28,municipio:900,agregado:908,zona:0,poligono:900,parcela:9000,recinto:1};
  const recinto={type:'Feature',properties:props,geometry:parcel};
  globalThis.fetch=async url=>{
    const value=String(url);
    if(value.includes('/mvt/recinto@3857@geojson/')) return new Response(JSON.stringify({type:'FeatureCollection',features:[{type:'Feature',properties:{...props,uso_sigpac:'ZU',pendiente_media:79,altitud:664}}]}),{status:200,headers:{'content-type':'application/geo+json'}});
    if(value.includes('/cultivo_declarado/items')) return new Response(JSON.stringify({type:'FeatureCollection',features:[],numberMatched:0,links:[]}),{status:200,headers:{'content-type':'application/geo+json'}});
    if(value.includes('/recintos/items')) return new Response(JSON.stringify({type:'FeatureCollection',features:[recinto],numberMatched:1,links:[]}),{status:200,headers:{'content-type':'application/geo+json'}});
    return new Response('<feed/>',{status:200,headers:{'content-type':'application/atom+xml'}});
  };
  try{
    sigpacInternals.clearFegaCampaignMetadataCache();
    sigpacInternals.clearSigpacMvtCache();
    const result=await fetchSigpacAnalysis(parcel);
    assert.equal(result.recintosCount,0);
    assert.equal(result.nonAgriculturalRecintosCount,1);
    assert.equal(result.nonAgriculturalRecintos[0].useCode,'ZU');
    assert.equal(result.agrarianCoverageStatus,'urban_only');
    assert.equal(result.status,'partial');
  }finally{
    sigpacInternals.clearFegaCampaignMetadataCache();
    sigpacInternals.clearSigpacMvtCache();
    globalThis.fetch=originalFetch;
  }
});


test('valid polygons that only touch at the boundary are classified as zero-area contacts', () => {
  const parcel=square(0,0,1,1);
  const adjacent=square(1,0,2,1);
  const result=normalizeSigpacFeatures([{type:'Feature',properties:{provincia:30,municipio:30,agregado:0,zona:0,poligono:44,parcela:47,recinto:1},geometry:adjacent}],[],parcel);
  assert.equal(result.length,0);
  assert.equal(result.edgeIntersections.length,1);
  assert.equal(result.edgeIntersections[0].matchClass,'boundary_or_subprecision_contact');
  assert.equal(result.edgeIntersections[0].parcelIntersectionAreaM2,null);
  assert.equal(result.unmeasuredIntersections.length,0);
});


test('crop declarations that only touch the cadastral boundary are kept apart, not marked as significant mismatch', () => {
  const parcel=square(0,0,1,1);
  const adjacent=square(1,0,2,1);
  const crop={type:'Feature',properties:{provincia:30,municipio:30,agregado:0,zona:0,poligono:44,parcela:47,recinto:1,parc_supcult:9300},geometry:adjacent};
  const result=normalizeSigpacFeatures([], [crop], parcel);
  assert.equal(result.unmatchedCropDeclarations.length,0);
  assert.equal(result.boundaryCropDeclarations.length,1);
  assert.equal(result.boundaryCropDeclarations[0].matchClass,'boundary_or_subprecision_contact');
  assert.equal(result.boundaryCropDeclarations[0].parcelIntersectionAreaM2,null);
  assert.equal(result.boundaryCropDeclarations[0].declaredAreaM2,9300);
});
