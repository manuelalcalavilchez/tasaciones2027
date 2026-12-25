# Aceptación técnica tasaciones T01–T20 (copia aislada, sin desplegar)

Fecha de la evidencia: 25 de diciembre de 2026. Sin datos personales: la
parcela de control es un identificador catastral público consultado en
servicios oficiales de solo lectura y el expediente de valoración es un
fixture sintético etiquetado PRUEBA.

## Identificación del paquete

- Repo aislado: `/home/arny/tasaciones-agrario-fix/repo`
- Rama: `fix/tasaciones-agrario-completo`
- Commit base: `ee5e69d` (base idéntica a producción V1 según el encargo)
- Diff sobre la base (archivos versionados): 19 files changed, 3479 insertions(+), 495 deletions(-) antes del commit de cierre. Además 21 rutas nuevas
  (módulos `plantillas-informe.js`, `informe-archivo.js`, `mapa-parcela.js`,
  `pdf-texto.js`, `valuation-engine/{testigos,comparacion,capitalizacion,
  coste,reconciliacion}.js`, `frontend/assets/js/finalidad-sesion.js`,
  `scripts/aceptacion-tasaciones.mjs`,
  `database/migrations/20261225_informes_emitidos.sql`, tests nuevos y este
  archivo). Todo ello queda en el commit de cierre de esta rama aislada
  (ver `git log -1`); sin push y sin desplegar.
- Comando único de regresión: `npm test` (`node --test`, sin servicios
  vivos; los mocks van identificados como mocks). Resultado final:
  **206/206 tests superados, 0 fallos** (202 anteriores + 4 nuevos de
  coherencia visual en `tests/coherencia-visual.test.js`, incluido el de
  última página casi vacía).
- Único test previo ajustado: `tests/finalidad-sesion.test.js` contaba las
  llamadas exactas `buildCadastralPdf(documentedAnalysis)`; ahora cuenta las
  mismas llamadas con `{ informeId }` (id creado antes del PDF, T18). Mismos
  caminos y mismas aserciones de fondo; explicado en el propio test.
- Declaración: **no se ha desplegado, no se ha migrado ninguna base de
  datos, no se ha tocado producción, contenedores, secretos ni usuarios**.
  La migración SQL está versionada y sin aplicar; aplicarla es un paso del
  despliegue autorizado, no de esta aceptación.

## PDF de aceptación (T20)

Generados con `node scripts/aceptacion-tasaciones.mjs
/home/arny/tasaciones-agrario-fix` (consultas públicas de solo lectura;
cada servicio que falla degrada a parcial/no disponible declarado).

| Documento | Páginas | Bytes | SHA-256 |
|---|---|---|---|
| `../aceptacion-dossier-47173A01900561.pdf` | 11 | 1.889.948 | `45ddb63c89a770cf41bdf77db084ce627690eb447da8eb11503039a1c5e247fb` |
| `../aceptacion-valoracion-fixture.pdf` | 6 | 25.094 | `f7e9b40b36dee26316adf6ea01ad262714d550bed9dc6efc968dd79457a4391d` |

