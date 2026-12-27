# Cobertura para toda España — tasaciones / dossier territorial

Fecha de verificación de fuentes: **2026-12-25**.

## Qué significa ahora «toda España»

La app ya tenía base nacional de régimen catastral común: Catastro INSPIRE,
SIGPAC, ortofoto PNOA, relieve MDT/LiDAR, KML y visor 3D. Probado con
Valladolid y con el lote de Murcia.

Esta fase prepara la capa que faltaba para no vender humo: un **registro de
cobertura territorial** que, para cualquier provincia de España, resuelve
provincia, comunidad o ciudad autónoma, régimen catastral común o foral,
carácter insular y territorio costero, y lista qué comprobaciones están
conectadas de verdad y cuáles quedan oficiales pero no conectadas, manuales o
no aplicables.

Regla aplicada en código y en textos:

> **«No comprobada» significa que la capa no se ha consultado o no está
> conectada. No significa «sin afección».**

Solo un resultado real de una fuente `conectada_verificada` puede producir
«sin afección en la capa comprobada». Si se intenta pasar un resultado de una
fuente no conectada, el módulo lo ignora y deja la comprobación como no
comprobada, con aviso.

## Estado de integración en producción

**Pendiente de integrar y desplegar.** Al auditar el árbol del repo en `arny`
saltó un control de riesgo de ejecución sobre ese contenido, con instrucción de
no ejecutar, compilar, probar ni hacer operaciones Git dentro de él sin
confirmación expresa de Manuel. Por eso esta fase deja el módulo nuevo, sus
tests y este documento fuera del repo, listos para integrar en cuanto Manuel
confirme que se siga trabajando sobre ese árbol.

No se ha hecho commit, push ni despliegue de esta fase. Producción sigue como
estaba tras el arreglo 3D.

Archivos preparados:

- `coverage-espana/coverage-registry.js` — resolver territorial, registro
  17 comunidades + Ceuta + Melilla, 52 provincias, catálogo de comprobaciones,
  constructor de informe de cobertura y render HTML/texto para UI y PDF.
- `coverage-espana/coverage-registry.test.js` — tests del módulo.
  Resultado local: **OK**, 19 territorios, 52 provincias; muestra Murcia con
  1 comprobación conectada con resultado y 16 no comprobadas, sin convertir
  ninguna capa no conectada en «sin afección».

Integración prevista, sin reescribir el núcleo:

1. Copiar el módulo a la zona compartida backend/frontend que use la app.
2. Añadir `coverage = buildCoverageReport({reference, provinceCode}, results)`
   al payload de análisis de parcela y de lote, alimentando `results` solo con
   salidas reales de Catastro, SIGPAC, PNOA/relieve y afecciones estatales ya
   conectadas.
3. Mostrar `renderCoverageHtml(coverage)` como sección «Cobertura territorial»
   en pantalla y su equivalente en texto/tabla en el PDF del dossier.
4. Fusionar los tests en la suite y desplegar solo web/API de tasaciones2027,
   con backup/rollback y verificación pública sin crear análisis.

## Conectado de verdad hoy

| Comprobación | Fuente oficial | Estado |
|---|---|---|
| Parcela y geometría catastral | Dirección General del Catastro, INSPIRE WFS `https://ovc.catastro.meh.es/INSPIRE/wfsCP.aspx` | Conectada y verificada en régimen común. GetCapabilities HTTP 200 XML el 2026-12-25. |
| Recintos y uso SIGPAC | FEGA/MAPA, SIGPAC | Conectada en la app. Uso SIGPAC no es cultivo declarado ni clasificación urbanística. |
| Ortofoto PNOA | IGN/CNIG | Conectada en la app. Fecha de vuelo variable por zona. |
| Relieve MDT/LiDAR y 3D | IGN/CNIG | Conectada en la app. Resolución y cobertura LiDAR variables. |

## Oficial disponible, todavía no conectado

