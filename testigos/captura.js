import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Busboy from 'busboy';

const config = JSON.parse(readFileSync(new URL('./portales_busqueda.json', import.meta.url), 'utf8'));
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const limit = 4 * 1024 * 1024;
const states = new Set(['aceptado', 'rechazado', 'apto_con_reservas', 'descartado']);
const tracking = /^(utm_.*|gclid|fbclid|msclkid|ref|referrer|campaign|yclid)$/i;
const text = (value, max = 128) => String(value ?? '').trim().slice(0, max);
const slug = value => text(value).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const error = (detail, status = 400) => Object.assign(new Error(detail), { status });
const number = value => typeof value === 'string' && !value.trim() || value == null ? NaN : Number(value);
const round = value => Math.round(value * 100) / 100;
const escapeList = input => Array.isArray(input) ? input.slice(0, 12).map(value => text(value, 200)).filter(Boolean) : [];

export function enlacesPara(criterios, rango) {
  const { municipio, provincia, unidad } = criterios;
  const m2 = Number(unidad.superficie_total_ha) * 10000;
  const suggested = m2 > 0 ? { min: Math.round(m2 * config.rango[0]), max: Math.round(m2 * config.rango[1]) } : null;
  const selected = rango ?? suggested;
  if (selected && (![selected.min, selected.max].every(n => Number.isSafeInteger(n) && n > 0) || selected.max < selected.min)) {
    throw error('El rango de superficie en m² no es válido.');
  }
  const cultivo = unidad.cultivo_principal || null;
  const regimen = unidad.regimen_hidrico || 'desconocido';
  return {
    criterios: { municipio, provincia, superficie_uhv_ha: unidad.superficie_total_ha, cultivo_objetivo: cultivo, regimen_hidrico: regimen },
    rango_superficie_m2_sugerido: suggested,
    rango_superficie_m2: selected,
    enlaces: config.portales.map(portal => {
      const local = portal.municipios?.[slug(provincia) + '/' + slug(municipio)];
      const directo = local || portal.especificos?.[slug(provincia)];
      const buscador = new URL('https://www.google.com/search');
      buscador.searchParams.set('q', [`site:${portal.dominio}`, portal.categoria, municipio, provincia, cultivo, regimen === 'desconocido' ? '' : regimen].filter(Boolean).join(' '));
      return {
        portal: portal.id, etiqueta: portal.nombre, url: directo || buscador.href,
        filtros_efectivos_en_url: directo ? [`Categoría: ${portal.categoria}`, local ? `Municipio: ${municipio}` : `Provincia: ${provincia}`]
          : ['Consulta web por dominio y palabras clave'],
        filtros_no_aplicados_en_url: [...(local ? [] : ['Municipio exacto']), 'Cultivo', 'Régimen hídrico', 'Rango de superficie'],
        tipo_enlace: directo ? 'portal' : 'busqueda_web',
      };
    }),
  };
}

