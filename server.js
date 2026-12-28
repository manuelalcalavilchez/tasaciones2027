import {accessLogger,historyHandler,pruneHistory} from './access-history.js';
import {dossierZip} from './dossier-zip.js';
import { buildDossier } from './dossier.js';
import {thunderbit} from './testigos/thunderbit.js';
import {normalizeListing,normalizeStatisticsRow} from './market-data/normalization.js';
import {normalizeRuralValuationInputs} from './valuation-engine/rural-valuation.js';
import {installDemo} from './demo.js';
import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { fetchCadastralData, normaliseReference } from './cadastre.js';
import { buildCadastralPdf, buildLotPdf } from './report.js';
import { buildValuationPdf } from './valuation-engine/report.js';
import { safeDownloadName } from './download-name.js';
import { archivarReporteDb, leerReporteDb, versionarFuenteAnalisis } from './archivo-reportes-db.js';
import { calculateValuation } from './valuation-engine/calculation.js';
import { normalizeCropBudgets } from './valuation-engine/agrarian-income.js';
import { analyzeTerritorialContext } from './territorial.js';
import { fetchSigpacAnalysis } from './sigpac.js';
import { mergePolygonGeometries, selectSigpacLotRecintos } from './lots.js';
import { collectLotSourceRecords, publicAnalysisData } from './source-metadata.js';
import { normalizeTasacionInputs, validatePreTasacion as validateDocumentacion } from './pre-tasar.js';
import { buildSigpacGraphicalPdfUrl, persistOfficialCadastralGml, OFFICIAL_SOURCE_RESOURCES, persistSigpacExtractDocument, persistOfficialSigpacMunicipalityOriginal, restoreMissingDerivedSourceDocument, resolveSourceDocumentPath } from './source-documents.js';
import { CESIUM_BASE_URL, cesiumConfigStatus, decryptCesiumToken, mergePublicConfig, sanitizePublicConfig, storedCesiumConfig, withCesiumToken, withoutCesiumToken } from './map-config.js';

const { Pool } = pg;
const app = express();
// Only used to retire legacy anonymous workspaces. Never grant shared access.
const PUBLIC_ACCESS = process.env.PUBLIC_ACCESS === 'true';
const retireGuests = PUBLIC_ACCESS && process.env.TASACIONES_PURGAR_TEMPORALES === '1';
let marketEnabled = process.env.TASACIONES_MERCADO === '1';
const PORT = Number(process.env.PORT || 3001);
const SOURCE_DOCUMENTS_DIR = process.env.SOURCE_DOCUMENTS_DIR || '/app/data/source-documents';
const MIGRATION_ADVISORY_LOCK = 2026120601;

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
// Authenticated API responses must never be cached: a 304 has no JSON body
// and fetch() treats it as !response.ok, which hides admin controls.
app.set('etag', false);
app.use(express.json({ limit: '2mb' }));
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  next();
});

const SESSION_SECRET = readSecret('SESSION_SECRET_FILE', 'SESSION_SECRET');
const PgSession = connectPgSimple(session);
app.use(session({
  store: new PgSession({
    pool,
    tableName: 'user_sessions',
    createTableIfMissing: true,
    pruneSessionInterval: 15 * 60,
  }),
  name: 'tasaciones.sid',
  secret: SESSION_SECRET,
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
  await fs.promises.mkdir(SOURCE_DOCUMENTS_DIR, { recursive: true });
  await fs.promises.access(SOURCE_DOCUMENTS_DIR, fs.constants.W_OK);

  // A start-first Swarm deployment can briefly run two API tasks. Serialize the
  // idempotent DDL/seed phase so concurrent instances cannot deadlock in pg_type.
  const migrationClient = await pool.connect();
  let lockAcquired = false;
  try {
    await migrationClient.query('SELECT pg_advisory_lock($1::bigint)', [MIGRATION_ADVISORY_LOCK]);
    lockAcquired = true;

    const schema = fs.readFileSync('/app/schema.sql', 'utf8');
    await migrationClient.query(schema);
    if (process.env.TASACIONES_MERCADO == null) {
      const existingMarket = await migrationClient.query("SELECT to_regclass('market_sources') IS NOT NULL AS present");
      marketEnabled = existingMarket.rows[0].present;
    }
    if (marketEnabled) {
      const marketSchema = fs.readFileSync('/app/market-data/schema.sql', 'utf8');
      await migrationClient.query(marketSchema);
    }
    // La migración solo se ejecuta al arrancar esta versión autorizada.
    await migrationClient.query(fs.readFileSync('/app/20261225_informes_emitidos.sql', 'utf8'));

    const adminPassword = readSecret('INITIAL_ADMIN_PASSWORD_FILE', 'INITIAL_ADMIN_PASSWORD');
    const adminUsername = process.env.INITIAL_ADMIN_USER || 'admin';
    const existingUser = await migrationClient.query('SELECT id FROM app_users WHERE username = $1', [adminUsername]);
    if (existingUser.rowCount === 0) {
      if (!adminPassword || adminPassword.length < 14) {
        throw new Error('Para crear el primer administrador, INITIAL_ADMIN_PASSWORD debe tener al menos 14 caracteres');
      }
      const hash = await bcrypt.hash(adminPassword, 12);
      await migrationClient.query(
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
    await migrationClient.query(
      'INSERT INTO app_config (id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO NOTHING',
      [JSON.stringify(config)],
    );

    const count = await migrationClient.query('SELECT COUNT(*)::int AS count FROM appraisals');
    if (count.rows[0].count === 0 && fs.existsSync('/app/seed-appraisals.json')) {
      const records = JSON.parse(fs.readFileSync('/app/seed-appraisals.json', 'utf8'));
      for (const item of records) {
        await migrationClient.query(
          'INSERT INTO appraisals (id, expediente, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO NOTHING',
          [item.id, item.expediente, JSON.stringify(item)],
        );
      }
      console.log('Expedientes iniciales importados: ' + records.length);
    }
  } finally {
    if (lockAcquired) {
      try {
        await migrationClient.query('SELECT pg_advisory_unlock($1::bigint)', [MIGRATION_ADVISORY_LOCK]);
      } catch (error) {
        migrationClient.release(true);
        throw error;
      }
    }
    migrationClient.release();
  }
}

function isAgrarianAnalysisData(data = {}) {
  return String(data?.tipo_tasacion || 'rural').trim().toLowerCase() === 'rural';
}

async function registerSigpacExtract(row, userId) {
  if (!row?.data?.sigpac?.recintos?.length) return null;
  return persistSigpacExtractDocument({ analysis: row, userId: row.created_by || userId, pool, storageDir: SOURCE_DOCUMENTS_DIR });
}

async function attachSourceDocuments(row, userId) {
  let warning = null;
  try { await registerSigpacExtract(row, userId); }
  catch (error) { warning = 'No se pudo conservar el extracto SIGPAC en el almacenamiento documental: ' + error.message; }
  const result = await pool.query(
    `SELECT id, title, document_kind AS "documentKind", file_name AS "fileName",
            source_name AS "sourceName", source_url AS "sourceUrl", official_url AS "officialUrl",
            byte_length AS "byteLength", sha256, campaign, dataset_date AS "datasetDate",
            accessed_at AS "accessedAt", license, attribution
     FROM source_documents WHERE analysis_id = $1 ORDER BY created_at DESC`,
    [row.id],
  );
  return withSalidaPayload({
    ...row,
    data: {
      ...(row.data || {}),
      sourceDocuments: result.rows,
      sourceDocumentWarnings: warning ? [warning] : [],
      ...(warning ? { sourceDocumentWarning: warning } : {}),
    },
  });
}

const OUT_OF_SCOPE_ANALYSIS_MESSAGE = 'Este análisis histórico está fuera del ámbito agrario y se conserva solo para consulta; no se pueden generar nuevos informes agrarios.';

function requireAuth(req, res, next) {
  if (!req.session?.user) return res.status(401).json({ detail: 'Sesión caducada o no iniciada. Vuelve a iniciar sesión.', code: 'SESION_CADUCADA' });
  next();
}
function requireAdmin(req, res, next) {
  if (req.session?.user?.role !== 'admin') return res.status(403).json({ detail: 'Permisos insuficientes' });
  next();
}

// --- T10: tipo de salida, finalidad y CEE ---------------------------------
// Espejo servidor de frontend/assets/js/finalidad-sesion.js (la imagen de la
// API no incluye frontend/). Se guarda en el JSON existente
// data.initialAssumptions: sin migración y compatible con análisis previos
// (sin tipoSalida: con finalidad = informe, sin finalidad = dossier).
// Ningún texto promete conformidad ECO/805/2003 ni tasación homologada.
// Gate de despliegue autorizado por Manuel (2026-12-25): solo dossier
// territorial. Activo por defecto; TASACIONES_DOSSIER_ONLY=0 lo desactiva
// en un despliegue futuro expresamente autorizado. Los datos históricos
// de valoración se conservan en BD, pero no se crea/edita/regenera nada.
const DOSSIER_ONLY = !['0', 'false', 'no', 'off'].includes(
  String(process.env.TASACIONES_DOSSIER_ONLY ?? '1').trim().toLowerCase());
const DOSSIER_ONLY_MESSAGE = 'Despliegue solo dossier territorial: el informe de valoración, las finalidades hipotecaria/ECO, el CEE como requisito y las hojas de valoración no están activados. Los datos históricos se conservan sin modificarse.';
function dossierOnlyBlock(req, res, next) {
  if (DOSSIER_ONLY) return res.status(422).json({ detail: DOSSIER_ONLY_MESSAGE, code: 'DOSSIER_ONLY' });
  return next();
}
const TIPOS_SALIDA = new Set(['dossier_sin_valor', 'informe_valoracion']);
const FINALIDADES_T10 = new Set(['hipotecaria', 'eco805', 'otra']);
const ESTADOS_CEE_T10 = new Set(['registrado', 'solicitud', 'no_aportado', 'no_aplica', 'no_comprobado']);
const FINALIDAD_ETIQUETAS = {
  hipotecaria: 'Garantía hipotecaria',
  eco805: 'Otra finalidad ECO (distinta de garantía hipotecaria)',
  otra: 'Otra finalidad (compraventa, fiscal, judicial, expropiación u otra)',
};
const TIPO_SALIDA_ETIQUETAS = {
  dossier_sin_valor: 'Dossier territorial sin valor',
  informe_valoracion: 'Informe de valoración por finalidad',
};
const ALCANCE_POR_SALIDA = {
  dossier_sin_valor: 'Dossier territorial sin valor: no contiene valoración, no es una tasación homologada y no se le pide finalidad financiera ni CEE.',
  hipotecaria: 'Informe de valoración con finalidad de garantía hipotecaria. Elegir esta finalidad no implica conformidad con la Orden ECO/805/2003 ni que sea una tasación homologada.',
  eco805: 'Informe de valoración para otra finalidad ECO, separada de la garantía hipotecaria. No implica conformidad con la Orden ECO/805/2003 ni que sea una tasación homologada.',
  otra: 'Informe de valoración para otra finalidad. No implica conformidad con la Orden ECO/805/2003 ni que sea una tasación homologada.',
};
const REGLA_CEE = 'Regla CEE: solo se pide cuando hay edificación (catastral, declarada u observada no catastrada) y la finalidad lo hace pertinente (garantía hipotecaria u otra finalidad ECO; en otra finalidad se registra si se aporta, sin bloquear). Sin edificación catastral no se pide. «No aportado», «no aplica» y «no comprobado» son estados distintos.';
const CONCLUSION_SIN_EDIFICACION = 'Sin edificación catastral según Catastro; CEE no aplicable según los datos consultados';

function derivarTipoSalida(assumptions = {}, dossierOnly = DOSSIER_ONLY) {
  if (dossierOnly) return 'dossier_sin_valor';
  if (TIPOS_SALIDA.has(assumptions.tipoSalida)) return assumptions.tipoSalida;
  return FINALIDADES_T10.has(assumptions.finalidad) ? 'informe_valoracion' : 'dossier_sin_valor';
}

function validatePreTasacion(data) {
  return validateDocumentacion(data, derivarTipoSalida(data.initialAssumptions || {}));
}

function error422(message) { const error = new Error(message); error.status = 422; return error; }

// Valida/guarda tipoSalida+finalidad+CEE sobre normalizeTasacionInputs
// (pre-tasar.js), que descarta campos nuevos y no conoce finalidad null ni
// estadoCee «no_comprobado»: se le pasan placeholders y se restaura después.
function normalizeAssumptionsWithSalida(body = {}, dossierOnly = DOSSIER_ONLY) {
  const source = body.initialAssumptions && typeof body.initialAssumptions === 'object' && !Array.isArray(body.initialAssumptions)
    ? body.initialAssumptions : {};
  const tipoSolicitado = String(source.tipoSalida || '').trim().toLowerCase();
  const finalidadSolicitada = String(source.finalidad || '').trim().toLowerCase();
  if (dossierOnly && (tipoSolicitado === 'informe_valoracion' || FINALIDADES_T10.has(finalidadSolicitada))) {
    throw error422(DOSSIER_ONLY_MESSAGE);
  }
  if (source.tipoSalida != null && source.tipoSalida !== '' && !TIPOS_SALIDA.has(String(source.tipoSalida).trim().toLowerCase())) {
    throw error422('El tipo de salida no es válido: dossier_sin_valor o informe_valoracion.');
  }
  const tipoSalida = derivarTipoSalida({
    tipoSalida: String(source.tipoSalida || '').trim().toLowerCase() || undefined,
    finalidad: String(source.finalidad || '').trim().toLowerCase() || undefined,
  }, dossierOnly);
  const manual = source.edificacionObservadaNoCatastrada === true;
  const nota = String(source.notaEdificacionManual || '').trim().slice(0, 500);
  let fecha = String(source.fechaCorreccionManual || '').trim();
  if (fecha && (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha + 'T00:00:00Z')))) {
    throw error422('La fecha de la corrección manual no es válida.');
  }
  if (tipoSalida === 'informe_valoracion') {
    if (!FINALIDADES_T10.has(String(source.finalidad || '').trim().toLowerCase())) {
      throw error422('Elige la finalidad del informe de valoración (garantía hipotecaria, otra finalidad ECO u otra finalidad).');
    }
    if (source.estadoCee != null && source.estadoCee !== '' && !ESTADOS_CEE_T10.has(String(source.estadoCee).trim().toLowerCase())) {
      throw error422('El estado del CEE no es válido.');
    }
    if (manual && !nota) throw error422('La corrección manual de edificación observada no catastrada requiere una nota.');
    if (manual && !fecha) fecha = new Date().toISOString().slice(0, 10);
  }
  const estadoCee = tipoSalida === 'dossier_sin_valor'
    ? 'no_aplica'
    : (String(source.estadoCee || '').trim().toLowerCase() || 'no_aportado');
  const { tipo_tasacion, initialAssumptions } = normalizeTasacionInputs({
    ...body,
    initialAssumptions: {
      ...source,
      finalidad: tipoSalida === 'dossier_sin_valor' ? 'otra' : String(source.finalidad).trim().toLowerCase(),
      estadoCee: estadoCee === 'no_comprobado' ? 'no_aportado' : estadoCee,
    },
  });
  return {
    tipo_tasacion,
    initialAssumptions: {
      ...initialAssumptions,
      tipoSalida,
      finalidad: tipoSalida === 'dossier_sin_valor' ? null : String(source.finalidad).trim().toLowerCase(),
      estadoCee,
      ...(tipoSalida === 'dossier_sin_valor'
        ? { ceeFechaRegistro: '', ceeCalificacionEnergia: '', ceeCalificacionEmisiones: '' } : {}),
      edificacionObservadaNoCatastrada: tipoSalida === 'informe_valoracion' && manual,
      notaEdificacionManual: tipoSalida === 'informe_valoracion' && manual ? nota : null,
      fechaCorreccionManual: tipoSalida === 'informe_valoracion' && manual ? fecha : null,
    },
  };
}

// Payload exacto que viaja al generador PDF (render en report.js /
// valuation-engine/report.js, otro agente): salida { tipoSalida, finalidad,
// finalidadEtiqueta, tipoSalidaEtiqueta, alcance, regla, cee { estado,
// estadoDeclarado, aplicable, pedirCee, pendiente, bloquea, conclusion,
// edificacion { unidadesConstructivas, superficieConstruidaM2,
// estadoConstruccion, observadaNoCatastrada, notaEdificacionManual,
// fechaCorreccionManual } } }, además de tipoSalida/finalidad en la raíz.
function buildSalidaPayload(data = {}, dossierOnly = DOSSIER_ONLY) {
  const a = data?.initialAssumptions && typeof data.initialAssumptions === 'object' ? data.initialAssumptions : {};
  const tipoSalida = derivarTipoSalida(a, dossierOnly);
  const finalidad = tipoSalida === 'dossier_sin_valor' ? null : (FINALIDADES_T10.has(a.finalidad) ? a.finalidad : null);
  const estadoConstruccion = String(a.estadoConstruccion || 'desconocido').toLowerCase();
  const estadoDeclarado = ESTADOS_CEE_T10.has(a.estadoCee) ? a.estadoCee : 'no_aportado';
  const constructions = Array.isArray(data?.constructions) ? data.constructions : null;
  const unidades = constructions ? constructions.length : null;
  const superficies = constructions
    ? constructions.map(item => Number(item?.surfaceM2)).filter(value => Number.isFinite(value)) : [];
  const construida = constructions == null ? null
    : (constructions.length === 0 ? 0 : (superficies.length ? superficies.reduce((sum, v) => sum + v, 0) : null));
  const manual = a.edificacionObservadaNoCatastrada === true;
  const nota = manual ? (String(a.notaEdificacionManual || '').trim() || null) : null;
  const fecha = manual ? (String(a.fechaCorreccionManual || '').trim() || null) : null;
  const edificacion = {
    unidadesConstructivas: unidades, superficieConstruidaM2: construida,
    estadoConstruccion, observadaNoCatastrada: manual,
    notaEdificacionManual: nota, fechaCorreccionManual: fecha,
  };
  const base = {
    tipoSalida, finalidad,
    finalidadEtiqueta: finalidad ? FINALIDAD_ETIQUETAS[finalidad] : null,
    tipoSalidaEtiqueta: TIPO_SALIDA_ETIQUETAS[tipoSalida],
    alcance: tipoSalida === 'dossier_sin_valor' ? ALCANCE_POR_SALIDA.dossier_sin_valor : (ALCANCE_POR_SALIDA[finalidad] || ALCANCE_POR_SALIDA.otra),
    regla: REGLA_CEE,
  };
  const cee = (estado, pedirCee, pendiente, bloquea, conclusion) => ({
    estado, estadoDeclarado, aplicable: estado !== 'no_aplica',
    pedirCee, pendiente, bloquea, conclusion, edificacion,
  });
  if (tipoSalida === 'dossier_sin_valor') {
    return { ...base, cee: cee('no_aplica', false, false, false,
      'CEE no aplicable a un dossier territorial sin valor; no se pide finalidad financiera ni CEE en esta salida.') };
  }
  const hayCatastral = (unidades != null && unidades > 0) || (construida != null && construida > 0);
  const sinCatastral = unidades === 0 && !(construida != null && construida > 0);
  const declarada = estadoConstruccion === 'terminado' || estadoConstruccion === 'en_construccion';
  const hayEdificacion = hayCatastral || manual || declarada;
  const pertinente = finalidad === 'hipotecaria' || finalidad === 'eco805';
  if (!hayEdificacion) {
    if (sinCatastral || estadoConstruccion === 'sin_edificacion') {
      const pendienteConfirmar = sinCatastral && estadoConstruccion === 'desconocido';
      return { ...base, cee: cee('no_aplica', false, pendienteConfirmar, false,
        CONCLUSION_SIN_EDIFICACION + (pendienteConfirmar
          ? '. Pendiente visible: el estado de edificación está «no determinado»; confirma si existe edificación observada no catastrada.'
          : '.')) };
    }
    return { ...base, cee: cee('no_comprobado', false, true, false,
      'Edificación no determinada: no puede concluirse «sin edificación». CEE no comprobado; pendiente de comprobación antes de concluir sobre el CEE.') };
  }
  const origen = manual && !hayCatastral
    ? `Edificación observada no catastrada (corrección manual${fecha ? ' de ' + fecha : ''}${nota ? ': ' + nota : ''}). ` : '';
  if (estadoDeclarado === 'registrado' || estadoDeclarado === 'solicitud') {
    return { ...base, cee: cee(estadoDeclarado, true, false, false,
      origen + `CEE declarado como ${estadoDeclarado === 'registrado' ? 'registrado' : 'registrado con solicitud de inscripción'}; declaración pendiente de revisión documental, no verificada por la plataforma.`) };
  }
  if (estadoDeclarado === 'no_aplica') {
    return { ...base, cee: cee('no_comprobado', true, true, pertinente,
      origen + 'Se declaró «CEE no aplicable» pero consta edificación: estado no comprobado, pendiente de comprobación; «no aplica» no se da por válido con edificación presente.') };
  }
  const estado = estadoDeclarado === 'no_comprobado' ? 'no_comprobado' : 'no_aportado';
  return { ...base, cee: cee(estado, true, true, pertinente,
    origen + (estado === 'no_comprobado'
      ? 'Hay edificación y el CEE está no comprobado: pendiente de comprobación.'
      : 'Hay edificación y el CEE está no aportado: pendiente de aportación.')
    + (pertinente ? ' La finalidad elegida lo hace pertinente para continuar la valoración.' : ' En esta finalidad se registra si se aporta, sin bloquear.')) };
}

function withSalidaPayload(analysisRow, dossierOnly = DOSSIER_ONLY) {
  const salida = buildSalidaPayload(analysisRow?.data || {}, dossierOnly);
  return {
    ...analysisRow, tipoSalida: salida.tipoSalida, finalidad: salida.finalidad, salida,
    data: { ...(analysisRow?.data || {}), salida },
  };
}
function withSalidaValuation(row, dossierOnly = DOSSIER_ONLY) {
  const salida = buildSalidaPayload(row?.analysis_data || {}, dossierOnly);
  return {
    ...row, tipoSalida: salida.tipoSalida, finalidad: salida.finalidad, salida,
    analysis_data: { ...(row?.analysis_data || {}), salida },
  };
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
    const revision = process.env.TASACIONES_BUILD_REVISION || process.env.GIT_SHA || '';
    res.json({ status: 'ok', service: 'tasaciones-api', database: 'connected', dossierOnly: DOSSIER_ONLY,
      marketEnabled, gitSha: /^[a-f0-9]{40}$/.test(revision) ? revision : null });
  } catch {
    res.status(503).json({ status: 'error', database: 'disconnected' });
  }
});

