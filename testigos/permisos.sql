-- psql -X -v ON_ERROR_STOP=1 -v api=... -v aporte=... -v purga=...
-- Ejecutar como propietario del esquema (rol dedicado, sin superusuario).
BEGIN;
REVOKE ALL ON SCHEMA testigos FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA testigos FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA testigos FROM PUBLIC;
GRANT USAGE ON SCHEMA testigos TO :"api", :"aporte", :"purga";
GRANT SELECT ON testigos.dato, testigos.sesion, testigos.decision TO :"api";
GRANT SELECT(id, fuente, propia, almacenar, comercial, app, pdf, auditoria, vigente_hasta, conservar_hasta)
 ON testigos.licencia TO :"api";
GRANT INSERT ON testigos.sesion,testigos.decision,testigos.anexo TO :"api";
GRANT SELECT(id, propia, almacenar, comercial, app, pdf, auditoria, vigente_hasta)
 ON testigos.licencia TO :"aporte";
GRANT INSERT ON testigos.dato TO :"aporte";
GRANT EXECUTE ON FUNCTION testigos.purgar_vencidos() TO :"purga";
COMMIT;
