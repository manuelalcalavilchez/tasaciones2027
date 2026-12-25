import PDFDocument from 'pdfkit';
import { OFFICIAL_SOURCE_RESOURCES, buildSigpacGraphicalPdfUrl } from '../source-documents.js';

const C = { ink: '#172A35', muted: '#63727B', teal: '#147D78', pale: '#EAF2F1', line: '#D9E2E4', white: '#FFFFFF', amber: '#A56A16' };
const fmt = (v, d=2) => v == null || v === '' ? '—' : new Intl.NumberFormat('es-ES',{minimumFractionDigits:0,maximumFractionDigits:d}).format(Number(v));
const eur = (v) => v == null || v === '' ? '—' : `${fmt(v)} €`;
function heading(doc, title, subtitle='') { doc.moveDown(.6).fillColor(C.teal).font('Helvetica-Bold').fontSize(9).text(title.toUpperCase(),{characterSpacing:1.2}); if(subtitle)doc.moveDown(.25).fillColor(C.muted).font('Helvetica').fontSize(8).text(subtitle); doc.moveDown(.4).strokeColor(C.line).moveTo(48,doc.y).lineTo(547,doc.y).stroke(); doc.moveDown(.7); }
function drawTable(doc, headers, rows, widths) { const x=48,w=widths.reduce((a,b)=>a+b,0);let y=doc.y;doc.save().fillColor(C.ink).rect(x,y,w,24).fill().restore();let cx=x;headers.forEach((h,i)=>{doc.fillColor(C.white).font('Helvetica-Bold').fontSize(7).text(h,cx+6,y+8,{width:widths[i]-10,ellipsis:true});cx+=widths[i];});y+=24;rows.forEach((row,index)=>{if(y+32>770){doc.addPage();y=55;}if(index%2===0)doc.save().fillColor('#F4F7F7').rect(x,y,w,32).fill().restore();cx=x;row.forEach((v,i)=>{doc.fillColor(C.ink).font('Helvetica').fontSize(7.5).text(String(v??'—'),cx+6,y+9,{width:widths[i]-10,height:22,ellipsis:true});cx+=widths[i];});y+=32;});doc.y=y+12;}
function footer(doc,n){doc.strokeColor(C.line).moveTo(48,774).lineTo(547,774).stroke();doc.fillColor(C.muted).font('Helvetica').fontSize(7).text('HOJA DE VALORACIÓN AGRARIA · DOCUMENTO DE TRABAJO CON TRAZABILIDAD DE EVIDENCIAS',48,782,{width:450,lineBreak:false});doc.text(String(n).padStart(2,'0'),520,782,{width:27,align:'right',lineBreak:false});}