Texto por página junto a cada PDF (`.txt` con páginas, tamaño, SHA-256,
id de informe y texto extraído página a página). Copias archivadas
inmutables en `../aceptacion-archivo/` con su registro JSON y snapshot.
Verificación automática del script: `fallos: []` y
`detectarDefectosAceptacion` sin defectos en ambos (sin páginas en
blanco/solo pie, numeración «Página X de Y» completa, sin texto fuera de
márgenes, sin «ok» visible, sin Andalucía en el dossier de Valladolid,
sin valor/testigos en el dossier sin valor, cifras del fixture presentes).
**Revisión visual coordinador 17/17 páginas; defectos visuales corregidos
y regenerado.** El coordinador revisó las 17 páginas anteriores (11 + 6;
sin blancas ni cortados, mapa correcto) y señaló 8 defectos de
coherencia, corregidos en esta ronda: (1) motivo SIGPAC real —geometría y
solape calculados, uso/cultivo/campaña no devueltos por el servicio
(atributos null)— en completitud, sección SIGPAC y conclusión; (2) escala
gráfica con unidad «m» dentro de su caja y centroide con «CRS EPSG:4326»
junto a lon/lat; (3) relieve con altitud mediana, pendiente mediana y p90
(o «no consta» explícito si el estadístico no viene en los datos) y regla
de orientación escrita (<2 % se suprime; 2 % a <5 % se muestra marcada
poco significativa; desde 5 % sin marca); (4) «Datos de partida» de la
valoración toma renta neta 4.800 €/año, tasa 5 % y coste total por
elementos 94.500 € de los métodos, etiquetados por origen (campo heredado
sin uso se dice como tal); (5) justificación visible de coeficientes
distintos de 1 junto a la tabla de testigos (B · agua ×1,5); (6) estado
de la hoja (borrador no emitido) distinguido de la completitud de
plantilla (COMPLETO según requisitos no significa emitido; plantilla
legal no activada consta en los bloqueos); (7) «Reglas de cálculo» según
el motor real T12 (media ponderada homogeneizada, coeficientes
justificados, pesos, atípicos marcados e incluidos), T14 y T15, con la
hoja clásica heredada etiquetada como distinta; (8) 3 tests nuevos que
cazan estas incoherencias. De paso se corrigió el extractor de texto PDF
(`pdf-texto.js` y su duplicado en tests): recortaba streams por regex
hasta «endstream» y perdía el último byte comprimido si era \r/\n, con lo
que una página con texto parecía en blanco; ahora recorta por `/Length`
exacto, sin debilitar aserciones. En la regeneración siguiente el dossier
salió con 12 páginas y la p. 12 casi vacía solo con la «Nota sobre
autenticidad y validez»: la reserva genérica de 124 pt del subtítulo la
empujaba pese a caber su alto real. Corregido reservando el alto real del
bloque (78 pt) y compactando el bloque final de portales/enlaces sin
eliminar contenido ni enlaces; el verificador de aceptación caza ahora
también `ultima_pagina_casi_vacia` (cuerpo <700 caracteres en <100 pt de
alto) y un test nuevo lo demuestra. Regeneración final: dossier 11
páginas con la nota fluyendo al pie de la p. 11 tras los portales,
valoración 6 páginas, `fallos: []`. **Revisión visual final del
coordinador: 17/17 páginas renderizadas y revisadas (11 + 6), sin páginas
en blanco ni casi vacías, sin texto cortado ni fuera de márgenes, mapa
PNOA con contorno/norte/escala en metros, numeración completa.**

### Dossier de control 47173A01900561 (Torrescarcela, Valladolid)

- Servicios en la regeneración final: Catastro, SIGPAC, territorio y PNOA
  respondieron los cuatro.
- Id de informe en portada, pie y metadatos:
  `INF-47173A01900561-20261225-v1-00714109`; plantilla dossier territorial
  sin valor v1.0.0; estado derivado «Dossier agrario informativo sin
  valor»; sin valor ni panel de adopción; CEE no aplicable declarado.
- **Estado BORRADOR / INCOMPLETO, correctamente**: bloqueo «Falta requisito
  esencial: SIGPAC correcto (recinto principal con uso, superficie y
  campaña)». El servicio SIGPAC devolvió la geometría pero
  `uso_sigpac: null`, `cultivo_declarado: null`, `campana: null`
  («campaña no identificada por el servicio», estado de atributos
  parcial). No se inventó uso, cultivo ni campaña; por eso no es final
  silencioso. Es una limitación del dato servido en esta consulta, no un
  negativo afirmado.
- Principal SIGPAC por mayor solape positivo: `47/173/0/0/19/561/1`,
  solape 1.639,49 m² (99,73 % de la superficie geométrica), superficie del
  recinto 1.641,37 m² **calculada desde la geometría SIGPAC** y etiquetada
  como tal (confirma el ≈1.641 m² de la auditoría; diferencia explicada:
  la auditoría lo daba como atributo y la consulta actual no devuelve el
  atributo, así que se calcula y se etiqueta). Cobertura SIGPAC 100 % de
  la superficie geométrica. Vecinos sin área positiva solo en detalle
  técnico, sin atributos atribuidos.
