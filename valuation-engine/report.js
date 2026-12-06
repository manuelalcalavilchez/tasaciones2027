import PDFDocument from 'pdfkit';
import { OFFICIAL_SOURCE_RESOURCES, buildSigpacGraphicalPdfUrl } from '../source-documents.js';
import { fetchPnoaMap, fetchIgnRasterMap, fetchCadastralMap } from '../cadastre.js';
import { drawMapOverlay } from '../report.js';

const C = { ink: '#172A35', muted: '#63727B', teal: '#147D78', pale: '#EAF2F1', line: '#D9E2E4', white: '#FFFFFF', amber: '#A56A16' };
const fmt = (v, d=2) => v == null || v === '' ? '—' : new Intl.NumberFormat('es-ES',{minimumFractionDigits:0,maximumFractionDigits:d}).format(Number(v));
const eur = (v) => v == null || v === '' ? '—' : `${fmt(v)} €`;
function heading(doc, title, subtitle='') { if (Array.isArray(doc._reportSections)) doc._reportSections.push({ title, page: doc.bufferedPageRange().count }); doc.moveDown(.6).fillColor(C.teal).font('Helvetica-Bold').fontSize(9).text(title.toUpperCase(),{characterSpacing:1.2}); if(subtitle)doc.moveDown(.25).fillColor(C.muted).font('Helvetica').fontSize(8).text(subtitle); doc.moveDown(.4).strokeColor(C.line).moveTo(48,doc.y).lineTo(547,doc.y).stroke(); doc.moveDown(.7); }
function drawTable(doc, headers, rows, widths) { const x=48,w=widths.reduce((a,b)=>a+b,0);let y=doc.y;doc.save().fillColor(C.ink).rect(x,y,w,24).fill().restore();let cx=x;headers.forEach((h,i)=>{doc.fillColor(C.white).font('Helvetica-Bold').fontSize(7).text(h,cx+6,y+8,{width:widths[i]-10,ellipsis:true});cx+=widths[i];});y+=24;rows.forEach((row,index)=>{if(y+32>770){doc.addPage();y=55;}if(index%2===0)doc.save().fillColor('#F4F7F7').rect(x,y,w,32).fill().restore();cx=x;row.forEach((v,i)=>{doc.fillColor(C.ink).font('Helvetica').fontSize(7.5).text(String(v??'—'),cx+6,y+9,{width:widths[i]-10,height:22,ellipsis:true});cx+=widths[i];});y+=32;});doc.y=y+12;}
function drawMapFurniture(doc,map,box){
  const [minX,,maxX]=map.bbox;
  const extent=Math.max(1,maxX-minX);
  const metresPerMm=extent/(box.width*25.4/72);
  const targetMetres=metresPerMm>0.8?100:25;
  const barWidth=Math.max(24,Math.min(box.width*.28,targetMetres/metresPerMm*72/25.4));
  const bx=box.x+14,by=box.y+box.height-18;
  doc.save().lineWidth(2).strokeColor('#172A35').moveTo(bx,by).lineTo(bx+barWidth,by).stroke();
  doc.moveTo(bx,by-4).lineTo(bx,by+3).moveTo(bx+barWidth,by-4).lineTo(bx+barWidth,by+3).stroke();
  doc.fillColor('#172A35').font('Helvetica-Bold').fontSize(7).text(`${targetMetres} m`,bx,by-14,{width:barWidth+18});
  const nx=box.x+box.width-22,ny=box.y+24;
  doc.moveTo(nx,ny+22).lineTo(nx,ny).lineTo(nx-5,ny+8).moveTo(nx,ny).lineTo(nx+5,ny+8).stroke();
  doc.font('Helvetica-Bold').fontSize(8).text('N',nx-4,ny+25,{width:10,align:'center'});
  doc.restore();
}

function footer(doc,n){doc.strokeColor(C.line).moveTo(48,774).lineTo(547,774).stroke();doc.fillColor(C.muted).font('Helvetica').fontSize(7).text('HOJA DE VALORACIÓN AGRARIA · DOCUMENTO DE TRABAJO CON TRAZABILIDAD DE EVIDENCIAS',48,782,{width:450,lineBreak:false});doc.text(String(n).padStart(2,'0'),520,782,{width:27,align:'right',lineBreak:false});}

