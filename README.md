# Plataforma de análisis territorial y valoración

Producto independiente, todavía sin denominación comercial. El objetivo es partir de una referencia catastral, recuperar y enriquecer los datos territoriales disponibles, analizar el inmueble o la finca y generar documentación técnica de alta calidad. La interfaz y la identidad son nuevas; los desarrollos técnicos previos se aprovechan como inventario de capacidades.

## Flujo operativo disponible

1. Introducir una referencia catastral de 14, 18 o 20 caracteres.
2. Consultar los datos catastrales no protegidos (`Consulta_DNPRC`) y la geometría INSPIRE (`GetParcel`).
3. Normalizar localización, naturaleza, usos, superficies, bienes asociados, unidades constructivas y subparcelas que devuelva la fuente.
4. Guardar la geometría como GeoJSON junto con los datos, fuente, servicio y fecha de consulta.

Los resultados son informativos y trazables: no constituyen certificación catastral ni tasación homologada. Los servicios públicos consultados no incluyen titularidad ni valor de mercado. El motor económico no inventa comparables, rentas ni precios.

## Arquitectura desplegada

- Frontend HTML/CSS/JavaScript nativo servido por Nginx.
- API Node.js 22 + Express en `server.js`, detrás de Nginx en `/api`.
- PostgreSQL con sesiones persistentes (`connect-pg-simple`), bcrypt y auditoría.
- Catastro JSON + INSPIRE WFS; PNOA WMS para el mapa.
- `backend/` conserva un prototipo FastAPI anterior, no forma parte del contenedor API desplegado.
- `valuation-engine/` queda reservado para comparación, rentas, coste, ajustes y conciliación.

La base de producción actual es el servicio compartido `bbdd_db`, con base lógica `tasaciones2027` y usuario `tasaciones_app`. Se mantienen los expedientes y usuarios existentes. El PostgreSQL de producción no tiene PostGIS instalado; esta primera fase conserva geometrías GeoJSON en JSONB para evitar una migración destructiva. La adopción de PostGIS se planificará por separado.

## Funciones existentes que se conservan

- Inicio y cierre de sesión, sesiones PostgreSQL y cambio de contraseña.
- Alta, consulta, actualización y eliminación administrativa de expedientes.
- Configuración de la aplicación y auditoría.
- Nuevo análisis catastral, historial por usuario y generación de PDF.

## API

- `GET /api/health`
- `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/auth/verify`, `POST /api/auth/logout`, `POST /api/auth/change-password`
- `GET/POST /api/appraisals`, `PATCH/DELETE /api/appraisals/:id`
- `GET/PUT /api/config`, `GET /api/dashboard/summary`
- `GET /api/cadastre/lookup/:reference` — consulta sin persistir.
- `POST /api/cadastre/analyses` — consulta y guarda un análisis.
- `GET /api/cadastre/analyses` — historial.
- `GET /api/cadastre/analyses/:id` — detalle.

## Fuentes

- Dirección General del Catastro: `Consulta_DNPRC` y cartografía INSPIRE WFS `GetParcel`.
- IGN/CNIG: PNOA Máxima Actualidad, PNOA histórico y mapa raster WMS.
- Catastro WMS, SIGPAC/FEGA, PNOA, IGN/CNIG y capas rurales de agua, relieve y protección territorial.
- Ámbito de producto: análisis y tasación de fincas rústicas y explotaciones agrarias. El visor conserva cartografía contextual, SIGPAC, vías pecuarias, espacios protegidos, incendios y erosión, sin sustituir certificaciones oficiales.

## Desarrollo y despliegue

GitHub es la fuente de verdad y EasyPanel construye desde `main`.