- Superficies separadas y etiquetadas: catastral 1.643 m², construida
  0 m² («nunca es la superficie del bien»), geométrica INSPIRE 1.644 m²,
  recinto SIGPAC principal 1.641 m², solape 1.639 m² (1.639,49 m² crudos, un solo redondeo de presentación en resumen, contraste, tabla SIGPAC y conclusión), con diferencia en
  m² y % a un decimal y aviso de revisión si supera el umbral provisional
  (>2 % o >50 m², visible y no presentado como oficial).
- Mapa: ortofoto PNOA con contorno INSPIRE, norte, escala gráfica en
  metros («0 m» a «100 m») y aproximada 1:699, centroide lon -4,374226,
  lat 41,47866 (CRS EPSG:4326, grados decimales), atribución IGN/CNIG,
  fecha de consulta y nota de que el WMS no aporta fecha de vuelo.
- Afecciones: tabla por capa (10 capas) con resultado, solape m²/%,
  distancia mínima, versión de capa y fecha de consulta. Única negativa:
  «Sin intersección detectada en estas capas concretas: Red Natura 2000;
  Espacios naturales protegidos; Vías pecuarias clasificadas; DPH
  deslindado; DPH cartográfico estimado; ZFP; q10; q50; q100; q500».
  Afecciones no comprobadas aparte (planeamiento, carreteras, ferrocarril,
  servidumbres, montes, patrimonio, energía, limitaciones forestales) y
  glosario DPH/ZFP/q10/q50/q100/q500 sin confirmar riesgo por candidato.
- Relieve MDT: altitud mínima/media/mediana/máxima 881 / 881,1 / 881 /
  881,7 m; pendiente media 1,2° (2,1 %), mediana 0,5° (0,9 %), p90 3,6°
  (6,3 %), máxima 4,9° (8,6 %); orientación noroeste 294° mostrada y
  marcada poco significativa (2,1 % supera el umbral de supresión del
  2 %; regla escrita en el PDF), resolución 5 m, 88 celdas, sin mensajes
  internos WCS y sin centésimas.
- Fechas separadas: generación del PDF, creación del análisis, consulta
  por fuente en tabla de trazabilidad, versión de datos; fecha de
  valoración «No consta (este dossier no contiene valoración)»;
  inspección «No consta». Generar el PDF no actualiza ninguna fecha.
- Conclusión por bloques: confirmado por fuente / cálculo derivado (no es
  dato oficial) / no comprobado o no disponible / limitaciones /
  pendientes, con bloque de firma impreso en blanco y nota de que no es
  firma digital criptográfica.

### Fixture sintético de valoración (PRUEBA)

Superficie 20.000 m²; 5 testigos con unitarios ajustados 2, 3 (coef. agua
×1,5 justificado), 4, 5 y 10 €/m², pesos iguales: media ponderada
4,8 €/m², mediana 4, Q1 3, Q3 5, IQR 2, total indicativo 96.000 €, con
atípicos marcados e incluidos. Capitalización: partidas
6.000 − 50×12 − 600 = 4.800 €/año, tasa 5 % con fuente declarada de
prueba, valor 96.000 €, sensibilidad 4/4,5/5/5,5/6 % etiquetada como
escenarios sobre la tasa declarada, no valores de mercado; VAN de flujos
83.057,85 €. Coste: balsa 20.000×(1−10/50)+1.000 = 17.000 €, riego
10.000×(1−5/20) = 7.500 €, mejoras 24.500 € + suelo declarado 70.000 € =
94.500 €. Reconciliación: rango 94.500–96.000 €, dispersión 1,6 %, media
de referencia 95.500 € etiquetada NO adoptada; adopción manual
95.500 € justificada, fecha de valoración e inspección del fixture
declaradas, finalidad «otra (fixture)», CEE no aplica sin edificación,
hoja en borrador no emitido con completitud de plantilla COMPLETO según
requisitos (distinción escrita en portada), «Datos de partida» coherentes
con los métodos (renta neta 4.800 €/año, tasa 5 %, coste 94.500 €),
justificación del coeficiente agua ×1,5 visible y reglas de cálculo del
motor T12/T14/T15 sin «media simple», firma en blanco. Cifras verificadas con
cálculo independiente en `tests/integracion-t17-t20.test.js`.

## Checklist de evidencia