app.use(accessLogger(pool,SESSION_SECRET));
installDemo(app, {CESIUM_BASE_URL,OFFICIAL_SOURCE_RESOURCES,createLot, normaliseReference, fetchCadastralData, normalizeAssumptionsWithSalida,
  publicAnalysisData, buildSalidaPayload, validatePreTasacion, buildLotPdf, buildCadastralPdf,
  analyzeTerritorialContext, fetchSigpacAnalysis});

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

app.use('/api', (req, res, next) => {
  if (req.path === '/auth/logout') return next();
  if (!req.session?.user) {
    return res.status(401).json({ detail: 'Sesión caducada o no iniciada. Vuelve a iniciar sesión.', code: 'SESION_CADUCADA' });
  }
  next();
});

app.get('/api/auth/verify', requireAuth, (_req, res) => res.status(204).end());

app.get('/api/admin/access-history', requireAuth, requireAdmin, historyHandler(pool));
app.get('/api/admin/users', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT id, username AS email, role, active, created_at AS "createdAt" FROM app_users ORDER BY created_at DESC, id DESC',
    );
    res.json(result.rows);
  } catch (error) { next(error); }
});

app.post('/api/admin/users', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const email = normalizedUsername(req.body);
    const password = String(req.body?.password || '');
    const role = String(req.body?.role || 'tasador');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(422).json({ detail: 'Introduce un correo electrónico válido.' });
    }
    if (password.length < 14) {
      return res.status(422).json({ detail: 'La contraseña debe tener al menos 14 caracteres.' });
    }
    if (!['admin', 'tasador', 'consulta'].includes(role)) {
      return res.status(422).json({ detail: 'El rol seleccionado no es válido.' });
    }
    const hash = await bcrypt.hash(password, 12);
    let result;
    try {
      result = await pool.query(
        'INSERT INTO app_users (username, password_hash, role) VALUES ($1, $2, $3) RETURNING id, username AS email, role, active, created_at AS "createdAt"',
        [email, hash, role],
      );
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ detail: 'Ya existe una cuenta con ese correo electrónico.' });
      throw error;
    }
    await audit(req, 'create', 'user', String(result.rows[0].id), { email, role });
    res.status(201).json(result.rows[0]);
  } catch (error) { next(error); }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const user = req.session.user;
  res.json({
    id: user.id,
    email: user.username.includes('@') ? user.username : user.username + '@tecnologiaalcala.com',
    role: user.role,
    marketEnabled, dossierOnly: DOSSIER_ONLY,
  });
});