- Repositorio: `https://github.com/manuelalcalavilchez/tasaciones2027`
- Frontend: `frontend/Dockerfile`.
- API: `Dockerfile.api` en la raíz, contexto `/`, puerto interno `3001`.
- Dominio actual: `https://tasaciones.tecnologiaalcala.com` (dirección técnica provisional, no nombre comercial).
- La API no debe exponerse directamente a Internet; Nginx la alcanza por la red interna usando el alias `bbdd-tasaciones2027-api`.

Para un entorno Compose autónomo, completar `.env` a partir de `.env.example` y disponer de la red externa `easypanel`. En una base nueva se requiere `INITIAL_ADMIN_PASSWORD` de al menos 14 caracteres. No subir secretos al repositorio.

## Seguridad y datos

- El área `/app/` y los endpoints de negocio requieren sesión.
- Cookie HttpOnly, Secure bajo HTTPS y SameSite Strict; sesiones PostgreSQL de 12 horas.
- Límite de intentos fallidos y contraseñas bcrypt.
- Los análisis guardan fuente y fecha; solo se consultan datos catastrales no protegidos.
- No borrar volúmenes ni recrear la base de producción durante despliegues.
- Realizar y verificar backups antes de cualquier migración de base de datos.

## Validación

La referencia de ejemplo publicada por Catastro `2749704YJ0624N0001DI` ha devuelto Godelleta (Valencia), 839 m² y tres unidades constructivas. Se ha recuperado geometría INSPIRE, ortofoto PNOA y generado un PDF de prueba. Las pruebas unitarias cubren validación de referencias y conversión de ejes EPSG:4258. La cobertura rural, la revisión visual completa y la metodología económica siguen pendientes.

## Importación y valoración

- La importación por lotes admite hasta 20 referencias por solicitud, procesa como máximo dos consultas simultáneas y conserva los errores por referencia.
- Las hojas de valoración se vinculan a análisis catastrales existentes y registran comparables, parámetros, cálculos, estado de revisión y valor adoptado manualmente.

## Contexto territorial avanzado

El módulo de análisis catastral permite calcular bajo demanda elevación, pendiente y orientación a partir del MDT del IGN/IDEE, y comprobar intersecciones geométricas con las capas 2024 de Red Natura 2000 y Espacios Naturales Protegidos del MITECO/IEPNB. El informe PDF conserva fuentes, fecha, resolución, muestra y limitaciones. Una fuente no disponible o una consulta truncada no se interpreta como ausencia de afección.

El contexto territorial incluye también vías pecuarias clasificadas y cartografía hidráulica del SNCZI (DPH deslindado/estimado, zona de flujo preferente y periodos de retorno T=10/50/100/500), con intersección geométrica y estado individual por fuente.

El visor incorpora además capas históricas de frecuencia de incendios (1996–2015) y cartografía INES de erosión laminar, eólica, potencial, movimientos en masa y cárcavas. Se muestran como contexto cartográfico, sin presentarlas como índices actuales ni como intersecciones parcelarias calculadas.


## Centro documental

La sección privada Informes reúne dossiers agrarios, hojas de valoración y documentos de fuente. El historial permite filtrar por tipo y buscar por referencia, municipio o nombre de archivo. `GET /api/reports` lista los informes y `GET /api/reports/:id/download` regenera el PDF desde su análisis u hoja de valoración de origen. `GET /api/source-documents` lista los archivos de evidencia, `GET /api/source-documents/:id/download` los descarga con control de propiedad y `GET /api/source-documents/resources` ofrece los portales oficiales. Cuando hay recintos SIGPAC con geometría, se conserva un GeoJSON derivado con SHA-256, campaña y procedencia; no se etiqueta como original oficial. El almacenamiento binario requiere un volumen persistente en `/app/data/source-documents`. El diseño, límites y despliegue se describen en `documentation/document-management.md` y `EASYPANEL.md`.


## Alcance agrario

Tasaciones2027 se desarrolla exclusivamente para análisis territorial y tasación de fincas rústicas y explotaciones agrarias. No ofrece tasación de viviendas, locales, solares ni otros activos urbanos.
