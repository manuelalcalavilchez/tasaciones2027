# Tasaciones 2027

Plataforma independiente de análisis territorial y valoración. Frontend HTML5/CSS3/JavaScript nativo, API Python/FastAPI y PostgreSQL + PostGIS.

## Despliegue en EasyPanel desde GitHub

Este repositorio está preparado para desplegarse como un **Compose service** de EasyPanel:

1. Crear el proyecto EasyPanel `tasaciones2027`.
2. Dentro del proyecto, crear un servicio de tipo **Compose**.
3. En Source seleccionar **Git** y configurar:
   - Repository URL: `https://github.com/manuelalcalavilchez/tasaciones2027.git`
   - Branch: `main`
   - Build Path: `/`
   - Docker Compose File: `docker-compose.yml`
4. En Environment definir `POSTGRES_DB=tasaciones`, `POSTGRES_USER=tasaciones_app`, una contraseña larga y aleatoria en `POSTGRES_PASSWORD`, y `APP_ENV=production`. Habilitar la creación del archivo `.env`.
5. Desplegar el servicio.
6. En Domains del servicio Compose, añadir el dominio y dirigirlo al servicio interno `web`, puerto `80`, HTTPS.
7. No añadir dominios ni puertos públicos al servicio `db` o `api`. La API se consume a través del proxy Nginx en `/api`.

El repositorio es público; no requiere credenciales de GitHub para clonar. El despliegue siempre debe partir de la rama `main` de GitHub.

## Arquitectura

- `frontend/`: web pública, documentación y vistas iniciales.
- `backend/`: API FastAPI.
- `valuation-engine/`: módulos previstos de comparación, rentas, coste, ajustes y conciliación.
- `database/`: documentación de migraciones.
- `documentation/`: arquitectura, metodología, fuentes, algoritmos y validación.
- `infrastructure/`: proxy inverso Nginx.

## Estado y límites

Esta versión incorpora autenticación real y control de sesión, además de interfaz, documentación de diseño, API de salud y resumen vacío. La gestión persistente de expedientes, el motor de cálculo económico y la generación final de informes siguen pendientes. No debe utilizarse para emitir tasaciones profesionales ni atribuirse homologación oficial. No se inventarán comparables ni precios de compraventa.

## Seguridad

- No subir `.env`, contraseñas, tokens ni datos reales al repositorio.
- PostgreSQL y FastAPI permanecen en la red privada del servicio Compose.
- Publicar únicamente el servicio web a través del dominio TLS de EasyPanel.
- Configurar copias de seguridad del volumen antes de almacenar expedientes reales.
- El área `/app/` requiere sesión autenticada. Las contraseñas se almacenan con PBKDF2-HMAC-SHA256 y las sesiones se guardan en base de datos como hashes de tokens aleatorios; la cookie es HttpOnly, Secure y SameSite Strict.
- Para crear el primer administrador, define temporalmente `ADMIN_EMAIL` y `ADMIN_PASSWORD` en las variables de entorno de EasyPanel. La contraseña inicial debe tener al menos 14 caracteres. En el primer arranque, si no hay usuarios, se crea el administrador. Retira `ADMIN_PASSWORD` del entorno después de confirmar el alta.
- Los administradores pueden consultar y crear cuentas mediante `GET/POST /api/admin/users`; la creación requiere rol `admin` y contraseña de al menos 14 caracteres.
- Las sesiones duran 12 horas y se limitan a cinco intentos de acceso por correo e IP cada 15 minutos.
- No subir `.env`, contraseñas, tokens ni datos reales al repositorio.