// Authenticated rows retain a one-way tag, never the session cookie.
function workspaceTag(req){
  return createHash('sha256').update(req.sessionID).digest('hex');
}
async function purgeSessionWorkspace(sessionId) {
  if (!retireGuests || !sessionId) return;
  const client=await pool.connect();
  let keys=[], removed=0;
  try {
    await client.query('BEGIN');
    // Only anonymous rows. Preserve any mixed lots, private documents,
    // private valuations and immutable reports, including indirect references.
    const rows=await client.query(
      'SELECT id FROM cadastral_analyses WHERE session_id=$1 AND created_by IS NULL FOR UPDATE',[sessionId]);
    const ids=rows.rows.map(r=>r.id);
    removed=ids.length;
    if(!ids.length){ await client.query('COMMIT'); return; }
    const lots=await client.query('SELECT id,created_by,member_analysis_ids FROM cadastral_lots WHERE member_analysis_ids ?| $1::text[] FOR UPDATE',[ids]);
    if(lots.rows.some(l=>l.created_by!=null || !Array.isArray(l.member_analysis_ids) || l.member_analysis_ids.some(id=>!ids.includes(id)))){
      await client.query('ROLLBACK'); return;
    }
    const lotIds=lots.rows.map(l=>l.id);
    const entities=[...ids,...lotIds];
    const protectedRows=await client.query(`
      SELECT 1 FROM informes_emitidos WHERE entity_id=ANY($1) OR analysis_id=ANY($1)
      UNION ALL SELECT 1 FROM valuation_cases WHERE analysis_id=ANY($1)
      UNION ALL SELECT 1 FROM source_documents WHERE analysis_id=ANY($1) AND created_by IS NOT NULL
      UNION ALL SELECT 1 FROM cadastral_reports WHERE analysis_id=ANY($1) AND generated_by IS NOT NULL
      UNION ALL SELECT 1 FROM generated_reports WHERE entity_id=ANY($1) AND generated_by IS NOT NULL
      LIMIT 1`,[entities]);
    if(protectedRows.rowCount){ await client.query('ROLLBACK'); return; }
    const docs=await client.query('SELECT storage_key FROM source_documents WHERE analysis_id=ANY($1::text[])',[ids]);
    keys=docs.rows.map(d=>d.storage_key).filter(Boolean);
    await client.query('DELETE FROM generated_reports WHERE entity_id = ANY($1::text[]) AND generated_by IS NULL',[entities]);
    await client.query('DELETE FROM cadastral_lots WHERE id = ANY($1::text[]) AND created_by IS NULL',[lotIds]);
    await client.query('DELETE FROM cadastral_analyses WHERE id = ANY($1::text[]) AND created_by IS NULL AND session_id=$2',[ids,sessionId]);
    await client.query('COMMIT');
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {client.release();}
  let files = 0;
  for (const key of keys) {
    const file = resolveSourceDocumentPath(SOURCE_DOCUMENTS_DIR, key);
    if (!file) continue;
    try { await fs.promises.unlink(file); files += 1; } catch (error) { if (error.code !== 'ENOENT') console.error('No se pudo eliminar documento temporal:', error.message); }
  }
  return { analyses: removed, files };
}

async function purgeExpiredWorkspaces(){
  if(!retireGuests) return;
  const rows=await pool.query(`SELECT session_id FROM cadastral_analyses
    WHERE created_by IS NULL AND session_id IS NOT NULL
    GROUP BY session_id HAVING bool_and(created_at < NOW() - INTERVAL '12 hours') LIMIT 200`);
  for(const row of rows.rows) await purgeSessionWorkspace(row.session_id);
}

app.post('/api/auth/logout', async (req,res,next)=>{
  try {
    if(retireGuests && req.session?.user?.role==='guest'){
      const guest=await pool.query('SELECT 1 FROM cadastral_analyses WHERE session_id=$1 AND created_by IS NULL LIMIT 1',[req.sessionID]);
      if(guest.rowCount){
        if (req.sessionID) await purgeSessionWorkspace(req.sessionID);
      }
    }
    req.session.destroy(error=>{
      if(error) return next(error);
      res.clearCookie('tasaciones.sid',{httpOnly:true,secure:'auto',sameSite:'strict',path:'/'});
      res.json({ok:true});
    });
  } catch(error){next(error);}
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

app.post('/api/appraisals', requireAuth, dossierOnlyBlock, async (req, res) => {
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

app.patch('/api/appraisals/:id', requireAuth, dossierOnlyBlock, async (req, res) => {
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

app.delete('/api/appraisals/:id', requireAuth, requireAdmin, dossierOnlyBlock, async (req, res) => {
  const result = await pool.query('DELETE FROM appraisals WHERE id = $1 RETURNING expediente', [req.params.id]);
  if (!result.rowCount) return res.status(404).json({ detail: 'Expediente no encontrado' });
  await audit(req, 'delete', 'appraisal', req.params.id, { expediente: result.rows[0].expediente });
  res.json({ ok: true });
});

async function readAppConfig() {
  const result = await pool.query('SELECT data FROM app_config WHERE id = 1');
  return result.rows[0]?.data ?? {};
}

async function writeAppConfig(data) {
  const result = await pool.query(
    "INSERT INTO app_config (id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW() RETURNING data",
    [JSON.stringify(data || {})],
  );
  return result.rows[0].data;
}

// Configuración pública: la clave privada del visor 3D y cualquier clave
// con pinta de secreto quedan fuera de esta respuesta y no se pueden
// sobrescribir desde aquí.
app.get('/api/config', requireAuth, async (_req, res) => {
  res.json(sanitizePublicConfig(await readAppConfig()));
});

app.put('/api/config', requireAuth, requireAdmin, async (req, res) => {
  const merged = mergePublicConfig(await readAppConfig(), req.body || {});
  const saved = await writeAppConfig(merged);
  await audit(req, 'update', 'config', '1');
  res.json(sanitizePublicConfig(saved));
});

// Estado de administración del token Cesium: write-only. Nunca devuelve
// el valor, solo si está configurado y cuándo se actualizó.
app.get('/api/admin/map-config', requireAuth, requireAdmin, async (_req, res) => {
  res.json(cesiumConfigStatus(await readAppConfig()));
});

app.put('/api/admin/map-config', requireAuth, requireAdmin, async (req, res) => {
  let next;
  try {
    next = withCesiumToken(await readAppConfig(), req.body?.token, SESSION_SECRET);
  } catch (error) {
    return res.status(error.status || 422).json({ detail: error.message });
  }
  const saved = await writeAppConfig(next);
  await audit(req, 'update', 'map_config', 'cesium-ion', { provider: 'cesium-ion', configured: true });
  return res.json(cesiumConfigStatus(saved));
});

app.delete('/api/admin/map-config', requireAuth, requireAdmin, async (req, res) => {
  const saved = await writeAppConfig(withoutCesiumToken(await readAppConfig()));
  await audit(req, 'delete', 'map_config', 'cesium-ion', { provider: 'cesium-ion', configured: false });
  res.json(cesiumConfigStatus(saved));
});

// Lectura para el visor con sesión. CesiumJS necesita el token en el
// navegador, así que debe ser dedicado y restringido por URL en ion.
app.get('/api/map-config', requireAuth, async (_req, res) => {
  res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate, proxy-revalidate');
  const data = await readAppConfig();
  const status = cesiumConfigStatus(data);
  const stored = storedCesiumConfig(data);
  if (!stored) {
    return res.json({ ...status, configured: false, message: 'Relieve 3D no configurado: falta el token de Cesium ion. Se muestra el relieve MDT/LiDAR en 2D.' });
  }
  try {
    const token = decryptCesiumToken(stored, SESSION_SECRET);
    if (!token) throw new Error('Token no disponible');
    return res.json({ ...status, configured: true, token, baseUrl: CESIUM_BASE_URL });
  } catch {
    return res.json({ ...status, configured: false, code: 'CESIUM_TOKEN_NO_DISPONIBLE', message: 'El token de Cesium ion guardado no se pudo descifrar. Vuelve a guardarlo desde Administración. Se muestra el relieve MDT/LiDAR en 2D.' });
  }
});

app.get('/api/dashboard/summary', requireAuth, async (_req, res) => {
  const result = await pool.query('SELECT COUNT(*)::int AS count FROM appraisals');
  const analyses = await pool.query('SELECT COUNT(*)::int AS count FROM cadastral_analyses');
  const valuations = await pool.query('SELECT COUNT(*)::int AS count FROM valuation_cases');
  const parcels = await pool.query('SELECT COUNT(DISTINCT parcel_reference)::int AS count FROM cadastral_analyses');
  res.json({ expedientes: result.rows[0].count, parcelas: parcels.rows[0].count, valoraciones: DOSSIER_ONLY ? 0 : valuations.rows[0].count, dossierOnly: DOSSIER_ONLY });
});


// Cadastral intelligence workflow: official non-protected data + INSPIRE geometry.
app.get('/api/cadastre/lookup/:reference', requireAuth, async (req, res, next) => {
  try {
    const data = await fetchCadastralData(req.params.reference);
    res.json(publicAnalysisData(data));
  } catch (error) {
    res.status(error.status || 502).json({ detail: error.message || 'No se pudo consultar Catastro.' });
  }
});


app.post('/api/cadastre/batch', requireAuth, async (req, res, next) => {
  try {
    const raw = Array.isArray(req.body?.references) ? req.body.references : String(req.body?.references || '').split(/[\s,;]+/);
    // Repeated references are intentional: each execution is a new historical analysis.
    const references = raw.map(value => String(value).trim().toUpperCase()).filter(Boolean);
    if (!references.length) return res.status(422).json({ detail: 'Introduce al menos una referencia catastral.' });
    if (references.length > 20) return res.status(422).json({ detail: 'El lote admite un máximo de 20 referencias por ejecución.' });
    const repeatedInputs = references.length - new Set(references).size;
    const results = new Array(references.length);
    let cursor = 0;
    async function worker() {
      while (true) {
        const index = cursor++;
        if (index >= references.length) return;
        const reference = references[index];
        try {
          const normalized = normaliseReference(reference);
          const cadastralData = await fetchCadastralData(normalized);
          const tipo_tasacion = 'rural';
          const hasBuildings = (cadastralData.constructions || []).length > 0
            || (cadastralData.cadastralUnits || []).some(unit => Number(unit.yearBuilt) > 0);
          const data = {
            ...cadastralData,
            tipo_tasacion,
            initialAssumptions: {
              tipoSalida: 'dossier_sin_valor',
              finalidad: null,
              estadoConstruccion: hasBuildings ? 'desconocido' : 'sin_edificacion',
              estadoCee: 'no_aplica',
              ceeFechaRegistro: '', ceeCalificacionEnergia: '', ceeCalificacionEmisiones: '',
              edificacionObservadaNoCatastrada: false, notaEdificacionManual: null, fechaCorreccionManual: null,
            },
          };
          const id = randomUUID();
          await pool.query('INSERT INTO cadastral_analyses (id, reference_catastral, parcel_reference, data, geometry_geojson, source_metadata, created_by, session_id) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7,$8)', [id, normalized, data.parcelReference, JSON.stringify(data), JSON.stringify(data.geometry || null), JSON.stringify(data.sources), req.session.user.id, workspaceTag(req)]);
          await audit(req, 'create', 'cadastral_analysis', id, { referenceCatastral: normalized, batch: true, tipo_tasacion });
          results[index] = { reference: normalized, status: 'created', analysisId: id, parcelReference: data.parcelReference, municipality: data.cadastralUnits?.[0]?.municipality || null, tipoTasacion: tipo_tasacion };
        } catch (error) { results[index] = { reference, status: 'error', detail: error.message || 'Consulta fallida' }; }
      }
    }
    await Promise.all(Array.from({ length: Math.min(2, references.length) }, worker));
    res.status(200).json({ total: references.length, created: results.filter(item => item.status === 'created').length, repeatedInputs, errors: results.filter(item => item.status === 'error').length, results });
  } catch (error) { next(error); }
});

app.get('/api/cadastre/analyses', requireAuth, async (_req, res, next) => {
  try {
    const isAdmin = _req.session.user.role === 'admin' && _req.query.mine !== '1';
    const query = isAdmin
      ? 'SELECT id, reference_catastral, parcel_reference, created_at, data FROM cadastral_analyses ORDER BY created_at DESC LIMIT 200'
      : 'SELECT id, reference_catastral, parcel_reference, created_at, data FROM cadastral_analyses WHERE created_by = $1 ORDER BY created_at DESC LIMIT 200';
    const result = await pool.query(query, isAdmin ? [] : [_req.session.user.id]);
    res.json(result.rows.map(row => ({
      id: row.id,
      referenceCatastral: row.reference_catastral,
      parcelReference: row.parcel_reference,
      createdAt: row.created_at,
      municipality: row.data?.cadastralUnits?.[0]?.municipality || null,
      province: row.data?.cadastralUnits?.[0]?.province || null,
      areaM2: row.data?.parcel?.areaM2 || row.data?.property?.landSurfaceM2 || null,
      tipoTasacion: row.data?.tipo_tasacion || null,
    })));
  } catch (error) { next(error); }
});

// Biblioteca documental. Conserva los registros catastrales históricos y añade
// el registro unificado para los documentos generados desde esta versión.
app.get('/api/reports', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const values = isAdmin ? [] : [req.session.user.id];
    const result = await pool.query(`
      SELECT r.id, r.report_type AS "reportType", r.entity_id AS "entityId",
             r.file_name AS "fileName", r.byte_length AS "byteLength",
             r.generated_at AS "generatedAt", r.generated_by AS "generatedBy",
             CASE WHEN r.report_type = 'cadastral' THEN a.reference_catastral WHEN r.report_type = 'lot' THEN l.name ELSE a2.reference_catastral END AS "referenceCatastral",
             CASE WHEN r.report_type = 'cadastral' THEN a.parcel_reference WHEN r.report_type = 'lot' THEN l.name ELSE a2.parcel_reference END AS "parcelReference",
             CASE WHEN r.report_type = 'cadastral' THEN a.data->'cadastralUnits'->0->>'municipality' WHEN r.report_type = 'valuation' THEN a2.data->'cadastralUnits'->0->>'municipality' WHEN r.report_type = 'lot' THEN (SELECT ca.data->'cadastralUnits'->0->>'municipality' FROM cadastral_analyses ca WHERE ca.id = l.member_analysis_ids->>0 LIMIT 1) ELSE NULL END AS municipality,
             CASE WHEN r.report_type = 'cadastral' THEN COALESCE(lower(a.data->>'tipo_tasacion') <> 'rural', FALSE)
                  WHEN r.report_type = 'valuation' THEN COALESCE(lower(a2.data->>'tipo_tasacion') <> 'rural', FALSE)
                  WHEN r.report_type = 'lot' THEN EXISTS (SELECT 1 FROM jsonb_array_elements_text(l.member_analysis_ids) AS member(value) JOIN cadastral_analyses ca ON ca.id = member.value WHERE lower(COALESCE(ca.data->>'tipo_tasacion', 'rural')) <> 'rural')
                  ELSE FALSE END AS "outOfScope"
      FROM (
        SELECT id, 'cadastral'::text AS report_type, analysis_id AS entity_id, generated_by, file_name, byte_length, generated_at
        FROM cadastral_reports cr
        WHERE NOT EXISTS (SELECT 1 FROM generated_reports gr WHERE gr.id = cr.id)
        UNION ALL
        SELECT id, report_type, entity_id, generated_by, file_name, byte_length, generated_at
        FROM generated_reports
      ) r
      LEFT JOIN cadastral_analyses a ON r.report_type = 'cadastral' AND a.id = r.entity_id
      LEFT JOIN valuation_cases v ON r.report_type = 'valuation' AND v.id = r.entity_id
      LEFT JOIN cadastral_analyses a2 ON a2.id = v.analysis_id
      LEFT JOIN cadastral_lots l ON r.report_type = 'lot' AND l.id = r.entity_id
      ${isAdmin ? '' : 'WHERE r.generated_by = $1'}
      ORDER BY r.generated_at DESC
      LIMIT 250
    `, values);
    res.json(DOSSIER_ONLY ? result.rows.filter(row => row.reportType !== 'valuation') : result.rows);
  } catch (error) { next(error); }
});

// Fuentes oficiales y documentos de evidencia asociados a los análisis agrarios.
app.get('/api/source-documents/resources', requireAuth, (_req, res) => {
  res.json(OFFICIAL_SOURCE_RESOURCES);
});

app.get('/api/source-documents', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const result = await pool.query(`
      SELECT sd.id, sd.analysis_id AS "analysisId", sd.document_kind AS "documentKind",
             sd.title, sd.source_name AS "sourceName", sd.source_url AS "sourceUrl",
             sd.official_url AS "officialUrl", sd.file_name AS "fileName",
             sd.mime_type AS "mimeType", sd.byte_length AS "byteLength", sd.sha256,
             sd.campaign, sd.dataset_date AS "datasetDate", sd.accessed_at AS "accessedAt",
             sd.license, sd.attribution, sd.created_at AS "createdAt",
             ca.reference_catastral AS "referenceCatastral",
             ca.parcel_reference AS "parcelReference",
             ca.data->'cadastralUnits'->0->>'municipality' AS municipality,
             ca.data->'sigpac'->'recintos' AS "sigpacRecintos"
      FROM source_documents sd
      JOIN cadastral_analyses ca ON ca.id = sd.analysis_id
      ${isAdmin ? '' : 'WHERE sd.created_by = $1 AND ca.created_by = $1'}
      ORDER BY sd.created_at DESC
      LIMIT 500
    `, isAdmin ? [] : [req.session.user.id]);
    for (const item of result.rows) {
      item.sigpacOfficialPdfs = (Array.isArray(item.sigpacRecintos) ? item.sigpacRecintos : []).map(recinto => ({ reference: recinto.sigpacReference || recinto.reference || '', url: buildSigpacGraphicalPdfUrl(recinto.sigpacReference || recinto.reference) })).filter(item => item.url);
      delete item.sigpacRecintos;
      const storedResult = await pool.query('SELECT * FROM source_documents WHERE id = $1', [item.id]);
      const stored = storedResult.rows[0];
      const storedPath = stored ? resolveSourceDocumentPath(SOURCE_DOCUMENTS_DIR, stored.storage_key) : null;
      if (storedPath && fs.existsSync(storedPath) && !fs.lstatSync(storedPath).isSymbolicLink()) {
        item.downloadAvailable = true;
        continue;
      }
      if (stored?.document_kind === 'derived_extract') {
        const analysisResult = await pool.query(
          isAdmin ? 'SELECT * FROM cadastral_analyses WHERE id = $1' : 'SELECT * FROM cadastral_analyses WHERE id = $1 AND created_by = $2',
          isAdmin ? [stored.analysis_id] : [stored.analysis_id, req.session.user.id],
        );
        if (analysisResult.rowCount) {
          const restored = await restoreMissingDerivedSourceDocument({ document: stored, analysis: analysisResult.rows[0], pool, storageDir: SOURCE_DOCUMENTS_DIR });
          if (restored) Object.assign(item, restored);
        }
      }
      const refreshed = await pool.query('SELECT storage_key FROM source_documents WHERE id = $1', [item.id]);
      const refreshedPath = refreshed.rowCount ? resolveSourceDocumentPath(SOURCE_DOCUMENTS_DIR, refreshed.rows[0].storage_key) : null;
      item.downloadAvailable = Boolean(refreshedPath && fs.existsSync(refreshedPath) && !fs.lstatSync(refreshedPath).isSymbolicLink());
    }
    res.json(result.rows);
  } catch (error) { next(error); }
});

app.post('/api/cadastre/analyses/:id/source-documents/sigpac', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const result = await pool.query(
      isAdmin ? 'SELECT * FROM cadastral_analyses WHERE id = $1' : 'SELECT * FROM cadastral_analyses WHERE id = $1 AND created_by = $2',
      isAdmin ? [req.params.id] : [req.params.id, req.session.user.id],
    );
    if (!result.rowCount) return res.status(404).json({ detail: 'Análisis no encontrado o sin permisos.' });
    const row = result.rows[0];
    if (!isAgrarianAnalysisData(row.data)) return res.status(409).json({ detail: OUT_OF_SCOPE_ANALYSIS_MESSAGE });
    if (!row.data?.sigpac?.recintos?.length) return res.status(409).json({ detail: 'No hay recintos SIGPAC guardados. Ejecuta primero el análisis SIGPAC.' });
    const document = await registerSigpacExtract(row, req.session.user.id);
    if (!document) return res.status(422).json({ detail: 'No se ha podido generar un extracto SIGPAC con geometría descargable.' });
    await audit(req, 'create_source_document', 'cadastral_analysis', row.id, { documentId: document.id, sha256: document.sha256, documentKind: document.documentKind });
    res.status(201).json(document);
  } catch (error) { next(error); }
});

app.post('/api/cadastre/analyses/:id/source-documents/catastro-gml', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const result = await pool.query(isAdmin ? 'SELECT * FROM cadastral_analyses WHERE id = $1' : 'SELECT * FROM cadastral_analyses WHERE id = $1 AND created_by = $2', isAdmin ? [req.params.id] : [req.params.id, req.session.user.id]);
    if (!result.rowCount) return res.status(404).json({ detail: 'Análisis no encontrado o sin permisos.' });
    const row = result.rows[0];
    if (!isAgrarianAnalysisData(row.data)) return res.status(409).json({ detail: OUT_OF_SCOPE_ANALYSIS_MESSAGE });
    const document = await persistOfficialCadastralGml({ analysis: row, userId: req.session.user.id, pool, storageDir: SOURCE_DOCUMENTS_DIR });
    await audit(req, 'preserve_official_source_document', 'cadastral_analysis', row.id, { documentId: document.id, sha256: document.sha256, fileName: document.fileName });
    res.status(201).json(document);
  } catch (error) {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 502;
    res.status(status).json({ detail: error.message || 'No se pudo descargar el GML oficial de Catastro.' });
  }
});

