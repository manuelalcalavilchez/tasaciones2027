-- Preserve legacy report metadata and all existing records during startup migrations.
CREATE TABLE IF NOT EXISTS app_users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'tasador', 'consulta')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS appraisals (
  id TEXT PRIMARY KEY,
  expediente TEXT NOT NULL UNIQUE,
  data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS appraisals_data_gin ON appraisals USING GIN (data);
CREATE INDEX IF NOT EXISTS appraisals_updated_idx ON appraisals (updated_at DESC);

CREATE TABLE IF NOT EXISTS app_config (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_audit_events (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES app_users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS app_audit_events_created_idx ON app_audit_events (created_at DESC);

CREATE TABLE IF NOT EXISTS auth_login_attempts (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS auth_login_attempts_lookup_idx ON auth_login_attempts (email, ip_address, attempted_at);

-- Structured cadastral analyses. Geometry is stored as GeoJSON so this schema
-- remains compatible with the existing PostgreSQL service; PostGIS can be
-- introduced later through a separately planned migration.
CREATE TABLE IF NOT EXISTS cadastral_analyses (
  id TEXT PRIMARY KEY,
  reference_catastral VARCHAR(20) NOT NULL,
  parcel_reference VARCHAR(14) NOT NULL,
  data JSONB NOT NULL,
  geometry_geojson JSONB,
  source_metadata JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by BIGINT REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE cadastral_analyses ADD COLUMN IF NOT EXISTS session_id TEXT;
CREATE INDEX IF NOT EXISTS cadastral_analyses_session_idx ON cadastral_analyses (session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS cadastral_analyses_reference_idx ON cadastral_analyses (reference_catastral);
CREATE INDEX IF NOT EXISTS cadastral_analyses_created_idx ON cadastral_analyses (created_at DESC);
CREATE INDEX IF NOT EXISTS cadastral_analyses_data_gin ON cadastral_analyses USING GIN (data);

-- Grouped land units (cadastral parcels or SIGPAC recintos) retain the source
-- analyses and a dissolved GeoJSON union so every territorial calculation
-- uses the complete lot footprint without double-counting overlaps.
CREATE TABLE IF NOT EXISTS cadastral_lots (
  id TEXT PRIMARY KEY,
  lot_type TEXT NOT NULL CHECK (lot_type IN ('cadastral', 'sigpac')),
  name TEXT NOT NULL,
  member_analysis_ids JSONB NOT NULL,
  geometry_geojson JSONB NOT NULL,
  area_m2 NUMERIC(16,2),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by BIGINT REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS cadastral_lots_created_idx ON cadastral_lots (created_at DESC);
CREATE INDEX IF NOT EXISTS cadastral_lots_data_gin ON cadastral_lots USING GIN (data);

-- Economic valuation workspace. All inputs are user-entered and attributable;
-- no market values or comparable evidence are fabricated by the application.
CREATE TABLE IF NOT EXISTS valuation_cases (
  id TEXT PRIMARY KEY,
  analysis_id TEXT NOT NULL REFERENCES cadastral_analyses(id) ON DELETE CASCADE,
  created_by BIGINT REFERENCES app_users(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'approved')),
  adopted_value_eur NUMERIC(16,2),
  adopted_method TEXT,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  calculations JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (analysis_id)
);
CREATE INDEX IF NOT EXISTS valuation_cases_created_idx ON valuation_cases (updated_at DESC);
CREATE TABLE IF NOT EXISTS valuation_comparables (
  id TEXT PRIMARY KEY,
  valuation_id TEXT NOT NULL REFERENCES valuation_cases(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  source_url TEXT,
  reference TEXT,
  municipality TEXT,
  transaction_date DATE,
  surface_m2 NUMERIC(14,2) NOT NULL CHECK (surface_m2 > 0),
  price_eur NUMERIC(16,2) NOT NULL CHECK (price_eur > 0),
  adjustment_pct NUMERIC(8,3) NOT NULL DEFAULT 0 CHECK (adjustment_pct BETWEEN -100 AND 500),
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS valuation_comparables_case_idx ON valuation_comparables (valuation_id, created_at);



-- Legacy-compatible cadastral report index. Existing analyses and reports are retained.
CREATE TABLE IF NOT EXISTS cadastral_reports (
  id TEXT PRIMARY KEY,
  analysis_id TEXT NOT NULL REFERENCES cadastral_analyses(id) ON DELETE CASCADE,
  generated_by BIGINT REFERENCES app_users(id),
  file_name TEXT NOT NULL,
  byte_length BIGINT NOT NULL CHECK (byte_length >= 0),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS cadastral_reports_generated_idx ON cadastral_reports (generated_at DESC);

-- Unified document registry. PDF bytes are regenerated from persisted source records.
CREATE TABLE IF NOT EXISTS generated_reports (
  id TEXT PRIMARY KEY,
  report_type TEXT NOT NULL CHECK (report_type IN ('cadastral', 'valuation', 'lot')),
  entity_id TEXT NOT NULL,
  generated_by BIGINT REFERENCES app_users(id),
  file_name TEXT NOT NULL,
  byte_length BIGINT NOT NULL CHECK (byte_length >= 0),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE generated_reports DROP CONSTRAINT IF EXISTS generated_reports_report_type_check;
ALTER TABLE generated_reports ADD CONSTRAINT generated_reports_report_type_check CHECK (report_type IN ('cadastral', 'valuation', 'lot'));
CREATE INDEX IF NOT EXISTS generated_reports_generated_idx ON generated_reports (generated_at DESC);
CREATE INDEX IF NOT EXISTS generated_reports_entity_idx ON generated_reports (report_type, entity_id, generated_at DESC);

-- Immutable evidence files and derived parcel extracts. Binary content lives in a
-- persistent API volume; the database stores provenance, integrity and ownership.
CREATE TABLE IF NOT EXISTS source_documents (
  id TEXT PRIMARY KEY,
  analysis_id TEXT NOT NULL REFERENCES cadastral_analyses(id) ON DELETE CASCADE,
  created_by BIGINT REFERENCES app_users(id),
  source_key TEXT NOT NULL,
  document_kind TEXT NOT NULL CHECK (document_kind IN ('official_original', 'derived_extract')),
  title TEXT NOT NULL,
  source_name TEXT NOT NULL,
  source_url TEXT,
  official_url TEXT,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  byte_length BIGINT NOT NULL CHECK (byte_length >= 0),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  campaign TEXT,
  dataset_date TEXT,
  accessed_at TIMESTAMPTZ,
  license TEXT,
  attribution TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (analysis_id, source_key, sha256)
);
CREATE INDEX IF NOT EXISTS source_documents_analysis_idx ON source_documents (analysis_id, created_at DESC);
CREATE INDEX IF NOT EXISTS source_documents_owner_idx ON source_documents (created_by, created_at DESC);

-- Accesos técnicos. Las credenciales y los identificadores de sesión quedan fuera.
CREATE TABLE IF NOT EXISTS access_history (
  id BIGSERIAL PRIMARY KEY,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  account TEXT, account_id BIGINT, profile TEXT, correlation TEXT,
  event TEXT NOT NULL, method TEXT NOT NULL, route TEXT, page TEXT,
  status SMALLINT NOT NULL, duration_ms INTEGER, bytes BIGINT, format TEXT,
  observed_ip INET, reported_ip INET, agent TEXT, language TEXT, country TEXT,
  source TEXT NOT NULL DEFAULT 'api'
);
CREATE INDEX IF NOT EXISTS access_history_recent ON access_history (occurred_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS access_history_event ON access_history (event,occurred_at DESC);
CREATE TABLE IF NOT EXISTS access_history_initialization (id INT PRIMARY KEY);
-- Solo en el primer arranque, sin volver a importar al caducar los registros.
WITH initial AS (
  INSERT INTO access_history_initialization VALUES (1) ON CONFLICT DO NOTHING RETURNING id
)
INSERT INTO access_history(occurred_at,account,account_id,event,method,status,source)
SELECT e.created_at,u.username,e.user_id,'login','POST',200,'auditoria'
FROM app_audit_events e LEFT JOIN app_users u ON u.id=e.user_id
WHERE e.action='login' AND e.created_at>=NOW()-INTERVAL '90 days' AND EXISTS (SELECT 1 FROM initial)
UNION ALL
SELECT attempted_at,left(email,254),NULL,'login','POST',401,'intentos'
FROM auth_login_attempts WHERE attempted_at>=NOW()-INTERVAL '90 days' AND EXISTS (SELECT 1 FROM initial);
