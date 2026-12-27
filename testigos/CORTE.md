# Solicitud de corte · testigos de mercado

**Estado: no autorizado.** El ensayo nativo es satisfactorio. La imagen Linux aún debe ejecutarse en un host de laboratorio. No se han instalado migraciones, programación de purga ni servicios en producción. Mantener el módulo apagado hasta completar todos los controles.

## Evidencias y límites

Base de integración main 787f9b9bef5bee05f54aa46dea55796aef67c1e1. El equipo de ensayo dispone de 12 procesadores lógicos y, en la comprobación, 7,47 GiB libres en disco y 3,38 GiB de RAM disponibles. Sin motor Docker, Podman o nerdctl local. Falta el disco de la distribución WSL. Ningún acceso al motor productivo para este ensayo.

El registro de Docker Hub devolvió para postgis/postgis:17-3.7 el manifiesto Linux amd64 sha256:c4c424f996dad4a871e94ec161c8cebe9721e7654d5cef36a3d2b0b94be5d30a (250171394 bytes de capas indicados). Comprobar imagen y digest de nuevo en el corte. La resolución del manifiesto no acredita su funcionamiento.

Ejecutado en un clúster PostgreSQL 17.12 con PostGIS 3.7.0 nativo, creado en directorio temporal, solo loopback y autenticación SCRAM. Datos exclusivamente sintéticos, cuatro roles sin login. Comprobados creación, consulta espacial, aportación, decisiones, anexos, denegaciones, purga repetida y retirada con recuperación. De cuatro sesiones quedó una vigente con su decisión y anexo. Se conservaron dos observaciones originales, una vigente y una fuera de uso pero todavía dentro de conservación. Se eliminaron las de almacenamiento revocado y plazo reducido ya vencido. La tabla de control ajena se mantuvo. Clúster detenido y retirado al terminar.

## Ensayo previo obligatorio en máquina desechable

Desde el clon de revisión y con Python 3:

- Nativo, con initdb, pg_ctl, createdb y psql de la misma distribución en PATH y PostGIS disponible: `python scripts/ensayo-aislado.py native`.
- Linux amd64 dedicado, con docker local, sin Swarm, contenedores ni cargas de producción: `python3 scripts/ensayo-aislado.py linux-docker-laboratorio`. El lanzador exige motor vacío, 3 GiB libres de disco y 2 GiB de RAM disponible, usa la imagen fijada, red none, sin puertos, sin montajes del host, almacenamiento temporal en RAM y 1 CPU/768 MiB. El servidor solo atiende por socket interno, accesible a través de docker exec. La confianza local del contenedor efímero no debe trasladarse al servicio. Exigir salida 0 y mensaje OK. El contenedor se detiene y se elimina, la imagen queda en la caché del laboratorio.
- Probar después imágenes completas API y web en red privada de ensayo, con otra base y volumen nuevos. Usar datos sintéticos o restauración expresamente autorizada. Repetir finca y lote, anexos, permisos, retorno 3D/2D y dossier. Revisar PILOTO.md. Comprobar los permisos efectivos del usuario real de ensayo, sin pertenencia a roles propietarios ni privilegios de superusuario. Los permisos del esquema testigos son adicionales a los que ya necesita la aplicación.
- No ejecutar scripts/ensayo-permisos.sql en una BD compartida. El lanzador crea su propio destino.

## Procedimiento que debe aprobarse antes de actuar

