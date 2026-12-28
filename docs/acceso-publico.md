# Acceso público de práctica

Permanece desactivado salvo que TASACIONES_DEMO valga 1 al iniciar la API. Para apagarlo, retirar la variable o ponerla a 0 y reiniciar la API. El reinicio pierde los espacios en memoria. La portada consulta el estado y la API comprueba cada petición. No habilitar PUBLIC_ACCESS. La sesión normal solo conserva el identificador opaco del espacio de práctica.

## Qué puede hacer un invitado

- Consultar fincas, lotes y mapas mediante las consultas públicas existentes. Abrir sus consultas temporales, descargar sus dosieres y el extracto técnico GeoJSON de SIGPAC cuando esté disponible. El relieve público depende de la malla disponible.
- Introducir cifras ficticias para ofertas y compraventas en un escenario de Almería. Incorporar una operación a una clase de tierra para practicar. No se importan precios, anuncios, fuentes privadas ni compraventas documentadas. Los filtros estadísticos privados no se ofrecen.
- Crear una hoja de ejercicio ligada a su análisis, editarla, guardar y recalcular con el motor rural. La hoja puede partir de un dossier sin valor porque solo genera una simulación. Marcar una casilla de verificación es una hipótesis del ejercicio. El resumen PDF señala expresamente la simulación y no es un informe profesional. Se descarga desde la hoja o desde Informes.

## Límites y condiciones

Cada proceso admite ocho sesiones simultáneas, 24 aperturas por hora y tres operaciones costosas en paralelo. Cada espacio dura 30 minutos, admite una operación costosa a la vez, 80 unidades de consulta, 20 análisis, cinco lotes, cinco hojas, 20 ejercicios de mercado y cuatro PDF en total. Las operaciones de mercado y valoración consumen una unidad por petición. Una hoja acepta hasta 64 KiB de entrada y 30 elementos por colección. El cierre elimina el espacio. No introducir datos personales o confidenciales.

No se habilitan cuentas, permisos, configuración, firmas, credenciales, consultas privadas de testigos, descarga masiva municipal, conservación de originales ni emisión profesional. El acceso a material restringido requeriría acreditar licencia y habilitar una invitación individual limitada al recurso autorizado, con caducidad y sin permisos administrativos. No se han añadido proveedores.

Antes de abrir al público, verificar los términos vigentes y cuotas de las fuentes en el uso previsto, la recuperación de imágenes, el límite de tráfico en el perímetro y que la API usa un único proceso o afinidad de sesión. Los contadores en memoria se reinician con el proceso y no son globales entre réplicas. Si se precisa un piloto restringido, mantener apagada la entrada abierta y preparar invitaciones temporales de uso único para este mismo espacio.

## Verificación sin servicios externos

Ejecutar desde la raíz con Node 22 o posterior. El navegador de ensayo usa datos ficticios, bloquea tráfico ajeno al servidor local y no requiere base de datos ni sesiones privadas.

~~~sh
npm ci
npm test
export PRACTICE_BROWSER_DIR="$(mktemp -d)"
npm install --prefix "$PRACTICE_BROWSER_DIR" playwright-core@1.66.1 @sparticuz/chromium@158.0.1
node scripts/practice-browser.mjs
~~~
