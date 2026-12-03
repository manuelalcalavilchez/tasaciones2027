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

Esta versión es un scaffold: incluye interfaz, documentación de diseño, API de salud y resumen vacío. Todavía no incorpora autenticación real, gestión persistente de expedientes, motor de cálculo económico ni generación final de informes. No debe utilizarse para emitir tasaciones profesionales ni atribuirse homologación oficial. No se inventarán comparables ni precios de compraventa.

## Seguridad

- No subir `.env`, contraseñas, tokens ni datos reales al repositorio.
- PostgreSQL y FastAPI permanecen en la red privada del servicio Compose.
- Publicar únicamente el servicio web a través del dominio TLS de EasyPanel.
- Configurar copias de seguridad del volumen antes de almacenar expedientes reales.
- El acceso privado actual es una maqueta visual: no hay autenticación implementada.