app.post('/api/cadastre/analyses/:id/source-documents/sigpac-original', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const result = await pool.query(
      isAdmin ? 'SELECT * FROM cadastral_analyses WHERE id = $1' : 'SELECT * FROM cadastral_analyses WHERE id = $1 AND created_by = $2',
      isAdmin ? [req.params.id] : [req.params.id, req.session.user.id],
    );
    if (!result.rowCount) return res.status(404).json({ detail: 'Analisis no encontrado o sin permisos.' });
    const row = result.rows[0];
    if (!isAgrarianAnalysisData(row.data)) return res.status(409).json({ detail: OUT_OF_SCOPE_ANALYSIS_MESSAGE });
    const document = await persistOfficialSigpacMunicipalityOriginal({
      analysis: row, userId: req.session.user.id, pool, storageDir: SOURCE_DOCUMENTS_DIR,
      campaign: req.body?.campaign || null,
    });
    await audit(req, 'preserve_official_source_document', 'cadastral_analysis', row.id, {
      documentId: document.id, sha256: document.sha256, campaign: document.campaign, fileName: document.fileName,
    });
    res.status(201).json(document);
  } catch (error) {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 502;
    res.status(status).json({ detail: error.message || 'No se pudo conservar el original SIGPAC.' });
  }
});

app.get('/api/source-documents/:id/download', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const result = await pool.query(
      isAdmin ? 'SELECT * FROM source_documents WHERE id = $1' : 'SELECT * FROM source_documents WHERE id = $1 AND created_by = $2',
      isAdmin ? [req.params.id] : [req.params.id, req.session.user.id],
    );
    if (!result.rowCount) return res.status(404).json({ detail: 'Documento no encontrado o sin permisos.' });
    const document = result.rows[0];
    const filePath = resolveSourceDocumentPath(SOURCE_DOCUMENTS_DIR, document.storage_key);
    if (!filePath || !fs.existsSync(filePath) || fs.lstatSync(filePath).isSymbolicLink()) return res.status(410).json({ detail: 'El archivo no está disponible en el almacenamiento persistente.' });
    const bytes = await fs.promises.readFile(filePath);
    const actualHash = createHash('sha256').update(bytes).digest('hex');
    if (actualHash !== document.sha256 || bytes.length !== Number(document.byte_length)) return res.status(409).json({ detail: 'El archivo no supera la verificación de integridad SHA-256; no se descargará.' });
    const fileName = String(document.file_name || 'documento.geojson').replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 120);
    res.setHeader('Content-Type', document.mime_type || 'application/geo+json');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', String(bytes.length));
    res.setHeader('X-Content-SHA256', document.sha256);
    return res.send(bytes);
  } catch (error) { next(error); }
});

app.get('/api/reports/:id/download', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const result = await pool.query(
      isAdmin ? 'SELECT * FROM generated_reports WHERE id = $1' : 'SELECT * FROM generated_reports WHERE id = $1 AND generated_by = $2',
      isAdmin ? [req.params.id] : [req.params.id, req.session.user.id],
    );
    if (!result.rowCount) {
      const legacy = await pool.query(
        isAdmin ? 'SELECT id, analysis_id AS entity_id, file_name FROM cadastral_reports WHERE id = $1' : 'SELECT id, analysis_id AS entity_id, file_name FROM cadastral_reports WHERE id = $1 AND generated_by = $2',
        isAdmin ? [req.params.id] : [req.params.id, req.session.user.id],
      );
      if (!legacy.rowCount) return res.status(404).json({ detail: 'Informe no encontrado o sin permisos.' });
      // No existían bytes históricos: no regenerar con el id antiguo y
      // presentarlos como el original. Se conserva el registro y análisis.
      return res.status(409).json({ detail: 'Informe histórico sin PDF original archivado. Genere un nuevo informe desde su análisis; el registro anterior se conserva.', code: 'LEGACY_REPORT_NOT_ARCHIVED' });
    }
    const report = result.rows[0];
    if (DOSSIER_ONLY && report.report_type === 'valuation') {
      return res.status(422).json({ detail: DOSSIER_ONLY_MESSAGE, code: 'DOSSIER_ONLY' });
    }
    const archivo = await leerReporteDb(pool, report.id, req.session.user.id, isAdmin);
    if (!archivo) return res.status(409).json({ detail: 'Informe histórico sin PDF original archivado. Genere un nuevo informe desde su expediente; no se reconstruirá el original con datos distintos.', code: 'LEGACY_REPORT_NOT_ARCHIVED' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName(archivo.fileName)}"`);
    res.setHeader('Content-Length', String(archivo.pdf.length));
    res.setHeader('X-Content-SHA256', archivo.hashSha256);
    return res.send(archivo.pdf);
  } catch (error) { next(error); }
});

app.post('/api/cadastre/analyses', requireAuth, async (req, res, next) => {
  try {
    const reference = normaliseReference(req.body?.referenceCatastral);
    const { tipo_tasacion, initialAssumptions } = normalizeAssumptionsWithSalida(req.body || {});
    const cadastralData = await fetchCadastralData(reference);
    const data = { ...cadastralData, tipo_tasacion, initialAssumptions, dataVersion: randomUUID() };
    const id = randomUUID();
    const geometry = data.geometry || null;
    await pool.query(
      'INSERT INTO cadastral_analyses (id, reference_catastral, parcel_reference, data, geometry_geojson, source_metadata, created_by, session_id) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8)',
      [id, reference, data.parcelReference, JSON.stringify(data), JSON.stringify(geometry), JSON.stringify(data.sources), req.session.user.id, workspaceTag(req)],
    );
    await audit(req, 'create', 'cadastral_analysis', id, { referenceCatastral: reference, tipo_tasacion, tipoSalida: initialAssumptions.tipoSalida, finalidad: initialAssumptions.finalidad });
    res.status(201).json({ id, referenceCatastral: reference, parcelReference: data.parcelReference, createdAt: new Date().toISOString(), data: { ...publicAnalysisData(data), salida: buildSalidaPayload(data) } });
  } catch (error) {
    res.status(error.status || 502).json({ detail: error.message || 'No se pudo crear el análisis catastral.' });
  }
});

app.get('/api/cadastre/analyses/:id', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin' && req.query.mine !== '1';
    const query = isAdmin
      ? 'SELECT * FROM cadastral_analyses WHERE id = $1'
      : 'SELECT * FROM cadastral_analyses WHERE id = $1 AND created_by = $2';
    const result = await pool.query(query, isAdmin ? [req.params.id] : [req.params.id, req.session.user.id]);
    if (!result.rowCount) return res.status(404).json({ detail: 'Análisis no encontrado.' });
    const row = result.rows[0];
    res.json({ id: row.id, referenceCatastral: row.reference_catastral, parcelReference: row.parcel_reference, createdAt: row.created_at, data: { ...publicAnalysisData(row.data), salida: buildSalidaPayload(row.data || {}) }, geometry: row.geometry_geojson, sources: row.source_metadata });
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
    if (!isAgrarianAnalysisData(row.data)) return res.status(409).json({ detail: OUT_OF_SCOPE_ANALYSIS_MESSAGE });
    if (req.query.format === 'json') {
      res.set('Cache-Control','private, no-store');
      return res.attachment('dossier-agrario.json').json({...buildDossier(row), generado:new Date().toISOString()});
    }
    const documentedAnalysis = await attachSourceDocuments(row, req.session.user.id);
    const reportId = randomUUID();
    const bundle = req.query.format === 'zip' ? await dossierZip(documentedAnalysis, undefined, reportId) : null;
    const pdf = bundle?.pdf ?? await buildCadastralPdf(documentedAnalysis, { informeId: reportId });
    const fileName = `dossier-catastral-${row.parcel_reference}.pdf`;
    const archivo = await archivarReporteDb(pool, { id: reportId, tipo: 'cadastral', entidad: row.id,
      usuario: req.session.user.id, fileName, pdf, tipoSalida: 'dossier_sin_valor',
      versionDatos: documentedAnalysis.data?.dataVersion ?? null,
      snapshot: { analysisId: row.id, data: publicAnalysisData(documentedAnalysis.data), geometry: row.geometry_geojson, createdAt: row.created_at } });
    res.setHeader('X-Content-SHA256', archivo.hashSha256);
    await audit(req, 'generate_pdf', 'cadastral_analysis', row.id, { reportId, fileName, byteLength: pdf.length });
    if (bundle) {
      res.removeHeader('X-Content-SHA256');
      return res.attachment('dossier-'+reportId+'.zip').send(bundle.zip);
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName(fileName)}"`);
    res.setHeader('Content-Length', String(pdf.length));
    res.send(pdf);
  } catch (error) { next(error); }
});

