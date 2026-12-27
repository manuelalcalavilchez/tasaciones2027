# EasyPanel — Tasaciones 2027 (dossier territorial)

Dominio: `https://tasaciones.tecnologiaalcala.com`

Esta rama contiene el código de producción del dossier territorial
agrario con gate dossier-only y visor Relieve 3D. No activa valoración,
finalidades hipotecaria/ECO, firma ni colegiado. El token de Cesium ion
no va en Git ni en variables de EasyPanel: lo introduce el administrador
desde la propia app en **Resumen → Configuración Relieve 3D** y se guarda
cifrado en base de datos.

## Fuente GitHub

- Repositorio: `manuelalcalavilchez/tasaciones2027`
- Rama de integración: `integracion/easypanel-dossier-20261225`
- Ruta de compilación: `/`
- Auto-deploy: desactivado hasta verificar el primer despliegue manual.

La rama `main` pública contiene además Mercado agrario, que no forma
parte del alcance dossier-only desplegado. No desplegar `main` sobre
producción sin una integración revisada que preserve el gate y decida
explícitamente qué hacer con Mercado agrario.

## Servicios EasyPanel

Proyecto: `bbdd`

| App EasyPanel | Servicio Swarm | Builder | Puerto |
|---|---|---|---:|
| `tasaciones2027-web-app` | `bbdd_tasaciones2027-web-app` | `Dockerfile` | 80 |
| `tasaciones2027-api-app` | `bbdd_tasaciones2027-api-app` | `Dockerfile.api` | 3001 |
| `tasaciones2027-db` | `bbdd_tasaciones2027-db` | PostgreSQL 17 | 5432 |

No recrear la base de datos ni cambiar su bind de datos durante un
despliegue de web/API.

## Redes y alias

EasyPanel 2.42 no admite redes adicionales por app en su definición.
Al desplegar una app la conecta siempre a:

- `easypanel`, alias `bbdd-tasaciones2027-<app>`.
- `easypanel-bbdd`, alias `bbdd-tasaciones2027-<app>` y
  `tasaciones2027-<app>`.

Por tanto, un Deploy desde EasyPanel sí persiste la salida a internet
de la API mediante `easypanel-bbdd` (red overlay no interna), necesaria
para Catastro, INSPIRE, SIGPAC e IGN. También sustituye las redes
privadas manuales de la reconstrucción (`bbdd_tasaciones_privada` y
`bbdd_tasaciones_native_privada`) y sus alias `tas-api`/`tas-db`.

Alias que debe usar el código desplegado desde EasyPanel:

- API desde nginx: `bbdd-tasaciones2027-api-app:3001`.
- PostgreSQL desde la API: `bbdd-tasaciones2027-db:5432`.

## Variables de la API en EasyPanel

Nombres requeridos; los valores secretos se quedan solo en EasyPanel:

```dotenv
NODE_ENV=production
PORT=3001
DATABASE_HOST=bbdd-tasaciones2027-db
DATABASE_PORT=5432
DATABASE_NAME=tasaciones2027
DATABASE_USER=<usuario-existente>
DATABASE_PASSWORD=<secreto-existente>
INITIAL_ADMIN_USER=<admin-existente>
INITIAL_ADMIN_PASSWORD=<secreto-existente>
SESSION_SECRET=<secreto-existente>
SOURCE_DOCUMENTS_DIR=/documents
TASACIONES_DOSSIER_ONLY=1
```

`Dockerfile.api` ya fija `TASACIONES_DOSSIER_ONLY=1` por defecto; la
variable se declara también en EasyPanel para que el alcance quede
explícito. No cambiar contraseñas ni `SESSION_SECRET` durante la
sincronización: cambiar `SESSION_SECRET` invalidaría sesiones y haría
ilegible un token Cesium ya guardado cifrado.

La web no necesita variables de entorno.

## Montajes

- API: bind existente de documentos en `/documents`, escribible por el
  usuario `node`; es el volumen persistente independiente de los
  documentos fuente. No sustituirlo por un volumen vacío.
- Web: si EasyPanel conserva un mount de fichero sobre
  `/etc/nginx/conf.d/default.conf`, su contenido debe ser el de
  `infrastructure/nginx.conf` de esta rama, con upstream
  `bbdd-tasaciones2027-api-app:3001`. Preferible retirar ese mount para
  que mande el nginx incluido en la imagen.
- Base de datos: conservar su bind de datos existente.

## Orden del primer despliegue desde EasyPanel

1. Backup verificado de base de datos, documentos, inspect de servicios
   e imágenes actuales etiquetadas para rollback.
2. Sincronizar en EasyPanel la rama de integración, env de API y mount
   nginx indicados arriba. No tocar la base de datos.
3. Desplegar primero `tasaciones2027-api-app`; esperar healthy y
   comprobar `/api/health`, conexión a PostgreSQL y salida DNS/HTTPS a
   Catastro desde el contenedor.
4. Desplegar después `tasaciones2027-web-app`; puede haber una ventana
   breve en la que la web antigua busque el alias privado anterior.
5. Verificar raíz/login HTTPS 200, `/api/health` con
   `dossierOnly:true`, redes `easypanel` + `easypanel-bbdd`, conteos de
   base de datos, gate de valoración cerrado, visor 3D/fallback y logs
   sin errores ni secretos.
6. Solo entonces reimportar referencias reales desde la interfaz.

## Rollback

Volver a las imágenes manuales anteriores etiquetadas y, si la API
rollback queda solo en redes internas, reaplicar:

```bash
docker service update --network-add easypanel-bbdd bbdd_tasaciones2027-api-app
```

No ejecutar `docker compose down -v`, no borrar volúmenes/bind mounts y
no recrear `tasaciones2027-db`.
