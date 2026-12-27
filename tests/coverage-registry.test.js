// Test de cobertura territorial (ESM; importa la copia backend .cjs)
import assert from 'node:assert/strict';
import c from '../coverage-registry.cjs';
// Registro completo 17 CCAA + Ceuta + Melilla, sin duplicados
assert.equal(c.TERRITORIES.length,19);
assert.equal(new Set(c.TERRITORIES.map(t=>t.id)).size,19);
assert.equal(Object.keys(c.PROVINCES).length,52);
// Muestras: Murcia, Valladolid, Galicia, Canarias, Baleares, Ceuta, Melilla
assert.equal(c.resolveTerritory('30030A04400047').territory.id,'murcia');
assert.equal(c.resolveTerritory('47173A01900561').territory.id,'castilla_y_leon');
assert.equal(c.resolveTerritory({provinceCode:'15'}).territory.id,'galicia');
assert.equal(c.resolveTerritory({provinceCode:'35'}).insular,true);
assert.equal(c.resolveTerritory({provinceCode:'07'}).territory.id,'baleares');
assert.equal(c.resolveTerritory({provinceCode:'51'}).territory.id,'ceuta');
assert.equal(c.resolveTerritory({provinceCode:'52'}).territory.id,'melilla');
// Forales: mensaje claro y fuente foral, catastro estatal no conectado
for(const code of ['01','20','31','48']){
  const r=c.buildCoverageReport({provinceCode:code});
  assert.equal(r.resolved.cadastralRegime,'foral');
  const cat=r.checks.find(x=>x.id==='catastro_parcela');
  assert.equal(cat.status,'oficial_disponible_no_conectada');
  assert.equal(cat.outcome,'no_comprobada');
  assert.ok(cat.source.url.startsWith('https://'));
}
// Ninguna capa no conectada puede dar «sin afección», aunque se pase un resultado
const murcia=c.buildCoverageReport('30030A04400047',{
  murcia_planeamiento_autonomico:{outcome:'sin_afeccion'},
  planeamiento_siu:{outcome:'sin_afeccion'},
  sigpac:{outcome:'sin_afeccion',checkedAt:'2026-12-25'},
});
assert.equal(murcia.checks.find(x=>x.id==='murcia_planeamiento_autonomico').outcome,'no_comprobada');
assert.equal(murcia.checks.find(x=>x.id==='planeamiento_siu').outcome,'no_comprobada');
assert.equal(murcia.checks.find(x=>x.id==='sigpac').outcome,'comprobada_sin_afeccion');
// Costas no aplica en interior, sí queda no comprobada en costa
assert.equal(c.buildCoverageReport({provinceCode:'47'}).checks.find(x=>x.id.endsWith('_costas')).outcome,'no_aplica');
assert.equal(murcia.checks.find(x=>x.id==='murcia_costas').outcome,'no_comprobada');
// Render UI/PDF contiene cobertura, estados y aviso
const html=c.renderCoverageHtml(murcia); const text=c.renderCoverageText(murcia);
for(const s of ['Cobertura territorial','No comprobada','No significa','Región de Murcia']) assert.ok(html.includes(s)||text.includes(s),s);
assert.ok(!text.includes('sin afección en la capa consultada. Fuente: IDERM'));
console.log('coverage-registry: OK', {territories:c.TERRITORIES.length, provinces:Object.keys(c.PROVINCES).length, murciaSummary:murcia.summary});