1. Identificar responsables de aplicación, BD, decisión profesional y custodia. Aprobar SHA de integración, cambios de main, imágenes de API/web, digest del servidor de BD, cuentas, ventana, pausa de escrituras, límites de indisponibilidad y vuelta atrás. Revisar los cambios de autenticación y la migración propia del arranque de main. No copiar credenciales ni tokens entre entornos.
2. Verificar restauración de BD, roles y documentos en destino aislado. Identificar escrituras que habría que reconciliar si se revierte tras reabrir. Si no se puede garantizar, mantener la pausa de escrituras hasta aceptación. Registrar versión, arquitectura, PGDATA, parámetros, extensiones, locales y huellas anteriores. No compartir el volumen activo entre instancias. En el corte usar copia nueva coherente con la pausa, con el volumen anterior intacto.
3. Cambiar únicamente la imagen PostgreSQL 17 al digest aprobado, con configuración y secretos gestionados en EasyPanel. Exigir parche 17.12 o superior compatible, la misma arquitectura y locales, y datos idénticos al origen. Si falla un requisito, detener el corte. En la BD elegida, como DBA: `SELECT current_database(), current_user, version();`, `SELECT name,default_version FROM pg_available_extensions WHERE name='postgis';`, `CREATE EXTENSION IF NOT EXISTS postgis;`, `SELECT postgis_full_version();`. No confiar en scripts de inicialización sobre un volumen ya existente.
4. Preparar perfiles de servicio de PostgreSQL sin contraseñas en el repositorio. Los nombres siguientes son marcadores que se deben configurar y verificar en la BD objetivo. El propietario de migración debe ser limitado, distinto del rol API y con CREATE en esa BD. Los roles de servicio no deben tener acceso heredado al propietario ni permisos por defecto adicionales. Ejecutar desde la raíz, solo si los esquemas testigos y testigos_retirado_6b1e están libres.

```sh
psql -X -v ON_ERROR_STOP=1 "service=propietario_testigos" -f testigos/up.sql
psql -X -v ON_ERROR_STOP=1 "service=propietario_testigos" -v api=rol_api -v aporte=rol_aporte -v purga=rol_purga -f testigos/permisos.sql
```

5. Comprobar permisos efectivos tras los GRANT. La API puede ver registros y sesiones de su equipo, pero no el contrato ni los PDF almacenados. La segregación entre usuarios depende además de la API. La cuenta de aportación inserta sin leer precios ni editar licencias. La de purga solo ejecuta una función sin parámetros, sin acceso directo a filas. Validar que los permisos anteriores no se amplían por membresías. Validar el plazo de sesión de 24 h y el experimental de conservación de 30 días o menos según contrato. La pérdida de almacenamiento o auditoría purga los registros y sus sesiones en la siguiente ejecución. Revocar solo PDF o uso bloquea nuevas consultas y exportación, sin acortar por sí mismo la custodia. Aprobar por escrito la política antes de cargar datos y definir tratamiento de copias, descargas y posibles deberes de conservación. Si no es adecuada, no habilitar.
6. Programar, solo tras aprobación, `psql -X -v ON_ERROR_STOP=1 "service=purga_testigos" -f testigos/retencion.sql` con frecuencia y alarmas compatibles con los plazos permitidos. Ejecutar inmediatamente al acortar la vigencia de almacenamiento. No se ha instalado esa programación. Esta purga no alcanza backups ni PDFs descargados.
7. Desplegar únicamente los artefactos aprobados, con TASACIONES_DOSSIER_ONLY=1, TESTIGOS apagado y sin alterar otros módulos. Verificar salud, archivos servidos y flujos anteriores. Tras aprobación específica del acceso, TESTIGOS=1 permite administradores y los IDs de TESTIGOS_REVISORES. No usar datos de ensayo en producción. Reabrir tras conformidad. Mantener proveedores sin licencia deshabilitados.

## Retirada

Ante fallo, apagar TESTIGOS, detener consultas y programación de purga, restaurar el par web/API anterior y comprobar salud y dossier. Si se requiere apartar el esquema, comprobar nombre libre y ejecutar `psql -X -v ON_ERROR_STOP=1 "service=propietario_testigos" -f testigos/down.sql`. El cambio de nombre no revoca permisos previos. Restringir la cuenta de servicio saliente y mantener la custodia del esquema apartado. No ejecutar la función de purga mientras esté apartado, pues referencia el nombre original. Para recuperar con el nombre libre: `ALTER SCHEMA testigos_retirado_6b1e RENAME TO testigos;`. Revisar permisos y reanudar retención. No eliminar PostGIS en cascada. Si se requiere revertir también la imagen, utilizar el volumen original o restauración previa consistente y conciliar toda escritura posterior antes de abrir. No arrancar una imagen sin PostGIS sobre datos que dependan de la extensión.
