import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fetchCadastralData, normaliseReference } from './cadastre.js';
import { buildCadastralPdf } from './report.js';

const { Pool } = pg;
const app = express();
const PORT = Number(process.env.PORT || 3001);

function readSecret(fileEnv, fallbackEnv) {
  const file = process.env[fileEnv];
  if (file && fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  return process.env[fallbackEnv] || '';
}

const dbPassword = readSecret('DATABASE_PASSWORD_FILE', 'DATABASE_PASSWORD');
if (!dbPassword) throw new Error('Falta la contraseña de PostgreSQL');

const pool = new Pool({
  host: process.env.DATABASE_HOST || 'bbdd-db',
  port: Number(process.env.DATABASE_PORT || 5432),
  database: process.env.DATABASE_NAME || 'tasaciones2027',
  user: process.env.DATABASE_USER || 'tasaciones_app',
  password: dbPassword,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

const PgSession = connectPgSimple(session);
app.use(session({
  store: new PgSession({
    pool,
    tableName: 'user_sessions',
    createTableIfMissing: true,
    pruneSessionInterval: 15 * 60,
  }),
  name: 'tasaciones.sid',
  secret: readSecret('SESSION_SECRET_FILE', 'SESSION_SECRET'),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: 'auto',
    sameSite: 'strict',
    maxAge: 12 * 60 * 60 * 1000,
  },
}));

async function audit(req, action, entityType, entityId = null, details = {}) {
  await pool.query(
    'INSERT INTO app_audit_events (user_id, action, entity_type, entity_id, details) VALUES ($1, $2, $3, $4, $5::jsonb)',
    [req.session?.user?.id ?? null, action, entityType, entityId, JSON.stringify(details)],
  );
}

async function migrate() {
  const schema = fs.readFileSync('/app/schema.sql', 'utf8');
  await pool.query(schema);

  const adminPassword = readSecret('INITIAL_ADMIN_PASSWORD_FILE', 'INITIAL_ADMIN_PASSWORD');
  const adminUsername = process.env.INITIAL_ADMIN_USER || 'admin';
  const existingUser = await pool.query('SELECT id FROM app_users WHERE username = $1', [adminUsername]);
  if (existingUser.rowCount === 0) {
    if (!adminPassword || adminPassword.length < 14) {
      throw new Error('Para crear el primer administrador, INITIAL_ADMIN_PASSWORD debe tener al menos 14 caracteres');
    }
    const hash = await bcrypt.hash(adminPassword, 12);
    await pool.query(
      'INSERT INTO app_users (username, password_hash, role) VALUES ($1, $2, $3)',
      [adminUsername, hash, 'admin'],
    );
    console.log('Administrador inicial creado.');
  } else {
    console.log('Administrador existente verificado; no se modifica ninguna cuenta.');
  }

  const config = {
    appName: 'Análisis territorial',
    subTitle: 'ANÁLISIS TERRITORIAL Y VALORACIÓN',
    defaultMunicipality: 'Almería',
    defaultTaxRate: 21,
    texts: [],
  };
  await pool.query(
    'INSERT INTO app_config (id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO NOTHING',
    [JSON.stringify(config)],
  );

  const count = await pool.query('SELECT COUNT(*)::int AS count FROM appraisals');
  if (count.rows[0].count === 0 && fs.existsSync('/app/seed-appraisals.json')) {
    const records = JSON.parse(fs.readFileSync('/app/seed-appraisals.json', 'utf8'));
    for (const item of records) {
      await pool.query(
        'INSERT INTO appraisals (id, expediente, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO NOTHING',
        [item.id, item.expediente, JSON.stringify(item)],
      );
    }
    console.log('Expedientes iniciales importados: ' + records.length);
  }
}

function requireAuth(req, res, next) {
  if (!req.session?.user) return res.status(401).json({ detail: 'Autenticación requerida' });
  next();
}
function requireAdmin(req, res, next) {
  if (req.session?.user?.role !== 'admin') return res.status(403).json({ detail: 'Permisos insuficientes' });
  next();
}

function normalizedUsername(body) {
  const identity = String(body?.email || body?.username || '').trim().toLowerCase();
  if (!identity) return '';
  // Keep the complete email address as the login identity.
  return identity;
}

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'tasaciones-api', database: 'connected' });
  } catch {
    res.status(503).json({ status: 'error', database: 'disconnected' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const username = normalizedUsername(req.body);
  const password = String(req.body?.password || '');
  if (!username || !password) return res.status(400).json({ detail: 'Correo y contraseña obligatorios' });

  const ip = req.ip || 'unknown';
  const recent = await pool.query(
    "SELECT COUNT(*)::int AS attempts FROM auth_login_attempts WHERE email = $1 AND ip_address = $2 AND attempted_at > NOW() - INTERVAL '15 minutes'",
    [username, ip],
  ).catch(() => ({ rows: [{ attempts: 0 }] }));
  if (recent.rows[0].attempts >= 5) return res.status(429).json({ detail: 'Demasiados intentos. Espera 15 minutos.' });

  const result = await pool.query(
    'SELECT id, username, password_hash, role FROM app_users WHERE username = $1 AND active = TRUE',
    [username],
  );
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    await pool.query(
      'INSERT INTO auth_login_attempts (email, ip_address) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [username, ip],
    ).catch(() => {});
    return res.status(401).json({ detail: 'Correo o contraseña incorrectos' });
  }

  req.session.user = { id: user.id, username: user.username, role: user.role };
  await new Promise((resolve, reject) => req.session.save(err => err ? reject(err) : resolve()));
  await audit(req, 'login', 'session', String(user.id));
  res.json({ ok: true, email: user.username.includes('@') ? user.username : user.username + '@tecnologiaalcala.com' });
});

