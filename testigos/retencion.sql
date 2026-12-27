BEGIN;
DELETE FROM testigos.sesion WHERE purgar<=now();
DELETE FROM testigos.dato d USING testigos.licencia l WHERE d.licencia=l.id AND l.conservar_hasta<=now();
COMMIT;
