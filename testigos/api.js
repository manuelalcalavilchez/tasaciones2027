import { randomUUID, createHash } from 'node:crypto';
import { perfil, escalonar } from './motor.js';
import { anexo } from './pdf.js';
import { capturaParaPdf, instalarCaptura } from './captura.js';

const hash = (x) => createHash('sha256').update(x).digest('hex');
const consulta = `WITH origen AS (SELECT ST_SetSRID(ST_Point($1,$2),4326)::geography AS g)
SELECT d.id,d.licencia,l.fuente,l.vigente_hasta,l.conservar_hasta,d.finca,d.tipo,
 d.fecha::text,current_date-d.fecha edad,d.m2,d.euros,d.cultivo,d.regimen,d.documento,d.sha256,
 d.libre,d.sin_conflicto,d.mejoras_separadas,d.agua_acreditada,d.activa,d.verificador,
 ST_X(punto::geometry) lon,ST_Y(punto::geometry) lat,ST_Distance(punto,g) metros
 FROM testigos.dato d JOIN testigos.licencia l ON l.id=d.licencia CROSS JOIN origen
 WHERE propia AND almacenar AND comercial AND app AND pdf AND auditoria AND vigente_hasta>now()
 AND ST_DWithin(punto,g,$3) AND current_date-d.fecha BETWEEN 0 AND $4`;