app.get('/api/auth/verify', requireAuth, (_req, res) => res.status(204).end());

app.get('/api/auth/me', requireAuth, (req, res) => {
  const user = req.session.user;
  res.json({
    id: user.id,
    email: user.username.includes('@') ? user.username : user.username + '@tecnologiaalcala.com',
    role: user.role,
  });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('tasaciones.sid', { httpOnly: true, secure: 'auto', sameSite: 'strict', path: '/' });
    res.json({ ok: true });
  });
});

app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  const currentPassword = String(req.body?.current_password || req.body?.currentPassword || '');
  const newPassword = String(req.body?.new_password || req.body?.newPassword || '');
  if (newPassword.length < 14) return res.status(400).json({ detail: 'La nueva contraseña debe tener al menos 14 caracteres' });

  const result = await pool.query('SELECT password_hash FROM app_users WHERE id = $1', [req.session.user.id]);
  if (!result.rowCount || !(await bcrypt.compare(currentPassword, result.rows[0].password_hash))) {
    return res.status(400).json({ detail: 'La contraseña actual no es correcta' });
  }
  const hash = await bcrypt.hash(newPassword, 12);
  await pool.query('UPDATE app_users SET password_hash = $1 WHERE id = $2', [hash, req.session.user.id]);
  await audit(req, 'change_password', 'user', String(req.session.user.id));
  req.session.destroy(() => {});
  res.json({ ok: true, message: 'Contraseña actualizada. Inicia sesión de nuevo.' });
});

app.get('/api/appraisals', requireAuth, async (_req, res) => {
  const result = await pool.query('SELECT data FROM appraisals ORDER BY updated_at DESC, created_at DESC');
  res.json(result.rows.map(row => row.data));
});

