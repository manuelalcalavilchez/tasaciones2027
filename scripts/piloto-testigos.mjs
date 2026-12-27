import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
assert.ok(import.meta.url.endsWith('/.git/check/piloto.mjs'));
// El lanzador nativo crea un cl�ster local vac�o con contrase�a ef�mera y nombre aleatorio.
const native = process.env.PILOTO_CLUSTER;
let db;
if (native) {
  assert.match(native, /^ensayo_[0-9a-f]{32}$/);
  const { Client } = (await import('pg')).default;
  const client = new Client({
    host: '127.0.0.1',
    port: 55981,
    database: 'postgres',
    user: native,
    password: process.env.PILOTO_CLAVE,
  });
  await client.connect();
  const check = await client.query(
    "SELECT current_user AS nombre, to_regclass('public.app_users') AS existente",
  );
  assert.deepEqual(check.rows[0], { nombre: native, existente: null });
  db = { query: (q) => client.query(q), exec: (q) => client.query(q) };
} else {
  db = await PGlite.create({ extensions: { postgis } });
}
await db.exec('create extension postgis');
const up = fs.readFileSync('testigos/up.sql', 'utf8');
await db.exec(up);
await db.exec(fs.readFileSync('testigos/down.sql', 'utf8'));
await db.exec(up);
await db.exec(fs.readFileSync('testigos/retencion.sql', 'utf8'));
console.log('DDL OK');
console.log((await db.query('SELECT version(),postgis_full_version()')).rows);
if (!native) {
  const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 55981, maxConnections: 15 });
  await server.start();
}
for (const k of [
  'DATABASE_PASSWORD_FILE',
  'SESSION_SECRET_FILE',
  'INITIAL_ADMIN_PASSWORD_FILE',
  'INITIAL_ADMIN_USER',
])
  delete process.env[k];
Object.assign(process.env, {
  PORT: '35981',
  SESSION_SECRET: randomUUID(),
  DATABASE_HOST: '127.0.0.1',
  DATABASE_PORT: '55981',
  DATABASE_NAME: 'postgres',
  DATABASE_USER: native || 'postgres',
  DATABASE_PASSWORD: native ? process.env.PILOTO_CLAVE : randomUUID(),
  INITIAL_ADMIN_PASSWORD: randomUUID(),
  SOURCE_DOCUMENTS_DIR: '.git/check/data',
  TASACIONES_DOSSIER_ONLY: '1',
  TASACIONES_MERCADO: '0',
  PYTHONUTF8: '1',
  TESTIGOS: '1',
});
const cesium = '.git/check/cesium-1.148.0.tgz';
const digest = createHash('sha256').update(fs.readFileSync(cesium)).digest('hex');
assert.ok(fs.readFileSync('Dockerfile', 'utf8').includes(digest + '  cesium-1.148.0.tgz'));
assert.ok(fs.existsSync('.git/check/package/Build/Cesium/Cesium.js'));
const src = fs
  .readFileSync('server.js', 'utf8')
  .replaceAll("'/app/schema.sql'", "'schema.sql'")
  .replace("'/app/20261225", "'database/migrations/20261225")
  .replace("'0.0.0.0'", "'127.0.0.1'")
  .replace(
    'app.listen(PORT',
    "app.use('/assets/vendor/cesium-1.148',express.static('.git/check/package/Build/Cesium'));app.use(express.static('frontend'));app.listen(PORT",
  );
const file = 'ensayo-' + randomUUID() + '.js';
fs.writeFileSync(file, src, { flag: 'wx' });
try {
  await import('../../' + file);
  for (let i = 0; i < 60; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (
      await fetch('http://127.0.0.1:35981/api/health')
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
  }
  const child = spawn('python', ['scripts/piloto-testigos.py'], { stdio: 'inherit' });
  const code = await new Promise((r) => child.once('exit', r));
  const anexos = (await db.query('SELECT * FROM testigos.anexo')).rows;
  assert.equal(anexos.length, 2);
  const hash = (x) => createHash('sha256').update(x).digest('hex');
  for (const x of anexos) {
    assert.equal(hash(x.snapshot), x.hash);
    const { modo } = JSON.parse(x.snapshot);
    assert.equal(hash(fs.readFileSync('.git/check/' + modo + '.pdf')), x.hash_pdf);
    fs.writeFileSync('.git/check/' + modo + '.json', x.snapshot);
    console.log(modo, x.hash_pdf, x.hash);
  }
  assert.equal(code, 0);
  const before = (await db.query('SELECT id,hash_pdf FROM testigos.anexo ORDER BY id')).rows;
  const existing = (await db.query('SELECT count(*) AS n FROM cadastral_analyses')).rows;
  await db.exec('ALTER SCHEMA testigos_retirado_6b1e RENAME TO prueba_vacia');
  await db.exec(fs.readFileSync('testigos/down.sql', 'utf8'));
  assert.deepEqual(
    (await db.query('SELECT id,hash_pdf FROM testigos_retirado_6b1e.anexo ORDER BY id')).rows,
    before,
  );
  assert.deepEqual((await db.query('SELECT count(*) AS n FROM cadastral_analyses')).rows, existing);
  await db.exec('ALTER SCHEMA testigos_retirado_6b1e RENAME TO testigos');
  console.log('Retirada y recuperaci�n OK');
} finally {
  fs.unlinkSync(file);
}
process.exit(0);