| Comprobación | Fuente oficial | Qué aportaría | Límite |
|---|---|---|---|
| Planeamiento municipal resumido | Sistema de Información Urbana, Ministerio de Vivienda y Agenda Urbana, `https://www.mivau.gob.es/SIU` | Primera lectura homogénea de clases de suelo, recintos y sectores en miles de municipios; visor, WMS/WFS y descargas según la información oficial localizada. | No sustituye plan vigente, modificaciones ni informe municipal. Cobertura municipal incompleta. Es el siguiente conector recomendado. |
| Inundabilidad y DPH | MITECO, SNCZI, `https://www.miteco.gob.es/es/agua/temas/gestion-de-los-riesgos-de-inundacion/snczi.html` | Láminas de peligrosidad, flujo preferente y DPH integrado. | Solo tramos estudiados; sin lámina no hay prueba de ausencia de riesgo. |
| Red Natura 2000 | MITECO WMS `https://wms.mapama.gob.es/sig/Biodiversidad/RedNatura` | Visualización nacional de espacios Natura 2000. | WMS visual no basta para superficie de solape; hace falta vectorial/descarga para calcular. |
| Catastro foral Álava | GeoAraba WFS INSPIRE CP `https://geo.araba.eus/WFS_INSPIRE_CP` | Parcelas forales vectoriales. | Catalogado, no conectado. |
| Catastro foral Gipuzkoa | WFS INSPIRE CP `https://b5m.gipuzkoa.eus/inspire/wfs/gipuzkoa_wfs_cp` | Parcelas forales vectoriales. GetCapabilities HTTP 200 XML el 2026-12-25. | Catalogado, no conectado. Buen candidato a primera prueba foral. |
| Catastro foral Navarra | WFS INSPIRE CP `https://inspire.navarra.es/services/CP/wfs` | Parcelas forales vectoriales según listado IDEE. | GetCapabilities no respondió desde el entorno de verificación; reverificar antes de conectar. |
| Catastro foral Bizkaia | GeoBizkaia, directorio de servicios de Catastro `https://geo.bizkaia.eus/arcgisserverinspire/rest/services/Catastro_O4_ServiciosMapas` | Servicios ArcGIS/WMS/WFS de catastro foral. | Capa INSPIRE CP exacta pendiente de confirmar; no conectar a ciegas. |

## Matriz por territorio

«Geoportal catalogado» significa ruta oficial de consulta localizada y
registrada. **No** significa que planeamiento, vías pecuarias, montes,
patrimonio, riesgos o regadío de esa comunidad estén ya conectados capa a
capa. Cada categoría queda `oficial_disponible_no_conectada` y, en el informe
de una parcela, **no comprobada** hasta conectar y consultar su capa concreta.

| Territorio | Geoportal / IDE oficial catalogado | Verificación 2026-12-25 | Prioridad agraria de conexión |
|---|---|---|---|
| Andalucía | IDEAndalucía — https://www.ideandalucia.es/portal/ | IDEE + HTTP 200 | 1 |
| Aragón | IDE Aragón — https://idearagon.aragon.es/portal/ | IDEE + HTTP 200 | 2 |
| Principado de Asturias | SITPA-IDEAS — https://ideas.asturias.es/ | Listado IDEE; HTTP directo sin respuesta en el entorno | 3 |
| Illes Balears | IDEIB — https://www.ideib.cat/ | Listado IDEE; HTTP directo sin respuesta en el entorno | 3 |
| Canarias | IDECanarias — https://www.idecanarias.es/ | IDEE + HTTP 200 | 3 |
| Cantabria | IDE Cantabria — https://mapas.cantabria.es/ | IDEE + HTTP 200 | 3 |
| Castilla-La Mancha | IDE-CLM — https://ide.jccm.es/ | Listado IDEE; HTTP directo sin respuesta en el entorno | 1 |
| Castilla y León | IDECyL — https://www.cartografia.jcyl.es/ | Listado IDEE; HTTP directo sin respuesta en el entorno | 1 |
| Cataluña | IDEC — https://ide.cat/ | IDEE + HTTP 200 | 2 |
| Comunitat Valenciana | IDEV — https://www.idev.gva.es/ | Listado IDEE; HTTP directo sin respuesta en el entorno | 1 |
| Extremadura | IDE Extremadura — https://geoportal.ideex.es/ | IDEE + HTTP 200 | 1 |
| Galicia | IDEG / Mapas Xunta — https://mapas.xunta.gal/gl | IDEE + HTTP 200 | 2 |
| Comunidad de Madrid | IDEM — https://www.madrid.org/ | Listado IDEE; HTTP directo 403 al cliente de verificación | 3 |
| Región de Murcia | IDERM / SITMurcia — https://www.sitmurcia.es/ | Listado IDEE; HTTP directo sin respuesta en el entorno | 1 |
| Comunidad Foral de Navarra | IDENA / SITNA — https://idena.navarra.es/ | Listado IDEE; catastro foral aparte | 2 |
| País Vasco / Euskadi | Geoeuskadi — https://www.geo.euskadi.eus/hasiera/ | IDEE + HTTP 200; catastro foral por diputación | 2 |
| La Rioja | IDERioja — https://www.iderioja.larioja.org/ | Listado IDEE; HTTP directo 403 al cliente de verificación | 3 |
| Ceuta | IDECeuta — https://ide.ceuta.es/wms_wfs/ | Dominio oficial localizado; HTTP directo sin respuesta en el entorno | 3 |
| Melilla | Sede de Melilla — https://sede.melilla.es/ | HTTP 200; geoportal IDE propio pendiente de verificar | 3 |

