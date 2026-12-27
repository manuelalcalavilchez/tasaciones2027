-- psql -v aporte=... (objeto JSON anonimizado y previamente revisado).
-- Solo responsable de custodia. La licencia se provisiona por separado.
BEGIN;
WITH x AS (SELECT :'aporte'::jsonb AS a)
INSERT INTO testigos.dato(licencia,finca,tipo,fecha,punto,m2,euros,cultivo,regimen,documento,
 sha256,libre,sin_conflicto,mejoras_separadas,agua_acreditada,activa,verificador)
SELECT a->>'licencia', upper(trim(a->>'finca')), a->>'tipo',(a->>'fecha')::date,
 CASE WHEN (a->>'lon')::float BETWEEN -180 AND 180 AND (a->>'lat')::float BETWEEN -90 AND 90
 THEN ST_SetSRID(ST_Point((a->>'lon')::float,(a->>'lat')::float),4326)::geography END,
 (a->>'m2')::numeric,(a->>'euros')::numeric,lower(trim(a->>'cultivo')),a->>'regimen',a->>'documento',
 a->>'sha256',(a->>'libre')::boolean,(a->>'sin_conflicto')::boolean,(a->>'mejoras_separadas')::boolean,
 (a->>'agua_acreditada')::boolean,(a->>'activa')::boolean,a->>'verificador'
FROM x;
COMMIT;
