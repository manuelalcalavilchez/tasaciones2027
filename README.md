# Tasaciones 2027

Plataforma independiente de análisis territorial y valoración. Frontend HTML5/CSS3/JavaScript nativo, API Python/FastAPI y PostgreSQL + PostGIS.

Estado: scaffold inicial. Incluye web de presentación, documentación metodológica, vistas iniciales y API de salud. No incluye todavía autenticación real, persistencia de expedientes, motor de cálculo ni generación de informes profesionales. No representa una tasación homologada.

## Inicio
Copia `.env.example` a `.env`, establece una contraseña aleatoria fuerte y ejecuta `docker compose up --build -d`.

## Seguridad
PostgreSQL y FastAPI permanecen en una red interna. El servicio web se publica solamente en localhost para situarlo detrás del proxy TLS de EasyPanel/Traefik. Nunca subir `.env` ni datos personales de clientes.