export function normalizarAnuncio(body) {
  if (body.confirmacion_acceso_legitimo !== true) throw error('Confirma el acceso legítimo al anuncio.');
  if (body.permite_conservar_expediente !== true) throw error('Confirma el permiso para conservar los datos y la evidencia.');
  const portal = config.portales.find(p => p.id === body.nombre_portal);
  let url;
  try { url = new URL(body.url_anuncio); } catch { throw error('La URL del anuncio no es válida.'); }
  if (!portal || url.protocol !== 'https:' || url.username || url.password || url.port || url.href.length > 2000 ||
      !(url.hostname === portal.dominio || url.hostname === 'www.' + portal.dominio) || url.pathname === '/') {
    throw error('Introduce la URL HTTPS de un anuncio del portal seleccionado.');
  }
  url.hostname = 'www.' + portal.dominio;
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) if (tracking.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  url.pathname = url.pathname.replace(/\/+$/, '');
  const consulta = new Date(body.fecha_consulta_iso);
  const precio = round(number(body.precio_eur));
  const unidad = body.unidad_superficie_original;
  const m2 = round(number(body.superficie_valor) * (unidad === 'ha' ? 10000 : 1));
  const municipio = text(body.municipio), provincia = text(body.provincia);
  if (!['ha', 'm2'].includes(unidad) || !(precio > 0 && precio < 1e12 && m2 > 0 && m2 < 1e12) ||
      !municipio || !provincia || !/^\d{4}-\d{2}-\d{2}/.test(body.fecha_consulta_iso || '') ||
      !Number.isFinite(+consulta) || +consulta > Date.now() ||
      consulta.toISOString().slice(0, 10) !== body.fecha_consulta_iso.slice(0, 10) && body.fecha_consulta_iso.length === 10) {
    throw error('Revisa la fecha de consulta, el precio, la superficie y la ubicación.');
  }
  const coordinates = body.coordenadas_wgs84;
  const lon = coordinates == null ? null : number(coordinates.lon), lat = coordinates == null ? null : number(coordinates.lat);
  if (coordinates != null && (!(lon >= -180 && lon <= 180) || !(lat >= -90 && lat <= 90))) throw error('Coordenadas WGS84 no válidas.');
  const regimen = body.regimen_hidrico_declarado || 'desconocido';
  if (!['secano','regadio','mixto','desconocido'].includes(regimen)) throw error('Régimen hídrico no válido.');
  const days = body.dias_conservacion == null ? 30 : number(body.dias_conservacion);
  if (!Number.isInteger(days) || days < 1 || days > 30) throw error('Indica un plazo de conservación de 1 a 30 días.');
  const ficha = {
    municipio, provincia, paraje: text(body.paraje_o_zona, 255), titulo: text(body.titulo_o_resumen, 200),
    fecha_publicacion: /^\d{4}-\d{2}-\d{2}$/.test(body.fecha_publicacion || '') ? body.fecha_publicacion : null,
    referencia_catastral: text(body.referencia_catastral_si_consta, 32),
    cultivo: text(body.cultivo_declarado), regimen, mejoras: escapeList(body.construcciones_o_mejoras_resumen),
    observaciones: text(body.observaciones_tasador, 1500),
    permite_pdf: body.permite_pdf === true, confirmacion_acceso_legitimo: true, permite_conservar_expediente: true,
  };
  const alertas = ['Registro importado como anuncio de oferta (no compraventa cerrada).'];
  if (regimen === 'regadio' || regimen === 'mixto') alertas.push('Disponibilidad efectiva y legal de agua no acreditada.');
  if (lon == null && !ficha.referencia_catastral) alertas.push('Ubicación aproximada: falta validar localización exacta en mapa.');
  return { portal: portal.id, url: url.href, consulta, precio, m2, unidad, lon, lat, ficha, alertas, days };
}

function similitud(anuncio, unidad, distancia) {
  const target = Number(unidad.superficie_total_ha) * 10000;
  const scores = {
    distancia: distancia == null ? null : Math.max(0, 1 - distancia / config.distancia_km),
    superficie: target > 0 ? Math.min(target, anuncio.m2) / Math.max(target, anuncio.m2) : null,
    cultivo: slug(unidad.cultivo_principal) && slug(anuncio.ficha.cultivo) ? Number(slug(unidad.cultivo_principal) === slug(anuncio.ficha.cultivo)) : null,
    regimen: unidad.regimen_hidrico && unidad.regimen_hidrico !== 'desconocido' && anuncio.ficha.regimen !== 'desconocido'
      ? Number(unidad.regimen_hidrico === anuncio.ficha.regimen) : null,
  };
  const desglose = Object.fromEntries(Object.entries(scores).map(([key, score]) => [key, { peso: config.pesos[key], porcentaje: score == null ? null : round(score * 100) }]));
  const present = Object.keys(scores).filter(key => scores[key] != null);
  const peso = present.reduce((sum, key) => sum + config.pesos[key], 0);
  return { puntuacion: peso ? round(present.reduce((sum, key) => sum + scores[key] * config.pesos[key] * 100, 0) / peso) : null, desglose };
}

