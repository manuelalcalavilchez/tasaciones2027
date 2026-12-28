import PDFDocument from 'pdfkit';
import { muestra } from '../frontend/assets/js/muestra.js';

function mapa(doc, p, u) {
  const formas = p.parcelas.flatMap((x) => {
    const g = x.geometria_geojson;
    return !g ? [] : g.type === 'Polygon' ? g.coordinates : g.coordinates.flat();
  });
  const puntos = [...formas.flat(), ...u.candidatos.map((c) => [c.lon, c.lat])];
  if (!puntos.length) return;
  const xs = puntos.map((x) => x[0]),
    ys = puntos.map((x) => x[1]);
  const oeste = Math.min(...xs),
    norte = Math.max(...ys);
  const escala = Math.min(480 / (Math.max(...xs) - oeste || 1), 130 / (norte - Math.min(...ys) || 1));
  if (doc.y > 590) doc.addPage();
  const top = doc.y;
  const xy = ([x, y]) => [55 + (x - oeste) * escala, top + 8 + (norte - y) * escala];
  doc.save().lineWidth(1);
  for (const ring of formas) doc.polygon(...ring.map(xy)).stroke('#156a60');
  for (const c of u.candidatos) doc.circle(...xy([c.lon, c.lat]), 3).fill('#aa431a');
  doc
    .restore()
    .text('Croquis WGS84 · Norte arriba · Verde: parcelas / naranja: candidatos', 50, top + 150);
}
export async function anexo(p, h) {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    doc
      .on('data', (x) => chunks.push(x))
      .on('end', () => resolve(Buffer.concat(chunks)))
      .on('error', reject);
  });
  const titulo = (x) =>
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#165c52').text(x).moveDown(0.5);
  const linea = (x) =>
    doc.font('Helvetica').fontSize(10).fillColor('#172e35').text(x, { lineGap: 2 }).moveDown(0.45);
  titulo('Testigos de mercado · ' + p.modo);
  linea('BORRADOR DE REVISIÓN · Sin valoración ni firma. No acredita suficiencia normativa.');
  linea(p.id_analisis + ' · Autor de la exportación ' + p.autor + ' · ' + p.emitido);
  linea('Anexo ' + p.id + ' · Sesión ' + p.sesion + ' · SHA-256 del snapshot\n' + h);
  linea(
    p.parametros.fuente +
      ' · ' +
      p.fecha_analisis_iso +
      ' · ' +
      p.parametros.km +
      ' km / ' +
      p.parametros.dias +
      ' días. ' +
      p.parametros.metodo,
  );
  linea(
    'Catastro y SIGPAC son contexto físico. Verificar agua, geometría, accesos, mejoras, afecciones y adecuación al mercado. Sin homogeneización económica.',
  );
  for (const x of p.parcelas)
    linea([x.referencia_catastral, x.municipio, x.provincia, x.fuente].join(' · '));
  for (const x of p.calidad_global.alertas) linea(x);
  for (const u of p.unidades_homogeneas) {
    if (doc.y > 490) doc.addPage();
    titulo(u.id_uhv + ' · ' + u.etiqueta);
    const { lista, resumen, avisos } = muestra(u, p.decisiones);
    linea(u.origen + ' · ' + (u.superficie_total_ha ?? 'Sin dato') + ' ha · ' + resumen);
    if (u.etapas)
      linea(
        'Etapas: ' +
          u.etapas.map((e) => e.km + ' km / ' + e.dias + ' días (' + e.aptos + ' aptos)').join(' · '),
      );
    linea(avisos.join(' / '));
    const parcela = p.parcelas.find((x) => x.referencia_catastral === u.ref);
    if (parcela?.recintos.length)
      linea(
        'SIGPAC · ID / uso / solape en m²: ' +
          parcela.recintos.map((r) => [r.id, r.uso || '?', r.solape].join(' / ')).join(' · '),
      );
    mapa(doc, p, u);
    if (lista.some((c) => c.revision?.accion === 'Aceptar')) linea('Aceptados · ID / Tipo / EUR por ha');
    for (const c of lista.filter((x) => x.revision?.accion === 'Aceptar'))
      linea([c.id, c.tipo, c.eurHa.toFixed(2)].join(' / '));
    for (const c of lista) {
      if (doc.y > 560) doc.addPage();
      linea(
        [
          c.id,
          c.fuente,
          c.finca,
          c.fecha,
          c.tipo,
          c.euros + ' EUR',
          c.m2 + ' m²',
          c.eurHa.toFixed(2) + ' EUR/ha',
          c.cultivo,
          c.regimen,
          c.lon,
          c.lat,
          Math.round(c.metros) + ' m',
          c.similitud + ' %',
          c.motivos.join(', ') || 'Revisable',
          c.documento,
          c.sha256,
        ].join(' · '),
      );
      linea(
        c.revision
          ? [c.revision.accion, c.revision.motivo, c.revision.autor, c.revision.fecha].join(' · ')
          : 'Pendiente',
      );
    }
    const suficiencia = p.suficiencia_captura?.[u.id_uhv];
    if (suficiencia) {
      linea(`Captura asistida · ${suficiencia.registros_totales} registros · ${suficiencia.registros_unicos} únicos · ${suficiencia.pendientes_revision} pendientes · ${suficiencia.aceptados}/${suficiencia.umbral} aceptados · ${suficiencia.rechazados_o_descartados} rechazados o descartados`);
      linea(suficiencia.alertas.join(' '));
    }
    const captura = (p.captura_asistida || []).filter(c => c.id_uhv === u.id_uhv);
    if (captura.length) {
      if (doc.y > 490) doc.addPage();
      titulo('Anuncios de oferta seleccionados');
      for (const c of captura) {
        if (doc.y > 500) doc.addPage();
        linea(`Anuncio de oferta · ${c.portal} · Consulta ${c.consulta}\n${c.url}`);
        linea(`${c.precio} EUR · ${c.m2} m² · ${c.precio_eur_ha} EUR/ha · Distancia ${c.distancia_km == null ? 'sin comprobar' : c.distancia_km + ' km'}`);
        if (c.hash_sha256) linea('SHA-256 de la evidencia: ' + c.hash_sha256);
        linea(c.alertas.join(' ') + '\nMotivo de inclusión: ' + c.motivo + ' · Revisor ' + c.revisor + ' · ' + c.revisado);
      }
    }
  }
  doc.end();
  return done;
}
