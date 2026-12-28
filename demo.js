import {dossierZip} from './dossier-zip.js';
import {buildDossier} from './dossier.js';
import {thunderbit} from './testigos/thunderbit.js';
import {practice} from './practice.js';
import {buildSigpacFeatureCollection} from './source-documents.js';
import {createHash} from 'node:crypto';
import {randomUUID} from 'node:crypto';

// Only the opaque workspace id is persisted in the existing session store.
export function installDemo(app, services) {
  const enabled = process.env.TASACIONES_DEMO === '1';
  const rooms = new Map();
  let pending = 0;
  let starts = 0, reset = 0, active = 0;
  setInterval(() => {
    for (const [id, room] of rooms) if (room.until <= Date.now()) rooms.delete(id);
  }, 60000).unref();
  app.get('/api/demo/status', (_,res)=>res.json({enabled}));
  app.post('/api/demo/start', (req,res,next)=>{
    if (!enabled) return res.sendStatus(404);
    if (req.get('X-Demo') !== 'start' || req.session.user || (req.session.demo && rooms.get(req.session.demo)?.until>Date.now())) return res.sendStatus(403);
    if (Date.now() >= reset) { starts=0; reset=Date.now()+3600000; }
    if (++starts>24 || rooms.size+pending>=8) return res.sendStatus(429);
    pending++;
    req.session.regenerate(err=>{
      pending--;
      if(err) return next(err);
      const id=randomUUID();
      req.session.demo=id;
      req.session.cookie.maxAge=1800000;
      rooms.set(id,{context:randomUUID(),cases:new Map(),market:[],until:Date.now()+1800000, analyses:new Map(),lots:new Map(),reports:new Map(),budget:80});
      res.sendStatus(204);
    });
  });
  app.use('/api', async (req,res,next)=>{
    const key=req.session?.demo;
    const context=req.get('X-Practice-Context');
    if(!key) return context ? res.sendStatus(401) : next();
    const room=rooms.get(key);
    const route=req.method+' '+req.path;
    res.set('Cache-Control','private, no-store');
    if(context && room?.context!==context) return res.sendStatus(401);
    if(route==='POST /auth/logout'){
      rooms.delete(key);
      return req.session.destroy(()=>res.sendStatus(204));
    }
    if(!enabled || !room || room.until<=Date.now()) return res.sendStatus(401);
    if(route==='GET /testigos') return res.json({activo:false});
    if(route==='GET /auth/verify') return res.sendStatus(204);
    if(route==='GET /auth/me') return res.json({role:'demo',practiceContext:room.context,expiresAt:room.until,marketEnabled:true,dossierOnly:false,email:'Acceso público · 30 min'});
    if(route==='GET /map-config') return res.json({demo:true,baseUrl:services.CESIUM_BASE_URL,configured:false,message:'Vista 3D sin elevación. Consulta el análisis del relieve en los resultados.'});
    if(route==='GET /source-documents/resources') return res.json(services.OFFICIAL_SOURCE_RESOURCES);
    if(route==='GET /reports') return res.json([...room.reports.values()].reverse().map(r=>r.meta));
    if(route==='GET /source-documents') return res.json([...room.analyses.values()].filter(r=>r.extract).map(r=>r.extract.meta));
    const extract=route.match(/^GET \/source-documents\/([a-f0-9-]+)\/download$/);
    if(extract){
      const file=room.analyses.get(extract[1])?.extract;
      return file?res.attachment(file.meta.fileName).send(file.bytes):res.sendStatus(404);
    }
    const lotSummary = row => ({id:row.id,type:row.lot_type,name:row.name,
      memberCount:row.member_analysis_ids.length,areaM2:row.area_m2,createdAt:row.created_at});
    if(route==='GET /cadastre/lots') return res.json([...room.lots.values()].reverse().map(lotSummary));
    if(route==='GET /cadastre/analyses') return res.json([...room.analyses.values()].reverse().map(row=>({
      id:row.id,referenceCatastral:row.reference_catastral,parcelReference:row.parcel_reference,
      createdAt:row.created_at,areaM2:row.data.parcel?.areaM2,municipality:row.data.cadastralUnits?.[0]?.municipality
    })));
    const download=route.match(/^GET \/reports\/([\da-f-]+)\/download$/);
    if(download){
      const report=room.reports.get(download[1]);
      return report ? res.attachment(report.meta.fileName).send(report.pdf) : res.sendStatus(404);
    }
    const match=req.path.match(/^\/cadastre\/(lots|analyses)\/([a-f0-9-]+)(?:\/(territorial|sigpac|assumptions|report\.pdf))?$/);
    const validation=route==='GET /validations/pre-tasar';
    const batch=route==='POST /cadastre/batch';
    const create=route==='POST /cadastre/analyses';
    const lot=route==='POST /cadastre/lots';
    if(route==='POST /thunderbit'){
      if(!req.is('application/json')) return res.sendStatus(415);
      if(room.budget<1) return res.sendStatus(429);
      const {id,lot:group}=req.body;
      const ids=group ? room.lots.get(id)?.member_analysis_ids : [id];
      if(!ids) return res.sendStatus(404);
      if(!req.body.preview) room.budget--;
      return thunderbit(req,res,ids.map(key=>room.analyses.get(key)));
    }
    const exercise=/^\/(market|valuations)(\/|$)/.test(req.path);
    if(exercise){
      if(req.method!=='GET' && !req.is('application/json')) return res.sendStatus(415);
      if(room.busy||active>=3||room.budget<1) return res.sendStatus(429);
      room.busy=true; active++; room.budget--;
      try{return await practice(req,res,room,route);}
      catch{return res.status(422).json({detail:'No se pudo procesar los datos.'});}
      finally{room.busy=false;active--;}
    }
    if(!(match||validation||batch||create||lot)) return res.sendStatus(403);
    const refs=batch?req.body.references:create?[req.body.referenceCatastral]:[];
    if(!Array.isArray(refs)||refs.length>20||(batch&&!refs.length)) return res.sendStatus(422);
    if(room.busy||active>=3||room.budget<Math.max(1,refs.length)||room.analyses.size+refs.length>20||
       (lot&&room.lots.size>=5)) return res.status(429).json({detail:'Límite de acceso público o consulta en curso.'});
    room.budget-=Math.max(1,refs.length);
    room.busy=true; active++;
    const {analyses,lots,reports}=room;
    const present=row=>({id:row.id,referenceCatastral:row.reference_catastral,parcelReference:row.parcel_reference,
      createdAt:row.created_at,data:{...services.publicAnalysisData(row.data),salida:services.buildSalidaPayload(row.data)},
      geometry:row.geometry_geojson,sources:row.source_metadata});
    try{
      if(lot){
        const ids=req.body.analysisIds;
        if(!Array.isArray(ids)||ids.length<2||ids.length>20||new Set(ids).size!==ids.length||ids.some(id=>!analyses.has(id))) return res.sendStatus(422);
        return await services.createLot(req,res,ids.map(id=>analyses.get(id)),lots);
      }
      if(create||batch){
        const results=[];
        for(const ref of refs){
          try{
            const reference=services.normaliseReference(ref);
            const data={...await services.fetchCadastralData(reference),...services.normalizeAssumptionsWithSalida(batch?{tipo_tasacion:'rural',tipoSalida:'dossier_sin_valor'}:req.body),dataVersion:randomUUID()};
            const id=randomUUID();
            const row={id,reference_catastral:reference,parcel_reference:data.parcelReference,data,geometry_geojson:data.geometry,source_metadata:data.sources,created_at:new Date().toISOString()};
            analyses.set(id,row);
            if(create) return res.status(201).json(present(row));
            results.push({reference,status:'created',analysisId:id,parcelReference:data.parcelReference,municipality:data.cadastralUnits?.[0]?.municipality});
          }catch{
            if(create) return res.status(502).json({detail:'Catastro no devolvió la finca. Comprueba la referencia o prueba más tarde.'});
            results.push({reference:String(ref).slice(0,20),status:'error',detail:'Consulta catastral fallida'});
          }
        }
        const created=results.filter(r=>r.analysisId).length;
        return res.json({results,created,total:refs.length,errors:refs.length-created,repeatedInputs:0});
      }
      const group=match?.[1]==='lots';
      const row=(group?lots:analyses).get(validation?req.query.analysisId:match[2]);
      if(!row) return res.sendStatus(404);
      const {id,data}=row;
      if(validation) return res.json({...services.validatePreTasacion(data),salida:services.buildSalidaPayload(data)});
      const action=match[3];
      if(!action && group && req.method==='GET') return res.json({...lotSummary(row),
        memberAnalysisIds:row.member_analysis_ids,geometry:row.geometry_geojson,memberGeometries:row.memberGeometries,data});
      if(!action && !group && req.method==='GET') return res.json(present(row));
      if(action==='assumptions'&&!group&&req.method==='PUT'){
        Object.assign(data,services.normalizeAssumptionsWithSalida(req.body));
        return res.json({...present(row),validation:{...services.validatePreTasacion(data),salida:services.buildSalidaPayload(data)}});
      }
      if(action==='report.pdf'&&req.method==='GET'){
        if(req.query.format==='json'){
          const members=group ? row.member_analysis_ids.map(i=>analyses.get(i)) : undefined;
          if(members?.some(member=>!member)) return res.status(409).json({detail:'Faltan parcelas del lote.'});
          return res.attachment('dossier-agrario.json').json({...buildDossier(row,members), generado:new Date().toISOString()});
        }
        if(reports.size>=4) return res.status(429).json({detail:'Máximo de cuatro PDF por sesión pública.'});
        const rid=randomUUID(), opts={informeId:rid};
        const bundle=req.query.format==='zip' ? await dossierZip(row,group?row.member_analysis_ids.map(i=>analyses.get(i)):undefined,rid) : null;
        const pdf=bundle?.pdf ?? (group?await services.buildLotPdf(row,row.member_analysis_ids.map(i=>analyses.get(i)),opts):await services.buildCadastralPdf(row,opts));
        const fileName='dossier-'+rid+'.pdf';
        reports.set(rid,{pdf,meta:{id:rid,fileName,reportType:group?'lot':'cadastral',entityId:id,byteLength:pdf.length,generatedAt:new Date(),referenceCatastral:row.name||row.reference_catastral,parcelReference:row.name||row.parcel_reference}});
        if(bundle) return res.attachment('dossier-'+rid+'.zip').send(bundle.zip);
        return res.attachment(fileName).send(pdf);
      }
      if(req.method!=='POST'||!(action==='territorial'||(!group&&action==='sigpac'))) return res.sendStatus(403);
      if(!row.geometry_geojson) return res.status(422).json({detail:'Falta geometría catastral.'});
      data[action]=action==='territorial'
        ? await services.analyzeTerritorialContext(row.geometry_geojson,true)
        : await services.fetchSigpacAnalysis(row.geometry_geojson);
      if(action==='sigpac'){
        const collection=buildSigpacFeatureCollection(row);
        if(collection){
          const bytes=Buffer.from(JSON.stringify(collection));
          row.extract={bytes,meta:{id,fileName:'recintos-'+id+'.geojson',documentKind:'sigpac_extract',title:'Recintos SIGPAC',
            byteLength:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),
            referenceCatastral:row.reference_catastral,downloadAvailable:true,accessedAt:new Date()}};
        }
      }
      data.dataVersion=randomUUID();
      return res.json({...data[action],dataVersion:data.dataVersion});
    }catch{
      return res.status(502).json({detail:'No se pudo completar la operación de acceso público.'});
    }finally{room.busy=false;active--;}
  });
}