export async function buildValuationPdf(row, comparables=[]) {
  const data=row.data||{}; const calc=row.calculations||{};
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:'A4',margin:48,bufferPages:true,info:{Title:`Hoja de valoración ${row.reference_catastral}`,Author:'Plataforma de análisis territorial',Subject:'Valoración económica documentada'}});
    const chunks=[];doc.on('data',c=>chunks.push(c));doc.on('error',reject);doc.on('end',()=>resolve(Buffer.concat(chunks)));
    const primary=row.analysis_data?.cadastralUnits?.[0]||{};
    const place=[primary.municipality,primary.province].filter(Boolean).join(' · ');
    const date=new Date().toLocaleString('es-ES',{dateStyle:'long',timeStyle:'short',timeZone:'Europe/Madrid'});
    doc.rect(0,0,595.28,245).fill(C.ink);
    doc.fillColor('#8ED4C9').font('Helvetica-Bold').fontSize(9).text('PLATAFORMA DE ANÁLISIS TERRITORIAL',48,48,{characterSpacing:1.5});
    doc.fillColor(C.white).font('Helvetica').fontSize(28).text('Hoja de valoración agraria',48,94);
    doc.fillColor('#D6E4E5').fontSize(11).text('Métodos, evidencias, hipótesis y conciliación profesional',48,137);
    doc.fillColor('#8ED4C9').font('Helvetica-Bold').fontSize(8).text('REFERENCIA CATASTRAL',48,190,{characterSpacing:1.2});
    doc.fillColor(C.white).fontSize(18).text(row.reference_catastral,48,205);
    doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(10).text(place||'Localización no disponible',48,275);
    doc.fillColor(C.muted).font('Helvetica').fontSize(8).text(`Generado el ${date} · Estado: ${String(row.status||'draft').toUpperCase()}`,48,294);
    doc.roundedRect(48,335,499,100,5).fill(C.pale);
    doc.fillColor(C.muted).font('Helvetica-Bold').fontSize(8).text('VALOR ADOPTADO (DECISIÓN MANUAL)',66,354);
    doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(25).text(eur(row.adopted_value_eur),66,376);
    doc.fillColor(C.muted).font('Helvetica').fontSize(8).text(`Método / justificación: ${row.adopted_method||'No consignado'}`,66,412,{width:455});
    doc.y=475;
    heading(doc,'Datos de partida','Superficie y parámetros económicos introducidos en la hoja.');
    drawTable(doc,['PARÁMETRO','VALOR','PARÁMETRO','VALOR'],[
      ['Superficie objeto',data.surfaceM2==null?'—':`${fmt(data.surfaceM2)} m²`,'Superficie agraria',data.surfaceM2==null?'—':`${fmt(Number(data.surfaceM2)/10000)} ha`],
      ['Renta anual arrendaticia',eur(data.annualRentEur),'Tasa capitalización',data.capitalizationRatePct==null?'—':`${fmt(data.capitalizationRatePct)} %`],
      ['Coste reposición',eur(data.replacementCostEur),'Coste mejoras',eur(data.improvementsCostEur)],
      ['Depreciación',data.depreciationPct==null?'—':`${fmt(data.depreciationPct)} %`,'Estado',String(row.status||'draft').toUpperCase()],
    ],[135,115,135,114]);
    const initial = row.analysis_data?.initialAssumptions || {};
    heading(doc,'Documentación y estado de las edificaciones','Datos declarados en la identificación inicial de la finca.');
    drawTable(doc,['ASPECTO','DECLARACIÓN','ASPECTO','DECLARACIÓN'],[
      ['Ámbito','Agrario / finca rústica','Finalidad',initial.finalidad || 'No indicada'],
      ['Estado constructivo',initial.estadoConstruccion || 'No indicado','Estado CEE',initial.estadoCee || 'No indicado'],
      ['Fecha registro CEE',initial.ceeFechaRegistro || 'No indicada','Calificación consumo / emisiones',[initial.ceeCalificacionEnergia,initial.ceeCalificacionEmisiones].filter(Boolean).join(' / ') || 'No indicadas'],
    ],[110,140,110,140]);
    doc.moveDown(.4).fillColor(C.amber).font('Helvetica').fontSize(7.5).text('Las declaraciones sobre el certificado de eficiencia energética y su registro no constituyen una verificación documental ni una consulta al registro autonómico por parte de la plataforma.',48,doc.y,{width:499,lineGap:3});
    doc.addPage();
    heading(doc,'Métodos y resultados','Los cálculos se limitan a los datos aportados y a las reglas expresadas en esta versión del motor.');
    const methodRows=[];
    if(calc.comparison)methodRows.push(['Comparación',`${calc.comparison.sampleCount} comparables verificados`,eur(calc.comparison.unitValueEurHa ?? (calc.comparison.unitValueEurM2==null?null:Number(calc.comparison.unitValueEurM2)*10000))+' / ha',eur(calc.comparison.indicatedValueEur)]);
    if(calc.income)methodRows.push(['Capitalización de renta arrendaticia',`${eur(calc.income.annualRentEur)} anuales · ${fmt(calc.income.capitalizationRatePct)} %`, '—',eur(calc.income.indicatedValueEur)]);
    if(calc.agrarianIncome)methodRows.push(['Renta neta agraria',`${calc.agrarianIncome.cropCount} cultivos · ${calc.agrarianIncome.campaignCount} campañas · ${eur(calc.agrarianIncome.netAnnualIncomeEur)} netos/año`,calc.agrarianIncome.capitalizationRatePct==null?'Sin tasa':`${fmt(calc.agrarianIncome.capitalizationRatePct)} %`,eur(calc.agrarianIncome.indicatedValueEur)]);
    if(calc.cost)methodRows.push(['Coste depreciado',`Reposición ${eur(calc.cost.replacementCostEur)} + mejoras ${eur(calc.cost.improvementsCostEur)}`,`Depreciación ${fmt(calc.cost.depreciationPct)} %`,eur(calc.cost.indicatedValueEur)]);
    if(methodRows.length)drawTable(doc,['MÉTODO','BASE / PARÁMETROS','INDICADOR','VALOR INDICADO'],methodRows,[105,170,105,119]);
    else doc.fillColor(C.muted).font('Helvetica').fontSize(9).text('No hay datos suficientes para obtener resultados mediante los métodos configurados.',48,doc.y,{width:499});
    const cropBudgets = Array.isArray(data.cropBudgets) ? data.cropBudgets : [];
    if (cropBudgets.length) {
      heading(doc,'Presupuestos agrarios por cultivo y campaña','Entradas aportadas por el técnico; solo las líneas marcadas como verificadas intervienen en el cálculo.');
      drawTable(doc,['CULTIVO','CAMPAÑA','HA','PRODUCCIÓN / HA','PRECIO / UNIDAD','COSTES / HA','AYUDAS / HA','FUENTE / ESTADO'],cropBudgets.map(item=>[
        item.cropName,item.campaign||'—',fmt(item.areaHa),`${fmt(item.productionPerHa)} ${item.productionUnit||''}`.trim(),`${eur(item.priceEurPerUnit)} / ${item.productionUnit||'unidad'}`,eur((Number(item.variableCostEurHa)||0)+(Number(item.fixedCostEurHa)||0)),eur(item.subsidyEurHa),`${item.source||'—'} · ${item.verified?'Marcada verificada':'No verificada'}`,
      ]),[65,48,32,62,62,55,52,123]);
      doc.moveDown(.25).fillColor(C.ink).font('Helvetica-Bold').fontSize(7.5).text('TRAZABILIDAD DE LAS FUENTES DE LOS PRESUPUESTOS');
      doc.moveDown(.25).fillColor(C.muted).font('Helvetica').fontSize(7.5).text(cropBudgets.map((item,index)=>`${index+1}. ${item.cropName} · ${item.campaign||'Sin campaña'} · ${item.verified?'Marcada verificada':'No verificada'} · Fuente: ${item.source||'No indicada'}`).join('\n'),{width:499,lineGap:2});
      if (calc.agrarianIncome) {
        heading(doc,'Renta neta media por campaña','La renta anual utilizada es la media aritmética de las campañas verificadas, no la suma de ejercicios distintos.');
        drawTable(doc,['CAMPAÑA','SUPERFICIE','INGRESOS','COSTES VARIABLES','COSTES FIJOS','AYUDAS','RENTA NETA'],calc.agrarianIncome.campaigns.map(item=>[item.campaign,`${fmt(item.areaHa)} ha`,eur(item.grossRevenueEur),eur(item.variableCostsEur),eur(item.fixedCostsEur),eur(item.subsidiesEur),eur(item.netAnnualIncomeEur)]),[58,64,76,80,68,66,87]);
        doc.moveDown(.35).fillColor(C.ink).font('Helvetica-Bold').fontSize(8).text(`Renta neta media anual: ${eur(calc.agrarianIncome.netAnnualIncomeEur)} · Valor capitalizado: ${eur(calc.agrarianIncome.indicatedValueEur)}`,48,doc.y,{width:499});
      }
      doc.moveDown(.35).fillColor(C.amber).font('Helvetica').fontSize(7.5).text('La marca «verificada» es una declaración del técnico. La plataforma no comprueba automáticamente cuadernos de explotación, facturas, rendimientos, precios, costes ni ayudas. SIGPAC y Catastro no se utilizan para inferirlos.',48,doc.y,{width:499,lineGap:3});
    }
    const subparcels=row.analysis_data?.subparcels||[];
    if(subparcels.length){
      heading(doc,'Subparcelas y aprovechamientos catastrales','Descripción catastral de partida; no acredita rendimientos ni explotación efectiva.');
      drawTable(doc,['CÓDIGO','CLASE / CULTIVO','INTENSIDAD','SUPERFICIE'],subparcels.map(x=>[x.code,[x.cadastralClassification,x.crop].filter(Boolean).join(' · '),x.productiveIntensity,`${fmt(x.surfaceM2)} m²`]),[60,220,95,124]);
    }
    heading(doc,'Comparables y evidencias','Los comparables no verificados se muestran como referencia documental, pero no intervienen en el cálculo por comparación.');
    if(comparables.length)drawTable(doc,['FUENTE / URL','FECHA','MUNICIPIO','SUPERFICIE','PRECIO','AJUSTE','ESTADO'],comparables.map(c=>[`${c.source}${c.source_url?' · '+c.source_url:''}`,c.transaction_date?new Date(c.transaction_date).toLocaleDateString('es-ES'):'—',c.municipality,`${fmt(c.surface_m2)} m²`,eur(c.price_eur),`${fmt(c.adjustment_pct)} %`,c.verified?'Verificado':'No verificado']),[135,48,75,65,68,48,56]);
    else doc.fillColor(C.muted).font('Helvetica').fontSize(8).text('No se han incorporado comparables.',48,doc.y);
    doc.addPage();
    heading(doc,'Hipótesis, trazabilidad y revisión');
    doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(8).text('CULTIVOS Y APROVECHAMIENTOS');
    doc.moveDown(.35).fillColor(C.muted).font('Helvetica').fontSize(8).text(data.cultivationNotes||'No se han consignado rendimientos o datos económicos de cultivos. La información catastral de subparcelas se conserva en el análisis vinculado.',{width:499,lineGap:3});
    doc.moveDown(.8).fillColor(C.ink).font('Helvetica-Bold').fontSize(8).text('MEJORAS E INSTALACIONES');
    doc.moveDown(.35).fillColor(C.muted).font('Helvetica').fontSize(8).text(data.improvementsDescription||'No se han descrito mejoras o instalaciones adicionales.',{width:499,lineGap:3});
    doc.moveDown(.8).fillColor(C.ink).font('Helvetica-Bold').fontSize(8).text('RESERVAS Y AFECCIONES');
    doc.moveDown(.35).fillColor(C.muted).font('Helvetica').fontSize(8).text(data.reservesNotes||'No se han consignado reservas o afecciones adicionales.',{width:499,lineGap:3});
    doc.moveDown(.8).fillColor(C.ink).font('Helvetica-Bold').fontSize(8).text('OBSERVACIONES Y LIMITACIONES');
    doc.moveDown(.35).fillColor(C.muted).font('Helvetica').fontSize(9).text(data.assumptions||'No se han consignado hipótesis ni observaciones adicionales.',{width:499,lineGap:4});
    doc.moveDown(1.2);
    doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(8).text('REGLAS DE CÁLCULO');
    doc.moveDown(.35).fillColor(C.muted).font('Helvetica').fontSize(8).text('Comparación: media simple de los precios unitarios de comparables marcados como verificados, tras aplicar el ajuste porcentual declarado; se expresa también en €/ha. Renta neta agraria: ingresos más ayudas menos costes por campaña; se utiliza la media de campañas verificadas y solo se capitaliza con renta positiva y tasa declarada. Capitalización arrendaticia: renta anual / tasa de capitalización. Coste: (coste de reposición + coste de mejoras) × (1 − depreciación). Los resultados no incluyen parámetros implícitos ni coeficientes automáticos.',{width:499,lineGap:4});
    doc.moveDown(1.2);
    doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(8).text('ALCANCE');
    doc.moveDown(.35).fillColor(C.muted).font('Helvetica').fontSize(8).text('Este documento es una hoja de cálculo y documentación técnica. No constituye una tasación homologada ni certificación administrativa. La aplicación no verifica la realidad de los precios, transacciones, rentas o costes aportados. El valor adoptado es una decisión manual que debe ser justificada y revisada por un técnico competente. La referencia catastral por sí sola no determina el valor de mercado.',{width:499,lineGap:4});
    doc.addPage();
    heading(doc,'Documentación original y fuentes oficiales','Anexos documentales conservados y enlaces a los organismos emisores.');
    const sourceDocuments = Array.isArray(row.analysis_data?.sourceDocuments) ? row.analysis_data.sourceDocuments : [];
    if (sourceDocuments.length) {
      for (const item of sourceDocuments) {
        doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(8).text(item.title || item.fileName || 'Documento de fuente', { width: 499 });
        doc.moveDown(.15).fillColor(C.amber).font('Helvetica-Bold').fontSize(7).text(item.documentKind === 'official_original' ? 'ORIGINAL OFICIAL CONSERVADO' : 'EXTRACTO TÉCNICO DERIVADO · NO ES EL ORIGINAL OFICIAL', { width: 499 });
        doc.moveDown(.15).fillColor(C.muted).font('Helvetica').fontSize(7).text(`${item.sourceName || 'Fuente no indicada'} · ${item.fileName || 'archivo no disponible'} · ${item.byteLength == null ? 'tamaño no disponible' : `${fmt(item.byteLength)} bytes`}`, { width: 499 });
        if (item.sha256) doc.moveDown(.1).text(`SHA-256: ${item.sha256}`, { width: 499 });
        if (item.campaign) doc.moveDown(.1).text(`Campana: ${item.campaign}${item.datasetDate ? ' | Fecha de distribucion: ' + item.datasetDate : ''}`, { width: 499 });
        if (item.license || item.attribution) doc.moveDown(.1).text([item.license, item.attribution].filter(Boolean).join(' | '), { width: 499 });
        const sourceLink = item.documentKind === 'official_original' ? item.sourceUrl : item.officialUrl;
        if (sourceLink) doc.moveDown(.1).fillColor(C.teal).text(item.documentKind === 'official_original' ? 'Descargar original oficial FEGA' : 'Abrir portal oficial de la fuente', { link: sourceLink, underline: true, width: 499 });
        doc.moveDown(.45);
      }
    } else {
      doc.fillColor(C.muted).font('Helvetica').fontSize(8).text('No se ha conservado un extracto SIGPAC descargable para este análisis.', { width: 499 });
    }
    for (const warning of (row.analysis_data?.sourceDocumentWarnings || [])) {
      doc.moveDown(.2).fillColor(C.amber).font('Helvetica').fontSize(7).text(warning, { width: 499 });
    }
    const graphicalPdfLinks = [...new Set((Array.isArray(row.analysis_data?.sigpac?.recintos) ? row.analysis_data.sigpac.recintos : []).map(item => item.sigpacReference).filter(Boolean))]
      .map(reference => ({ reference, url: buildSigpacGraphicalPdfUrl(reference) }))
      .filter(item => item.url);
    if (graphicalPdfLinks.length) {
      doc.moveDown(.3).fillColor(C.ink).font('Helvetica-Bold').fontSize(8).text('SALIDAS GRÁFICAS OFICIALES SIGPAC (PDF)', { width: 499 });
      doc.moveDown(.12).fillColor(C.muted).font('Helvetica').fontSize(7).text('El FEGA genera la salida gráfica y alfanumérica oficial de cada recinto al abrir el enlace. El PDF procede directamente del servicio SIGPAC.', { width: 499, lineGap: 2 });
      for (const item of graphicalPdfLinks.slice(0, 40)) {
        doc.moveDown(.1).fillColor(C.ink).font('Helvetica-Bold').fontSize(7).text(`Recinto ${item.reference}`, { width: 499 });
        doc.fillColor(C.teal).font('Helvetica').fontSize(7).text('Generar / descargar salida gráfica oficial en PDF', { link: item.url, underline: true, width: 499 });
      }
      if (graphicalPdfLinks.length > 40) doc.moveDown(.12).fillColor(C.muted).font('Helvetica').fontSize(7).text(`Se muestran 40 de ${graphicalPdfLinks.length} recintos.`, { width: 499 });
    }
    doc.moveDown(.3).fillColor(C.ink).font('Helvetica-Bold').fontSize(8).text('PORTALES Y DESCARGAS OFICIALES');
    doc.moveDown(.2);
    for (const resource of OFFICIAL_SOURCE_RESOURCES) {
      doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(7).text(`${resource.category} · ${resource.title}`, { width: 499 });
      doc.moveDown(.08).fillColor(C.teal).font('Helvetica').fontSize(6.5).text(resource.url, { link: resource.url, underline: true, width: 499 });
      doc.moveDown(.08).fillColor(C.muted).font('Helvetica').fontSize(6.5).text(`${resource.publisher} · ${resource.note}`, { width: 499, lineGap: 1 });
      doc.moveDown(.3);
    }
    doc.moveDown(.3).fillColor(C.amber).font('Helvetica-Bold').fontSize(7).text('AUTENTICIDAD', { width: 499 });
    doc.moveDown(.15).fillColor(C.muted).font('Helvetica').fontSize(7).text('Un extracto GeoJSON generado por la plataforma no es un original oficial ni una certificación. SIGPAC publica principalmente cartografía y datos geográficos por campaña; la consulta descriptiva y gráfica libre de Catastro no es una certificación. Las certificaciones protegidas solo pueden obtenerse por los canales autorizados.', { width: 499, lineGap: 2 });
    const range=doc.bufferedPageRange();for(let i=0;i<range.count;i++){doc.switchToPage(i);footer(doc,i+1);}doc.end();
  });
}
