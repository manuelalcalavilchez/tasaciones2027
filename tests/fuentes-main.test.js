import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  OFFICIAL_SOURCE_RESOURCES,
  buildSigpacFeatureCollection,
  buildSigpacGraphicalPdfUrl,
  persistSigpacExtractDocument,
  persistOfficialSigpacMunicipalityOriginal,
  persistOfficialCadastralGml,
  restoreMissingDerivedSourceDocument,
  resolveSourceDocumentPath,
} from '../source-documents.js';
test('preserves the exact official Catastro INSPIRE WFS GML response with provenance and hash', async () => {
  const storageDir = await mkdtemp(path.join(os.tmpdir(), 'tasaciones-catastro-gml-'));
  const gml = '<?xml version="1.0"?><wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0"><wfs:member><cp:CadastralParcel xmlns:cp="http://inspire.ec.europa.eu/schemas/cp/4.0"><cp:nationalCadastralReference>04000A00100001</cp:nationalCadastralReference></cp:CadastralParcel></wfs:member></wfs:FeatureCollection>';
  const bytes = Buffer.from(gml);
  let inserted;
  const pool = { async query(sql, params) {
    if (sql.includes('SELECT id, analysis_id')) return { rowCount: 0, rows: [] };
    if (sql.includes('INSERT INTO source_documents')) {
      inserted = params;
      return { rowCount: 1, rows: [{ id: params[0], analysisId: params[1], documentKind: 'official_original', fileName: params[8], mimeType: 'application/gml+xml', byteLength: params[10], sha256: params[11] }] };
    }
    throw new Error('Unexpected SQL');
  } };
  try {
    const result = await persistOfficialCadastralGml({
      analysis: { id: 'analysis-catastro', reference_catastral: '04000A00100001' }, userId: 7, pool, storageDir,
      fetchImpl: async (url) => {
        const parsed = new URL(url);
        assert.equal(parsed.hostname, 'ovc.catastro.meh.es');
        assert.equal(parsed.searchParams.get('STOREDQUERY_ID'), 'GetParcel');
        assert.equal(parsed.searchParams.get('refcat'), '04000A00100001');
        return new Response(bytes, { status: 200, headers: { 'content-type': 'application/gml+xml', 'content-length': String(bytes.length) } });
      },
    });
    assert.equal(result.documentKind, 'official_original');
    assert.equal(result.fileName, '04000A00100001.gml');
    assert.match(result.sha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(await readFile(resolveSourceDocumentPath(storageDir, inserted[9])), bytes);
  } finally { await rm(storageDir, { recursive: true, force: true }); }
});

import {sigpacInternals,fetchSigpacAnalysis} from '../sigpac.js';
const square = (x1,y1,x2,y2) => ({type:'Polygon',coordinates:[[[x1,y1],[x2,y1],[x2,y2],[x1,y2],[x1,y1]]]});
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
test('GeoPackage recinto fields DN_SURFACE and CSP normalize without inventing OGC fields', () => {
  const item=sigpacInternals.normalizeRecinto({id:9,properties:{dn_surface:34733.3410478131,uso_sigpac:'FO',pendiente_media:267,altitud:774,csp:50}});
  assert.equal(item.areaM2,34733.3410478131);
  assert.equal(item.useCode,'FO');
  assert.equal(item.slopePermille,267);
  assert.equal(item.altitudeM,774);
  assert.equal(item.pastureEligibilityPct,50);
});
