-- T02/T18: archivo inmutable de informes emitidos (snapshot + hash).
-- NO APLICADA EN PRODUCCIÓN: aplicarla a la base real es un paso de despliegue autorizado
-- por Manuel, fuera de la copia aislada. La logica pura equivalente y
-- probada vive en informe-archivo.js (guardar con flag wx, hash SHA-256,
-- regenerar = version nueva enlazada, estado derivado sustituido).
-- Reglas: un informe emitido no se actualiza ni se borra; actualizar
-- fuentes crea snapshot/analisis nuevo y regenerar crea informe nuevo con
-- sustituye_a apuntando al anterior, cuyo hash y contenido no cambian.
CREATE TABLE IF NOT EXISTS informes_emitidos (
  id TEXT PRIMARY KEY,
  entity_id TEXT,
  analysis_id TEXT,
  valuation_id TEXT,
  report_type TEXT NOT NULL CHECK (report_type IN ('cadastral', 'valuation', 'lot')),
  tipo_salida TEXT CHECK (tipo_salida IN ('dossier_sin_valor', 'informe_valoracion')),
  finalidad TEXT,
  version_datos TEXT,
  version_plantilla TEXT NOT NULL,
  plantilla TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('borrador', 'emitido')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  sustituye_a TEXT REFERENCES informes_emitidos(id),
  hash_sha256 TEXT NOT NULL CHECK (hash_sha256 ~ '^[0-9a-f]{64}$'),
  byte_length INTEGER NOT NULL CHECK (byte_length > 0),
  file_name TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  pdf_bytes BYTEA,
  snapshot JSONB NOT NULL,
  bloqueos JSONB NOT NULL DEFAULT '[]'::jsonb,
  fecha_valoracion DATE,
  fecha_emision TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  generated_by TEXT,
  CONSTRAINT informes_emitidos_sin_autosustitucion CHECK (sustituye_a IS NULL OR sustituye_a <> id)
);
ALTER TABLE informes_emitidos ADD COLUMN IF NOT EXISTS entity_id TEXT;
ALTER TABLE informes_emitidos ADD COLUMN IF NOT EXISTS pdf_bytes BYTEA;
CREATE UNIQUE INDEX IF NOT EXISTS informes_emitidos_entity_version_idx ON informes_emitidos (report_type, entity_id, version) WHERE entity_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS informes_emitidos_analysis_idx ON informes_emitidos (analysis_id, fecha_emision DESC);
CREATE INDEX IF NOT EXISTS informes_emitidos_valuation_idx ON informes_emitidos (valuation_id, fecha_emision DESC);
CREATE INDEX IF NOT EXISTS informes_emitidos_sustituye_idx ON informes_emitidos (sustituye_a);
-- Inmutabilidad a nivel de BD: prohibir UPDATE/DELETE sobre emitidos.
-- (El estado efectivo 'sustituido' se deriva de sustituye_a, sin tocar la fila.)
CREATE OR REPLACE FUNCTION informes_emitidos_inmutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'informe emitido inmutable: regenerar crea una version nueva enlazada';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS informes_emitidos_no_update ON informes_emitidos;
CREATE TRIGGER informes_emitidos_no_update
  BEFORE UPDATE OR DELETE ON informes_emitidos
  FOR EACH ROW EXECUTE FUNCTION informes_emitidos_inmutable();

-- Historial de revisiones de fuentes. No atribuir una versión original a
-- análisis heredados sin ella: conservar el snapshot previo y versión NULL.
CREATE TABLE IF NOT EXISTS cadastral_analysis_versions (
  id TEXT PRIMARY KEY,
  analysis_id TEXT NOT NULL,
  version_datos TEXT,
  component TEXT NOT NULL CHECK (component IN ('sigpac','territorial')),
  revision_order TEXT NOT NULL CHECK (revision_order IN ('antes','despues')),
  snapshot JSONB NOT NULL,
  geometry_geojson JSONB,
  created_by BIGINT,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS cadastral_analysis_versions_idx ON cadastral_analysis_versions (analysis_id,captured_at DESC);
DROP TRIGGER IF EXISTS cadastral_analysis_versions_no_update ON cadastral_analysis_versions;
CREATE TRIGGER cadastral_analysis_versions_no_update BEFORE UPDATE OR DELETE ON cadastral_analysis_versions
  FOR EACH ROW EXECUTE FUNCTION informes_emitidos_inmutable();
