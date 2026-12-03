# Plataforma de análisis territorial y valoración

Producto independiente, sin denominación comercial definitiva. Su flujo central parte de una referencia catastral, reúne datos oficiales no protegidos, recupera la geometría INSPIRE, incorpora contexto cartográfico y genera un dossier técnico PDF con trazabilidad de fuentes.

## Flujo operativo disponible

1. El usuario autenticado introduce una referencia catastral de 14, 18 o 20 caracteres.
2. La API consulta el servicio oficial de datos catastrales no protegidos (`Consulta_DNPRC`) y la cartografía INSPIRE (`GetParcel`).
3. Normaliza la localización, naturaleza, usos, superficies, unidades constructivas y subparcelas que devuelva el Catastro.
4. Conserva la geometría parcelaria como GeoJSON y registra fuente, servicio y fecha de consulta.
5. Genera un dossier PDF con identificación, datos descriptivos, tablas, geometría y ortofotografía PNOA cuando el WMS está disponible.

El PDF es un dossier informativo catastral-territorial, no una certificación catastral ni una tasación homologada. Los servicios públicos consultados no incluyen titularidad ni valor de mercado. El motor económico se implementará separadamente y no inventará comparables ni precios.

## Arquitectura desplegada

- `frontend/`: web pública y área privada HTML/CSS/JavaScript servida por Nginx.
- `backend-api/`: API Node.js/Express, autenticación de sesión PostgreSQL, consulta Catastro/INSPIRE, persistencia de análisis y generación PDF con PDFKit.
- `backend/`: prototipo anterior de API FastAPI; no forma parte del contenedor API desplegado actualmente.
- `database/`: esquema idempotente y documentación de migraciones.
- `valuation-engine/`: módulos reservados para comparación, rentas, coste, ajustes y conciliación.
- `documentation/`: arquitectura, fuentes, metodología, algoritmos y validación.

La base de datos actual es PostgreSQL. Las geometrías se guardan en GeoJSON JSONB para no exigir una migración destructiva del servicio existente. La adopción de PostGIS se planificará como migración separada, con copia de seguridad y pruebas.

## Desarrollo y despliegue

El repositorio GitHub es la fuente de verdad. Los cambios se realizan y validan en `main`; EasyPanel construye y despliega desde GitHub.

- Repositorio: `https://github.com/manuelalcalavilchez/tasaciones2027`
- Rama: `main`
- Frontend: Dockerfile `frontend/Dockerfile`
- API: Dockerfile `Dockerfile.api`, contexto `/`
- Servicio API: puerto interno `3001`
- API pública: rutas `/api/*` a través del proxy Nginx; no publicar el puerto del backend.

Para un despliegue Compose autónomo, consultar `docker-compose.yml` y `.env.example`. No copiar secretos de producción al repositorio.

## Endpoints principales

- `GET /api/health`
- `GET /api/cadastre/lookup/:reference` — consulta sin persistir.
- `POST /api/cadastre/analyses` — consulta y guarda un análisis.
- `GET /api/cadastre/analyses` — historial del usuario (administración: todos).
- `GET /api/cadastre/analyses/:id` — detalle.
- `GET /api/cadastre/analyses/:id/report.pdf` — genera y registra el dossier PDF.

## Seguridad y datos

- El área `/app/` y los endpoints de negocio requieren sesión autenticada.
- Las contraseñas se almacenan con bcrypt; las sesiones se guardan en PostgreSQL.
- La API usa consultas parametrizadas y limita la consulta a datos catastrales no protegidos.
- No subir `.env`, contraseñas, tokens, claves API ni datos personales al repositorio.
- Realizar copias de seguridad de PostgreSQL antes de migraciones.
- La información de cada análisis conserva la fuente consultada y la fecha de recuperación.
