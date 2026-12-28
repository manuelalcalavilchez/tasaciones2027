# PostgreSQL dedicado a testigos

Tasaciones2027 sigue leyendo fincas, lotes y usuarios de su base habitual. La conexión dedicada almacena el catálogo de mercado, las sesiones, las decisiones y los anexos del buscador.

En EasyPanel se monta un fichero privado de solo lectura en `/run/tasaciones-testigos.json` con los campos `enabled`, `host` y `password`. Como alternativa se pueden proporcionar `TESTIGOS=1`, `TESTIGOS_DATABASE_HOST` y `TESTIGOS_DATABASE_PASSWORD_FILE`. Los valores predeterminados son base `testigos2027`, usuario `testigos_api` y puerto 5432, con variables `TESTIGOS_DATABASE_NAME`, `TESTIGOS_DATABASE_USER` y `TESTIGOS_DATABASE_PORT` para otros despliegues. `TESTIGOS=0` prevalece para deshabilitar el buscador.

Aplicar `up.sql` y `permisos.sql` en la base dedicada, con un propietario sin inicio de sesión y cuentas separadas para aplicación, aportación y retención. Usar un volumen persistente y una red interna. Incluir la base de testigos en las copias de seguridad y aplicar la política de retención a los registros importados.
