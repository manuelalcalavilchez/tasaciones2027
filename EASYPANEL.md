# EasyPanel — Tasaciones 2027

## Servicios

| Servicio Swarm | Función | Puerto interno |
|---|---|---:|
| `bbdd_tasaciones2027` | Frontend Nginx y proxy inverso | 80 |
| `bbdd_tasaciones2027_api` | API Node/Express | 3001 |
| `bbdd_db` | PostgreSQL compartido | 5432 |

Dominio: `https://tasaciones.tecnologiaalcala.com`

El router Traefik reenvía al frontend. Nginx sirve los ficheros estáticos y reenvía `/api/*` al alias interno `tasaciones2027-api:3001`. Durante el piloto, `/app/*` es público y la portada dirige directamente al formulario de referencia catastral.

Nginx usa el DNS embebido de Docker (`127.0.0.11`) y resuelve el alias en tiempo de petición. Así el frontend puede arrancar aunque la API esté reiniciándose durante un despliegue.

## Fuente GitHub

Repositorio: `manuelalcalavilchez/tasaciones2027`  
Rama: `main`  
Ruta de compilación: `/`

### Frontend

- Servicio: `bbdd_tasaciones2027`
- Builder: Dockerfile
- Archivo: `Dockerfile` (raíz del repositorio)
- Puerto: `80`
- No necesita volúmenes persistentes.

### API

- Servicio: `bbdd_tasaciones2027_api`
- Fuente: el mismo repositorio y rama.
- Builder: Dockerfile
- Archivo: `Dockerfile.api` (raíz del repositorio)
- Puerto: `3001`
- Comando: `node server.js`
- La imagen instala las dependencias con `npm ci --omit=dev`.

**No usar `easypanel/bbdd/app:latest` como imagen de la API.** Esa imagen genérica no contiene las dependencias de este proyecto y provoca `ERR_MODULE_NOT_FOUND` (por ejemplo, `express-session`).

La API debe estar conectada a la red overlay `easypanel-bbdd` con el alias de red `tasaciones2027-api`. El frontend y PostgreSQL también deben estar conectados a esa red. No basta con que los servicios estén en la red general `easypanel`.

Variables de entorno de la API:

- `NODE_ENV=production`
- `PORT=3001`
- `DATABASE_HOST=bbdd-db` (alias DNS real de PostgreSQL en `easypanel-bbdd`)
- `DATABASE_PORT=5432`
- `DATABASE_NAME=tasaciones2027`
- `DATABASE_USER=tasaciones_app`
- `DATABASE_PASSWORD_FILE=/run/secrets/tasaciones-db-password`
- `INITIAL_ADMIN_USER=manuelalcalavilchez@gmail.com`
- `INITIAL_ADMIN_PASSWORD_FILE=/run/secrets/tasaciones-admin-password`
- `SESSION_SECRET_FILE=/run/secrets/tasaciones-session-secret`
- `SOURCE_DOCUMENTS_DIR=/app/data/source-documents`

Montar únicamente los tres ficheros de secretos indicados, en solo lectura. Además, conectar a la API un volumen persistente independiente en `/app/data/source-documents` (por ejemplo, `tasaciones_source_documents`) con permisos de escritura para el usuario `node` (UID 1000). No montar este directorio sobre el código de la aplicación. La base de datos conserva los metadatos y SHA-256; los ficheros binarios se guardan en ese volumen. El código de API (`server.js`, `schema.sql`, `seed-appraisals.json`, `cadastre.js`, `sigpac.js`, `territorial.js`, `lots.js`, `source-metadata.js`, `source-documents.js`, `pre-tasar.js`, `report.js` y `download-name.js`) se incluye en la imagen de `Dockerfile.api`; no montar esos archivos ni `node_modules` desde el host.

### Flujo híbrido Rural/Urbano y pre-tasación

- El tipo de tasación queda fijado a `rural`; las hipótesis iniciales se guardan en `cadastral_analyses.data` (JSONB), sin migración destructiva.
- `GET /api/validations/pre-tasar?analysisId=...` valida el análisis autenticado y devuelve advertencias y bloqueos.
- `PUT /api/cadastre/analyses/:id/assumptions` actualiza únicamente el tipo y las hipótesis dentro del JSONB existente, conservando geometrías, fuentes y resultados previos.
- `POST /api/valuations` repite la validación en servidor y rechaza con HTTP 422 cuando existe un bloqueo.
- El CEE se exige cuando el inmueble incluye edificio y la finalidad entra en el ámbito de la Orden ECO/805/2003. Se comprueba la vigencia máxima declarada: diez años, o cinco años si la calificación G aparece en cualquiera de los dos indicadores (consumo energético o emisiones) y el certificado se registró desde el 3 de junio de 2021. La aplicación no verifica el documento ni el asiento registral: requiere revisión documental profesional.

## Base de datos y persistencia

- Base lógica: `tasaciones2027`
- Usuario: `tasaciones_app`
- Motor: PostgreSQL del servicio `bbdd_db`
- Alias DNS en la red `easypanel-bbdd`: `bbdd-db`
- Persistencia física: `/etc/easypanel/projects/bbdd/db/data`, montada en `/var/lib/postgresql/data` dentro del servicio PostgreSQL.

No recrear la base de datos ni cambiar su volumen durante la reparación. Los expedientes, usuarios, sesiones y auditoría se guardan en la base lógica independiente.

## Secretos

Los secretos actuales están fuera del repositorio, bajo:

- `/root/backups/tasaciones2027-secrets/db-password`
- `/root/backups/tasaciones2027-secrets/initial-admin-password`
- `/root/backups/tasaciones2027-secrets/session-secret`

No copiar estos secretos a Git ni a logs. Montarlos en la API como ficheros de solo lectura.

## Comprobaciones

- `GET /api/health`: API y PostgreSQL conectados.
- `GET /api/appraisals` sin sesión: HTTP 401.
- `/app/expedientes.html` sin sesión: redirección al login.
- `/app/login.html`: página pública de acceso.
- Tras iniciar sesión: `GET /api/auth/me` debe devolver el usuario autenticado.

## Backup y restauración

Backup de la base lógica:

```bash
DBCID=$(docker ps -q --filter label=com.docker.swarm.service.name=bbdd_db | head -1)
docker exec "$DBCID" sh -lc 'pg_dump -U "$POSTGRES_USER" -d tasaciones2027 -Fc' > tasaciones2027.dump
```

Restauración en una instancia nueva:

```bash
createdb -U tasaciones_app tasaciones2027
pg_restore --no-owner -U tasaciones_app -d tasaciones2027 tasaciones2027.dump
```

Antes de cualquier cambio de servicio, generar y verificar una copia de la base. No ejecutar `docker compose down -v`, no eliminar volúmenes y no recrear `bbdd_db`.

## Migración completa

El `docker-compose.yml` y los Dockerfiles permiten reconstruir los servicios en un VPS nuevo con una base PostgreSQL/PostGIS dedicada. Crear `.env` a partir de `.env.example`, generar secretos nuevos, desplegar con `docker compose up -d --build`, restaurar el dump y verificar login y expedientes antes de cambiar el tráfico DNS.