Fuente del listado autonómico: IDEE, clasificación autonómica,
https://idee.es/proyectos-idee/autonomico, consultado el 2026-12-25.

## Categorías autonómicas/municipales registradas

Para cada territorio se registran estas comprobaciones aplicables, todas como
no comprobadas hasta conectar su capa: planeamiento y
clasificación/calificación, vías pecuarias y caminos públicos, espacios
naturales autonómicos, montes y utilidad pública, aguas/cauces de cuenca
autonómica o insular, costas donde aplica, carreteras autonómicas/provinciales
e insulares, patrimonio cultural, riesgos geológicos/erosión/incendio y
regadío/comunidades e infraestructuras agrarias.

Costas se marca `no_aplica` en territorios sin costa. En territorios costeros
queda no comprobada: que la comunidad tenga costa no significa que la parcela
esté afectada, ni lo contrario.

## Límites que no se deben maquillar

- **Planeamiento municipal:** hay miles de municipios y el plan vigente, sus
  modificaciones y el informe municipal mandan. SIU y los geoportales
  autonómicos dan una primera lectura; no convierten la app en cédula
  urbanística nacional.
- **Forales:** Álava, Bizkaia, Gipuzkoa y Navarra no se resuelven con el
  Catastro estatal ni con su formato de referencia. El resolver lo detecta por
  provincia y explica la fuente foral pendiente en vez de dar un error críptico.
- **Islas:** Baleares y Canarias están en régimen catastral común, pero costas,
  aguas, planeamiento insular y coberturas LiDAR/PNOA deben probarse por isla y
  capa. Canarias usa además sistema geodésico propio en cartografía oficial;
  cualquier conector debe declarar CRS y transformar con rigor.
- **WMS no es cálculo:** una capa WMS sirve para ver; para superficie de solape
  hace falta WFS, descarga vectorial u OGC API Features con geometría y
  atributos, más fecha y vigencia de la capa.
- **Afección no es prohibición automática:** el dossier debe decir capa, fuente,
  fecha, superficie de solape si se calcula y limitación. La interpretación
  jurídica y el valor adoptado siguen siendo del técnico.

## Orden recomendado de conexión

1. **SIU nacional** para planeamiento resumido: mayor salto de cobertura por
   esfuerzo, siempre etiquetado como aproximación y con municipio/fecha.
2. **SNCZI/MITECO vectorial** para inundabilidad y DPH donde haya tramo
   integrado, distinguiendo «sin lámina en tramo estudiado» de «no estudiado».
3. **Andalucía, Murcia y Comunitat Valenciana**: vías pecuarias, espacios
   naturales, montes, patrimonio y planeamiento autonómico por capas WFS
   verificadas una a una.
4. **Castilla-La Mancha, Extremadura y Castilla y León** con el mismo patrón.
5. **Foral Gipuzkoa y Álava** como prueba de catastro foral WFS INSPIRE; después
   Navarra reverificando servicio y Bizkaia confirmando capa exacta.
6. Aragón, Cataluña y Galicia; después resto de comunidades, Ceuta y Melilla.

Cada conector nuevo debe entrar con: URL oficial, tipo de acceso, capa exacta,
CRS, fecha de verificación, licencia/límites, fixture real, test de solape y
estado en UI/PDF. Sin eso, se queda catalogado y no comprobado.
