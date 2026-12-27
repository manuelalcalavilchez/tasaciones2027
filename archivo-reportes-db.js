// Archivo de PDFs generados: metadatos + bytes en la misma transacción de
// PostgreSQL. No emitimos una tasación por el mero hecho de descargarla.
import { createHash } from 'node:crypto';
import { PLANTILLAS_VERSION } from './plantillas-informe.js';

const tipos = new Set(['cadastral','valuation','lot']);
const hash = pdf => createHash('sha256').update(pdf).digest('hex');

export async function archivarReporteDb(pool, { id, tipo, entidad, usuario, fileName, pdf, snapshot, versionDatos = null, tipoSalida = null, finalidad = null, fechaValoracion = null }) {
  if (!id || !entidad || !usuario || !tipos.has(tipo) || !Buffer.isBuffer(pdf) || !pdf.length || !pdf.subarray(0,5).equals(Buffer.from('%PDF-'))) throw new Error('Datos inválidos de archivo de informe.');
  const digest = hash(pdf);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    // Un expediente genera versiones correlativas; dos peticiones
    // concurrentes no se asignan la misma versión.
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [tipo + ':' + entidad]);
    const previo = await c.query(
      'SELECT id, version FROM informes_emitidos WHERE report_type=$1 AND entity_id=$2 ORDER BY version DESC LIMIT 1', [tipo, entidad]);
    const version = Number(previo.rows[0]?.version || 0) + 1;
    const sustituyeA = previo.rows[0]?.id || null;
    if (tipo === 'cadastral') {
      await c.query('INSERT INTO cadastral_reports (id, analysis_id, generated_by, file_name, byte_length) VALUES ($1,$2,$3,$4,$5)', [id, entidad, usuario, fileName, pdf.length]);
    }
    await c.query('INSERT INTO generated_reports (id, report_type, entity_id, generated_by, file_name, byte_length) VALUES ($1,$2,$3,$4,$5,$6)',
      [id,tipo,entidad,usuario,fileName,pdf.length]);
    await c.query(`
      INSERT INTO informes_emitidos
      (id, entity_id, analysis_id, valuation_id, report_type, tipo_salida, finalidad, version_datos, version_plantilla,
       plantilla, estado, version, sustituye_a, hash_sha256, byte_length, file_name, storage_key, snapshot, fecha_valoracion, generated_by, pdf_bytes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'borrador',$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$20)
      `, [id, entidad, tipo === 'cadastral' ? entidad : snapshot?.analysisId ?? null, tipo === 'valuation' ? entidad : null, tipo, tipoSalida,
        finalidad, versionDatos, PLANTILLAS_VERSION, tipoSalida || (tipo === 'valuation' ? 'informe_valoracion' : 'dossier_sin_valor'),
        version, sustituyeA, digest, pdf.length, fileName, 'postgresql:informes_emitidos:' + id, JSON.stringify(snapshot || {}),
        fechaValoracion, String(usuario), pdf]);
    await c.query('COMMIT');
    return { id, version, sustituyeA, hashSha256: digest };
  } catch (error) {
    await c.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally { c.release(); }
}

// El llamante ya verificó autorización y ámbito del informe en generated_reports.
// El propietario se verifica de nuevo al leer los bytes.
export async function leerReporteDb(pool, id, usuario, isAdmin = false) {
  const values = isAdmin ? [id] : [id,String(usuario)];
  const r = await pool.query('SELECT pdf_bytes, hash_sha256, byte_length, file_name FROM informes_emitidos WHERE id=$1' + (isAdmin ? '' : ' AND generated_by=$2'), values);
  if (!r.rowCount) return null;
  const row = r.rows[0], pdf = row.pdf_bytes;
  if (!Buffer.isBuffer(pdf) || pdf.length !== Number(row.byte_length) || hash(pdf) !== row.hash_sha256) {
    throw Object.assign(new Error('El PDF archivado no supera la verificación de integridad; no se entregará.'),{ status:409 });
  }
  return { pdf, fileName:row.file_name, hashSha256:row.hash_sha256 };
}

// Crear una revisión de datos cuando se actualiza una fuente sin perder
// el estado previo del expediente. Las fechas originales siguen intactas.
export async function versionarFuenteAnalisis(pool, { id, usuario, isAdmin=false, componente, datos }) {
  if (!['sigpac','territorial'].includes(componente)) throw new Error('Componente no versionable.');
  const c=await pool.connect();
  try {
    await c.query('BEGIN');
    const r=await c.query('SELECT id,data,geometry_geojson,created_by FROM cadastral_analyses WHERE id=$1'+(isAdmin?'':' AND created_by=$2')+' FOR UPDATE',isAdmin?[id]:[id,usuario]);
    if(!r.rowCount) throw Object.assign(new Error('Análisis no encontrado o sin permisos.'),{status:404});
    const row=r.rows[0], anterior=row.data||{};
    if(String(anterior.tipo_tasacion||'rural').toLowerCase()!=='rural') throw Object.assign(new Error('Análisis histórico fuera del ámbito agrario.'),{status:409});
    const {randomUUID}=await import('node:crypto');
    const version=randomUUID();
    const nueva={...anterior,[componente]:datos,dataVersion:version};
    const registrar=async(snapshot,orden,versionDatos)=>{
      await c.query('INSERT INTO cadastral_analysis_versions (id,analysis_id,version_datos,component,revision_order,snapshot,geometry_geojson,created_by) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8)',[randomUUID(),id,versionDatos,componente,orden,JSON.stringify(snapshot),JSON.stringify(row.geometry_geojson??null),usuario]);
    };
    await registrar(anterior,'antes',anterior.dataVersion??null);
    await c.query('UPDATE cadastral_analyses SET data=$2::jsonb WHERE id=$1',[id,JSON.stringify(nueva)]);
    await registrar(nueva,'despues',version);
    await c.query('COMMIT');
    return {...row,data:nueva};
  } catch(error) {
    await c.query('ROLLBACK').catch(()=>{});throw error;
  } finally { c.release(); }
}
