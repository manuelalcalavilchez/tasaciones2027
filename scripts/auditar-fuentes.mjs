import fs from 'node:fs';
const { campos, fuentes, estados } = JSON.parse(
  fs.readFileSync(new URL('../testigos/fuentes.json', import.meta.url)),
);
const verificadas = {
  Catastro: [
    'https://www.catastro.hacienda.gob.es/webinspire/',
    'Cartografía parcelaria INSPIRE. Sin precio individual en esta consulta.',
  ],
  SIGPAC: [
    'https://www.mapa.gob.es/es/agricultura/temas/sistema-de-informacion-geografica-de-parcelas-agricolas-sigpac-/',
    'Identificación geográfica de parcelas agrícolas. No acredita derechos de agua.',
  ],
  MAPA: [
    'https://www.mapa.gob.es/es/estadistica/temas/estadisticas-agrarias/economia/tierra-precios',
    'Precios medios agregados, solo contraste.',
  ],
  CASAFARI: [
    'https://www.casafari.com/products/property-data-api/',
    'Producto de integración residencial. No consta aquí cobertura agraria individual autorizada.',
  ],
  Cocampo: [
    'https://www.cocampo.com/es/es/explorar/comprar/fincas-rusticas/espana/andalucia/almeria/',
    'Anuncios de fincas en Almería. Cierre y cesión no acreditados.',
  ],
  RuralData: [
    'https://valoracionfincas.es/rural-data/',
    'Valoración en línea. No acredita acceso a operaciones individuales.',
  ],
  Propia: [
    'testigos/up.sql',
    'Licencia previa y documento verificado. Ningún convenio cargado en piloto.',
  ],
};
const csv = (x) => x.map((s) => '"' + String(s).replaceAll('"', '""') + '"').join(';');
console.log(csv(['Fuente', 'N', 'Campo', 'Estado', 'Observación', 'Referencia', 'Consulta']));
for (const nombre of fuentes) {
  const [url, nota] = verificadas[nombre] || [];
  for (const [i, pregunta] of campos.entries()) {
    let dato = i === 0 ? nombre : '';
    if (url) {
      if (i === 1 && nombre !== 'Propia') dato = url;
      if (i === 40) dato = nota;
      if (i === 27 && nombre === 'CASAFARI')
        dato = 'Producto API anunciado por el proveedor. Sin autorización de acceso.';
      if (i === 7 && nombre === 'MAPA') dato = 'Estadística agregada';
      if (i === 9 && nombre === 'Cocampo') dato = 'Oferta publicada. Sin captación.';
      if (i === 14 && ['Catastro', 'SIGPAC'].includes(nombre))
        dato = 'Geometría en el análisis del piloto';
    }
    console.log(
      csv([
        nombre,
        i + 1,
        pregunta,
        dato && url ? estados[1] : estados[0],
        dato,
        url || '',
        url ? '2026-12-27' : '',
      ]),
    );
  }
}