### A. T01–T04
- T01: `report.js` y `valuation-engine/report.js` con `bufferPages`,
  pies estampados una sola vez al final (`bufferedPageRange` +
  `switchToPage`), `drawFooter` única responsable de «Página X de Y»,
  tablas que miden celdas, no parten filas y repiten cabecera, cero filas
  = estado explícito. Evidencia de salida real en
  `tests/report-pagination.test.js` (tabla vacía, 100 filas conservadas
  con cabecera repetida, texto/URL largos, posiciones dentro de márgenes,
  encabezados no huérfanos, mapa no disponible) y D01–D04. No existía el
  chequeo superficial «const y = 780» en `tests/report-ui.test.js`
  (comprobado por búsqueda); no hubo que eliminar nada.
- T02: id de análisis e id de informe estables, versión de datos y de
  plantilla en portada, fechas separadas (creación, consulta por fuente,
  generación PDF, valoración, inspección), completitud por componente con
  estado y motivo, antiguos sin metadatos sin inferir. Snapshot/hash por
  PDF en `informe-archivo.js`; migración
  `database/migrations/20261225_informes_emitidos.sql` versionada sin
  aplicar (tabla con hash, snapshot JSONB, `sustituye_a` y trigger de
  inmutabilidad). Evidencia: test T02/T03 de integración y D15/D24/D25.
- T03: enlaces resueltos por provincia/comunidad (Valladolid → Castilla y
  León o nacional, nunca Andalucía), destino declarado, validación de
  esquema/host/ámbito, dedupe por fuente+consulta+geometría+fecha+
  contenido con hash, «original» solo oficial íntegro. Evidencia:
  `tests/pdf-bloque-a.test.js`, `tests/source-documents.test.js`, D12/D13
  y cero «andaluc» en texto y URI del dossier de control.
- T04: superficies catastral/construida/INSPIRE/SIGPAC separadas, códigos
  RU/MB/00/DPH/ZFP/q decodificados conservando el código, desconocido =
  código + «significado no catalogado», antigüedad «No aplica» sin
  edificación, conclusión confirmado/cálculo derivado/no comprobado/
  limitaciones/pendientes, visita solo si consta. Monte bajo catastral no
  se presenta como aprovechamiento observado; sin valoración es dossier
  territorial, no tasación. Evidencia: PDF de control y D14.

### B. T05–T09
- T05: candidato bbox / contacto borde-punto / intersección de área
  positiva / principal por mayor solape separados; denominador = área
  geométrica de la parcela; solape m² y %, cobertura y sin cubrir, suma
  mayor que parcela con aviso sin normalizar, residual ≤1 m² identificado,
  inválida irreparable = parcial/no disponible con motivo. UI/PDF solo
  intersectados reales; descartados solo en detalle técnico. Evidencia:
  `tests/territorio-bloque-b.test.js`, D05/D06 y principal 561/1 vivo.
- T06: solo recintos intersectados; uso SIGPAC ≠ cultivo declarado
  (campos separados, cultivo solo si capa declarativa), superficie oficial
  o calculada con fuente/método, campaña exacta o «no identificada»,
  estado por atributo y global correcto/parcial/no disponible, nulos no
  cero. Evidencia: D07/D08 y estado parcial honesto en el control vivo.
- T07: ortofoto PNOA oficial validada (rechaza HTML/error/blanca/
  uniforme y content-type no imagen), contorno INSPIRE real, escala
  gráfica y aproximada, norte, centroide, CRS, atribución, fecha de
  consulta y nota de fecha de vuelo no aportada, caché por hash de
  geometría+estilo+extensión, reintentos limitados, sin mapa válido =
  «mapa incompleto/no disponible» con causa e informe incompleto.
  Evidencia: tests de mapa en territorio-bloque-b, D09 y página de mapa
  del dossier vivo.
- T08: ficha por capa con organismo/fuente/estado/resultado/solape o
  longitud/distancia sobre geometrías reales/versión y fechas; bbox nunca
  confirmada; única negativa la enumerada por capas comprobadas; no
  comprobadas aparte; glosario sin confirmar riesgo; capa fallida =
  parcial/no disponible y afecta a la conclusión. Evidencia: D10/D11,
  test T08/T09 de integración y tabla del dossier vivo.