app.post('/api/appraisals', requireAuth, async (req, res) => {
  const item = req.body;
  if (!item || typeof item.id !== 'string' || typeof item.expediente !== 'string' || !item.referenceCatastral) {
    return res.status(422).json({ detail: 'Identificador, expediente y referencia catastral son obligatorios' });
  }
  try {
    await pool.query(
      'INSERT INTO appraisals (id, expediente, data) VALUES ($1, $2, $3::jsonb)',
      [item.id, item.expediente, JSON.stringify(item)],
    );
    await audit(req, 'create', 'appraisal', item.id, { expediente: item.expediente });
    res.status(201).json(item);
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ detail: 'El identificador o expediente ya existe' });
    throw error;
  }
});

app.patch('/api/appraisals/:id', requireAuth, async (req, res) => {
  const valuation = Number(req.body?.valuation);
  if (!Number.isFinite(valuation) || valuation < 0) return res.status(422).json({ detail: 'Valoración no válida' });
  const result = await pool.query(
    "UPDATE appraisals SET data = jsonb_set(data, '{valuation}', to_jsonb($2::numeric), TRUE), updated_at = NOW() WHERE id = $1 RETURNING data",
    [req.params.id, valuation],
  );
  if (!result.rowCount) return res.status(404).json({ detail: 'Expediente no encontrado' });
  await audit(req, 'update_valuation', 'appraisal', req.params.id, { valuation });
  res.json(result.rows[0].data);
});

app.delete('/api/appraisals/:id', requireAuth, requireAdmin, async (req, res) => {
  const result = await pool.query('DELETE FROM appraisals WHERE id = $1 RETURNING expediente', [req.params.id]);
  if (!result.rowCount) return res.status(404).json({ detail: 'Expediente no encontrado' });
  await audit(req, 'delete', 'appraisal', req.params.id, { expediente: result.rows[0].expediente });
  res.json({ ok: true });
});

app.get('/api/config', requireAuth, async (_req, res) => {
  const result = await pool.query('SELECT data FROM app_config WHERE id = 1');
  res.json(result.rows[0]?.data ?? null);
});

app.put('/api/config', requireAuth, requireAdmin, async (req, res) => {
  const result = await pool.query(
    "INSERT INTO app_config (id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW() RETURNING data",
    [JSON.stringify(req.body || {})],
  );
  await audit(req, 'update', 'config', '1');
  res.json(result.rows[0].data);
});

app.get('/api/dashboard/summary', requireAuth, async (_req, res) => {
  const result = await pool.query('SELECT COUNT(*)::int AS count FROM appraisals');
  const analyses = await pool.query('SELECT COUNT(*)::int AS count FROM cadastral_analyses');
  const reports = await pool.query('SELECT COUNT(*)::int AS count FROM cadastral_reports');
  const parcels = await pool.query('SELECT COUNT(DISTINCT parcel_reference)::int AS count FROM cadastral_analyses');
  res.json({ expedientes: result.rows[0].count, parcelas: parcels.rows[0].count, valoraciones: result.rows[0].count, informes: reports.rows[0].count });
});


// Cadastral intelligence workflow: official non-protected data + INSPIRE geometry.
app.get('/api/cadastre/lookup/:reference', requireAuth, async (req, res, next) => {
  try {
    const data = await fetchCadastralData(req.params.reference);
    res.json(data);
  } catch (error) {
    res.status(error.status || 502).json({ detail: error.message || 'No se pudo consultar Catastro.' });
  }
});

app.get('/api/cadastre/analyses', requireAuth, async (_req, res, next) => {
  try {
    const isAdmin = _req.session.user.role === 'admin';
    const query = isAdmin
      ? 'SELECT id, reference_catastral, parcel_reference, created_at, data FROM cadastral_analyses ORDER BY created_at DESC LIMIT 100'
      : 'SELECT id, reference_catastral, parcel_reference, created_at, data FROM cadastral_analyses WHERE created_by = $1 ORDER BY created_at DESC LIMIT 100';
    const result = await pool.query(query, isAdmin ? [] : [_req.session.user.id]);
    res.json(result.rows.map(row => ({
      id: row.id,
      referenceCatastral: row.reference_catastral,
      parcelReference: row.parcel_reference,
      createdAt: row.created_at,
      municipality: row.data?.cadastralUnits?.[0]?.municipality || null,
      province: row.data?.cadastralUnits?.[0]?.province || null,
      areaM2: row.data?.parcel?.areaM2 || row.data?.property?.landSurfaceM2 || null,
    })));
  } catch (error) { next(error); }
});

