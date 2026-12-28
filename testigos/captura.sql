BEGIN;
CREATE TABLE IF NOT EXISTS testigos.busquedas_asistidas_portal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  autor bigint NOT NULL, modo text NOT NULL CHECK (modo IN ('finca','lote')),
  id_analisis text NOT NULL, id_uhv text NOT NULL, portal text NOT NULL, url text NOT NULL,
  filtros jsonb NOT NULL, creado timestamptz NOT NULL DEFAULT now(),
  UNIQUE (autor, modo, id_analisis, id_uhv, portal, url, filtros)
);
CREATE TABLE IF NOT EXISTS testigos.candidatos_mercado (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  autor bigint NOT NULL, modo text NOT NULL CHECK (modo IN ('finca','lote')),
  id_analisis text NOT NULL, id_uhv text NOT NULL, portal text NOT NULL, url text NOT NULL,
  consulta timestamptz NOT NULL, precio numeric(14,2) NOT NULL CHECK (precio > 0),
  m2 numeric(14,2) NOT NULL CHECK (m2 > 0), unidad text NOT NULL CHECK (unidad IN ('ha','m2')),
  punto geography(Point,4326), distancia_km numeric(10,3),
  tipo_dato text GENERATED ALWAYS AS ('oferta_anuncio'::text) STORED,
  es_oferta_firme_acreditada boolean GENERATED ALWAYS AS (false) STORED,
  es_compraventa_cerrada boolean GENERATED ALWAYS AS (false) STORED,
  agua_efectiva_acreditada boolean GENERATED ALWAYS AS (false) STORED,
  ficha jsonb NOT NULL, es_duplicado boolean NOT NULL, duplicado_de bigint REFERENCES testigos.candidatos_mercado ON DELETE SET NULL,
  puntuacion numeric(5,2), desglose jsonb NOT NULL, alertas jsonb NOT NULL,
  estado text NOT NULL DEFAULT 'pendiente_revision_tasador'
    CHECK (estado IN ('pendiente_revision_tasador','aceptado','rechazado','apto_con_reservas','descartado')),
  motivo text, revisor bigint, revisado timestamptz,
  expira timestamptz NOT NULL CHECK (expira > consulta),
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS candidatos_captura_uhv ON testigos.candidatos_mercado(autor,modo,id_analisis,id_uhv,url);
CREATE INDEX IF NOT EXISTS candidatos_captura_punto ON testigos.candidatos_mercado USING gist(punto);
CREATE TABLE IF NOT EXISTS testigos.evidencias_candidato (
  candidato bigint PRIMARY KEY REFERENCES testigos.candidatos_mercado ON DELETE CASCADE,
  nombre text NOT NULL, mime text NOT NULL CHECK (mime IN ('application/pdf','image/png','image/jpeg')),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 4194304),
  hash_sha256 text NOT NULL CHECK (hash_sha256 ~ '^[0-9a-f]{64}$')
);
REVOKE ALL ON testigos.busquedas_asistidas_portal,testigos.candidatos_mercado,testigos.evidencias_candidato FROM PUBLIC;
GRANT SELECT, INSERT ON testigos.busquedas_asistidas_portal TO :"api";
GRANT SELECT, INSERT ON testigos.candidatos_mercado TO :"api";
GRANT UPDATE (estado,motivo,revisor,revisado) ON testigos.candidatos_mercado TO :"api";
GRANT INSERT ON testigos.evidencias_candidato TO :"api";
GRANT SELECT (candidato,hash_sha256) ON testigos.evidencias_candidato TO :"api";

CREATE OR REPLACE FUNCTION testigos.purgar_vencidos() RETURNS void LANGUAGE plpgsql
 SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
 DELETE FROM testigos.sesion s WHERE s.purgar <= now()
   OR EXISTS (SELECT FROM testigos.licencia l WHERE s.contenido->'licencias' ? l.id
      AND (l.conservar_hasta <= now() OR NOT l.almacenar OR NOT l.auditoria));
 DELETE FROM testigos.dato d USING testigos.licencia l WHERE d.licencia=l.id
   AND (l.conservar_hasta<=now() OR NOT l.almacenar OR NOT l.auditoria);
 DELETE FROM testigos.anexo a WHERE EXISTS (
   SELECT FROM jsonb_array_elements(COALESCE(a.snapshot::jsonb->'captura_asistida','[]'::jsonb)) c
   WHERE (c->>'expira')::timestamptz <= now());
 DELETE FROM testigos.candidatos_mercado WHERE expira <= now();
 DELETE FROM testigos.busquedas_asistidas_portal WHERE creado <= now() - interval '30 days';
END $$;
COMMIT;
