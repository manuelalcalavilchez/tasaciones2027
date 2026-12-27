-- SOLO CLÚSTER DESECHABLE Y DATOS SINTÉTICOS. Llamar desde scripts/ensayo-aislado.py.
\set ON_ERROR_STOP on
DO $$
BEGIN
 IF current_database() <> 'ensayo_testigos_6b1e' OR to_regnamespace('testigos') IS NOT NULL
 OR to_regclass('public.app_users') IS NOT NULL THEN RAISE EXCEPTION 'Destino no aislado'; END IF;
END $$;
CREATE EXTENSION IF NOT EXISTS postgis;
SELECT current_setting('server_version'), postgis_lib_version();
CREATE TABLE public.control(id int PRIMARY KEY, contenido text);
INSERT INTO public.control VALUES(1,'SINTETICO');
CREATE ROLE tg_owner NOLOGIN;
CREATE ROLE tg_api NOLOGIN;
CREATE ROLE tg_aporte NOLOGIN;
CREATE ROLE tg_purga NOLOGIN;
GRANT CREATE ON DATABASE ensayo_testigos_6b1e TO tg_owner;
SET ROLE tg_owner;
\i testigos/up.sql
\set api tg_api
\set aporte tg_aporte
\set purga tg_purga
\i testigos/permisos.sql
INSERT INTO testigos.licencia
 SELECT id,'SIMULACION','SINTETICO',true,true,true,true,true,true,now()+interval '1 day',now()+interval '3 days'
 FROM unnest(ARRAY['vigente','acortada','revocada','caducada']) AS id;
SET ROLE tg_aporte;
INSERT INTO testigos.dato(licencia,finca,tipo,fecha,punto,m2,euros,cultivo,regimen,documento,sha256,libre,sin_conflicto,mejoras_separadas,agua_acreditada,activa,verificador)
 SELECT id,'PRUEBA',CASE WHEN id='vigente' THEN 'oferta' ELSE 'cierre' END,current_date,
 ST_Point(-2,37,4326)::geography,1,1,'SIMULACION','secano','SIMULACION',repeat('a',64),true,true,true,false,true,'PRUEBA'
 FROM testigos.licencia;
DO $$ BEGIN
 BEGIN PERFORM euros FROM testigos.dato; RAISE EXCEPTION 'Aporte puede leer'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET ROLE tg_api;
DO $$ BEGIN
 IF (SELECT count(*) FROM testigos.dato d JOIN testigos.licencia l ON l.id=d.licencia
 WHERE propia AND almacenar AND comercial AND app AND pdf AND auditoria AND vigente_hasta>now()
 AND ST_DWithin(punto,ST_Point(-2,37,4326)::geography,100))<>4 THEN RAISE EXCEPTION 'Consulta espacial'; END IF;
 BEGIN PERFORM contrato FROM testigos.licencia; RAISE EXCEPTION 'Contrato expuesto'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE testigos.licencia SET pdf=false; RAISE EXCEPTION 'Cambio licencia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM testigos.dato; RAISE EXCEPTION 'Borrado'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM testigos.purgar_vencidos(); RAISE EXCEPTION 'Purga API'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM pdf FROM testigos.anexo; RAISE EXCEPTION 'Lectura PDF'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
INSERT INTO testigos.sesion(id,autor,contenido,caduca,purgar)
 SELECT gen_random_uuid(),1,jsonb_build_object('licencias',jsonb_build_array(id)),now()+interval '1 day',
 CASE WHEN id='caducada' THEN now()-interval '1 minute' ELSE now()+interval '2 days' END FROM testigos.licencia;
INSERT INTO testigos.decision(sesion,unidad,dato,autor,accion,motivo)
 SELECT s.id,'UHV-1',d.id,1,'Rechazar','SIMULACION' FROM testigos.sesion s JOIN testigos.dato d ON s.contenido->'licencias' ? d.licencia;
INSERT INTO testigos.anexo(id,sesion,snapshot,hash,pdf,hash_pdf)
 SELECT gen_random_uuid(),id,'{}','SIMULACION','SIMULACION','SIMULACION' FROM testigos.sesion;
SET ROLE tg_owner;
UPDATE testigos.licencia SET vigente_hasta=now()-interval '1 day',conservar_hasta=now()-interval '1 minute' WHERE id='acortada';
UPDATE testigos.licencia SET almacenar=false WHERE id='revocada';
UPDATE testigos.licencia SET vigente_hasta=now()-interval '1 minute' WHERE id='caducada';
SET ROLE tg_purga;
DO $$ BEGIN
 BEGIN PERFORM pdf FROM testigos.anexo; RAISE EXCEPTION 'Lectura purga'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM testigos.sesion; RAISE EXCEPTION 'Borrado arbitrario'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
\i testigos/retencion.sql
\i testigos/retencion.sql
SET ROLE tg_owner;
DO $$ BEGIN
 IF (SELECT count(*) FROM testigos.dato)<>2 OR EXISTS(SELECT FROM testigos.dato WHERE licencia NOT IN ('vigente','caducada'))
 OR (SELECT count(*) FROM testigos.sesion)<>1 OR (SELECT count(*) FROM testigos.decision)<>1
 OR (SELECT count(*) FROM testigos.anexo)<>1 OR NOT EXISTS(SELECT FROM testigos.sesion WHERE contenido->'licencias' ? 'vigente')
 THEN RAISE EXCEPTION 'Retención o cascada incorrecta'; END IF;
END $$;
\i testigos/down.sql
RESET ROLE;
DO $$ BEGIN
 IF to_regnamespace('testigos') IS NOT NULL OR (SELECT count(*) FROM testigos_retirado_6b1e.anexo)<>1
 OR NOT EXISTS(SELECT FROM public.control WHERE id=1 AND contenido='SINTETICO') THEN RAISE EXCEPTION 'Retirada'; END IF;
END $$;
SET ROLE tg_owner;
ALTER SCHEMA testigos_retirado_6b1e RENAME TO testigos;
SET ROLE tg_purga;
\i testigos/retencion.sql
RESET ROLE;
SELECT 'OK permisos, caducidad, revocación, reducción, cascada, idempotencia, retirada y recuperación' AS resultado;