app.post('/api/cadastre/analyses', requireAuth, async (req, res, next) => {
  try {
    const reference = normaliseReference(req.body?.referenceCatastral);
    const data = await fetchCadastralData(reference);
    const id = randomUUID();
    const geometry = data.geometry || null;
    await pool.query(
      'INSERT INTO cadastral_analyses (id, reference_catastral, parcel_reference, data, geometry_geojson, source_metadata, created_by) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7)',
      [id, reference, data.parcelReference, JSON.stringify(data), JSON.stringify(geometry), JSON.stringify(data.sources), req.session.user.id],
    );
    await audit(req, 'create', 'cadastral_analysis', id, { referenceCatastral: reference });
    res.status(201).json({ id, referenceCatastral: reference, parcelReference: data.parcelReference, createdAt: new Date().toISOString(), data });
  } catch (error) {
    res.status(error.status || 502).json({ detail: error.message || 'No se pudo crear el análisis catastral.' });
  }
});

app.get('/api/cadastre/analyses/:id', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const query = isAdmin
      ? 'SELECT * FROM cadastral_analyses WHERE id = $1'
      : 'SELECT * FROM cadastral_analyses WHERE id = $1 AND created_by = $2';
    const result = await pool.query(query, isAdmin ? [req.params.id] : [req.params.id, req.session.user.id]);
    if (!result.rowCount) return res.status(404).json({ detail: 'Análisis no encontrado.' });
    const row = result.rows[0];
    res.json({ id: row.id, referenceCatastral: row.reference_catastral, parcelReference: row.parcel_reference, createdAt: row.created_at, data: row.data, geometry: row.geometry_geojson, sources: row.source_metadata });
  } catch (error) { next(error); }
});

app.get('/api/cadastre/analyses/:id/report.pdf', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const query = isAdmin
      ? 'SELECT * FROM cadastral_analyses WHERE id = $1'
      : 'SELECT * FROM cadastral_analyses WHERE id = $1 AND created_by = $2';
    const result = await pool.query(query, isAdmin ? [req.params.id] : [req.params.id, req.session.user.id]);
    if (!result.rowCount) return res.status(404).json({ detail: 'Análisis no encontrado.' });
    const row = result.rows[0];
    const pdf = await buildCadastralPdf(row);
    const fileName = `dossier-catastral-${row.parcel_reference}.pdf`;
    await pool.query(
      'INSERT INTO cadastral_reports (id, analysis_id, generated_by, file_name, byte_length) VALUES ($1, $2, $3, $4, $5)',
      [randomUUID(), row.id, req.session.user.id, fileName, pdf.length],
    );
    await audit(req, 'generate_pdf', 'cadastral_analysis', row.id, { fileName, byteLength: pdf.length });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', String(pdf.length));
    res.send(pdf);
  } catch (error) { next(error); }
});

app.use('/api', (_req, res) => res.status(404).json({ detail: 'Endpoint no encontrado' }));
app.use((error, _req, res, _next) => {
  console.error('API error:', error);
  res.status(500).json({ detail: 'Error interno del servidor' });
});

migrate().then(() => {
  app.listen(PORT, '0.0.0.0', () => console.log('Tasaciones API escuchando en ' + PORT));
}).catch(error => {
  console.error('No se pudo iniciar Tasaciones:', error);
  process.exit(1);
});

process.on('SIGTERM', async () => {
  await pool.end();
  process.exit(0);
});