function mimeDe(bytes) {
  if (bytes.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  return null;
}

function leerImportacion(req) {
  if (req.is('application/json')) return Promise.resolve({ body: req.body || {} });
  if (!req.is('multipart/form-data')) throw error('Formato de importación no admitido.', 415);
  return new Promise((resolve, reject) => {
    let payload, evidencia, invalid;
    let parser;
    try { parser = Busboy({ headers: req.headers, limits: { fileSize: limit + 1, files: 1, fields: 1, parts: 3, fieldSize: 16384 } }); }
    catch { reject(error('La carga de evidencia no es válida.')); return; }
    parser.on('field', (name, value, info) => {
      if (name !== 'datos' || info.valueTruncated) invalid = true;
      else payload = value;
    });
    parser.on('file', (field, stream, info) => {
      const chunks = [];
      stream.on('limit', () => { invalid = true; });
      stream.on('error', reject);
      stream.on('data', chunk => chunks.push(chunk));
      stream.on('end', () => {
        const bytes = Buffer.concat(chunks);
        const mime = mimeDe(bytes);
        if (field !== 'evidencia_archivo' || !mime || bytes.length > limit) invalid = true;
        else evidencia = { bytes, mime, nombre: text(info.filename, 255) || 'evidencia' };
      });
    });
    for (const event of ['filesLimit', 'fieldsLimit', 'partsLimit']) parser.on(event, () => { invalid = true; });
    parser.on('error', () => reject(error('La carga de evidencia no es válida.')));
    req.once('aborted', () => reject(error('Carga de evidencia interrumpida.')));
    parser.on('close', () => {
      try {
        if (invalid || !payload) throw error('Adjunta un único PDF, PNG o JPEG de hasta 4 MB.');
        const body = JSON.parse(payload);
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw error('Los datos del candidato no son válidos.');
        resolve({ body, evidencia });
      } catch (e) { reject(e.status ? e : error('Los datos del candidato no son válidos.')); }
    });
    req.pipe(parser);
  });
}

async function contexto(db, user, input) {
  if (!uuid.test(input.sesion || '') || !text(input.id_analisis) || !text(input.id_uhv)) throw error('Selecciona una unidad de una búsqueda vigente.');
  const { rows } = await db.query('SELECT contenido FROM testigos.sesion WHERE id=$1 AND autor=$2 AND caduca>now()', [input.sesion, user.id]);
  const perfil = rows[0]?.contenido;
  const unidad = perfil?.id_analisis === input.id_analisis && perfil.unidades_homogeneas.find(u => u.id_uhv === input.id_uhv);
  if (!unidad) throw error('Unidad no encontrada en esta búsqueda.', 404);
  const parcela = perfil.parcelas.find(p => p.referencia_catastral === unidad.ref);
  return { unidad, municipio: parcela?.municipio, provincia: parcela?.provincia, scope: [user.id, perfil.modo, perfil.id_analisis, unidad.id_uhv] };
}

const where = 'c.autor=$1 AND c.modo=$2 AND c.id_analisis=$3 AND c.id_uhv=$4 AND c.expira>now()';
const fields = `c.id AS id_candidato,c.id_uhv,c.portal,c.url,c.consulta,c.precio,c.m2,c.unidad,c.tipo_dato,c.ficha,
  c.es_oferta_firme_acreditada,c.es_compraventa_cerrada,c.agua_efectiva_acreditada,
  c.distancia_km,c.puntuacion,c.desglose,c.alertas,c.es_duplicado,c.duplicado_de,c.estado,c.motivo,c.revisor,c.revisado,c.expira,
  ST_X(c.punto::geometry) AS lon,ST_Y(c.punto::geometry) AS lat,
  round(c.m2/10000,4) AS superficie_ha,round(c.precio*10000/c.m2,2) AS precio_eur_ha,e.hash_sha256`;
const join = 'FROM testigos.candidatos_mercado c LEFT JOIN testigos.evidencias_candidato e ON e.candidato=c.id';

async function listar(db, scope) {
  return (await db.query(`SELECT ${fields} ${join} WHERE ${where} ORDER BY c.id DESC`, scope)).rows;
}

export function resumen(rows) {
  const unicos = rows.filter(c => !c.es_duplicado);
  const aceptados = unicos.filter(c => c.estado === 'aceptado').length;
  return { registros_totales: rows.length, registros_unicos: unicos.length, aceptados,
    pendientes_revision: unicos.filter(c => ['pendiente_revision_tasador','apto_con_reservas'].includes(c.estado)).length,
    rechazados_o_descartados: unicos.filter(c => ['rechazado','descartado'].includes(c.estado)).length,
    umbral: config.umbral, umbral_revision_alcanzado: aceptados >= config.umbral, muestra_suficiente: false,
    alertas: [aceptados < config.umbral ? 'Muestra insuficiente: faltan candidatos aceptados.' : 'Umbral de revisión alcanzado.',
      'Los anuncios siguen siendo precios solicitados. Hace falta evidencia acreditada para justificar la suficiencia de mercado.'] };
}

async function guardar(db, ctx, anuncio, evidencia) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [JSON.stringify(ctx.scope)]);
    const capacity = await client.query(`SELECT count(*)::int AS total FROM testigos.candidatos_mercado c WHERE ${where}`, ctx.scope);
    if (capacity.rows[0].total >= 200) throw error('La unidad ha alcanzado el límite de 200 anuncios vigentes.', 409);
    const coords = [anuncio.lon, anuncio.lat, ...(ctx.unidad.centro || [null, null])];
    const [{ km }] = (await client.query(`SELECT ST_Distance(
      ST_SetSRID(ST_Point($1::float8,$2::float8),4326)::geography,
      ST_SetSRID(ST_Point($3::float8,$4::float8),4326)::geography)/1000 AS km`, coords)).rows;
    const { rows } = await client.query(`SELECT c.id FROM testigos.candidatos_mercado c WHERE ${where}
      AND NOT c.es_duplicado AND (c.url=$5 OR (ST_DWithin(c.punto, ST_SetSRID(ST_Point($6::float8,$7::float8),4326)::geography,50)
      AND abs(c.m2-$8::numeric) <= c.m2*0.1)) ORDER BY c.id LIMIT 1`, [...ctx.scope,anuncio.url,anuncio.lon,anuncio.lat,anuncio.m2]);
    const duplicate = rows[0]?.id ?? null;
    if (duplicate) anuncio.alertas.push('Posible anuncio duplicado: no contabilizar como testigo independiente.');
    const { puntuacion, desglose } = similitud(anuncio, ctx.unidad, km);
    const saved = await client.query(`INSERT INTO testigos.candidatos_mercado
      (autor,modo,id_analisis,id_uhv,portal,url,consulta,precio,m2,unidad,punto,distancia_km,ficha,es_duplicado,duplicado_de,puntuacion,desglose,alertas,expira)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,ST_SetSRID(ST_Point($11::float8,$12::float8),4326)::geography,
        $13,$14::jsonb,$15,$16,$17,$18::jsonb,$19::jsonb,now()+make_interval(days=>$20)) RETURNING id`,
      [...ctx.scope, anuncio.portal, anuncio.url, anuncio.consulta, anuncio.precio, anuncio.m2, anuncio.unidad,
        anuncio.lon, anuncio.lat, km, JSON.stringify(anuncio.ficha), Boolean(duplicate), duplicate, puntuacion,
        JSON.stringify(desglose), JSON.stringify(anuncio.alertas), anuncio.days]);
    const id = saved.rows[0].id;
    if (evidencia) await client.query('INSERT INTO testigos.evidencias_candidato VALUES ($1,$2,$3,$4,$5)',
      [id, evidencia.nombre, evidencia.mime, evidencia.bytes, createHash('sha256').update(evidencia.bytes).digest('hex')]);
    const result = await client.query(`SELECT ${fields} ${join} WHERE c.id=$1`, [id]);
    await client.query('COMMIT');
    return result.rows[0];
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