function isOutOfScopeAnalysis(data = {}) {
  const type = String(data?.tipo_tasacion || '').trim().toLowerCase();
  return Boolean(type && type !== 'rural');
}

function outOfScopeAnalysisError() {
  const error = new Error('Este analisis historico esta fuera del ambito agrario y se conserva solo para consulta.');
  error.status = 409;
  return error;
}

function lotMemberGeometries(rows = []) {
  return rows
    .map(row => ({
      referenceCatastral: row.reference_catastral,
      parcelReference: row.parcel_reference || String(row.reference_catastral || '').slice(0, 14),
      areaM2: row.data?.parcel?.areaM2 ?? row.data?.property?.landSurfaceM2 ?? null,
      geometry: row.geometry_geojson || row.data?.geometry || null,
    }))
    .filter(member => member.geometry);
}

async function getLotRows(req, ids) {
  const uniqueIds = [...new Set(ids.map(value => String(value)))];
  if (uniqueIds.length < 2) throw new Error('Selecciona al menos dos análisis para crear un lote.');
  if (uniqueIds.length > 100) throw new Error('Un lote admite como máximo 100 análisis de origen.');
  const isAdmin = req.session.user.role === 'admin';
  const query = isAdmin
    ? 'SELECT id, reference_catastral, parcel_reference, geometry_geojson, data, created_by FROM cadastral_analyses WHERE id = ANY($1::text[])'
    : 'SELECT id, reference_catastral, parcel_reference, geometry_geojson, data, created_by FROM cadastral_analyses WHERE id = ANY($1::text[]) AND created_by = $2';
  const result = await pool.query(query, isAdmin ? [uniqueIds] : [uniqueIds, req.session.user.id]);
  if (result.rowCount !== uniqueIds.length) throw new Error('Algún análisis seleccionado no existe o no tienes permiso para utilizarlo.');
  if (result.rows.some(row => isOutOfScopeAnalysis(row.data))) throw outOfScopeAnalysisError();
  return result.rows;
}

app.get('/api/cadastre/lots', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin' && req.query.mine !== '1';
    const query = isAdmin
      ? 'SELECT id, lot_type, name, member_analysis_ids, area_m2, data, created_at FROM cadastral_lots ORDER BY created_at DESC LIMIT 100'
      : 'SELECT id, lot_type, name, member_analysis_ids, area_m2, data, created_at FROM cadastral_lots WHERE created_by=$1 ORDER BY created_at DESC LIMIT 100';
    const result = await pool.query(query, isAdmin ? [] : [req.session.user.id]);
    res.json(result.rows.map(row => ({ id: row.id, type: row.lot_type, name: row.name, memberAnalysisIds: row.member_analysis_ids, memberCount: row.member_analysis_ids.length, areaM2: row.area_m2, data: row.data, createdAt: row.created_at })));
  } catch (error) { next(error); }
});

app.post('/api/cadastre/lots', requireAuth, async (req, res, next) => createLot(req,res));

async function createLot(req,res,demoRows,demoLots) {
  try {
    const type = String(req.body?.type || '');
    const name = String(req.body?.name || '').trim().slice(0, 120);
    if (!['cadastral', 'sigpac'].includes(type)) return res.status(422).json({ detail: 'El tipo de lote debe ser catastral o SIGPAC.' });
    if (!name) return res.status(422).json({ detail: 'Indica un nombre para el lote.' });
    const rows = demoRows ?? await getLotRows(req, Array.isArray(req.body?.analysisIds) ? req.body.analysisIds : []);
    if (rows.some(row => !isAgrarianAnalysisData(row.data))) return res.status(422).json({ detail: 'No se pueden agrupar análisis históricos fuera del ámbito agrario en un nuevo lote.' });
    let geometries = [];
    let lotData = { sourceAnalysisIds: rows.map(row => row.id), sourceReferences: rows.map(row => row.reference_catastral) };
    if (type === 'cadastral') {
      const missingGeometry = rows.filter(row => !(row.geometry_geojson || row.data?.geometry));
      if (missingGeometry.length) throw new Error(`${missingGeometry.length} análisis seleccionados no tienen geometría catastral y no pueden incluirse en el lote.`);
      geometries = rows.map(row => row.geometry_geojson || row.data?.geometry);
      lotData.unit = 'parcelas catastrales';
    } else {
      const recintosByReference = new Map();
      const sigpacByParcel = new Map();
      const sigpacSources = [];
      const sigpacWarnings = [];
      for (const row of rows) {
        let sigpac = row.data?.sigpac;
        if (!sigpac?.recintos?.some(item => item.geometry)) {
          const geometry = row.geometry_geojson || row.data?.geometry;
          if (!geometry) { sigpacWarnings.push(`No se pudo consultar SIGPAC para ${row.reference_catastral}: falta la geometría catastral de origen.`); continue; }
          const parcelKey = row.parcel_reference || row.reference_catastral;
          if (sigpacByParcel.has(parcelKey)) sigpac = sigpacByParcel.get(parcelKey);
          else { sigpac = await fetchSigpacAnalysis(geometry); sigpacByParcel.set(parcelKey, sigpac); }
          if(demoRows) row.data.sigpac=sigpac;
          else await pool.query("UPDATE cadastral_analyses SET data=jsonb_set(COALESCE(data,'{}'::jsonb),'{sigpac}',$2::jsonb,TRUE) WHERE id=$1", [row.id, JSON.stringify(sigpac)]);
        }
        const parcelKey = row.parcel_reference || row.reference_catastral;
        if (!sigpacByParcel.has(parcelKey)) sigpacByParcel.set(parcelKey, sigpac);
        sigpacSources.push(...(sigpac?.sources || []));
        sigpacWarnings.push(...(sigpac?.warnings || []));
        for (const item of sigpac?.recintos || []) {
          if (!item.geometry) continue;
          const key = item.sigpacReference || String(item.id || JSON.stringify(item.geometry));
          if (!recintosByReference.has(key)) recintosByReference.set(key, []);
          recintosByReference.get(key).push(item);
        }
      }
      const { selected: recintos, excluded: excludedRecintos } = selectSigpacLotRecintos(
        [...recintosByReference.values()].flat(),
      );
      if (!recintos.length) throw new Error('No quedan recintos SIGPAC con solape significativo para formar el lote.');
      if (excludedRecintos.length) {
        sigpacWarnings.push(
          `Se excluyeron ${excludedRecintos.length} recinto(s) SIGPAC de contacto residual (${excludedRecintos.map(item => item.sigpacReference).filter(Boolean).join(', ')}): su geometría completa habría creado corredores artificiales fuera de las parcelas.`,
        );
      }
      geometries = recintos.map(item => item.geometry);
      lotData = { ...lotData, unit: 'recintos SIGPAC', recintos: recintos.map(({ geometry, ...item }) => item), recintosCount: recintos.length, excludedRecintos, sources: sigpacSources, warnings: [...new Set(sigpacWarnings)] };
    }
    lotData.sources = collectLotSourceRecords(rows, lotData);
    const merged = mergePolygonGeometries(geometries);
    const id = randomUUID();
    if(demoLots){
      const createdAt=new Date().toISOString();
      demoLots.set(id,{id,memberGeometries:lotMemberGeometries(rows),lot_type:type,name,member_analysis_ids:rows.map(r=>r.id),geometry_geojson:merged.geometry,area_m2:merged.areaM2,data:lotData,created_at:createdAt});
      return res.status(201).json({id,type,name,memberCount:rows.length,areaM2:merged.areaM2,geometry:merged.geometry,memberGeometries:lotMemberGeometries(rows),data:lotData,createdAt});
    }
    const result = await pool.query(
      'INSERT INTO cadastral_lots (id, lot_type, name, member_analysis_ids, geometry_geojson, area_m2, data, created_by) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7::jsonb,$8) RETURNING created_at',
      [id, type, name, JSON.stringify(rows.map(row => row.id)), JSON.stringify(merged.geometry), merged.areaM2, JSON.stringify(lotData), req.session.user.id],
    );
    await audit(req, 'create', 'cadastral_lot', id, { type, name, memberCount: rows.length, areaM2: merged.areaM2 });
    res.status(201).json({ id, type, name, memberCount: rows.length, areaM2: merged.areaM2, geometry: merged.geometry, memberGeometries: lotMemberGeometries(rows), data: lotData, createdAt: result.rows[0].created_at });
  } catch (error) {
    if(demoRows) throw error;
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
      ? error.status
      : (/Selecciona al menos|como m\u00e1ximo|no existe o no tienes permiso|no tienen geometr\u00eda|No hay geometr\u00edas|No se pudo unir/.test(error.message) ? 422 : 502);
    res.status(status).json({ detail: error.message || 'No se pudo crear el lote.' });
  }
}

app.get('/api/cadastre/lots/:id', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin' && req.query.mine !== '1';
    const query = isAdmin ? 'SELECT * FROM cadastral_lots WHERE id=$1' : 'SELECT * FROM cadastral_lots WHERE id=$1 AND created_by=$2';
    const result = await pool.query(query, isAdmin ? [req.params.id] : [req.params.id, req.session.user.id]);
    if (!result.rowCount) return res.status(404).json({ detail: 'Lote no encontrado.' });
    const row = result.rows[0];
    const memberQuery = isAdmin
      ? 'SELECT id, reference_catastral, parcel_reference, geometry_geojson, data FROM cadastral_analyses WHERE id = ANY($1::text[])'
      : 'SELECT id, reference_catastral, parcel_reference, geometry_geojson, data FROM cadastral_analyses WHERE id = ANY($1::text[]) AND created_by = $2';
    const memberIds = row.member_analysis_ids || row.data?.sourceAnalysisIds || [];
    const members = await pool.query(memberQuery, isAdmin ? [memberIds] : [memberIds, req.session.user.id]);
    const data = { ...(row.data || {}), sources: collectLotSourceRecords(members.rows, row.data || {}) };
    if (members.rowCount !== memberIds.length) data.sourceProvenanceWarning = 'No se pudieron recuperar las fuentes de todos los análisis de origen.';
    else delete data.sourceProvenanceWarning;
    res.json({ id: row.id, type: row.lot_type, name: row.name, memberAnalysisIds: row.member_analysis_ids, areaM2: row.area_m2, geometry: row.geometry_geojson, memberGeometries: lotMemberGeometries(members.rows), data, sources: data.sources, territorial: data.territorial || null, createdAt: row.created_at });
  } catch (error) { next(error); }
});

app.get('/api/cadastre/lots/:id/report.pdf', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const query = isAdmin ? 'SELECT * FROM cadastral_lots WHERE id = $1' : 'SELECT * FROM cadastral_lots WHERE id = $1 AND created_by = $2';
    const result = await pool.query(query, isAdmin ? [req.params.id] : [req.params.id, req.session.user.id]);
    if (!result.rowCount) return res.status(404).json({ detail: 'Lote no encontrado o sin permisos.' });
    const lot = result.rows[0];
    const members = await getLotRows(req, lot.member_analysis_ids);
    if (members.some(member => !isAgrarianAnalysisData(member.data))) return res.status(409).json({ detail: 'Este lote contiene análisis históricos fuera del ámbito agrario; se conserva solo para consulta.' });
    if (req.query.format === 'json') {
      res.set('Cache-Control','private, no-store');
      return res.attachment('dossier-agrario.json').json({...buildDossier(lot, members), generado:new Date().toISOString()});
    }
    const documentedMembers = await Promise.all(members.map(member => attachSourceDocuments(member, req.session.user.id)));
    const reportId = randomUUID();
    const bundle = req.query.format === 'zip' ? await dossierZip(lot, documentedMembers, reportId) : null;
    const pdf = bundle?.pdf ?? await buildLotPdf(lot, documentedMembers, { informeId: reportId });
    const fileName = `informe-lote-agrario-${safeDownloadName(lot.name, 'lote').replace(/\.pdf$/i, '')}.pdf`;
    const archivo = await archivarReporteDb(pool, { id: reportId, tipo: 'lot', entidad: lot.id,
      usuario: req.session.user.id, fileName, pdf, tipoSalida: 'dossier_sin_valor',
      versionDatos: lot.data?.dataVersion ?? null,
      snapshot: { lot: { id: lot.id, data: publicAnalysisData(lot.data), geometry: lot.geometry_geojson }, members: documentedMembers.map(member => ({ id: member.id, data: publicAnalysisData(member.data), geometry: member.geometry_geojson })) } });
    res.setHeader('X-Content-SHA256', archivo.hashSha256);
    await audit(req, 'generate_pdf', 'cadastral_lot', lot.id, { reportId, fileName, byteLength: pdf.length, memberCount: members.length });
    if (bundle) {
      res.removeHeader('X-Content-SHA256');
      return res.attachment('dossier-'+reportId+'.zip').send(bundle.zip);
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName(fileName)}"`);
    res.setHeader('Content-Length', String(pdf.length));
    res.send(pdf);
  } catch (error) { next(error); }
});

