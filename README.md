# Tasaciones 2027

Plataforma web para organizar expedientes de análisis territorial y valoración. La aplicación dispone de autenticación, sesiones persistentes, almacenamiento PostgreSQL y una primera pantalla operativa de gestión de expedientes.

## Arquitectura desplegada

- Dominio: `https://tasaciones.tecnologiaalcala.com`
- Frontend: HTML/CSS/JavaScript nativo servido por Nginx.
- API: Node.js + Express, detrás de Nginx en `/api`.
- Base de datos: PostgreSQL, base lógica independiente `tasaciones2027`, usuario dedicado `tasaciones_app`.
- Sesiones: PostgreSQL mediante `connect-pg-simple`.
- Contraseñas: hashes bcrypt; las credenciales se suministran al contenedor mediante ficheros de solo lectura.
- El frontend y la API no guardan datos de negocio dentro del contenedor.

En el VPS actual, la base lógica vive en el servicio PostgreSQL compartido `bbdd_db`. El servicio de frontend no requiere volumen. La persistencia está en la base de datos.

## Funciones operativas

- Inicio y cierre de sesión.
- Cambio de contraseña desde el panel.
- Alta de expedientes.
- Consulta de expedientes almacenados.
- Actualización de valoración de un expediente.
- Eliminación de expedientes, solo para administradores.
- Persistencia de la configuración de la aplicación.
- Registro de auditoría de accesos y cambios.
- Protección del área privada mediante autenticación Nginx y sesión HTTP.

La base actual conserva 10 expedientes de demostración. `seed-appraisals.json` permite inicializarlos en una base vacía.

## API

- `GET /api/health`: estado de API y conexión a PostgreSQL.
- `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/auth/verify`, `POST /api/auth/logout`.
- `POST /api/auth/change-password`.
- `GET/POST /api/appraisals`.
- `PATCH/DELETE /api/appraisals/{id}`.
- `GET/PUT /api/config`.
- `GET /api/dashboard/summary`.

Las rutas de expedientes y configuración requieren sesión. La eliminación de expedientes y la modificación de configuración requieren rol administrador.

## Datos

- `app_users`: cuentas de usuario y hashes de contraseña.
- `user_sessions`: sesiones HTTP.
- `auth_login_attempts`: intentos de acceso.
- `appraisals`: expedientes JSONB, identificador y número de expediente indexados.
- `app_config`: configuración de la aplicación.
- `app_audit_events`: auditoría.

## Seguridad

- Cookie de sesión HttpOnly, Secure bajo HTTPS y SameSite Strict.
- Sesiones de 12 horas guardadas en PostgreSQL.
- Límite de cinco intentos fallidos por usuario e IP en una ventana de 15 minutos.
- Contraseña inicial del administrador fuera del repositorio. Usuario inicial: `admin`; el acceso se realiza con el correo `admin@tecnologiaalcala.com`.
- Cambia la contraseña inicial desde el panel tras el primer acceso.
- No subir `.env`, credenciales ni datos reales a Git.

## Despliegue y migración

El despliegue portable está descrito por `docker-compose.yml`, `Dockerfile.api` y `frontend/Dockerfile`. Compose crea tres servicios: PostGIS/PostgreSQL, API y frontend. La API y la base de datos no publican puertos al exterior; solo el frontend se expone mediante el proxy.

1. Copiar el repositorio al nuevo VPS.
2. Crear `.env` a partir de `.env.example` y generar secretos nuevos.
3. Ejecutar `docker compose up -d --build`.
4. Restaurar el dump PostgreSQL en la base `tasaciones2027`.
5. Configurar el dominio TLS en EasyPanel o en el túnel Cloudflare.
6. Verificar `/api/health`, login, alta, actualización y lectura de expedientes.

Copia de seguridad de la base actual:

```bash
DBCID=$(docker ps -q --filter label=com.docker.swarm.service.name=bbdd_db | head -1)
docker exec "$DBCID" sh -lc 'pg_dump -U "$POSTGRES_USER" -d tasaciones2027 -Fc' > tasaciones2027.dump
```

Restauración en la base nueva:

```bash
pg_restore --no-owner -U tasaciones_app -d tasaciones2027 tasaciones2027.dump
```

Los secretos actuales están en el VPS bajo `/root/backups/tasaciones2027-secrets/`. Mantener esa carpeta fuera de Git y guardar una copia cifrada en un lugar seguro.

## Estado y límites

La persistencia de expedientes y configuración está implementada. Parcelas, cálculo económico, comparables, generación de informes y validación profesional siguen pendientes. La aplicación no debe utilizarse para emitir tasaciones profesionales ni atribuirse homologación oficial. No se inventarán comparables ni precios de compraventa.

La carpeta `backend/` conserva el prototipo FastAPI anterior; el despliegue activo y el Compose portable usan la API Node/Express definida por `server.js` y `Dockerfile.api`.
