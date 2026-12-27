# Base y revisión previa a integración

Base de desarrollo integracion/easypanel-dossier-20261225, commit 4d8eda42dc928a55ab61b926bb7313a38186dc53. Los hashes SHA-256 de los 44 archivos de aplicación cotejados en los contenedores de API y web coinciden con esta revisión. La declaración de versión del endpoint de salud no identifica de forma fiable el contenido. No se certifica la procedencia del build completo.

La rama main en 787f9b9 incorpora un rediseño posterior. La simulación git merge-tree detecta conflictos en frontend/app/analisis-catastral.html y frontend/assets/js/cadastre.js. Coordinar con quienes mantienen el rediseño y conectar los identificadores de finca y lote a sus controles actuales. No sustituir su HTML ni sus scripts. Revisar además el contrato de sesión y propiedad, los datos SIGPAC, el archivo de informes y Dockerfile.api. Repetir ambos recorridos en la base acordada, con dossier y visor 3D configurado en ensayo.

PostGIS es un requisito previo y debe comprobarse en destino antes de ejecutar cualquier migración. Ensayar en copia aislada, revisar permisos, retención y restauración. Mantener la funcionalidad apagada hasta autorización específica.