app.post('/api/cadastre/lots/:id/territorial', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const query = isAdmin ? 'SELECT id, geometry_geojson, data, member_analysis_ids FROM cadastral_lots WHERE id=$1' : 'SELECT id, geometry_geojson, data, member_analysis_ids FROM cadastral_lots WHERE id=$1 AND created_by=$2';
    const result = await pool.query(query, isAdmin ? [req.params.id] : [req.params.id, req.session.user.id]);
    if (!result.rowCount) return res.status(404).json({ detail: 'Lote no encontrado.' });
    const row = result.rows[0];
    const memberIds = row.member_analysis_ids || row.data?.sourceAnalysisIds || [];
    const memberQuery = isAdmin
      ? 'SELECT data FROM cadastral_analyses WHERE id = ANY($1::text[])'
      : 'SELECT data FROM cadastral_analyses WHERE id = ANY($1::text[]) AND created_by = $2';
    const members = await pool.query(memberQuery, isAdmin ? [memberIds] : [memberIds, req.session.user.id]);
    if (members.rowCount !== memberIds.length) return res.status(409).json({ detail: 'No se puede analizar un lote cuyos analisis de origen ya no estan disponibles.' });
    if (members.rows.some(member => isOutOfScopeAnalysis(member.data))) return res.status(409).json({ detail: outOfScopeAnalysisError().message });
    const territorial = await analyzeTerritorialContext(row.geometry_geojson,true);
    // The preview grid is transient. Keep only the existing analytical result in PostgreSQL.
    const preview=territorial.terrain?.preview;
    if (preview) delete territorial.terrain.preview;
    const updatedData = { ...(row.data || {}), territorial };
    updatedData.sources = collectLotSourceRecords(members.rows, updatedData);
    if (members.rowCount !== memberIds.length) updatedData.sourceProvenanceWarning = 'No se pudieron recuperar las fuentes de todos los análisis de origen.';
    else delete updatedData.sourceProvenanceWarning;
    await pool.query('UPDATE cadastral_lots SET data=$2::jsonb WHERE id=$1', [row.id, JSON.stringify(updatedData)]);
    await audit(req, 'analyze_territorial_context', 'cadastral_lot', row.id, { terrainStatus: territorial.terrain?.status, protectedIntersectionCount: territorial.protectedAreas?.intersections?.length || 0 });
    res.json({ ...territorial, terrain:{...territorial.terrain,preview}, sources: updatedData.sources, sourceProvenanceWarning: updatedData.sourceProvenanceWarning || null });
  } catch (error) { next(error); }
});


// Transparent valuation workspace linked to one saved cadastral analysis.
// Mercado privado. La demo queda fuera del grupo de rutas.
app.use('/api/market', requireAuth, (_req,res,next)=>marketEnabled?next():res.sendStatus(404));
app.post('/api/market/sources', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const name = String(req.body?.name || '').trim().slice(0, 200);
    const sourceType = String(req.body?.sourceType || '');
    const accessMode = String(req.body?.accessMode || 'manual');
    const baseUrl = req.body?.baseUrl ? String(req.body.baseUrl).trim() : null;
    const termsUrl = req.body?.termsUrl ? String(req.body.termsUrl).trim() : null;
    const storageAllowed = req.body?.storageAllowed === true;
    if (!/^[A-Z0-9_]{3,60}$/.test(code) || !name) return res.status(422).json({ detail: 'Código y nombre de fuente obligatorios; el código solo admite letras, números y guion bajo.' });
    if (!['listing_portal','transaction_source','manual'].includes(sourceType)) return res.status(422).json({ detail: 'Tipo de fuente no permitido.' });
    if (!['open','licensed','manual'].includes(accessMode)) return res.status(422).json({ detail: 'Modo de acceso no permitido.' });
    if (sourceType === 'listing_portal' && (!storageAllowed || !termsUrl)) return res.status(422).json({ detail: 'Un portal requiere permiso de almacenamiento confirmado y URL de condiciones.' });
    if ((baseUrl && !/^https:\/\//i.test(baseUrl)) || (termsUrl && !/^https:\/\//i.test(termsUrl))) return res.status(422).json({ detail: 'Las URL de la fuente y sus condiciones deben usar HTTPS.' });
    const result = await pool.query(`INSERT INTO market_sources (code,name,source_type,base_url,terms_url,access_mode,storage_allowed,metadata)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
      ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name,base_url=EXCLUDED.base_url,terms_url=EXCLUDED.terms_url,
        access_mode=EXCLUDED.access_mode,storage_allowed=EXCLUDED.storage_allowed,active=TRUE,updated_at=NOW()
      WHERE market_sources.source_type=EXCLUDED.source_type
      RETURNING code,name,source_type AS "sourceType",base_url AS "baseUrl",terms_url AS "termsUrl",
        access_mode AS "accessMode",storage_allowed AS "storageAllowed",active`,
    [code,name,sourceType,baseUrl,termsUrl,accessMode,storageAllowed,JSON.stringify({registeredBy:'administrator'})]);
    if (!result.rowCount) return res.status(409).json({ detail: 'El código ya existe con otro tipo de fuente.' });
    await audit(req,'register','market_source',code,{sourceType,accessMode,storageAllowed});
    res.status(201).json(result.rows[0]);
  } catch (error) { next(error); }
});

app.get('/api/market/sources', requireAuth, async (_req, res, next) => {
  try {
    const result = await pool.query(`SELECT code, name, source_type AS "sourceType", base_url AS "baseUrl",
      terms_url AS "termsUrl", metadata->>'documentUrl' AS "documentUrl", access_mode AS "accessMode", storage_allowed AS "storageAllowed", active
      FROM market_sources WHERE active=TRUE ORDER BY source_type, name`);
    res.json(result.rows);
  } catch (error) { next(error); }
});

app.get('/api/market/statistics', requireAuth, async (req, res, next) => {
  try {
    const values = [];
    const clauses = [];
    for (const [key, column] of [['year','dataset_year'],['provinceCode','province_code'],['cropGroup','crop_group'],['geographyLevel','geography_level']]) {
      if (!req.query[key]) continue;
      values.push(key === 'year' ? Number(req.query[key]) : String(req.query[key]).slice(0, 40));
      clauses.push(column + '=$' + values.length);
    }
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
    const result = await pool.query(`SELECT s.code AS "sourceCode", s.name AS "sourceName",
      m.dataset_year AS "datasetYear", m.base_year AS "baseYear", m.geography_level AS "geographyLevel",
      m.region_code AS "regionCode", m.region_name AS "regionName", m.province_code AS "provinceCode",
      m.province_name AS "provinceName", m.crop_group AS "cropGroup", m.crop_name AS "cropName",
      m.price_eur_ha AS "priceEurHa", m.index_value AS "indexValue", m.variation_pct AS "variationPct",
      m.imported_at AS "importedAt"
      FROM market_price_statistics m JOIN market_sources s ON s.id=m.source_id
      ${clauses.length ? 'WHERE ' + clauses.join(' AND ') : ''}
      ORDER BY m.dataset_year DESC, m.province_name NULLS FIRST, m.crop_group LIMIT ${limit}`, values);
    res.json(result.rows);
  } catch (error) { next(error); }
});

app.get('/api/market/listings', requireAuth, async (req, res, next) => {
  try {
    const values = [];
    const clauses = ["s.storage_allowed=TRUE"];
    const filters = [
      ['provinceCode','l.province_code'], ['municipalityCode','l.municipality_code'],
      ['cropGroup','l.crop_group'], ['irrigationType','l.irrigation_type'],
      ['status','l.listing_status'],
    ];
    for (const [key, column] of filters) {
      if (!req.query[key]) continue;
      values.push(String(req.query[key]).slice(0, 40));
      clauses.push(column + '=$' + values.length);
    }
    for (const [key, column, op] of [
      ['minAreaHa','l.land_area_ha','>='], ['maxAreaHa','l.land_area_ha','<='],
      ['minPriceEur','l.asking_price_eur','>='], ['maxPriceEur','l.asking_price_eur','<='],
    ]) {
      if (req.query[key] == null || req.query[key] === '') continue;
      const number = Number(req.query[key]);
      if (!Number.isFinite(number) || number < 0) return res.status(422).json({ detail: 'Filtro numérico no válido: ' + key });
      values.push(number); clauses.push(column + op + '$' + values.length);
    }
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const result = await pool.query(`SELECT l.id, s.code AS "sourceCode", s.name AS "sourceName",
      l.external_id AS "externalId", l.canonical_url AS "canonicalUrl", l.title,
      l.province_code AS "provinceCode", l.province_name AS "provinceName",
      l.municipality_code AS "municipalityCode", l.municipality_name AS "municipalityName",
      l.region_name AS "regionName", l.land_area_ha AS "landAreaHa",
      l.asking_price_eur AS "askingPriceEur", l.asking_price_eur_ha AS "askingPriceEurHa",
      l.crop_group AS "cropGroup", l.crop_description AS "cropDescription",
      l.irrigation_type AS "irrigationType", l.water_rights AS "waterRights",
      l.buildings_description AS "buildingsDescription", l.listing_status AS "listingStatus",
      l.published_at AS "publishedAt", l.first_seen_at AS "firstSeenAt",
      l.last_seen_at AS "lastSeenAt", l.evidence_level AS "evidenceLevel", l.notes
      FROM market_listings l JOIN market_sources s ON s.id=l.source_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY l.last_seen_at DESC LIMIT ${limit}`, values);
    res.json(result.rows);
  } catch (error) { next(error); }
});

app.get('/api/market/listings/:id/history', requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(`SELECT h.observed_at AS "observedAt", h.asking_price_eur AS "askingPriceEur",
      h.land_area_ha AS "landAreaHa", h.listing_status AS "listingStatus",
      h.content_fingerprint AS "contentFingerprint", h.snapshot_metadata AS metadata
      FROM market_listing_snapshots h JOIN market_listings l ON l.id=h.listing_id
      JOIN market_sources s ON s.id=l.source_id
      WHERE h.listing_id=$1 AND s.storage_allowed=TRUE ORDER BY h.observed_at DESC LIMIT 500`,[req.params.id]);
    res.json(result.rows);
  } catch (error) { next(error); }
});

app.get('/api/market/transactions', requireAuth, async (req, res, next) => {
  try {
    const values = [];
    const clauses = ["s.active AND s.storage_allowed", "s.source_type IN ('manual', 'transaction_source')",
      "t.evidence_level IN ('documented', 'verified')", "NULLIF(BTRIM(t.evidence_reference), '') IS NOT NULL"];
    for (const [key, column] of [['provinceCode', 't.province_code'], ['cropGroup', 't.crop_group']]) {
      if (!req.query[key]) continue;
      values.push(String(req.query[key]).slice(0, 40));
      clauses.push(column + '=$' + values.length);
    }
    const result = await pool.query(`SELECT t.id, s.name AS "sourceName",
      t.source_reference AS "sourceReference",
      to_char(t.transaction_date, 'YYYY-MM-DD') AS "transactionDate", t.province_name AS "provinceName",
      t.municipality_name AS "municipalityName", t.land_area_ha AS "landAreaHa",
      t.price_eur AS "priceEur", t.price_eur_ha AS "priceEurHa", t.crop_group AS "cropGroup",
      t.evidence_level AS "evidenceLevel"
      FROM market_transactions t JOIN market_sources s ON s.id=t.source_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY t.transaction_date DESC NULLS LAST, t.id LIMIT 100`, values);
    res.json(result.rows);
  } catch (error) { next(error); }
});

app.post('/api/market/statistics/import', requireAuth, requireAdmin, async (req, res, next) => {
  const client = await pool.connect();
  const runId = randomUUID();
  try {
    const sourceCode = String(req.body?.sourceCode || '');
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : (Array.isArray(req.body?.records) ? req.body.records : []);
    if (!rows.length || rows.length > 5000) return res.status(422).json({ detail: 'El lote debe contener entre 1 y 5.000 filas.' });
    const source = await client.query("SELECT id, source_type, storage_allowed FROM market_sources WHERE code=$1 AND active=TRUE", [sourceCode]);
    if (!source.rowCount || source.rows[0].source_type !== 'official_statistics' || !source.rows[0].storage_allowed) {
      return res.status(422).json({ detail: 'La fuente no está habilitada para importar estadísticas.' });
    }
    const normalized = rows.map(normalizeStatisticsRow);
    await client.query('BEGIN');
    await client.query("INSERT INTO market_import_runs (id,source_id,import_type,status,records_seen) VALUES ($1,$2,'statistics','running',$3)", [runId, source.rows[0].id, normalized.length]);
    let inserted = 0;
    let updated = 0;
    for (const row of normalized) {
      const saved = await client.query(`INSERT INTO market_price_statistics
        (source_id,dataset_year,base_year,geography_level,region_code,region_name,province_code,province_name,crop_group,crop_name,price_eur_ha,index_value,variation_pct,metadata)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)
        ON CONFLICT (source_id, dataset_year, geography_level,
          (COALESCE(province_code, '')), (COALESCE(region_code, '')), crop_group)
        DO UPDATE SET base_year=EXCLUDED.base_year, region_name=EXCLUDED.region_name,
          province_name=EXCLUDED.province_name, crop_name=EXCLUDED.crop_name,
          price_eur_ha=EXCLUDED.price_eur_ha, index_value=EXCLUDED.index_value,
          variation_pct=EXCLUDED.variation_pct, metadata=EXCLUDED.metadata, imported_at=NOW()
        RETURNING (xmax = 0) AS inserted`,
      [source.rows[0].id,row.datasetYear,row.baseYear,row.geographyLevel,row.regionCode,row.regionName,row.provinceCode,row.provinceName,row.cropGroup,row.cropName,row.priceEurHa,row.indexValue,row.variationPct,JSON.stringify(row.metadata)]);
      if (saved.rows[0].inserted) inserted += 1;
      else updated += 1;
    }
    await client.query("UPDATE market_import_runs SET status='completed',records_inserted=$2,records_updated=$3,finished_at=NOW() WHERE id=$1", [runId, inserted, updated]);
    await client.query('COMMIT');
    await audit(req,'import','market_statistics',runId,{sourceCode,recordsSeen:normalized.length,inserted,updated});
    res.status(201).json({ runId, sourceCode, imported: normalized.length, inserted, updated });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error instanceof Error && /Año estadístico|Nivel geográfico|La agrupación|precio estadístico|fila debe contener/.test(error.message)) return res.status(422).json({ detail: error.message });
    next(error);
  } finally { client.release(); }
});