- T09: contraste catastral/INSPIRE/SIGPAC principal/solape con
  fuente/método y diferencias sin sustituir la catastral; relieve con
  altitud, pendiente en grados y %, orientación solo si significativa,
  MDT/resolución/celdas/regla declarados, redondeos sin falsa precisión
  (superficie 1 m², % 1 decimal, altitud 0,1 m, pendiente 0,1). Umbrales
  2 %/50 m²/2 % provisionales, configurables y visibles. SIGPAC
  ≈1.641 m² confirmado por la consulta actual como cálculo desde
  geometría etiquetado. Evidencia: D14, test T08/T09 y dossier vivo.

### C. T10–T17
- T10: payload `salida{tipoSalida, finalidad, alcance, cee}` de server
  renderizado en portada/resumen/conclusión de ambos PDF; estado derivado
  documentado (`dossier_informativo`, `informe_territorial_agrario`,
  `valoracion_pendiente`, `tasacion_con_valor_adoptado`) que mapea a los
  tipoSalida existentes sin romperlos; defecto seguro dossier agrario sin
  valor/CEE; CEE solo si edificación aplicable, con edificación sin CEE =
  pendiente, nunca correcto; dossier sin panel de adopción; informe con
  finalidad y alcance sin prometer ECO/homologación; cambio de finalidad =
  versión nueva. Evidencia: `tests/finalidad-sesion.test.js`, test T10 de
  integración, D23.
- T11: testigos trazables (fuente/documento, fecha, municipio/zona,
  superficie, uso/cultivo, precio total y unitario €/m² y €/ha, tipo de
  dato oferta/transacción/otros acreditados, verificación), originales y
  normalizados, conversión ha registrada, ausente = «no consta» sin
  estimar, duplicados e incompatibles con motivo, ninguno inventado
  (fixture PRUEBA es lo único sintético). Evidencia:
  `tests/valoracion-bloque-de.test.js` (T11), D16.
- T12: homogeneización solo con dato y justificación (coeficiente ≠1 sin
  justificación = error), sin ajuste por afección no comprobada, precio
  original/homogeneizado/unitario, pesos por verificación/antigüedad/
  distancia/similitud, mediana/media ponderada/rango/IQR tipo 7, atípico
  >30 % marcado e incluido, n insuficiente = evidencia insuficiente sin
  horquilla forzada, adoptado nunca automático. Cálculo independiente a
  mano: unitarios 2/3/4/5/10, media ponderada 4,8, mediana 4, Q1 3, Q3 5.
  Evidencia: tests T12, D17/D18/D21.
- T13: `tablaComparacion` única fuente para la tabla del PDF (ID,
  fuente/fecha/ubicación, superficie/precio, unitario original, ajustes
  con justificación, unitario homogeneizado, peso/estado con texto,
  excluidos con motivo, estadísticos idénticos a los calculados).
  Evidencia: test T13, D27 (cifra UI manipulada cazada contra el PDF).
  Corrección revisión ChatGPT: la tabla también se renderiza en
  navegador (`renderTestigos` en `frontend/assets/js/valuaciones.js`,
  panel `#testigos-homogeneizados` en `valoraciones.html`) desde la
  misma salida del motor (`calculations.comparacion.filas`) que el PDF,
  con excluidos/motivo y estados textuales; test
  `correcciones-revision-chatgpt`. La captura visual en navegador con
  fixture PRUEBA queda pendiente de autorización expresa para ejecutar
  el harness local con los ficheros frontend de la copia aislada.
- T14: capitalización por partidas con procedencia, renta bruta/neta,
  tasa con fuente/fecha, documentado/supuesto/no disponible separados,
  sin renta/tasa justificable = no disponible o provisional no cerrable,
  sensibilidad ±0,5/±1 etiquetada escenarios no-mercado, VAN con
  residual, separación suelo/plantación con aviso de doble cómputo,
  duplicados de partida detectados (provisional), uso SIGPAC no confirmado
  no asume producción, sin rentas ni tasas precargadas. Evidencia: tests
  T14, D19 y fixture (4.800/0,05 = 96.000 €).