export function instalar(app, pool, requireAuth, testigosPool = pool, enabled = process.env.TESTIGOS === '1') {
  const base = '/api/testigos';
  const habilitado = (user) =>
    user.role === 'admin' ||
    (user.role !== 'demo' &&
      user.id != null &&
      (process.env.TESTIGOS_REVISORES || '').split(',').includes(String(user.id)));
  app.get(base, requireAuth, (req, res) =>
    res.json({ activo: Boolean(testigosPool) && enabled && habilitado(req.session.user) }),
  );
  if (!enabled || !testigosPool) return;
  instalarCaptura(app, testigosPool, requireAuth, habilitado);
  function ruta(path, fn) {
    app.post(base + path, requireAuth, async (req, res, next) => {
      if (!habilitado(req.session.user)) return res.sendStatus(403);
      if (!req.is('application/json')) return res.sendStatus(415);
      try {
        await fn(req, res, req.session.user);
      } catch (error) {
        next(error);
      }
    });
  }
  ruta('/buscar', async ({ body }, res, user) => {
    const { modo, id, km, dias } = body;
    if (
      !['finca', 'lote'].includes(modo) ||
      typeof id !== 'string' ||
      ![km, dias].every(Number.isInteger) ||
      km < 1 ||
      km > 200 ||
      dias < 1 ||
      dias > 3650
    )
      return res.sendStatus(422);
    const acl = user.role === 'admin' ? null : user.id;
    const acceso = ' AND ($2::bigint IS NULL OR created_by=$2)';
    const lote =
      modo === 'lote'
        ? (await pool.query('SELECT * FROM cadastral_lots WHERE id=$1' + acceso, [id, acl])).rows[0]
        : null;
    const ids = modo === 'lote' ? lote?.member_analysis_ids : [id];
    if (!ids?.length) return res.sendStatus(404);
    const { rows } = await pool.query(
      'SELECT * FROM cadastral_analyses WHERE id=ANY($1::text[])' + acceso + ' ORDER BY id',
      [ids, acl],
    );
    if (
      rows.length !== ids.length ||
      rows.some((r) => r.data.tipo_tasacion && r.data.tipo_tasacion !== 'rural')
    )
      return res.sendStatus(404);
    const p = perfil(id, modo, rows, lote);
    p.sesion = randomUUID();
    p.parametros = {
      km,
      dias,
      fuente: 'Base propia autorizada',
      metodo:
        'Media de superficie relativa, proximidad y actualidad. Experimental, sin ajuste económico.',
    };
    let caduca = Date.now() + 86400000,
      purgar = Date.now() + 86400000 * 30;
    p.licencias = [];
    p.fuentesActivas = (
      await testigosPool.query(
        'SELECT DISTINCT fuente FROM testigos.licencia WHERE propia AND almacenar AND comercial AND app AND pdf AND auditoria AND vigente_hasta>now()',
      )
    ).rows.map((r) => r.fuente);
    if (!p.fuentesActivas.length)
      p.calidad_global.alertas.push('Sin fuentes propias habilitadas. Cobertura de mercado no medible.');
    const cache = new Map();
    for (const u of p.unidades_homogeneas) {
      const clave = JSON.stringify(u.centro);
      if (!cache.has(clave))
        cache.set(
          clave,
          u.centro ? (await testigosPool.query(consulta, [...u.centro, km * 1000, dias])).rows : [],
        );
      const datos = cache.get(clave);
      for (const r of datos) {
        caduca = Math.min(caduca, +r.vigente_hasta);
        purgar = Math.min(purgar, +r.conservar_hasta);
        if (!p.licencias.includes(r.licencia)) p.licencias.push(r.licencia);
      }
      Object.assign(u, escalonar(u, datos, p, km, dias, body.progresiva === true));
    }
    await testigosPool.query(
      'INSERT INTO testigos.sesion(id,autor,contenido,caduca,purgar) VALUES($1,$2,$3,$4,$5)',
      [p.sesion, user.id, p, new Date(caduca), new Date(purgar)],
    );
    res.json(p);
  });
  ruta('/:sid/:accion', async ({ params, body }, res, user) => {
    const { sid, accion } = params;
    if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(sid)) return res.sendStatus(404);
    const p = (
      await testigosPool.query(
        'SELECT contenido FROM testigos.sesion WHERE id=$1 AND autor=$2 AND caduca>now()',
        [sid, user.id],
      )
    ).rows[0]?.contenido;
    if (!p) return res.sendStatus(404);
    const permisos = await testigosPool.query(
      'SELECT id FROM testigos.licencia WHERE id=ANY($1::text[]) AND propia AND almacenar AND comercial AND app AND pdf AND auditoria AND vigente_hasta>now()',
      [p.licencias],
    );
    if (permisos.rowCount !== p.licencias.length) return res.sendStatus(403);
    if (accion === 'revisar') {
      const { unidad, dato, motivo, decision, sustituto } = body;
      if (
        decision === 'Sustituir' &&
        (sustituto === dato ||
          !p.unidades_homogeneas
            .find((u) => u.id_uhv === unidad)
            ?.candidatos.some((x) => x.id === sustituto && !x.motivos.length))
      )
        return res.sendStatus(422);
      const c = p.unidades_homogeneas
        .find((u) => u.id_uhv === unidad)
        ?.candidatos.find((r) => r.id === dato);
      if (
        !c ||
        typeof motivo !== 'string' ||
        !motivo.trim() ||
        motivo.length > 1000 ||
        !['Aceptar', 'Rechazar', 'Sustituir', 'Solicitar verificación'].includes(decision) ||
        (decision === 'Aceptar' && c.motivos.length)
      )
        return res.sendStatus(422);
      await testigosPool.query(
        'INSERT INTO testigos.decision(sesion,unidad,dato,autor,accion,motivo) VALUES($1,$2,$3,$4,$5,$6)',
        [
          sid,
          unidad,
          dato,
          user.id,
          decision,
          (decision === 'Sustituir' ? 'Propuesta ID ' + sustituto + ' · ' : '') + motivo.trim(),
        ],
      );
    } else if (accion !== 'pdf') return res.sendStatus(404);
    p.decisiones = (
      await testigosPool.query('SELECT * FROM testigos.decision WHERE sesion=$1 ORDER BY id', [sid])
    ).rows;
    if (accion === 'revisar') return res.json(p);
    const captura_asistida = await capturaParaPdf(testigosPool, p, user.id);
    const id = randomUUID(),
      snapshot = JSON.stringify({ ...p, captura_asistida, id, autor: user.id, emitido: new Date() }),
      h = hash(snapshot);
    const pdf = await anexo(JSON.parse(snapshot), h);
    await testigosPool.query('INSERT INTO testigos.anexo VALUES($1,$2,$3,$4,$5,$6)', [
      id,
      sid,
      snapshot,
      h,
      pdf,
      hash(pdf),
    ]);
    res.type('application/pdf').send(pdf);
  });
}