app.post('/api/market/listings', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const sourceCode = String(req.body?.sourceCode || '');
    const source = await pool.query("SELECT id, source_type, storage_allowed FROM market_sources WHERE code=$1 AND active=TRUE", [sourceCode]);
    if (!source.rowCount || !source.rows[0].storage_allowed || !['listing_portal','manual'].includes(source.rows[0].source_type)) {
      return res.status(422).json({ detail: 'La fuente no está autorizada para almacenar anuncios.' });
    }
    const item = normalizeListing(req.body);
    const id = randomUUID();
    const existing = await pool.query(`SELECT id FROM market_listings WHERE source_id=$1 AND
      (($2::text IS NOT NULL AND external_id=$2) OR ($3::text IS NOT NULL AND canonical_url=$3)) LIMIT 1`,
    [source.rows[0].id,item.externalId,item.canonicalUrl]);
    const listingId = existing.rows[0]?.id || id;
    const saved = await pool.query(`INSERT INTO market_listings
      (id,source_id,external_id,canonical_url,title,province_code,province_name,municipality_code,municipality_name,region_name,
       land_area_ha,asking_price_eur,crop_group,crop_description,irrigation_type,water_rights,buildings_description,
       listing_status,published_at,content_fingerprint,evidence_level,notes,metadata,last_seen_at,updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'unverified',$21,$22::jsonb,NOW(),NOW())
      ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title,land_area_ha=EXCLUDED.land_area_ha,
       asking_price_eur=EXCLUDED.asking_price_eur,crop_group=EXCLUDED.crop_group,crop_description=EXCLUDED.crop_description,
       irrigation_type=EXCLUDED.irrigation_type,water_rights=EXCLUDED.water_rights,buildings_description=EXCLUDED.buildings_description,
       listing_status=EXCLUDED.listing_status,content_fingerprint=EXCLUDED.content_fingerprint,notes=EXCLUDED.notes,
       metadata=EXCLUDED.metadata,last_seen_at=NOW(),updated_at=NOW()
      RETURNING id,asking_price_eur,land_area_ha,asking_price_eur_ha,listing_status`,
    [listingId,source.rows[0].id,item.externalId,item.canonicalUrl,item.title,item.provinceCode,item.provinceName,item.municipalityCode,item.municipalityName,item.regionName,item.landAreaHa,item.askingPriceEur,item.cropGroup,item.cropDescription,item.irrigationType,item.waterRights,item.buildingsDescription,item.listingStatus,item.publishedAt,item.contentFingerprint,item.notes,JSON.stringify(item.metadata)]);
    await pool.query(`INSERT INTO market_listing_snapshots (listing_id,asking_price_eur,land_area_ha,listing_status,content_fingerprint,snapshot_metadata)
      VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,[listingId,item.askingPriceEur,item.landAreaHa,item.listingStatus,item.contentFingerprint,JSON.stringify({sourceCode})]);
    await audit(req,existing.rowCount?'update':'create','market_listing',listingId,{sourceCode,askingPriceEur:item.askingPriceEur,landAreaHa:item.landAreaHa});
    res.status(existing.rowCount?200:201).json(saved.rows[0]);
  } catch (error) {
    if (error instanceof Error && /título|URL del anuncio|superficie debe|precio anunciado|Tipo de riego|Estado del anuncio/.test(error.message)) return res.status(422).json({ detail: error.message });
    next(error);
  }
});

async function getOwnedAnalysis(req, analysisId) {
  const query = req.session.user.role === 'admin'
    ? 'SELECT id, data FROM cadastral_analyses WHERE id = $1'
    : 'SELECT id, data FROM cadastral_analyses WHERE id = $1 AND created_by = $2';
  const result = await pool.query(query, req.session.user.role === 'admin' ? [analysisId] : [analysisId, req.session.user.id]);
  return result.rows[0] || null;
}

app.post('/api/thunderbit', requireAuth, async (req,res)=>{
  if (!req.is('application/json')) return res.sendStatus(415);
  const {id,lot}=req.body;
  if (typeof id!=='string' || !id) return res.sendStatus(400);
  try {
    if (!lot) return await thunderbit(req,res,[await getOwnedAnalysis(req,id)]);
    const user=req.session.user;
    const result=await pool.query('SELECT member_analysis_ids FROM cadastral_lots WHERE id=$1 AND (created_by=$2 OR $3)',[id,user.id,user.role==='admin']);
    if (!result.rows.length) return res.sendStatus(404);
    return await thunderbit(req,res,await getLotRows(req,result.rows[0].member_analysis_ids));
  } catch {return res.status(422).json({detail:'No se pudo recuperar el análisis.'});}
});

app.put('/api/cadastre/analyses/:id/assumptions', requireAuth, async (req, res, next) => {
  try {
    const existing = await getOwnedAnalysis(req, req.params.id);
    if (!existing) return res.status(404).json({ detail: 'Análisis catastral no encontrado o sin permisos.' });
    if (existing.data?.tipo_tasacion && String(existing.data.tipo_tasacion).toLowerCase() !== 'rural') {
      return res.status(409).json({ detail: 'Este análisis histórico está fuera del ámbito agrario y se conserva solo para consulta.' });
    }
    const { tipo_tasacion, initialAssumptions } = normalizeAssumptionsWithSalida(req.body || {});
    const isAdmin = req.session.user.role === 'admin';
    const query = isAdmin
      ? "UPDATE cadastral_analyses SET data=jsonb_set(jsonb_set(COALESCE(data,'{}'::jsonb),'{tipo_tasacion}',to_jsonb($2::text),TRUE),'{initialAssumptions}',$3::jsonb,TRUE) WHERE id=$1 RETURNING data"
      : "UPDATE cadastral_analyses SET data=jsonb_set(jsonb_set(COALESCE(data,'{}'::jsonb),'{tipo_tasacion}',to_jsonb($2::text),TRUE),'{initialAssumptions}',$3::jsonb,TRUE) WHERE id=$1 AND created_by=$4 RETURNING data";
    const values = isAdmin
      ? [req.params.id, tipo_tasacion, JSON.stringify(initialAssumptions)]
      : [req.params.id, tipo_tasacion, JSON.stringify(initialAssumptions), req.session.user.id];
    const result = await pool.query(query, values);
    if (!result.rowCount) return res.status(404).json({ detail: 'Análisis catastral no encontrado o sin permisos.' });
    const data = result.rows[0].data;
    await audit(req, 'update_valuation_assumptions', 'cadastral_analysis', req.params.id, { tipo_tasacion, tipoSalida: initialAssumptions.tipoSalida, finalidad: initialAssumptions.finalidad });
    const salida = buildSalidaPayload(data);
    res.json({ id: req.params.id, data: { ...publicAnalysisData(data), salida }, validation: { ...validatePreTasacion(data), salida } });
  } catch (error) {
    res.status(error.status || 500).json({ detail: error.message || 'No se pudieron guardar las hipótesis de tasación.' });
  }
});

app.get('/api/validations/pre-tasar', requireAuth, async (req, res, next) => {
  try {
    const analysisId = String(req.query.analysisId || '');
    if (!analysisId) return res.status(422).json({ detail: 'Indica el identificador del análisis.' });
    const analysis = await getOwnedAnalysis(req, analysisId);
    if (!analysis) return res.status(404).json({ detail: 'Análisis catastral no encontrado o sin permisos.' });
    res.json({ ...validatePreTasacion(analysis.data || {}), salida: buildSalidaPayload(analysis.data || {}) });
  } catch (error) { next(error); }
});

async function getValuationCase(req, caseId) {
  const query = req.session.user.role === 'admin'
    ? `SELECT v.*, a.reference_catastral, a.parcel_reference, a.data AS analysis_data, a.created_by AS analysis_created_by FROM valuation_cases v JOIN cadastral_analyses a ON a.id=v.analysis_id WHERE v.id=$1`
    : `SELECT v.*, a.reference_catastral, a.parcel_reference, a.data AS analysis_data, a.created_by AS analysis_created_by FROM valuation_cases v JOIN cadastral_analyses a ON a.id=v.analysis_id WHERE v.id=$1 AND a.created_by=$2`;
  const result = await pool.query(query, req.session.user.role === 'admin' ? [caseId] : [caseId, req.session.user.id]);
  return result.rows[0] || null;
}

app.get('/api/valuations', requireAuth, async (req, res, next) => {
  try {
    const values = req.session.user.role === 'admin'
      ? await pool.query(`SELECT v.id, v.analysis_id, v.status, v.adopted_value_eur, v.adopted_method, v.updated_at, a.reference_catastral, a.data FROM valuation_cases v JOIN cadastral_analyses a ON a.id=v.analysis_id ORDER BY v.updated_at DESC LIMIT 100`)
      : await pool.query(`SELECT v.id, v.analysis_id, v.status, v.adopted_value_eur, v.adopted_method, v.updated_at, a.reference_catastral, a.data FROM valuation_cases v JOIN cadastral_analyses a ON a.id=v.analysis_id WHERE a.created_by=$1 ORDER BY v.updated_at DESC LIMIT 100`, [req.session.user.id]);
    res.json(values.rows.map(row => ({ id: row.id, analysisId: row.analysis_id, referenceCatastral: row.reference_catastral, tipoTasacion: row.data?.tipo_tasacion || null, status: row.status, adoptedValueEur: row.adopted_value_eur, adoptedMethod: row.adopted_method, updatedAt: row.updated_at, municipality: row.data?.cadastralUnits?.[0]?.municipality || null })));
  } catch (error) { next(error); }
});

app.post('/api/valuations', requireAuth, dossierOnlyBlock, async (req, res, next) => {
  try {
    const analysisId = String(req.body?.analysisId || '');
    const analysis = await getOwnedAnalysis(req, analysisId);
    if (!analysis) return res.status(404).json({ detail: 'Análisis catastral no encontrado o sin permisos.' });
    const salida = buildSalidaPayload(analysis.data || {});
    if (salida.tipoSalida === 'dossier_sin_valor') {
      return res.status(422).json({ detail: 'Este análisis es un dossier territorial sin valor. Para valorar, cambia el tipo de salida a informe de valoración y elige la finalidad en el análisis.', salida });
    }
    const validation = validatePreTasacion(analysis.data || {});
    if (!validation.ok) return res.status(422).json({ detail: validation.message, validation: { ...validation, salida } });
    if (salida.cee.bloquea) {
      return res.status(422).json({ detail: salida.cee.conclusion, validation: { ...validation, salida } });
    }
    const existing = await pool.query('SELECT id FROM valuation_cases WHERE analysis_id=$1', [analysisId]);
    if (existing.rowCount) return res.status(409).json({ detail: 'Este análisis ya tiene una hoja de valoración.', id: existing.rows[0].id });
    const id = randomUUID();
    const surfaceM2 = Number(analysis.data?.parcel?.areaM2 ?? analysis.data?.property?.landSurfaceM2 ?? 0) || null;
    await pool.query('INSERT INTO valuation_cases (id, analysis_id, created_by, data) VALUES ($1,$2,$3,$4::jsonb)', [id, analysisId, req.session.user.id, JSON.stringify({ surfaceM2, currency: 'EUR', assumptions: '' })]);
    await audit(req, 'create', 'valuation_case', id, { analysisId });
    res.status(201).json({ id, analysisId, surfaceM2, status: 'draft' });
  } catch (error) { next(error); }
});

app.get('/api/valuations/:id', requireAuth, async (req, res, next) => {
  try {
    const row = await getValuationCase(req, req.params.id);
    if (!row) return res.status(404).json({ detail: 'Hoja de valoración no encontrada.' });
    const comps = await pool.query('SELECT id, source, source_url AS "sourceUrl", reference, municipality, transaction_date AS "transactionDate", surface_m2 AS "surfaceM2", price_eur AS "priceEur", adjustment_pct AS "adjustmentPct", verified, notes FROM valuation_comparables WHERE valuation_id=$1 ORDER BY created_at', [row.id]);
    res.json({ id: row.id, analysisId: row.analysis_id, referenceCatastral: row.reference_catastral, parcelReference: row.parcel_reference, status: row.status, adoptedValueEur: row.adopted_value_eur, adoptedMethod: row.adopted_method, data: row.data, analysisData: publicAnalysisData(row.analysis_data), calculations: row.calculations, comparables: comps.rows });
  } catch (error) { next(error); }
});

app.put('/api/valuations/:id', requireAuth, dossierOnlyBlock, async (req, res, next) => {
  const client = await pool.connect();
  try {
    const row = await getValuationCase(req, req.params.id);
    if (!row) return res.status(404).json({ detail: 'Hoja de valoración no encontrada.' });
    const validation = validatePreTasacion(row.analysis_data || {});
    if (!validation.ok) return res.status(422).json({ detail: validation.message, validation });
    const body = req.body || {};
    const allowedNumeric = ['surfaceM2', 'annualRentEur', 'capitalizationRatePct', 'replacementCostEur', 'improvementsCostEur', 'depreciationPct', 'nominalDiscountRatePct', 'expectedInflationPct', 'riskFreeRatePct', 'riskFreeRateMaturityYears', 'riskFreeRatePeriodMonths', 'reversionValueEur'];
    const data = { ...(row.data || {}) };
    for (const key of allowedNumeric) {
      if (body[key] === '' || body[key] == null) { delete data[key]; continue; }
      const value = Number(body[key]);
      if (!Number.isFinite(value) || value < 0 || (key === 'depreciationPct' && value > 100) || (key === 'capitalizationRatePct' && value > 100)) return res.status(422).json({ detail: `El campo ${key} no contiene un valor válido.` });
      data[key] = value;
    }
    data.assumptions = String(body.assumptions || '').slice(0, 10000);
    data.cultivationNotes = String(body.cultivationNotes || '').slice(0, 10000);
    data.improvementsDescription = String(body.improvementsDescription || '').slice(0, 10000);
    data.reservesNotes = String(body.reservesNotes || '').slice(0, 10000);
    data.cropBudgets = body.cropBudgets === undefined ? (data.cropBudgets || []) : normalizeCropBudgets(body.cropBudgets, data.surfaceM2);
    if (['ruralProfile','landClasses','landComparables','incomeFlows','ruralAssets'].some(key=>key in body)) {
      const ruralBody={...data,...body};
      const ruralInputs = normalizeRuralValuationInputs(ruralBody);
      Object.assign(data, ruralInputs);
      data.cashFlowBasis = ['real','nominal'].includes(ruralBody.cashFlowBasis) ? ruralBody.cashFlowBasis : '';
      data.discountRateSource = String(ruralBody.discountRateSource || '').slice(0, 2000);
      data.riskFreeRateSource = String(ruralBody.riskFreeRateSource || '').slice(0, 2000);
      data.reversionJustification = String(ruralBody.reversionJustification || '').slice(0, 2000);
    }
    const comparables = Array.isArray(body.comparables) ? body.comparables : [];
    if (comparables.length > 100) return res.status(422).json({ detail: 'Máximo 100 comparables por hoja.' });
    for (const item of comparables) {
      if (!String(item.source || '').trim() || (item.transactionDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(item.transactionDate))) || !Number.isFinite(Number(item.surfaceM2)) || Number(item.surfaceM2) <= 0 || !Number.isFinite(Number(item.priceEur)) || Number(item.priceEur) <= 0) return res.status(422).json({ detail: 'Cada comparable requiere fuente, superficie y precio positivos.' });
      const adj = Number(item.adjustmentPct ?? 0);
      if (!Number.isFinite(adj) || adj < -100 || adj > 500) return res.status(422).json({ detail: 'El ajuste del comparable debe estar entre -100 % y 500 %.' });
    }
    const calculations = calculateValuation({ ...data, comparables });
    const adoptedValue = body.adoptedValueEur === '' || body.adoptedValueEur == null ? null : Number(body.adoptedValueEur);
    if (adoptedValue !== null && (!Number.isFinite(adoptedValue) || adoptedValue <= 0)) return res.status(422).json({ detail: 'El valor adoptado debe ser un importe positivo o quedar vacío.' });
    const adoptedMethod = adoptedValue === null ? null : String(body.adoptedMethod || '').slice(0, 80) || 'Conciliación profesional';
    const status = ['draft', 'review'].includes(body.status) ? body.status : 'draft';
    await client.query('BEGIN');
    await client.query('UPDATE valuation_cases SET data=$2::jsonb, calculations=$3::jsonb, adopted_value_eur=$4, adopted_method=$5, status=$6, updated_at=NOW() WHERE id=$1', [row.id, JSON.stringify(data), JSON.stringify(calculations), adoptedValue, adoptedMethod, status]);
    await client.query('DELETE FROM valuation_comparables WHERE valuation_id=$1', [row.id]);
    for (const item of comparables) {
      await client.query(`INSERT INTO valuation_comparables (id, valuation_id, source, source_url, reference, municipality, transaction_date, surface_m2, price_eur, adjustment_pct, verified, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [randomUUID(), row.id, String(item.source).trim().slice(0,300), item.sourceUrl ? String(item.sourceUrl).slice(0,2000) : null, item.reference ? String(item.reference).slice(0,100) : null, item.municipality ? String(item.municipality).slice(0,160) : null, item.transactionDate || null, Number(item.surfaceM2), Number(item.priceEur), Number(item.adjustmentPct || 0), item.verified === true, item.notes ? String(item.notes).slice(0,2000) : null]);
    }
    await client.query('COMMIT');
    await audit(req, 'update', 'valuation_case', row.id, { status, comparableCount: comparables.length, adoptedValueEur: adoptedValue });
    res.json({ id: row.id, status, data, calculations, adoptedValueEur: adoptedValue, adoptedMethod });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ detail: error.message });
    }
    next(error);
  } finally { client.release(); }
});