export async function buildValuationPdf(row, comparables=[]) {
  const data=row.data||{}; const calc=row.calculations||{};
  const geometry = row.geometry_geojson || row.analysis_data?.geometry || row.analysis_data?.geometry_geojson || null;
  let orthoMap=null, situationMap=null, cadastralMap=null;
  if (geometry) {
    try { orthoMap=await fetchPnoaMap(geometry); } catch {}
    try { situationMap=await fetchIgnRasterMap(geometry); } catch {}
    try { cadastralMap=await fetchCadastralMap(geometry); } catch {}
  }
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:'A4',margin:48,bufferPages:true,info:{Title:`Hoja de valoración ${row.reference_catastral}`,Author:'Plataforma de análisis territorial',Subject:'Valoración económica documentada'}});
    const chunks=[];doc._reportSections=[];doc.on('data',c=>chunks.push(c));doc.on('error',reject);doc.on('end',()=>resolve(Buffer.concat(chunks)));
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
    doc.fillColor(C.muted).font('Helvetica-Bold').fontSize(8).text('VALOR CALCULADO · ARTÍCULO 49 ECO/805/2003',66,354);
    const article49Value = calc.ruralArticle49?.article49?.totalValueEur;
    doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(25).text(article49Value == null ? 'NO CALCULABLE' : eur(article49Value),66,376);
    doc.fillColor(C.muted).font('Helvetica').fontSize(8).text(calc.ruralArticle49?.status === 'incomplete' ? 'Cálculo bloqueado: consulta los requisitos pendientes en el informe.' : 'Cálculo automático pendiente de revisión profesional. El valor adoptado no se firma automáticamente.',66,412,{width:455});
    doc.addPage();
    doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(18).text('Índice del informe y anexos',48,62,{width:499});
    doc.fillColor(C.muted).font('Helvetica').fontSize(8).text('Apartados y páginas del informe técnico de trabajo.',48,91,{width:499});
    doc.addPage();
    doc.y=55;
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
    heading(doc,'Indicadores complementarios (no integrados en el artículo 49)','Estos indicadores históricos se muestran solo como apoyo y no forman parte del valor de tasación de la tierra ni del total del artículo 49.');
    const methodRows=[];
    if(calc.comparison)methodRows.push(['Comparación general complementaria',`${calc.comparison.sampleCount} comparables verificados`,eur(calc.comparison.unitValueEurHa ?? (calc.comparison.unitValueEurM2==null?null:Number(calc.comparison.unitValueEurM2)*10000))+' / ha',eur(calc.comparison.indicatedValueEur)]);
    // Legacy rent-capitalization indicator is retained only as a reference, never as the Article 49 land value.
    if(calc.agrarianIncome)methodRows.push(['Renta neta agraria complementaria',`${calc.agrarianIncome.cropCount} cultivos · ${calc.agrarianIncome.campaignCount} campañas · ${eur(calc.agrarianIncome.netAnnualIncomeEur)} netos/año`,calc.agrarianIncome.capitalizationRatePct==null?'Sin tasa':`${fmt(calc.agrarianIncome.capitalizationRatePct)} %`,eur(calc.agrarianIncome.indicatedValueEur)]);
    // Generic cost output is not added to the Article 49 total; building components are handled separately.
    if(methodRows.length)drawTable(doc,['MÉTODO','BASE / PARÁMETROS','INDICADOR','VALOR INDICADO'],methodRows,[105,170,105,119]);
    else doc.fillColor(C.muted).font('Helvetica').fontSize(9).text('No hay datos suficientes para obtener resultados mediante los métodos configurados.',48,doc.y,{width:499});
    const rural = calc.ruralArticle49;
    if (rural) {
      doc.addPage();
      heading(doc, 'Valoración de finca rústica · artículo 49', 'Estructura de cálculo conforme a la Sección 3.ª de la Orden ECO/805/2003.');
      const stateLabel = rural.status === 'incomplete' ? 'INCOMPLETA · NO SE EMITE VALOR CONFORME' : 'CÁLCULO REALIZADO · PENDIENTE DE REVISIÓN PROFESIONAL';
      doc.fillColor(rural.status === 'incomplete' ? C.amber : C.teal).font('Helvetica-Bold').fontSize(10).text(stateLabel, 48, doc.y, { width: 499 });
      doc.moveDown(.6);
      drawTable(doc, ['COMPONENTE ART. 49', 'VALOR'], [
        ['a) Tierra: menor entre comparación y actualización', eur(rural.article49.landValueEur)],
        ['b) Otras explotaciones económicas (máx. VRN)', eur(rural.article49.otherEconomicBuildingsValueEur)],
        ['c) Otros edificios (método según finalidad)', eur(rural.article49.otherBuildingsValueEur)],
        ['TOTAL ARTÍCULO 49', eur(rural.article49.totalValueEur)],
      ], [345, 154]);
      const rp = data.ruralProfile || {};
      heading(doc, 'Identificación, superficies, explotación y documentación', 'Contenido específico de finca rústica · artículos 67 a 73 y 78.');
      drawTable(doc, ['DATO', 'INFORMACIÓN DOCUMENTADA', 'DATO', 'INFORMACIÓN DOCUMENTADA'], [
        ['Cliente / finalidad', `${rp.clientName || '—'} · ${initial.finalidad || '—'}`, 'Nivel II / clasificación', `${rp.urbanisticLevel || '—'} · ${rp.landClassification || '—'} · ${rp.protectionRegime || '—'}`],
        ['Paraje / finca registral', rp.placeAndRegistryName || '—', 'Visita / inspector', `${rp.inspectionDate || '—'} · ${rp.inspectorName || '—'}`],
        ['Superficie comprobada', `${fmt(rp.surfaceCheckedM2)} m² · ${rp.surfaceCheckMethod || '—'}`, 'Superficie Catastro / Registro', `${fmt(rp.cadastreSurfaceM2)} / ${fmt(rp.registrySurfaceM2)} m²`],
        ['Régimen explotación', rp.exploitationRegime || '—', 'Ocupación / tenencia', `${rp.occupancyStatus || '—'} · ${rp.occupancyTitle || '—'}`],
        ['Procedencia del agua', rp.waterSource || '—', 'Caudal / calidad', `${rp.waterFlow || '—'} · ${rp.waterQuality || '—'}`],
        ['Extracción / distribución', rp.extractionAndDistribution || '—', 'Infraestructuras', rp.infrastructure || '—'],
        ['Rotaciones / características', `${rp.rotationSystem || '—'} · ${rp.specialCharacteristics || '—'}`, 'Entorno / mercado', `${rp.environmentDescription || '—'} · ${rp.marketAnalysis || '—'}`],
        ['Suelo / clase agrológica', `${rp.soilTexture || '—'} · ${rp.soilDepth || '—'} · ${rp.agrologicalClass || '—'}`, 'Pedregosidad / salinidad / pendiente', `${rp.stoniness || '—'} · ${rp.salinity || '—'} · ${rp.slope || '—'}`],
      ], [105, 145, 105, 144]);
      doc.moveDown(.4).fillColor(C.muted).font('Helvetica').fontSize(7.5).text(`Documentación registral: ${rp.documentsRegistry || 'No identificada'} · expedición ${rp.documentsRegistryDate || '—'}\nDocumentación catastral: ${rp.documentsCadastre || 'No identificada'} · obtención ${rp.documentsCadastreDate || '—'}\nDocumento gráfico catastral: ${rp.documentsCadastralGraphic || 'No identificado'}\nPlano a escala / croquis acotado: ${rp.scaledPlanOrSketch || 'No identificado'}\nRégimen de explotación: ${rp.exploitationDocuments || 'No identificado'}\nRendimiento: ${rp.documentsYield || 'No identificado'}\nDerecho de riego: ${rp.documentsWaterRight || rp.waterRightDocument || 'No identificado'}\nBalance y cuentas últimos tres años: ${rp.accountsLast3Years || 'No identificados'}\nEntorno rural: ${rp.environmentDescription || 'No descrito'}\nAnálisis de mercado: ${rp.marketAnalysis || 'No descrito'}\nEvolución del mercado: ${rp.marketTrendEvidence || 'No identificada'}\nCiclo de precios: ${rp.marketCycleAnalysis || 'No analizado'}\nHomogeneización: ${rp.comparisonHomogenizationMethod || 'No indicada'} · ${rp.comparisonHomogenizationJustification || 'No justificada'}\nRotaciones: ${rp.rotationSystem || 'No descritas'}\nCaracterísticas especiales: ${rp.specialCharacteristics || 'No descritas'}`, { width: 499, lineGap: 2 });
      heading(doc, 'Artículo 49.a · Valoración de la tierra', 'La comparación se desglosa por clases de tierra y la actualización por flujos operativos y reversión.');
      drawTable(doc, ['CLASE', 'USO', 'RÉGIMEN', 'HA', 'TESTIGOS', '€/HA', 'VALOR'], (rural.land.classes || []).map(x => [x.className, x.use, x.irrigationType, fmt(x.areaHa), String(x.comparableCount), eur(x.unitValueEurHa), eur(x.indicatedValueEur)]), [75, 88, 55, 42, 48, 85, 106]);
      for (const landClass of (rural.land.classes || [])) {
        const evidence = landClass.comparables || [];
        if (evidence.length) {
          heading(doc, `Testigos de mercado · ${landClass.className}`, 'Fuente, fecha, municipio, superficie, precio contado, visita y homogeneización utilizados para el valor unitario.');
          drawTable(doc, ['FUENTE / REF.', 'FECHA / UBIC.', 'TIPO / VISITA', 'HA', 'OFERTA', 'NETO CONTADO', 'DESC. / COSTES', 'AJUSTE / MOTIVO', '€/HA'], evidence.map(x => [`${x.source} · ${x.reference}`, `${x.date} · ${x.province}/${x.municipality}`, `${x.priceType} · ${x.visitStatus}`, fmt(x.areaHa), eur(x.offeredPriceEur), eur(x.priceEur), `${fmt(x.negotiationDiscountPct)} % · ${eur(x.brokerageEur)} · ${eur(x.otherAdjustmentsEur)}`, `${fmt(x.adjustmentPct)} % · ${x.adjustmentNotes}`, eur(x.adjustedEurHa)]), [62, 60, 55, 30, 48, 55, 68, 80, 41]);
        }
      }
      drawTable(doc, ['ACTUALIZACIÓN', 'IMPORTE'], [
        ['Valor actual de los flujos operativos', eur(rural.land.presentValueOfFlowsEur)],
        ['Valor actual de reversión', eur(rural.land.presentValueOfReversionEur)],
        ['Tipo nominal / tipo libre de riesgo', `${fmt(rural.land.nominalDiscountRatePct)} % / ${fmt(rural.land.riskFreeRatePct)} % · vencimiento ${fmt(rural.land.riskFreeRateMaturityYears,0)} años · media ${fmt(rural.land.riskFreeRatePeriodMonths,0)} meses`],
        ['Inflación esperada / tipo real derivado', `${fmt(rural.land.expectedInflationPct)} % / ${fmt(rural.land.derivedRealRatePct)} %`],
        ['Base de los flujos / tipo aplicado', `${rural.land.discountRateType || '—'} · ${fmt(rural.land.discountRatePct)} %`],
        ['Fuente y justificación del tipo', `${data.riskFreeRateSource || 'No indicada'} · ${data.discountRateSource || 'No indicada'}`],
        ['Valor actualizado de la explotación', eur(rural.land.updatedExploitationValueEur)],
      ], [345, 154]);
      if ((rural.land.cashFlows || []).length) drawTable(doc, ['AÑO', 'FLUJO OPERATIVO NETO', 'FUENTE'], rural.land.cashFlows.map(x => [String(x.year), eur(x.netOperatingCashFlowEur), x.source]), [70, 160, 269]);
      heading(doc, 'Edificios e instalaciones · artículos 49.b y 49.c', 'Se separan las instalaciones no agrarias y los demás edificios. Las instalaciones agrarias necesarias quedan integradas en el componente tierra y no se suman de nuevo.');
      if ((rural.buildings.assets || []).length) {
        drawTable(doc, ['ELEMENTO', 'TIPO / TRATAMIENTO', 'MÉTODO', 'VRB', 'DEP. FÍSICA', 'DEP. FUNCIONAL', 'VRN', 'VALOR'], rural.buildings.assets.map(x => [x.name, `${x.category} · ${x.treatment}`, x.valuationMethod === 'coste_explotacion' ? 'Coste / explotación' : x.valuationMethod || 'Incluida en tierra', eur(x.replacementGrossEur), eur(x.physicalDepreciationEur), eur(x.functionalDepreciationEur), eur(x.replacementNetEur), eur(x.adoptedValueEur)]), [62, 85, 55, 55, 58, 60, 55, 40]);
        drawTable(doc, ['SUPERFICIE', 'DESCRIPCIÓN', 'ADECUACIÓN', 'ANTIGÜEDAD', 'VIDA ÚTIL', 'CONSERVACIÓN', 'USO'], rural.buildings.assets.map(x => [`${fmt(x.areaM2)} m²`, x.constructionDescription, x.adequacySufficiency, `${fmt(x.antiquityYears,0)} años`, `${fmt(x.usefulLifeYears,0)} años`, x.conservationState, x.use]), [55, 95, 78, 60, 55, 75, 52]);
      }
      else doc.fillColor(C.muted).font('Helvetica').fontSize(8).text('No se han declarado edificios o instalaciones. Debe constar la confirmación del inventario.', 48, doc.y, { width: 499 });
      doc.moveDown(.4).fillColor(C.muted).font('Helvetica').fontSize(7.5).text(`Inspección: ${rp.inspectionDate || 'No indicada'} · ${rp.inspectorName || 'Inspector no identificado'} (${rp.inspectorQualification || 'Titulación no indicada'}). Responsable que suscribe: ${rp.signatoryName || 'No identificado'} (${rp.signatoryQualification || 'Cargo/titulación no indicada'}).`, { width: 499, lineGap: 2 });
      heading(doc, 'Control de suficiencia documental y metodológica');
      if (rural.blockers.length) {
        doc.fillColor(C.amber).font('Helvetica-Bold').fontSize(8).text('BLOQUEOS · NO DEBE PRESENTARSE COMO TASACIÓN CONFORME', 48, doc.y, { width: 499 });
        doc.moveDown(.3).fillColor(C.ink).font('Helvetica').fontSize(8).text(rural.blockers.map((x,i)=>`${i+1}. ${x}`).join('\n'), { width: 499, lineGap: 3 });
      } else {
        doc.fillColor(C.teal).font('Helvetica-Bold').fontSize(8).text('No hay bloqueos automáticos en los datos aportados. El cálculo sigue pendiente de comprobación documental, inspección y revisión profesional.', 48, doc.y, { width: 499 });
      }
      if (rural.warnings.length) {
        doc.moveDown(.6).fillColor(C.amber).font('Helvetica-Bold').fontSize(8).text('ADVERTENCIAS', 48, doc.y, { width: 499 });
        doc.moveDown(.25).fillColor(C.muted).font('Helvetica').fontSize(7.5).text(rural.warnings.map((x,i)=>`${i+1}. ${x}`).join('\n'), { width: 499, lineGap: 2 });
      }
      doc.moveDown(.7).fillColor(C.muted).font('Helvetica').fontSize(7.5).text('El programa no es una sociedad de tasación homologada ni certifica por sí mismo la suficiencia de los documentos, la autenticidad de testigos, la inspección física, los derechos de agua o la adecuación jurídica del inmueble. La marca de verificación corresponde al técnico responsable. La aplicación del método y la firma del informe requieren revisión profesional y cumplimiento íntegro de la normativa aplicable.', { width: 499, lineGap: 3 });
    }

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
    heading(doc, 'Conciliación y decisión profesional');
    drawTable(doc, ['CONCEPTO', 'VALOR / JUSTIFICACIÓN'], [
      ['Valor calculado por el artículo 49', eur(calc.ruralArticle49?.article49?.totalValueEur)],
      ['Valor adoptado manualmente', eur(row.adopted_value_eur)],
      ['Método y justificación de la decisión', row.adopted_method || 'No consignada'],
      ['Estado del control automático', calc.ruralArticle49?.status === 'incomplete' ? 'INCOMPLETO · no presentar como conforme' : 'Pendiente de revisión profesional'],
    ], [210, 289]);
    doc.moveDown(.5).fillColor(C.amber).font('Helvetica').fontSize(8).text('La decisión profesional debe explicar cualquier diferencia entre el resultado calculado y el valor adoptado, así como la suficiencia de las fuentes, las hipótesis, los condicionantes y las advertencias.', { width: 499, lineGap: 3 });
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
    doc.moveDown(.35).fillColor(C.muted).font('Helvetica').fontSize(8).text('Artículo 49.a: se calcula por clases de tierra el valor de comparación en €/ha con los testigos y ajustes documentados, y el valor actualizado de la explotación mediante el valor actual de los flujos operativos y del valor de reversión; se adopta el menor. Artículo 49.b: cada edificio/instalación de otra explotación se incorpora por el menor entre su valor indicado y su valor de reemplazamiento neto (coste bruto menos depreciaciones física y funcional). Artículo 49.c: otros edificios se valoran separadamente según el artículo aplicable a la finalidad. Los indicadores de comparación genérica, presupuestos de cultivo, rentas arrendaticias y coste depreciado que aparecen en otros apartados son complementarios y no se suman al total del artículo 49.',{width:499,lineGap:4});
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
    const maps = [
      { title:'Ortofotografía PNOA y perímetro catastral', map:orthoMap, source:'PNOA · IGN/CNIG · ortofotografía aérea' },
      { title:'Plano de situación y emplazamiento', map:situationMap, source:'IGN/CNIG · Mapa Topográfico Nacional raster' },
      { title:'Plano de cartografía catastral', map:cadastralMap, source:'Dirección General del Catastro · servicio WMS' },
    ];
    for (const item of maps) {
      if (!item.map?.buffer || !geometry) continue;
      doc.addPage();
      heading(doc, item.title, 'Anexo gráfico de identificación. Contorno de la geometría consultada sobre la cartografía oficial disponible.');
      const box={x:48,y:doc.y,width:499,height:420};
      doc.image(item.map.buffer,box.x,box.y,{width:box.width,height:box.height});
      drawMapOverlay(doc,item.map,geometry,[box.x,box.y,box.width,box.height]);
      drawMapFurniture(doc,item.map,box);
      doc.y=box.y+box.height+16;
      doc.fillColor(C.muted).font('Helvetica').fontSize(8).text(`Fuente: ${item.source}. Fecha de consulta: ${date}.`,48,doc.y,{width:499});
      doc.moveDown(.4).fillColor(C.amber).font('Helvetica').fontSize(7.5).text('Representación cartográfica de consulta. No sustituye a la certificación catastral, plano acotado ni levantamiento topográfico. Debe comprobarse la correspondencia con la realidad material.',{width:499,lineGap:2});
    }
    const range=doc.bufferedPageRange();
    doc.switchToPage(1);
    let indexY=126;
    for (const entry of doc._reportSections.slice(0,34)) {
      if (indexY > 755) break;
      doc.fillColor(C.ink).font('Helvetica').fontSize(8).text(entry.title,48,indexY,{width:430,ellipsis:true,lineBreak:false});
      doc.fillColor(C.teal).font('Helvetica-Bold').fontSize(8).text(String(entry.page),500,indexY,{width:47,align:'right',lineBreak:false});
      doc.save().strokeColor(C.line).lineWidth(.35).dash(1,2).moveTo(48,indexY+12).lineTo(547,indexY+12).stroke().restore();
      indexY+=18;
    }
    doc.fillColor(C.muted).font('Helvetica').fontSize(7).text('Documento técnico de trabajo. No constituye por sí mismo una tasación homologada ni un certificado emitido por entidad tasadora.',48,765,{width:499});
    for(let i=0;i<range.count;i++){doc.switchToPage(i);footer(doc,i+1);}doc.end();
  });
}