- T15: coste solo con elementos acreditados (inventario con fuente,
  cantidad, coste unitario/fuente, edad/vida útil/depreciación/estado),
  reposición/depreciación/valor depreciado separados, suelo separado sin
  duplicar, incompleto/no comprobado no entra como cero, sin elementos =
  «no procede/no disponible» sin inventar nave/riego/plantación, vida útil
  cero rechazada, elemento/residual duplicado detectado (provisional),
  alerta coste frente a comparación >20 % provisional. Evidencia: tests
  T15, D20 y fixture (24.500 + 70.000 = 94.500 €).
- T16: reconciliación por método con estado disponible/provisional/no
  disponible/no procede, valor, hipótesis/motivo, rango/dispersión/
  divergencia, media de referencia etiquetada NO adoptada, descarte sin
  motivo rechazado, adopción exclusivamente manual con importe,
  justificación, fecha y superficie de referencia etiquetada; cambio de
  método o superficie marca revisión sin tocar el importe; sin adoptado =
  valoración pendiente, no tasación cerrada. Evidencia: tests T16,
  D21/D22.
- T17: `plantillas-informe.js` con `PLANTILLAS` versionada (v1.0.0),
  núcleo común y módulos por finalidad. Activadas: `dossier_sin_valor` e
  `informe_valoracion` genérico no legal. Preparadas y **no activadas**
  como plantilla legal hasta decisión D1: particular, fiscal, judicial,
  expropiación e hipotecaria (D2 para ECO), sin textos legales inventados
  y con comentario explícito en código; pedir una no activada cae a la
  genérica/dossier con aviso y bloqueo. Requisitos esenciales incumplidos
  = PDF «BORRADOR / INCOMPLETO» con bloqueos enumerados, nunca final
  silencioso. Nota de resolución de conflicto: el encargo original ordenó
  activar dossier + informe genérico; la especificación posterior pedía
  activar solo el dossier por defecto. Se mantuvo lo del encargo original
  (genérico no legal activado, legales desactivadas) y queda declarado
  aquí para que Manuel lo confirme o lo restrinja en D1. Evidencia: test
  T17 de integración, D23, portadas de ambos PDF.

### D. T18–T19
- T18: `informe-archivo.js` puro: id creado antes del PDF (portada, pie y
  metadatos coherentes), hash SHA-256 del PDF final, versión de datos,
  versión de plantilla, finalidad, tipo de salida, fechas de emisión y
  valoración separadas, estado borrador/emitido/sustituido derivado sin
  tocar el antiguo, guardado con flag `wx` (sobrescritura rechazada con
  EEXIST), regenerar = versión nueva enlazada (`sustituyeA`), lectura que
  verifica hash y bytes antes de entregar, snapshot de entradas/fuentes/
  cálculos. Firma configurable por `options.firma
  {nombre,titulacion,colegiado,lugar,fecha}` sin datos personales en
  código; sin configurar, líneas en blanco; colegiado solo si se
  configura; nota explícita de que el bloque impreso no es firma digital
  criptográfica. Persistencia inmutable en BD: mecanismo en código +
  migración versionada sin aplicar; `generated_reports` aún no guarda
  hash/snapshot hasta el despliegue autorizado con migración. Evidencia:
  test T18 de integración, D13/D24/D25/D26.
- T19: regresión con un único comando (`npm test`), fixtures sin
  servicios vivos (mocks identificados), comparación independiente en
  T05/T09/T12/T14/T15, errores de fuente = parcial/no disponible, y suite
  de defectos deliberados D01–D30 en
  `tests/defectos-deliberados.test.js` (abajo). El verificador
  `detectarDefectosAceptacion` de `pdf-texto.js` lo usa también el script
  de aceptación T20. Evidencia: 206/206 y D28 (fetch que lanza, cero
  llamadas) y D29 (matriz sin evidencia cazada).

### E. T20
- Parcela de control completa con fuentes y fechas reales (arriba),
  diferencias frente a auditoría explicadas: superficie SIGPAC calculada
  desde geometría y etiquetada (la consulta no devolvió atributo), uso/
  cultivo/campaña no devueltos por el servicio (parcial/BORRADOR, no
  disponible, no inventado), resto confirmado (principal 561/1, solape
  99,73 %, catastral 1.643 m², sin intersección en las 10 capas
  enumeradas).
- Sintético separado por finalidad activada e identificado PRUEBA; sin
  testigos, rentas, costes ni valores inventados para la parcela real
  (D30 lo caza si se inyectan).
