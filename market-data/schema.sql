-- Parallel agrarian market database.
-- Offers, verified transactions and official statistical benchmarks stay separate.
CREATE TABLE IF NOT EXISTS market_sources (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('official_statistics', 'listing_portal', 'transaction_source', 'manual')),
  base_url TEXT,
  terms_url TEXT,
  access_mode TEXT NOT NULL DEFAULT 'manual' CHECK (access_mode IN ('open', 'licensed', 'manual', 'restricted')),
  storage_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS market_price_statistics (
  id BIGSERIAL PRIMARY KEY,
  source_id BIGINT NOT NULL REFERENCES market_sources(id),
  dataset_year SMALLINT NOT NULL CHECK (dataset_year BETWEEN 1980 AND 2200),
  base_year SMALLINT,
  geography_level TEXT NOT NULL CHECK (geography_level IN ('national', 'autonomous_community', 'province')),
  region_code TEXT,
  region_name TEXT,
  province_code TEXT,
  province_name TEXT,
  crop_group TEXT NOT NULL,
  crop_name TEXT NOT NULL,
  price_eur_ha NUMERIC(16,2) CHECK (price_eur_ha > 0),
  index_value NUMERIC(12,4),
  variation_pct NUMERIC(10,4),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS market_price_statistics_unique_idx
  ON market_price_statistics (source_id, dataset_year, geography_level,
    COALESCE(province_code, ''), COALESCE(region_code, ''), crop_group);
CREATE INDEX IF NOT EXISTS market_price_statistics_lookup_idx
  ON market_price_statistics (dataset_year DESC, province_code, crop_group);
CREATE TABLE IF NOT EXISTS market_listings (
  id TEXT PRIMARY KEY,
  source_id BIGINT NOT NULL REFERENCES market_sources(id),
  external_id TEXT,
  canonical_url TEXT,
  title TEXT NOT NULL,
  province_code TEXT,
  province_name TEXT,
  municipality_code TEXT,
  municipality_name TEXT,
  region_name TEXT,
  land_area_ha NUMERIC(14,4) CHECK (land_area_ha > 0),
  asking_price_eur NUMERIC(16,2) CHECK (asking_price_eur > 0),
  asking_price_eur_ha NUMERIC(16,2) GENERATED ALWAYS AS (
    CASE WHEN land_area_ha > 0 AND asking_price_eur > 0
      THEN asking_price_eur / land_area_ha ELSE NULL END
  ) STORED,
  crop_group TEXT,
  crop_description TEXT,
  irrigation_type TEXT CHECK (irrigation_type IN ('irrigated', 'dryland', 'mixed', 'unknown')),
  water_rights TEXT,
  buildings_description TEXT,
  listing_status TEXT NOT NULL DEFAULT 'active' CHECK (listing_status IN ('active', 'inactive', 'withdrawn', 'sold', 'unknown')),
  published_at DATE,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at TIMESTAMPTZ,
  content_fingerprint TEXT,
  evidence_level TEXT NOT NULL DEFAULT 'unverified' CHECK (evidence_level IN ('unverified', 'source_checked', 'seller_confirmed', 'transaction_confirmed')),
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (canonical_url IS NULL OR canonical_url ~ '^https://')
);
CREATE UNIQUE INDEX IF NOT EXISTS market_listings_source_external_idx
  ON market_listings (source_id, external_id) WHERE external_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS market_listings_source_url_idx
  ON market_listings (source_id, canonical_url) WHERE canonical_url IS NOT NULL;
CREATE INDEX IF NOT EXISTS market_listings_search_idx
  ON market_listings (province_code, municipality_code, crop_group, listing_status);
CREATE TABLE IF NOT EXISTS market_listing_snapshots (
  id BIGSERIAL PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES market_listings(id) ON DELETE CASCADE,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  asking_price_eur NUMERIC(16,2),
  land_area_ha NUMERIC(14,4),
  listing_status TEXT NOT NULL,
  content_fingerprint TEXT,
  snapshot_metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS market_listing_snapshots_history_idx
  ON market_listing_snapshots (listing_id, observed_at DESC);
CREATE TABLE IF NOT EXISTS market_transactions (
  id TEXT PRIMARY KEY,
  source_id BIGINT NOT NULL REFERENCES market_sources(id),
  source_reference TEXT,
  transaction_date DATE,
  province_code TEXT,
  province_name TEXT,
  municipality_code TEXT,
  municipality_name TEXT,
  land_area_ha NUMERIC(14,4) NOT NULL CHECK (land_area_ha > 0),
  price_eur NUMERIC(16,2) NOT NULL CHECK (price_eur > 0),
  price_eur_ha NUMERIC(16,2) GENERATED ALWAYS AS (price_eur / land_area_ha) STORED,
  crop_group TEXT,
  crop_description TEXT,
  irrigation_type TEXT CHECK (irrigation_type IN ('irrigated', 'dryland', 'mixed', 'unknown')),
  evidence_level TEXT NOT NULL DEFAULT 'unverified' CHECK (evidence_level IN ('unverified', 'documented', 'verified')),
  evidence_reference TEXT,
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS market_transactions_search_idx
  ON market_transactions (province_code, municipality_code, crop_group, transaction_date DESC);
CREATE TABLE IF NOT EXISTS market_import_runs (
  id TEXT PRIMARY KEY,
  source_id BIGINT NOT NULL REFERENCES market_sources(id),
  import_type TEXT NOT NULL CHECK (import_type IN ('statistics', 'listings', 'transactions')),
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'partial', 'failed')),
  records_seen INTEGER NOT NULL DEFAULT 0,
  records_inserted INTEGER NOT NULL DEFAULT 0,
  records_updated INTEGER NOT NULL DEFAULT 0,
  error_summary TEXT,
  source_snapshot_url TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);
INSERT INTO market_sources
  (code, name, source_type, base_url, terms_url, access_mode, storage_allowed, metadata)
VALUES
  ('MAPA_TIERRAS', 'MAPA — Precios medios anuales de las tierras de uso agrario', 'official_statistics',
   'https://www.mapa.gob.es/es/estadistica/temas/estadisticas-agrarias/economia/tierra-precios',
   'https://www.mapa.gob.es/es/estadistica/temas/estadisticas-agrarias/economia/tierra-precios',
   'open', TRUE, '{"unit":"EUR/ha","baseYear":2020,"categories":18,"note":"Estadística agregada oficial; no sustituye comparables individuales."}'::jsonb),
  ('JUNTA_ANDALUCIA_TIERRAS', 'Junta de Andalucía — Encuesta anual de precios de la tierra', 'official_statistics',
   'https://www.juntadeandalucia.es/organismos/agriculturapescaaguaydesarrollorural/servicios/estadistica-cartografia/estadisticas-agricolas/paginas/encuesta-anual-precios-tierra.html',
   'https://www.juntadeandalucia.es/organismos/agriculturapescaaguaydesarrollorural/servicios/estadistica-cartografia/estadisticas-agricolas/paginas/encuesta-anual-precios-tierra.html',
   'open', TRUE, '{"unit":"EUR/ha","note":"Estadística provincial orientativa; conservar base metodológica y año."}'::jsonb),
  ('MANUAL_DOCUMENTED', 'Registro manual de mercado documentado', 'manual', NULL, NULL, 'manual', TRUE,
   '{"note":"Solo evidencias incorporadas por un usuario autorizado y con referencia documental."}'::jsonb)
ON CONFLICT (code) DO NOTHING;
