# Fincas rústicas · revisión manual

Se conservan los servicios tasaciones2027-api-app y tasaciones2027-web-app de bbdd. No se necesita otra base, otra web ni migraciones nuevas. Los mensajes de los últimos despliegues corresponden a c922d3d (API) y 4d8eda4 (web) de integracion/easypanel-dossier-20261225. Entre ambos solo cambiaron dos archivos del frontend. Conservar ambas revisiones e imágenes antes de desplegar.

1. Revisar la diferencia de la rama con 4d8eda4 y los tres fallos previos de PDF. Probar primero en un entorno controlado con la configuración privada de pruebas. Ejecutar npm ci y node --test tests/*.test.js. Construir con contexto raíz y los Dockerfile actuales. La web incorpora Cesium 1.148 desde npm con SHA-256 fijado y conserva la comprobación SRI. La API necesita demo.js incluso con el acceso desactivado.
2. Una vez aceptada la revisión, incorporar el commit a la rama configurada, conservando el despliegue manual. Actualizar primero la API y luego la web. Conservar dominios, variables, montajes y red. Verificar el acceso privado, análisis de finca y lote, capas, relieve privado, PDF y archivo de Informes antes de permitir invitados.
3. La demo está apagada por defecto. Activarla expresamente solo con TASACIONES_DEMO=1 en la API y reiniciar esa versión. Validar en dos perfiles separados. Un visitante no debe poder consultar el PDF, extractos o lotes de otro ni usar rutas de administración. Para cerrar la demo retirar la variable o fijarla a 0 y reiniciar la API. El botón desaparece al recargar la portada.
4. Si hay una regresión, desactivar la demo y restaurar las imágenes guardadas de web y API, sin restaurar ni borrar la base ni los documentos.

## Alcance de la demo

Una instancia de API. Datos en memoria con caducidad absoluta de 30 minutos, perdidos al reiniciar. Se reutiliza el almacén de sesiones de Express solo para el identificador de espacio y la cookie. Máximo por proceso de 24 altas por hora, ocho espacios y tres operaciones simultáneas. Cada visitante dispone de 80 unidades de consulta, 20 análisis, cinco lotes y cuatro PDF. Aplicar también control de tráfico en el perímetro antes de un acceso masivo.

La demo consulta fuentes reales y genera el dossier sin valor del despliegue actual. El globo 3D usa PNOA sin elevación ni credenciales de Cesium ion. Los extractos derivados de SIGPAC son temporales. No se descarga el archivo municipal original en demo. El acceso privado conserva los servicios configurados. Los avisos de cobertura parcial deben revisarse antes de utilizar un dossier.
