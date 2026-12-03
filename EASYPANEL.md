# EasyPanel — Tasaciones 2027

## Servicios activos

| Servicio | Función | Puerto interno |
|---|---|---:|
| `bbdd_tasaciones2027` | Frontend Nginx y proxy inverso | 80 |
| `bbdd_tasaciones2027_api` | API Node/Express | 3001 |
| `bbdd_db` | PostgreSQL compartido | 5432 |

Dominio: `https://tasaciones.tecnologiaalcala.com`

El router Traefik del dominio reenvía al servicio frontend. Nginx sirve los ficheros estáticos y reenvía `/api/*` al alias interno `tasaciones2027-api:3001`. El área `/app/*` está protegida con `auth_request`.

## Base de datos

- Base lógica: `tasaciones2027`
- Usuario: `tasaciones_app`
- Motor: PostgreSQL del servicio `bbdd_db`
- Persistencia física actual: `/etc/easypanel/projects/bbdd/db/data`, montada en `/var/lib/postgresql/data` dentro del servicio PostgreSQL.

No crear un volumen para el frontend. Los datos de negocio, usuarios, sesiones y auditoría se guardan en la base lógica independiente.

## Ficheros y secretos

Código actual: `/etc/easypanel/projects/bbdd/tasaciones2027/code`

El servicio API recibe mediante montajes de solo lectura:
- `server.js`, `schema.sql`, `seed-appraisals.json` y `node_modules`;
- `/root/backups/tasaciones2027-secrets/db-password`;
- `/root/backups/tasaciones2027-secrets/initial-admin-password`;
- `/root/backups/tasaciones2027-secrets/session-secret`.

No copiar estos secretos a Git ni a logs. La carpeta de secretos está bajo `/root`, fuera del repositorio. Guardar una copia cifrada en almacenamiento seguro antes de migrar.

## Comprobaciones

- `GET /api/health`: API y PostgreSQL conectados.
- `GET /api/appraisals` sin sesión: HTTP 401.
- `/app/expedientes.html` sin sesión: redirección al login.
- `/app/login.html`: página pública de acceso.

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

## Migración completa

El `docker-compose.yml` y los Dockerfiles permiten reconstruir los servicios en un VPS nuevo con una base PostgreSQL/PostGIS dedicada. Crear `.env` a partir de `.env.example`, generar secretos nuevos, desplegar con `docker compose up -d --build`, restaurar el dump y verificar login y expedientes antes de cambiar el tráfico DNS.

## Aviso de sincronización

Los cambios de esta corrección están aplicados en el VPS. Deben sincronizarse con el repositorio Git antes de ejecutar otro despliegue automático desde GitHub, para evitar que un despliegue remoto sustituya estos archivos.
