import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { normalizeTasacionInputs } from '../pre-tasar.js';

// server.js no puede arrancarse en test sin BD real: al importarlo exige la
// contraseña de PostgreSQL, crea el store de sesiones en pg y ejecuta
// migrate()+listen. Por eso auth/me se prueba por contrato (código fuente)
// y la decisión 401/CEE sobre la lógica pura que usa el frontend.
const helperSource = await readFile(new URL('../frontend/assets/js/finalidad-sesion.js', import.meta.url), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(helperSource, sandbox);
const T10 = sandbox.window.TasacionesT10;

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const appJs = await readFile(new URL('../frontend/assets/js/app.js', import.meta.url), 'utf8');
const cadastreJs = await readFile(new URL('../frontend/assets/js/cadastre.js', import.meta.url), 'utf8');
const analisisHtml = await readFile(new URL('../frontend/app/analisis-catastral.html', import.meta.url), 'utf8');

const informe = (extra = {}) => ({
  tipoSalida: 'informe_valoracion', finalidad: 'hipotecaria',
  estadoConstruccion: 'desconocido', estadoCee: 'no_aportado', ...extra,
});

// --- Sesión caducada -------------------------------------------------------
test('auth/me sin sesión: 401 JSON limpio por contrato, sin datos sensibles', () => {
  assert.match(server, /function requireAuth\(req, res, next\) \{\s*if \(!req\.session\?\.user\) return res\.status\(401\)\.json\(\{ detail: 'Sesión caducada o no iniciada\. Vuelve a iniciar sesión\.', code: 'SESION_CADUCADA' \}\);/);
  const meRoute = server.match(/app\.get\('\/api\/auth\/me'[\s\S]*?\n\}\);/)[0];
  assert.match(meRoute, /requireAuth/);
  assert.doesNotMatch(meRoute, /password|hash|secret/i);
  // Guard tras health/login: API sin sesión = 401 JSON consistente,
  // también en endpoints desconocidos; logout exento.
  assert.match(server, /app\.use\('\/api', \(req, res, next\) => \{\s*if \(req\.path === '\/auth\/logout'\) return next\(\);\s*if \(!req\.session\?\.user\) \{\s*return res\.status\(401\)\.json/);
  assert.match(server, /app\.use\('\/api', \(_req, res\) => res\.status\(404\)\.json/);
});

test('wrapper 401: redirige a login con aviso solo en página privada y sin bucle', () => {
  const base = { status: 401, url: '/api/cadastre/analyses', pathname: '/app/analisis-catastral.html' };
  assert.equal(T10.debeRedirigirPor401(base), true);
  assert.equal(T10.debeRedirigirPor401({ ...base, pathname: '/app/login.html' }), false, 'sin bucle en login');
  assert.equal(T10.debeRedirigirPor401({ ...base, url: '/api/auth/login' }), false, '401 de credenciales no redirige');
  assert.equal(T10.debeRedirigirPor401({ ...base, pathname: '/' }), false, 'página pública no redirige');
  assert.equal(T10.debeRedirigirPor401({ ...base, status: 500 }), false);
  assert.equal(T10.debeRedirigirPor401({ ...base, url: '/assets/js/app.js' }), false);
  assert.equal(T10.urlLoginCaducada(), '/app/login.html?motivo=sesion-caducada');
  assert.equal(T10.MENSAJE_SESION_CADUCADA, 'Sesión caducada, vuelve a iniciar sesión');
  assert.equal(T10.esPaginaPrivada('/app/dashboard.html'), true);
  assert.equal(T10.esPaginaPrivada('/app/login.html'), false);
});

test('app.js instala el wrapper, limpia estado local y comprueba auth/me en privadas', () => {
  assert.match(appJs, /instalarWrapperSesionCaducada/);
  assert.match(appJs, /sessionStorage\.clear\(\)/);
  assert.match(appJs, /localStorage\.removeItem/);
  assert.match(appJs, /motivo'\) === 'sesion-caducada'/);
  assert.match(appJs, /esPaginaPrivada[\s\S]*?fetch\('\/api\/auth\/me'/);
  // El wrapper se instala antes del DOMContentLoaded (antes que cadastre.js).
  assert.ok(appJs.indexOf('instalarWrapperSesionCaducada') < appJs.indexOf("addEventListener('DOMContentLoaded'"));
});

// --- T10: dossier vs informe ------------------------------------------------
test('dossier sin valor no exige finalidad ni CEE y guarda nulos honestos', () => {
  const guardado = T10.normalizarSalida({ tipoSalida: 'dossier_sin_valor', finalidad: 'hipotecaria', estadoCee: 'registrado' });
  assert.equal(guardado.finalidad, null);
  assert.equal(guardado.estadoCee, 'no_aplica');
  assert.equal(guardado.ceeFechaRegistro, '');
  const decision = T10.decidirCee({ tipoSalida: 'dossier_sin_valor', unidadesConstructivas: 3, superficieConstruidaM2: 200 });
  assert.equal(decision.pedirCee, false);
  assert.equal(decision.pendiente, false);
  assert.equal(decision.bloquea, false);
  assert.equal(decision.finalidad, null);
  assert.match(decision.conclusion, /dossier territorial sin valor/);
  // Despliegue solo dossier: salida oculta fija, sin selectores de
  // finalidad/CEE ni opción de informe de valoración.
  assert.match(analisisHtml, /type="hidden" id="tasacion-tipo-salida"[^>]*value="dossier_sin_valor"/);
  assert.doesNotMatch(analisisHtml, /value="informe_valoracion"|value="hipotecaria"|value="eco805"|tasacion-finalidad-wrap|tasacion-cee-wrap/);
  assert.match(cadastreJs, /Dossier sin valor: no se pide finalidad financiera ni CEE/);
});

test('informe exige finalidad; «otra finalidad ECO» separada de garantía hipotecaria', () => {
  assert.throws(() => T10.normalizarSalida({ tipoSalida: 'informe_valoracion' }), /Elige la finalidad/);
  assert.equal(T10.normalizarSalida(informe({ finalidad: 'eco805' })).finalidad, 'eco805');
  assert.match(T10.FINALIDAD_ETIQUETAS.eco805, /distinta de garantía hipotecaria/);
  // La lógica T10 sigue existiendo dormida, pero la UI desplegada no
  // ofrece finalidad alguna (gate dossier-only).
  assert.doesNotMatch(analisisHtml, /Otra finalidad ECO|Garantía hipotecaria/);
  assert.doesNotMatch(analisisHtml, /incluida en Orden ECO/);
});

test('compatibilidad: análisis existentes sin tipoSalida derivan por finalidad', () => {
  assert.equal(T10.derivarTipoSalida({ finalidad: 'hipotecaria' }), 'informe_valoracion');
  assert.equal(T10.derivarTipoSalida({}), 'dossier_sin_valor');
  assert.equal(T10.derivarTipoSalida({ tipoSalida: 'dossier_sin_valor', finalidad: 'hipotecaria' }), 'dossier_sin_valor');
  assert.match(server, /function derivarTipoSalida/);
});

// --- T10: decisión CEE -------------------------------------------------------
test('sin edificación catastral (0 unidades / construida 0): CEE no aplica, no se pide ni bloquea', () => {
  const d = T10.decidirCee(informe({ estadoConstruccion: 'sin_edificacion', unidadesConstructivas: 0, superficieConstruidaM2: 0 }));
  assert.equal(d.estado, 'no_aplica');
  assert.equal(d.pedirCee, false);
  assert.equal(d.pendiente, false);
  assert.equal(d.bloquea, false);
  assert.equal(d.conclusion, 'Sin edificación catastral según Catastro; CEE no aplicable según los datos consultados.');
});

test('«no determinado» no es «sin edificación»: pendiente visible', () => {
  const sinConsultar = T10.decidirCee(informe({ estadoConstruccion: 'desconocido', unidadesConstructivas: null, superficieConstruidaM2: null }));
  assert.equal(sinConsultar.estado, 'no_comprobado');
  assert.equal(sinConsultar.pendiente, true);
  assert.equal(sinConsultar.bloquea, false);
  assert.match(sinConsultar.conclusion, /no puede concluirse «sin edificación»/);
  const ceroCatastral = T10.decidirCee(informe({ estadoConstruccion: 'desconocido', unidadesConstructivas: 0, superficieConstruidaM2: 0 }));
  assert.equal(ceroCatastral.estado, 'no_aplica');
  assert.equal(ceroCatastral.pedirCee, false);
  assert.equal(ceroCatastral.pendiente, true, 'pendiente de confirmar edificación no catastrada');
  assert.match(ceroCatastral.conclusion, /^Sin edificación catastral según Catastro; CEE no aplicable según los datos consultados\. Pendiente visible/);
});

test('con edificación y sin CEE: pendiente; bloquea solo si la finalidad lo hace pertinente', () => {
  const hip = T10.decidirCee(informe({ estadoConstruccion: 'terminado', unidadesConstructivas: 1, superficieConstruidaM2: 96, estadoCee: 'no_aportado' }));
  assert.equal(hip.estado, 'no_aportado');
  assert.equal(hip.pedirCee, true);
  assert.equal(hip.pendiente, true);
  assert.equal(hip.bloquea, true);
  const otra = T10.decidirCee(informe({ finalidad: 'otra', estadoConstruccion: 'terminado', unidadesConstructivas: 1, superficieConstruidaM2: 96, estadoCee: 'no_aportado' }));
  assert.equal(otra.pendiente, true);
  assert.equal(otra.bloquea, false);
  const noComprobado = T10.decidirCee(informe({ estadoConstruccion: 'terminado', unidadesConstructivas: 1, estadoCee: 'no_comprobado' }));
  assert.equal(noComprobado.estado, 'no_comprobado');
  assert.notEqual(noComprobado.estado, hip.estado, 'no comprobado ≠ no aportado');
  const registrado = T10.decidirCee(informe({ estadoConstruccion: 'terminado', unidadesConstructivas: 1, estadoCee: 'registrado' }));
  assert.equal(registrado.pendiente, false);
  assert.equal(registrado.bloquea, false);
  assert.match(registrado.conclusion, /pendiente de revisión documental, no verificada/);
  const noAplicaConEdificio = T10.decidirCee(informe({ estadoConstruccion: 'terminado', unidadesConstructivas: 1, estadoCee: 'no_aplica' }));
  assert.equal(noAplicaConEdificio.estado, 'no_comprobado', '«no aplica» con edificación no se da por válido');
  assert.equal(noAplicaConEdificio.pendiente, true);
});

test('edificación observada no catastrada: corrección manual con nota y fecha', () => {
  const d = T10.decidirCee(informe({
    estadoConstruccion: 'sin_edificacion', unidadesConstructivas: 0, superficieConstruidaM2: 0,
    edificacionObservadaNoCatastrada: true, notaEdificacionManual: 'Nave de aperos junto al camino',
    fechaCorreccionManual: '2026-12-25', estadoCee: 'no_aportado',
  }));
  assert.equal(d.pedirCee, true);
  assert.equal(d.estado, 'no_aportado');
  assert.equal(d.pendiente, true);
  assert.equal(d.bloquea, true);
  assert.match(d.conclusion, /Edificación observada no catastrada \(corrección manual de 2026-12-25: Nave de aperos/);
  assert.equal(d.edificacion.notaEdificacionManual, 'Nave de aperos junto al camino');
  assert.throws(
    () => T10.normalizarSalida(informe({ edificacionObservadaNoCatastrada: true, notaEdificacionManual: '  ' })),
    /requiere una nota/,
  );
  const guardado = T10.normalizarSalida(informe({
    edificacionObservadaNoCatastrada: true, notaEdificacionManual: 'Nave', fechaCorreccionManual: '2026-12-25',
  }));
  assert.equal(guardado.fechaCorreccionManual, '2026-12-25');
});

test('gate dossier: sin regla ni selector CEE en pantalla', () => {
  assert.doesNotMatch(analisisHtml, /id="cee-regla"|<select id="tasacion-cee"|<option value="registrado">/);
  assert.match(analisisHtml, /Salida única en este despliegue: dossier territorial sin valor/);
  assert.match(analisisHtml, /no pide finalidad financiera ni CEE/);
  assert.match(analisisHtml, /type="hidden" id="tasacion-cee"[^>]*value="no_aplica"/);
});

// --- Payload PDF y servidor --------------------------------------------------
test('finalidad y tipoSalida viajan al generador PDF en todos los caminos', () => {
  assert.match(server, /function buildSalidaPayload\(data = \{\}, dossierOnly = DOSSIER_ONLY\)/);
  assert.match(server, /function withSalidaPayload\(analysisRow, dossierOnly = DOSSIER_ONLY\) \{[\s\S]*?tipoSalida: salida\.tipoSalida, finalidad: salida\.finalidad, salida,/);
  assert.match(server, /function withSalidaValuation\(row, dossierOnly = DOSSIER_ONLY\) \{[\s\S]*?tipoSalida: salida\.tipoSalida, finalidad: salida\.finalidad, salida,/);
  // Los tres generadores reciben la salida. El endpoint de descarga ya
  // no genera PDF: recupera los bytes archivados y conserva la finalidad.
  assert.match(server, /return withSalidaPayload\(\{\s*\.\.\.row,/);
  assert.equal((server.match(/buildCadastralPdf\(documentedAnalysis, \{ informeId: [^}]+\}\)/g) || []).length, 1);
  assert.equal((server.match(/buildLotPdf\(lot, documentedMembers, \{ informeId: [^}]+\}\)/g) || []).length, 1);
  assert.equal((server.match(/const documentedValuation = withSalidaValuation\(/g) || []).length, 1);
  assert.equal((server.match(/buildValuationPdf\(documentedValuation, comps\.rows, \{ informeId: [^}]+\}\)/g) || []).length, 1);
  const download = server.split("app.get('/api/reports/:id/download'")[1].split("app.post('/api/cadastre/analyses'")[0];
  assert.match(download, /leerReporteDb\(pool, report.id, req.session.user.id, isAdmin\)/);
  assert.doesNotMatch(download, /build(?:Cadastral|Lot|Valuation)Pdf/);
  assert.match(download, /LEGACY_REPORT_NOT_ARCHIVED/);
  // Persistencia en el JSON existente, sin migración.
  assert.match(server, /function normalizeAssumptionsWithSalida/);
  assert.match(server, /normalizeAssumptionsWithSalida\(req\.body \|\| \{\}\)/);
  assert.match(cadastreJs, /tipoSalida: document\.querySelector\('#tasacion-tipo-salida'\)\.value/);
  assert.match(cadastreJs, /edificacionObservadaNoCatastrada: document\.querySelector\('#tasacion-edificacion-manual'\)\.checked/);
  // Un dossier no se convierte en valoración en silencio.
  assert.match(server, /salida\.tipoSalida === 'dossier_sin_valor'[\s\S]*?dossier territorial sin valor\. Para valorar, cambia el tipo de salida/);
  assert.match(server, /if \(salida\.cee\.bloquea\)/);
});

test('ningún texto promete conformidad ECO ni homologación', () => {
  for (const alcance of Object.values(T10.ALCANCE_POR_SALIDA)) {
    assert.doesNotMatch(alcance, /conforme a la Orden/);
    if (/conformidad/.test(alcance)) assert.match(alcance, /[Nn]o implica conformidad con la Orden ECO\/805\/2003/);
    if (/homologad/.test(alcance)) assert.match(alcance, /[Nn]o (es|implica)[^.]*homologad/);
  }
  assert.match(T10.ALCANCE_POR_SALIDA.hipotecaria, /no implica conformidad con la Orden ECO\/805\/2003 ni que sea una tasación homologada/);
  // Toda mención a homologación en formulario/helper/servidor va negada.
  for (const [nombre, fuente] of [['html', analisisHtml], ['helper', helperSource], ['server', server], ['cadastre.js', cadastreJs]]) {
    for (const match of fuente.matchAll(/homologad\w*/gi)) {
      const antes = fuente.slice(Math.max(0, match.index - 90), match.index);
      assert.match(antes, /\b(no|ni|No|sin)\b[^.]*$/, `${nombre}: «homologada» sin negación previa: …${antes.slice(-60)}`);
    }
  }
});

// Lógica real de server.js: se extrae el bloque T10 y se ejecuta con el
// normalizeTasacionInputs real (importar server.js exigiría BD, ver arriba).
const bloqueT10 = server.slice(server.indexOf('const DOSSIER_ONLY'), server.indexOf('\nfunction normalizedUsername'));
const servidor = new Function('normalizeTasacionInputs',
  bloqueT10 + '\nreturn { normalizeAssumptionsWithSalida, buildSalidaPayload, withSalidaPayload, withSalidaValuation };'
)(normalizeTasacionInputs);

test('servidor: dossier guarda finalidad null y CEE no_aplica sin exigir finalidad', () => {
  const { initialAssumptions } = servidor.normalizeAssumptionsWithSalida({
    initialAssumptions: { tipoSalida: 'dossier_sin_valor', estadoConstruccion: 'desconocido' },
  });
  assert.equal(initialAssumptions.tipoSalida, 'dossier_sin_valor');
  assert.equal(initialAssumptions.finalidad, null);
  assert.equal(initialAssumptions.estadoCee, 'no_aplica');
  assert.equal(initialAssumptions.notaEdificacionManual, null);
});

test('servidor: informe conserva no_comprobado y exige finalidad y nota manual', () => {
  const { initialAssumptions } = servidor.normalizeAssumptionsWithSalida({
    initialAssumptions: { tipoSalida: 'informe_valoracion', finalidad: 'eco805', estadoConstruccion: 'terminado', estadoCee: 'no_comprobado' },
  }, false);
  assert.equal(initialAssumptions.finalidad, 'eco805');
  assert.equal(initialAssumptions.estadoCee, 'no_comprobado');
  assert.throws(() => servidor.normalizeAssumptionsWithSalida({
    initialAssumptions: { tipoSalida: 'informe_valoracion', estadoConstruccion: 'terminado' },
  }, false), /Elige la finalidad/);
  assert.throws(() => servidor.normalizeAssumptionsWithSalida({
    initialAssumptions: { tipoSalida: 'informe_valoracion', finalidad: 'hipotecaria', estadoConstruccion: 'sin_edificacion', edificacionObservadaNoCatastrada: true },
  }, false), /requiere una nota/);
  const manual = servidor.normalizeAssumptionsWithSalida({
    initialAssumptions: { tipoSalida: 'informe_valoracion', finalidad: 'hipotecaria', estadoConstruccion: 'sin_edificacion', estadoCee: 'no_aportado', edificacionObservadaNoCatastrada: true, notaEdificacionManual: 'Nave no catastrada' },
  }, false).initialAssumptions;
  assert.match(manual.fechaCorreccionManual, /^\d{4}-\d{2}-\d{2}$/, 'fecha de corrección por defecto: hoy');
});

test('servidor: payload PDF con conclusión CEE y campos raíz tipoSalida/finalidad', () => {
  const sinEdificacion = servidor.buildSalidaPayload({
    constructions: [],
    initialAssumptions: { tipoSalida: 'informe_valoracion', finalidad: 'hipotecaria', estadoConstruccion: 'sin_edificacion', estadoCee: 'no_aplica' },
  }, false);
  assert.equal(sinEdificacion.cee.estado, 'no_aplica');
  assert.equal(sinEdificacion.cee.bloquea, false);
  assert.equal(sinEdificacion.cee.conclusion, 'Sin edificación catastral según Catastro; CEE no aplicable según los datos consultados.');
  assert.equal(sinEdificacion.cee.edificacion.unidadesConstructivas, 0);
  assert.equal(sinEdificacion.cee.edificacion.superficieConstruidaM2, 0);

  const manual = servidor.withSalidaPayload({
    data: {
      constructions: [],
      initialAssumptions: { tipoSalida: 'informe_valoracion', finalidad: 'hipotecaria', estadoConstruccion: 'sin_edificacion', estadoCee: 'no_aportado', edificacionObservadaNoCatastrada: true, notaEdificacionManual: 'Nave', fechaCorreccionManual: '2026-12-25' },
    },
  }, false);
  assert.equal(manual.tipoSalida, 'informe_valoracion');
  assert.equal(manual.finalidad, 'hipotecaria');
  assert.equal(manual.salida.cee.bloquea, true);
  assert.equal(manual.data.salida.cee.estado, 'no_aportado');

  // Existente sin tipoSalida ni finalidad: dossier, nulos honestos.
  const legado = servidor.buildSalidaPayload({ constructions: [{ surfaceM2: 50 }], initialAssumptions: {} });
  assert.equal(legado.tipoSalida, 'dossier_sin_valor');
  assert.equal(legado.finalidad, null);
  assert.equal(legado.finalidadEtiqueta, null);
});