- Defectos encontrados y corregidos durante la aceptación, con gravedad:
  (1) media, imagen de mapa «blanca» con cabecera PNG válida pasaba la
  validación porque la cabecera aporta bytes distintos; corregido mirando
  el cuerpo tras la cabecera (D09 lo demuestra). (2) baja, la lista de
  capas de la conclusión repetía el organismo en vez del nombre de capa;
  corregido en `report.js` y regenerado el dossier (11 páginas). (3)
  baja, elemento/residual de coste duplicado no se detectaba; añadida
  detección con estado provisional (D20). (4) baja, el extractor de texto
  colaba el XObject de la ortofoto como página basura; corregido con
  operadores de texto y ratio de imprimibles.
- T20 no autoriza desplegar, migrar, publicar ni modificar producción.

## Matriz de tickets

| Ticket | Estado | Evidencia |
|---|---|---|
| T01 | superado | tests/report-pagination.test.js y D01-D04 con PDF reales |
| T02 | superado | test T02/T03 de integracion, D15, migracion versionada sin aplicar |
| T03 | superado | tests/pdf-bloque-a.test.js, D12, D13, cero andaluc en dossier vivo |
| T04 | superado | dossier de control vivo y D14 superficies separadas |
| T05 | superado | tests/territorio-bloque-b.test.js, D05, D06, principal 561/1 vivo |
| T06 | superado | D07, D08 y estado parcial honesto SIGPAC en control vivo |
| T07 | superado | tests de mapa territorio-bloque-b, D09, pagina de mapa viva |
| T08 | superado | D10, D11, tabla por capa y no comprobadas en dossier vivo |
| T09 | superado | test T08/T09 integracion, D14, contraste y relieve vivos |
| T10 | superado | tests/finalidad-sesion.test.js, test T10 integracion, D23 |
| T11 | superado | tests/valoracion-bloque-de.test.js T11 y D16 oferta no venta |
| T12 | superado | tests T12 calculo a mano, D17, D18, D21 sin adopcion automatica |
| T13 | superado en PDF y navegador: capturas escritorio 1600x1200 y móvil 390x1700 con fixture PRUEBA (tabla-testigos-navegador.png / -movil.png), F excluido con motivo, media 4,80 €/m² y total 96.000 € iguales al PDF, scroll horizontal interno en móvil sin desbordar la página | tablaComparacion unica fuente PDF; renderTestigos en navegador desde calculations.comparacion.filas, test T13, D27 y correcciones-revision-chatgpt |
| T14 | superado | tests T14, D19 y fixture 4800 entre 0,05 igual 96000 |
| T15 | superado | tests T15, D20 y fixture 24500 mas 70000 igual 94500 |
| T16 | superado | tests T16, D21, D22 revision sin tocar importe |
| T17 | superado tecnico, activacion legal pendiente D1 | test T17 integracion, D23, portadas de ambos PDF |
| T18 | superado tecnico, migracion pendiente de despliegue autorizado | test T18 integracion, D13, D24, D25, D26 |
| T19 | superado | npm test 206 de 206, D01-D30, D28 sin red, D29 matriz |
| T20 | superado tecnico y visual | PDF y txt con hash, fallos vacios, renders 17/17 revisados, dossier BORRADOR por SIGPAC parcial |

## Defectos deliberados D01–D30 (resultado real ejecutado)

Todos en `tests/defectos-deliberados.test.js`, un test por defecto.
«Detectado» significa: la lógica rechaza/bloquea, o el verificador de
aceptación caza el PDF defectuoso generado a propósito.

