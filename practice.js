// No persistence, remote lookups, signing, or private document templates.
import {randomUUID} from 'node:crypto';
import PDFDocument from 'pdfkit';
import {calculateValuation} from './valuation-engine/calculation.js';
import {normalizeCropBudgets} from './valuation-engine/agrarian-income.js';
import {normalizeRuralValuationInputs} from './valuation-engine/rural-valuation.js';

const positive = n=>Number.isFinite(n) && n>0 && n<=1e12;
const text = v=>typeof v==='string'?v.slice(0,1500):'';
const invalid = res=>res.status(422).json({detail:'Revisa los importes y las superficies de práctica.'});
const limit = res=>res.status(429).json({detail:'Límite del espacio de práctica alcanzado.'});

function recalculate(body) {
  const data={};
  for(const name of ['surfaceM2','annualRentEur','capitalizationRatePct','replacementCostEur',
    'improvementsCostEur','depreciationPct','nominalDiscountRatePct','expectedInflationPct',
    'riskFreeRatePct','riskFreeRateMaturityYears','riskFreeRatePeriodMonths','reversionValueEur']){
    if(body[name]==null||body[name]==='') continue;
    const n=Number(body[name]);
    if(!Number.isFinite(n)||n<0||n>1e12||(['depreciationPct','capitalizationRatePct'].includes(name)&&n>100)) throw Error();
    data[name]=n;
  }
  for(const name of ['assumptions','cultivationNotes','improvementsDescription','reservesNotes',
    'discountRateSource','riskFreeRateSource','reversionJustification']) data[name]=text(body[name]);
  for(const field of ['landClasses','landComparables','incomeFlows','ruralAssets','cropBudgets','comparables']){
    if(body[field]!=null && (!Array.isArray(body[field])||body[field].length>30)) throw Error();
  }
  Object.assign(data,normalizeRuralValuationInputs(body));
  data.cashFlowBasis=['real','nominal'].includes(body.cashFlowBasis)?body.cashFlowBasis:'';
  data.cropBudgets=normalizeCropBudgets(body.cropBudgets||[],data.surfaceM2);
  const comparables=(body.comparables||[]).map(c=>{
    const surfaceM2=Number(c.surfaceM2),priceEur=Number(c.priceEur),adjustmentPct=Number(c.adjustmentPct||0);
    if(!positive(surfaceM2)||!positive(priceEur)||!Number.isFinite(adjustmentPct)||adjustmentPct< -100||adjustmentPct>500) throw Error();
    return {surfaceM2,priceEur,adjustmentPct,verified:c.verified===true,source:text(c.source),
      reference:text(c.reference),municipality:text(c.municipality),transactionDate:text(c.transactionDate),notes:text(c.notes)};
  });
  const adoptedValueEur=body.adoptedValueEur==null||body.adoptedValueEur===''?null:Number(body.adoptedValueEur);
  if(adoptedValueEur!==null&&!positive(adoptedValueEur)) throw Error();
  return {data,comparables,calculations:calculateValuation({...data,comparables}),
    adoptedValueEur,adoptedMethod:text(body.adoptedMethod),status:body.status==='review'?'review':'draft'};
}

function worksheet(row){
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:'A4',margin:54});
    const chunks=[];
    doc.on('data',chunk=>chunks.push(chunk)).on('error',reject).on('end',()=>resolve(Buffer.concat(chunks)));
    doc.fillColor('#8e3418').fontSize(19).text('PRÁCTICA · SIMULACIÓN SIN VALIDEZ');
    doc.moveDown().fillColor('#123c3c').fontSize(14).text('Hoja de cálculo rural');
    doc.fontSize(11).text('Hipótesis del invitado. Sin verificación documental. No acredita una tasación, un precio real ni el cumplimiento de una norma.');
    doc.moveDown().text('Referencia consultada: '+row.referenceCatastral);
    doc.text('Superficie del ejercicio (m²): '+(row.data.surfaceM2??'Sin indicar'));
    const calc=row.calculations;
    for(const [label,n] of [['Comparación',calc.comparison?.indicatedValueEur],['Capitalización',calc.income?.indicatedValueEur],
      ['Coste',calc.cost?.indicatedValueEur],['Importe propuesto por el invitado',row.adoptedValueEur]]){
      doc.moveDown().text(label+' · '+(Number.isFinite(n)?n.toLocaleString('es-ES')+' EUR':'Faltan datos'));
    }
    doc.end();
  });
}