export function instalarCaptura(app, db, requireAuth, habilitado) {
  const root = '/api/v1/testigos';
  const mount = (method, path, handler) => app[method](root + path, requireAuth, async (req, res, next) => {
    const user = req.session.user;
    if (!habilitado(user)) return res.sendStatus(403);
    try { await handler(req, res, user); } catch (e) {
      if (e.code === '42P01') return res.status(503).json({ detail: 'La captura asistida aún no está disponible.' });
      if (e.status) return res.status(e.status).json({ detail: e.message });
      next(e);
    }
  });
  mount('post', '/generar-enlaces-busqueda', async (req, res, user) => {
    const ctx = await contexto(db, user, req.body || {});
    const result = enlacesPara(ctx, req.body.rango_superficie_m2);
    await db.query(`INSERT INTO testigos.busquedas_asistidas_portal (autor,modo,id_analisis,id_uhv,portal,url,filtros)
      SELECT $1,$2,$3,$4,portal,url,filtros FROM jsonb_to_recordset($5::jsonb) AS x(portal text,url text,filtros jsonb)
      ON CONFLICT DO NOTHING`, [...ctx.scope, JSON.stringify(result.enlaces.map(e=>({portal:e.portal,url:e.url,filtros:{...e,rango_manual:result.rango_superficie_m2}})))]);
    res.json({ id_analisis: ctx.scope[2], id_uhv: ctx.scope[3], ...result });
  });
  mount('post', '/importar-anuncio', async (req, res, user) => {
    const { body, evidencia } = await leerImportacion(req);
    const anuncio = normalizarAnuncio(body);
    const result = await guardar(db, await contexto(db, user, body), anuncio, evidencia);
    res.status(201).json({ ...result, estado_revision: result.estado, puntuacion_similitud_prototipo: result.puntuacion,
      distancia_uhv_km: result.distancia_km == null ? null : Number(result.distancia_km),
      normalizacion: { superficie_ha: Number(result.superficie_ha), precio_eur_ha: Number(result.precio_eur_ha) } });
  });
  mount('patch', '/candidatos/:id/revision', async (req, res, user) => {
    const { estado_revision, motivo_decision } = req.body || {};
    if (!states.has(estado_revision) || typeof motivo_decision !== 'string' || !motivo_decision.trim() || motivo_decision.length > 1000)
      throw error('La revisión requiere un estado válido y un motivo.');
    if (!/^\d{1,18}$/.test(req.params.id)) throw error('Candidato no encontrado.', 404);
    const ctx = await contexto(db, user, req.body);
    const { rows } = await db.query(`UPDATE testigos.candidatos_mercado c SET estado=$5,motivo=$6,revisor=$1,revisado=now()
      WHERE ${where} AND id=$7 AND ($5<>'aceptado' OR NOT es_duplicado) RETURNING estado,motivo`,
      [...ctx.scope, estado_revision, motivo_decision.trim(), req.params.id]);
    if (!rows.length) throw error('El candidato no está disponible o es duplicado.', 404);
    res.json(rows[0]);
  });
  mount('get', '/resumen-suficiencia/:id_analisis/:id_uhv', async (req, res, user) => {
    const ctx = await contexto(db, user, { ...req.params, sesion: req.query.sesion });
    const candidatos = await listar(db, ctx.scope);
    res.json({ ...resumen(candidatos), candidatos });
  });
}

export async function capturaParaPdf(db, perfil, autor) {
  const available = await db.query("SELECT to_regclass('testigos.candidatos_mercado') IS NOT NULL AS ready");
  if (!available.rows[0]?.ready) return {};
  const { rows } = await db.query(`SELECT ${fields} ${join} WHERE c.autor=$1 AND c.modo=$2 AND c.id_analisis=$3
    AND c.expira>now() AND c.id_uhv=ANY($4::text[]) ORDER BY c.id`,
  [autor,perfil.modo,perfil.id_analisis,perfil.unidades_homogeneas.map(u=>u.id_uhv)]);
  const suficiencia_captura = Object.fromEntries(perfil.unidades_homogeneas.map(u =>
    [u.id_uhv, resumen(rows.filter(c=>c.id_uhv===u.id_uhv))]));
  const captura_asistida = rows.filter(c=>!c.es_duplicado && c.estado==='aceptado' && c.ficha.permite_pdf===true);
  return { captura_asistida, suficiencia_captura };
}