app.get('/api/valuations/:id/report.pdf', requireAuth, dossierOnlyBlock, async (req, res, next) => {
  try {
    const row = await getValuationCase(req, req.params.id);
    if (!row) return res.status(404).json({ detail: 'Hoja de valoración no encontrada.' });
    if (!isAgrarianAnalysisData(row.analysis_data)) return res.status(409).json({ detail: OUT_OF_SCOPE_ANALYSIS_MESSAGE });
    const documentedAnalysis = await attachSourceDocuments({ id: row.analysis_id, created_by: row.analysis_created_by, reference_catastral: row.reference_catastral, parcel_reference: row.parcel_reference, data: row.analysis_data }, req.session.user.id);
    const documentedValuation = withSalidaValuation({ ...row, analysis_data: documentedAnalysis.data });
    const comps = await pool.query('SELECT source, source_url, transaction_date, municipality, surface_m2, price_eur, adjustment_pct, verified FROM valuation_comparables WHERE valuation_id=$1 ORDER BY created_at', [row.id]);
    const reportId = randomUUID();
    const pdf = await buildValuationPdf(documentedValuation, comps.rows, { informeId: reportId });
    const fileName = `valoracion-${row.parcel_reference}.pdf`;
    const archivo = await archivarReporteDb(pool, { id: reportId, tipo: 'valuation', entidad: row.id,
      usuario: req.session.user.id, fileName, pdf, tipoSalida: 'informe_valoracion',
      versionDatos: documentedAnalysis.data?.dataVersion ?? null,
      finalidad: documentedValuation.analysis_data?.salida?.finalidad ?? null,
      fechaValoracion: row.valuation_date ?? null,
      snapshot: { analysisId: row.analysis_id, analysisData: publicAnalysisData(documentedAnalysis.data),
        valuation: { id: row.id, data: row.data, calculations: row.calculations, adopted_value_eur: row.adopted_value_eur, valuation_date: row.valuation_date }, comparables: comps.rows } });
    res.setHeader('X-Content-SHA256', archivo.hashSha256);
    await audit(req, 'generate_pdf', 'valuation_case', row.id, { reportId, fileName, byteLength: pdf.length });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName(fileName)}"`);
    res.setHeader('Content-Length', String(pdf.length));
    res.send(pdf);
  } catch (error) { next(error); }
});

app.post('/api/cadastre/analyses/:id/territorial', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const query = isAdmin
      ? 'SELECT id, data, geometry_geojson FROM cadastral_analyses WHERE id=$1'
      : 'SELECT id, data, geometry_geojson FROM cadastral_analyses WHERE id=$1 AND created_by=$2';
    const result = await pool.query(query, isAdmin ? [req.params.id] : [req.params.id, req.session.user.id]);
    if (!result.rowCount) return res.status(404).json({ detail: 'Análisis catastral no encontrado.' });
    const row = result.rows[0];
    if (isOutOfScopeAnalysis(row.data)) return res.status(409).json({ detail: outOfScopeAnalysisError().message });
    const geometry = row.geometry_geojson || row.data?.geometry;
    if (!geometry) return res.status(422).json({ detail: 'Este análisis no dispone de geometría parcelaria para estudiar el relieve y las afecciones.' });
    const territorial = await analyzeTerritorialContext(geometry,true);
    // The preview grid is transient. Keep only the existing analytical result in PostgreSQL.
    const preview=territorial.terrain?.preview;
    if (preview) delete territorial.terrain.preview;
    const actualizado = await versionarFuenteAnalisis(pool, { id: row.id, usuario: req.session.user.id, isAdmin, componente: 'territorial', datos: territorial });
    await audit(req, 'analyze_territorial_context', 'cadastral_analysis', row.id, {
      terrainStatus: territorial.terrain?.status,
      protectedAreasStatus: territorial.protectedAreas?.status,
      protectedIntersectionCount: territorial.protectedAreas?.intersections?.length || 0,
    });
    res.json({ ...territorial, terrain:{...territorial.terrain,preview}, dataVersion: actualizado.data.dataVersion });
  } catch (error) { next(error); }
});

// SIGPAC: intersect recinto and declared-crop features from the configured OGC API with the saved parcel geometry.
app.post('/api/cadastre/analyses/:id/sigpac', requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    const query = isAdmin
      ? 'SELECT id, data, geometry_geojson, created_by FROM cadastral_analyses WHERE id=$1'
      : 'SELECT id, data, geometry_geojson, created_by FROM cadastral_analyses WHERE id=$1 AND created_by=$2';
    const result = await pool.query(query, isAdmin ? [req.params.id] : [req.params.id, req.session.user.id]);
    if (!result.rowCount) return res.status(404).json({ detail: 'Análisis catastral no encontrado.' });
    const row = result.rows[0];
    if (isOutOfScopeAnalysis(row.data)) return res.status(409).json({ detail: outOfScopeAnalysisError().message });
    const geometry = row.geometry_geojson || row.data?.geometry;
    if (!geometry) return res.status(422).json({ detail: 'Este análisis no dispone de geometría parcelaria para consultar SIGPAC.' });
    const sigpac = await fetchSigpacAnalysis(geometry);
    const updatedRow = await versionarFuenteAnalisis(pool, { id: row.id, usuario: req.session.user.id, isAdmin, componente: 'sigpac', datos: sigpac });
    let sourceDocument = null;
    let sourceDocumentWarning = null;
    try { sourceDocument = await registerSigpacExtract(updatedRow, req.session.user.id); }
    catch (error) { sourceDocumentWarning = 'Los datos SIGPAC se han guardado, pero no se pudo conservar el extracto descargable: ' + error.message; }
    await audit(req, 'analyze_sigpac', 'cadastral_analysis', row.id, {
      status: sigpac.status,
      recintosCount: sigpac.recintosCount,
      cropDeclarationsCount: sigpac.cropDeclarationsCount,
      sourceDocumentId: sourceDocument?.id || null,
      sourceDocumentWarning,
    });
    res.json({ ...sigpac, sourceDocument, sourceDocumentWarning, dataVersion: updatedRow.data.dataVersion });
  } catch (error) { next(error); }
});

import { instalar as instalarTestigos } from './testigos/api.js';
const testigosConfigPath = process.env.TESTIGOS_CONFIG_FILE || '/run/tasaciones-testigos.json';
let testigosConfig = {};
if (fs.existsSync(testigosConfigPath)) {
  try {
    testigosConfig = JSON.parse(fs.readFileSync(testigosConfigPath, 'utf8')) || {};
  } catch {
    console.error('No se pudo leer la configuración del buscador de testigos.');
  }
}
const testigosEnabled = process.env.TESTIGOS == null ? testigosConfig.enabled === true : process.env.TESTIGOS === '1';
const testigosHost = process.env.TESTIGOS_DATABASE_HOST || testigosConfig.host;
const testigosPassword = testigosEnabled
  ? readSecret('TESTIGOS_DATABASE_PASSWORD_FILE', 'TESTIGOS_DATABASE_PASSWORD') || testigosConfig.password
  : '';
const testigosPool = testigosHost && testigosPassword
  ? new Pool({
      host: testigosHost,
      port: Number(process.env.TESTIGOS_DATABASE_PORT || 5432),
      database: process.env.TESTIGOS_DATABASE_NAME || 'testigos2027',
      user: process.env.TESTIGOS_DATABASE_USER || 'testigos_api',
      password: testigosPassword,
      max: 4, connectionTimeoutMillis: 5000, statement_timeout: 15000,
    })
  : process.env.NODE_ENV === 'production' ? null : pool;
testigosPool?.on('error', () => console.error('Error de conexión en el pool de búsqueda de testigos.'));
instalarTestigos(app, pool, requireAuth, testigosPool, testigosEnabled);

app.use('/api', (_req, res) => res.status(404).json({ detail: 'Endpoint no encontrado' }));
app.use((error, _req, res, _next) => {
  if (error?.type === 'entity.parse.failed' || error instanceof SyntaxError) {
    return res.status(400).json({ detail: 'El cuerpo de la petición no es JSON válido.' });
  }
  if (Number.isInteger(error?.status) && error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ detail: error.message || 'Petición no válida.' });
  }
  console.error('API error:', error);
  res.status(500).json({ detail: 'Error interno del servidor' });
});

migrate().then(() => {
  pruneHistory(pool);
  if(retireGuests) setInterval(() => purgeExpiredWorkspaces().catch(()=>console.error('Error al retirar sesiones temporales')),900000).unref();
  app.listen(PORT, '0.0.0.0', () => console.log('Tasaciones API escuchando en ' + PORT));
}).catch(error => {
  console.error('No se pudo iniciar Tasaciones:', error);
  process.exit(1);
});

process.on('SIGTERM', async () => {
  await pool.end();
  process.exit(0);
});