export async function practice(req,res,room,route){
  const {cases,market,analyses,reports}=room;
  const body=req.body||{};
  if(req.method!=='GET' && Buffer.byteLength(JSON.stringify(body))>65536) return res.sendStatus(413);
  if(['GET /market/sources','GET /market/statistics'].includes(route)) return res.json([]);
  const kind=req.path.split('/').at(-1);
  if(['/market/listings','/market/transactions'].includes(req.path)){
    if(req.method==='GET') return res.json(market.filter(r=>r.kind===kind &&
      ['provinceCode','cropGroup','irrigationType','status'].every(k=>!req.query[k]||req.query[k]===r[k])));
    if(req.method!=='POST') return res.sendStatus(403);
    if(market.length>=20) return limit(res);
    const landAreaHa=Number(body.landAreaHa),price=Number(body.priceEur);
    if(!positive(landAreaHa)||landAreaHa<.0001||!positive(price)) return invalid(res);
    const id=randomUUID();
    const item={id,kind,practice:true,sourceName:'Ejercicio ficticio',sourceReference:'SIM-'+id.slice(0,8),
      landAreaHa,provinceCode:'04',provinceName:'Almería (simulación)',municipalityName:'Municipio ficticio',
      cropGroup:'Práctica',status:'active',listingStatus:'Simulada',title:'Oferta ficticia',
      lastSeenAt:new Date(),transactionDate:new Date().toISOString().slice(0,10)};
    if(kind==='transactions') Object.assign(item,{priceEur:price,priceEurHa:price/landAreaHa});
    else Object.assign(item,{askingPriceEur:price,askingPriceEurHa:price/landAreaHa});
    market.push(item);
    return res.status(201).json(item);
  }
  if(route==='GET /valuations') return res.json([...cases.values()].map(({id,analysisId,referenceCatastral,status,updatedAt,adoptedValueEur})=>
    ({id,analysisId,referenceCatastral,status,updatedAt,adoptedValueEur,practice:true})));
  if(route==='POST /valuations'){
    const a=analyses.get(body.analysisId);
    if(!a) return res.sendStatus(404);
    const existing=[...cases.values()].find(c=>c.analysisId===a.id);
    if(existing) return res.json({id:existing.id});
    if(cases.size>=5) return limit(res);
    const id=randomUUID();
    cases.set(id,{id,analysisId:a.id,practice:true,referenceCatastral:a.reference_catastral,
      parcelReference:a.parcel_reference,status:'draft',updatedAt:new Date(),analysisData:{tipo_tasacion:'rural'},
      data:{surfaceM2:a.data.parcel?.areaM2??a.data.property?.landSurfaceM2??null},calculations:{},comparables:[]});
    return res.status(201).json({id});
  }
  const match=req.path.match(/^\/valuations\/([a-f0-9-]+)(\/report\.pdf)?$/);
  if(!match) return res.sendStatus(403);
  const row=cases.get(match[1]);
  if(!row) return res.sendStatus(404);
  if(match[2]){
    if(req.method!=='GET') return res.sendStatus(403);
    if(reports.size>=4) return limit(res);
    const id=randomUUID(),fileName='practica-'+id+'.pdf';
    const pdf=await worksheet(row);
    reports.set(id,{pdf,meta:{id,practice:true,reportType:'valuation',fileName,generatedAt:new Date(),
      entityId:row.id,referenceCatastral:row.referenceCatastral,byteLength:pdf.length}});
    return res.attachment(fileName).send(pdf);
  }
  if(req.method==='GET') return res.json(row);
  if(req.method!=='PUT') return res.sendStatus(403);
  try{Object.assign(row,recalculate(body),{updatedAt:new Date()});}
  catch{return invalid(res);}
  return res.json(row);
}