| Defecto | Detectado | Cómo |
|---|---|---|
| D01 página blanco/solo pie | sí | verificador: pagina_en_blanco_o_solo_pie |
| D02 texto fuera de márgenes | sí | verificador por posiciones Tm |
| D03 numeración/total alterado | sí | verificador: numeracion_incorrecta |
| D04 filas truncadas/cabecera no repetida | sí | conteo en defectuoso y 100 filas conservadas en el real |
| D05 vecino SIGPAC como intersectado | sí | análisis lo excluye, solo detalle técnico sin atributos |
| D06 principal no mayor solape | sí | principal es el de mayor solape aunque se liste después |
| D07 uso como cultivo declarado | sí | cultivo null sin capa declarativa, campos separados en PDF |
| D08 campaña ausente como actual | sí | campana null y «no identificada» en PDF |
| D09 mapa HTML/blanco/otra geometría | sí | validación de imagen y caché por hash de geometría |
| D10 afección no consultada como inexistente | sí | resumen por capas, no comprobadas aparte, verificador caza ausencia general |
| D11 error de servicio como negativo | sí | estado no_disponible, solape null, aviso de no afirmar ausencia |
| D12 enlace Andalucía para Valladolid | sí | resolutor lo rechaza y verificador lo caza en PDF |
| D13 anexos duplicados/hash ajeno | sí | dedupe y lectura archivada rechaza hash que no coincide |
| D14 construida como parcela | sí | superficies etiquetadas en PDF y texto prohibido cazado |
| D15 fecha PDF como fecha consulta | sí | fechas separadas 25-dic generación frente a 6-dic consulta |
| D16 oferta como compraventa | sí | tipoDato oferta conservado, tipo inventado rechazado |
| D17 coeficiente ≠1 sin justificación | sí | calcularComparacion lanza error |
| D18 atípico eliminado automáticamente | sí | atípico marcado e incluido, n=5, media 4,8 |
| D19 capitalización sin tasa/renta trazable | sí | valor null o provisional no cerrable |
| D20 coste vida útil cero/residual duplicado | sí | vida útil cero lanza error, duplicado deja provisional |
| D21 método convertido en adoptado | sí | valorAdoptado null, media NO adoptada, sin justificación lanza |
| D22 cambio superficie/método altera adopción | sí | marca revisión y el importe manual queda intacto |
| D23 finalidad no aprobada/dossier bloqueado | sí | legales desactivadas caen a genérica, dossier completo sin valor |
| D24 modificar expediente cambia hash emitido | sí | hash y bytes antiguos intactos, estado sustituido derivado |
| D25 regeneración sobrescribe | sí | guardado wx rechaza con EEXIST |
| D26 firma impresa como digital | sí | nota honesta y verificador caza promesa de firma digital |
| D27 cifras UI ≠ PDF | sí | cifra esperada manipulada ausente cazada contra PDF real |
| D28 unitario con servicios vivos | sí | suite lógica y PDF con fetch que lanza, cero llamadas |
| D29 crítico omitido/superado sin ejecutar | sí | validador de matriz caza superado sin evidencia y ticket ausente |
| D30 control con valores inventados | sí | verificador caza valor/testigos/renta en dossier sin valor |

## Conclusión de puerta final

**Aceptación condicionada: listo para pedir autorización de despliegue
del alcance activado** (dossier territorial sin valor e informe de
valoración genérico no legal), sin desplegar todavía. Implementación
técnica terminada y aceptación técnica superada con la evidencia anterior
(206/206, PDF de control y fixture verificados textual y visualmente
17/17 páginas, D01–D30
detectados). Condiciones y bloqueos que no son defectos de código:

1. Decisión D1 de Manuel: finalidades reales y activación de plantillas
   legales (particular/fiscal/judicial/expropiación/hipotecaria-ECO D2);
   hasta entonces quedan desactivadas sin textos legales inventados, y
   debe confirmar si el informe genérico sigue activado o se restringe a
   solo dossier por defecto.
2. Decisión D5: datos de firma/colegiado; sin configurar, bloque impreso
   en blanco y ninguna promesa de firma digital.
3. Aplicar la migración `20261225_informes_emitidos.sql` y conectar la
   persistencia inmutable en BD es parte del despliegue autorizado; hoy
   el mecanismo vive en código y en el archivo de aceptación.
4. La parcela de control queda BORRADOR porque SIGPAC no devolvió uso,
   cultivo ni campaña en la consulta actual; entregarla como final exige
   que el servicio los devuelva o que Manuel acepte expresamente el
   parcial declarado.
5. Umbrales provisionales visibles (atípico >30 %, superficie >2 % o
   >50 m², orientación <2 %, coste/comparación >20 %) quedan como
   criterio provisional configurable, no oficial, hasta decisión expresa.

Terminar y demostrar no es autorizar el despliegue: hace falta la
autorización expresa de Manuel para desplegar, migrar y publicar.
