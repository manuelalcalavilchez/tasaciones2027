// SIMULACIÓN. Solo memoria. No lee variables de acceso PostgreSQL ni conecta con bases externas.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import express from 'express';
import { instalar } from '../testigos/api.js';
const require = createRequire(new URL('../.git/check/package.json', import.meta.url));
const { PGlite } = require('@electric-sql/pglite');
const { postgis } = require('@electric-sql/pglite-postgis');
const db = await PGlite.create({ extensions: { postgis } });
const sql = (name) => readFileSync(new URL('../testigos/' + name + '.sql', import.meta.url), 'utf8');
await db.exec('create extension postgis');
await db.exec(sql('up'));
await db.exec(sql('down'));
await db.exec(sql('up'));
const row = {
  parcelReference: 'SIMULACION',
  tipo_tasacion: 'rural',
  parcel: { areaM2: 10000 },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-3, 37],
        [-2.99, 37],
        [-2.99, 37.01],
        [-3, 37.01],
        [-3, 37],
      ],
    ],
  },
  subparcels: [{ code: 'a', crop: 'ALMENDRO SECANO', surfaceM2: 10000 }],
};
await db.exec(`CREATE TABLE cadastral_analyses(id text,created_by bigint,data jsonb);
 INSERT INTO testigos.licencia VALUES('TEST','SIMULACIÓN','TEST',true,true,true,true,false,true,now()+interval '1 day',now()+interval '2 days')`);
await db.query("INSERT INTO cadastral_analyses VALUES('TEST',1,$1)", [JSON.stringify(row)]);
const aporte = {
  licencia: 'TEST',
  finca: 'SINTETICA',
  tipo: 'oferta',
  fecha: new Date().toISOString().slice(0, 10),
  lon: -2.98,
  lat: 37,
  m2: 10000,
  euros: 1,
  cultivo: 'almendro',
  regimen: 'secano',
  documento: 'SOLO SIMULACIÓN',
  sha256: 'f'.repeat(64),
  libre: true,
  sin_conflicto: true,
  mejoras_separadas: true,
  agua_acreditada: false,
  activa: true,
  verificador: 'TEST',
};
const alta = sql('aportar').replace(":'aporte'", "'" + JSON.stringify(aporte) + "'");
await assert.rejects(db.exec(alta), /autorización/);
await db.exec('ROLLBACK;UPDATE testigos.licencia SET pdf=true');
await db.exec(alta);
const pool = {
  async query(q, args) {
    const result = await db.query(q, args);
    return { ...result, rowCount: result.rows.length };
  },
};
let autor = 1,
  role = 'demo';
const app = express();
app.use(express.json());
process.env.TESTIGOS = '1';
process.env.TESTIGOS_REVISORES = '1,2';
instalar(app, pool, (req, res, next) => {
  req.session = { user: { id: autor, role } };
  next();
});
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
async function post(path, body, status = 200) {
  const r = await fetch('http://127.0.0.1:' + server.address().port + '/api/testigos/' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal(r.status, status, path);
  return r;
}
try {
  const body = { modo: 'finca', id: 'TEST', km: 10, dias: 365 };
  await post('buscar', body, 403);
  role = 'user';
  autor = 2;
  await post('buscar', body, 404);
  autor = 1;
  const p = await (await post('buscar', body)).json();
  const u = p.unidades_homogeneas[0];
  assert.equal(u.recuperados, 1);
  const d = { unidad: u.id_uhv, dato: u.candidatos[0].id, decision: 'Aceptar', motivo: 'SIMULACIÓN' };
  const ruta = p.sesion + '/revisar';
  await post(ruta, { ...d, motivo: ' ' }, 422);
  await post(ruta, { ...d, dato: '15' }, 422);
  const revisado = await (await post(ruta, d)).json();
  assert.equal(revisado.decisiones.length, 1);
  const pdf = Buffer.from(await (await post(p.sesion + '/pdf', {})).arrayBuffer());
  const a = (await db.query('select * from testigos.anexo')).rows[0];
  const hash = (x) => createHash('sha256').update(x).digest('hex');
  assert.equal(hash(pdf), a.hash_pdf);
  assert.equal(hash(a.snapshot), a.hash);
  assert.equal(hash(a.pdf), a.hash_pdf);
  await assert.rejects(db.exec("update testigos.anexo set hash='x'"), /Historial/);
  autor = 2;
  await post(p.sesion + '/pdf', {}, 404);
  autor = 1;
  await db.exec('update testigos.licencia set pdf=false');
  await post(p.sesion + '/pdf', {}, 403);
  await db.exec(sql('retencion'));
  console.log(
    'OK · Simulación en memoria · licencias, aportación, PostGIS, titular, revisión, PDF, hashes y revocación',
  );
} finally {
  server.close();
  await db.close();
}
