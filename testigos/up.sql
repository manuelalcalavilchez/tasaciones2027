BEGIN;
CREATE SCHEMA testigos;
CREATE TABLE testigos.licencia(
 id text PRIMARY KEY, fuente text NOT NULL CHECK(btrim(fuente)<>''),
 contrato text NOT NULL CHECK(btrim(contrato)<>''), propia boolean NOT NULL DEFAULT false,
 almacenar boolean NOT NULL DEFAULT false, comercial boolean NOT NULL DEFAULT false,
 app boolean NOT NULL DEFAULT false, pdf boolean NOT NULL DEFAULT false,
 auditoria boolean NOT NULL DEFAULT false, vigente_hasta timestamptz NOT NULL,
 conservar_hasta timestamptz NOT NULL CHECK(conservar_hasta>=vigente_hasta)
);
CREATE TABLE testigos.dato(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 licencia text NOT NULL REFERENCES testigos.licencia, finca text NOT NULL CHECK(btrim(finca)<>''),
 tipo text NOT NULL CHECK(tipo IN ('oferta','cierre')), fecha date NOT NULL CHECK(fecha<=current_date),
 punto geography(Point,4326) NOT NULL, m2 numeric NOT NULL CHECK(m2>0 AND m2<'Infinity'),
 euros numeric NOT NULL CHECK(euros>0 AND euros<'Infinity'), cultivo text NOT NULL CHECK(btrim(cultivo)<>''),
 regimen text NOT NULL CHECK(regimen IN ('secano','regadio')),
 documento text NOT NULL CHECK(btrim(documento)<>''), sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 libre boolean NOT NULL, sin_conflicto boolean NOT NULL, mejoras_separadas boolean NOT NULL,
 agua_acreditada boolean NOT NULL, activa boolean NOT NULL, verificador text NOT NULL CHECK(btrim(verificador)<>''),
 alta timestamptz DEFAULT now(), UNIQUE(licencia,sha256,finca,fecha,tipo)
);
CREATE INDEX proximidad ON testigos.dato USING gist(punto);
CREATE FUNCTION testigos.autorizar() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM testigos.licencia WHERE id=NEW.licencia AND propia AND almacenar AND comercial AND app AND pdf AND auditoria AND vigente_hasta>now())
 THEN RAISE EXCEPTION 'Falta autorización vigente'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER acceso BEFORE INSERT ON testigos.dato FOR EACH ROW EXECUTE FUNCTION testigos.autorizar();
CREATE TABLE testigos.sesion(
 id uuid PRIMARY KEY, autor bigint NOT NULL, contenido jsonb NOT NULL, creado timestamptz DEFAULT now(),
 caduca timestamptz NOT NULL, purgar timestamptz NOT NULL
);
CREATE TABLE testigos.decision(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, sesion uuid REFERENCES testigos.sesion ON DELETE CASCADE,
 unidad text NOT NULL, dato bigint NOT NULL, autor bigint NOT NULL, fecha timestamptz DEFAULT clock_timestamp(),
 accion text NOT NULL CHECK(accion IN ('Aceptar','Rechazar','Sustituir','Solicitar verificación')),
 motivo text NOT NULL CHECK(btrim(motivo)<>'')
);
CREATE TABLE testigos.anexo(
 id uuid PRIMARY KEY, sesion uuid REFERENCES testigos.sesion ON DELETE CASCADE,
 snapshot text NOT NULL, hash text NOT NULL, pdf bytea NOT NULL, hash_pdf text NOT NULL, creado timestamptz DEFAULT now()
);
CREATE FUNCTION testigos.fijo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Historial de solo inserción'; END $$;
CREATE TRIGGER fijo BEFORE UPDATE ON testigos.dato FOR EACH ROW EXECUTE FUNCTION testigos.fijo();
CREATE TRIGGER fijo BEFORE UPDATE ON testigos.sesion FOR EACH ROW EXECUTE FUNCTION testigos.fijo();
CREATE TRIGGER fijo BEFORE UPDATE ON testigos.decision FOR EACH ROW EXECUTE FUNCTION testigos.fijo();
CREATE TRIGGER fijo BEFORE UPDATE ON testigos.anexo FOR EACH ROW EXECUTE FUNCTION testigos.fijo();
-- El planificador no necesita acceso a los datos brutos ni DELETE arbitrario.
CREATE FUNCTION testigos.purgar_vencidos() RETURNS void LANGUAGE plpgsql
 SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
 DELETE FROM testigos.sesion s WHERE s.purgar <= now()
   OR EXISTS (
    SELECT FROM testigos.licencia l
    WHERE s.contenido->'licencias' ? l.id
      AND (l.conservar_hasta <= now() OR NOT l.almacenar OR NOT l.auditoria)
   );
 DELETE FROM testigos.dato d USING testigos.licencia l
 WHERE d.licencia=l.id AND (l.conservar_hasta<=now() OR NOT l.almacenar OR NOT l.auditoria);
END $$;
REVOKE ALL ON FUNCTION testigos.purgar_vencidos() FROM PUBLIC;
COMMIT;
