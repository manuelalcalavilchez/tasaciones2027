# Motor de valoración agraria

La aplicación trabaja exclusivamente con fincas rústicas agrarias. El módulo `rural-valuation.js` implementa un control de cálculo estructurado alrededor de los artículos 4, 8, 21–23, 24–33 y 48–49 de la Orden ECO/805/2003, y de los contenidos de informe de los artículos 65–78. No es una sociedad de tasación homologada ni emite certificados oficiales.

## Regla de valoración del artículo 49

El resultado se compone de:

1. **49.a · Tierra**: incluye los edificios e instalaciones no desmontables vinculados y necesarios para la explotación. Se calcula el valor por comparación por clases de tierra y el valor por actualización de la explotación. El valor adoptado para la tierra es el menor de ambos. Las instalaciones vinculadas se documentan como integradas para evitar doble cómputo.
2. **49.b · Otras explotaciones económicas**: edificios o instalaciones destinados a actividades distintas de los aprovechamientos de la tierra. Se incorporan separadamente y su valor queda limitado al valor de reemplazamiento neto.
3. **49.c · Otros edificios**: por ejemplo, residenciales o recreativos. Se valoran separadamente conforme al artículo 45, 46 o 47, según la finalidad.

No se calcula un total del artículo 49 si hay bloqueos de documentación, método, superficies, mercado, agua, flujos o clasificación de edificios. Los resultados parciales se muestran como trabajo incompleto, nunca como valor final conforme.

## Comparación por clases de tierra

Cada clase registra su superficie, uso y régimen hídrico. Los testigos se vinculan a una clase y recogen fuente, fecha, provincia, municipio, identificador, tipo de precio (transacción/oferta firme), visita/contraste, superficie, precio anunciado o transaccionado, descuento de negociación, comisiones, otros ajustes, precio contado utilizado y justificación de homogeneización.

El control de la aplicación exige seis testigos verificados **por clase de tierra**. Es una salvaguarda conservadora del programa; el artículo 21 exige al menos seis transacciones u ofertas suficientes para el mercado representativo, y el artículo 75 detalla la información mínima de los comparables. Los testigos se homogeneizan en €/ha. No se crean precios ni comparables sintéticos.

## Actualización de la explotación

Los flujos operativos anuales se calculan como:

`beneficio después de impuestos + amortizaciones − inversiones − variación del fondo de maniobra`.

Se descuentan al tipo real derivado del tipo nominal y la inflación esperada mediante la relación de Fisher. Se registra la referencia pública del tipo libre de riesgo, vencimiento, fecha, diferencial/prima de riesgo y justificación. Se controla que la referencia de Deuda del Estado tenga vencimiento superior a dos años (igual o superior a cinco años para finalidad hipotecaria), que el periodo medio de observación sea de tres meses a un año y que el tipo nominal elegido no sea inferior a esa referencia.

Se añade el valor de reversión al final del horizonte. La aplicación exige tres periodos anuales completos como control interno conservador, además de la documentación histórica de explotación. **Ese mínimo de tres periodos de proyección es una regla de suficiencia del software, no una cita literal de la Orden.** Los periodos son 1, 2, 3… desde la fecha de valoración, no años naturales.

## Agua, suelo, explotación y edificios

Se documentan régimen de explotación, secano/regadío, procedencia, caudal/dotación, calidad, derecho de riego, captación y distribución; textura, profundidad, pedregosidad, salinidad, pendiente, clase agrológica; infraestructuras, rotaciones, entorno, protección, ocupación, superficies catastral/registral/comprobada y documentos de rendimiento.

Los edificios e instalaciones se clasifican como vinculados agrarios (49.a), otras explotaciones económicas (49.b) u otros edificios (49.c). Se exige inventario, superficie, uso, características constructivas, adecuación/suficiencia, antigüedad, vida útil, conservación y fuente. Las instalaciones vinculadas y necesarias no se suman de nuevo.

## Informe PDF

El PDF muestra el cálculo del artículo 49, las clases de tierra, los testigos, los flujos, la tasa, reversión, edificios, documentación, bloqueos y advertencias. Cuando existe geometría y los servicios responden, incorpora ortofoto PNOA, plano de situación IGN y WMS catastral. Incluye referencias y enlaces a fuentes originales disponibles.

La ortofoto y los WMS son anexos de identificación y no sustituyen certificación catastral, levantamiento topográfico ni planos acotados. La descarga de los documentos oficiales originales debe conservarse como evidencia independiente.

## Límites y control profesional

- La marca «verificado» la declara el técnico; la plataforma no autentica por sí sola contratos, facturas, rendimientos, testigos ni derechos de agua.
- Catastro y SIGPAC no se utilizan para inferir automáticamente precios, rendimientos, costes o derechos de riego.
- El resultado automático queda pendiente de inspección, comprobación documental, juicio profesional, justificación de conciliación y firma.
- No se debe anunciar ni presentar como tasación homologada ni como certificado emitido por entidad tasadora.

## Referencia normativa

Texto consolidado oficial: https://www.boe.es/buscar/act.php?id=BOE-A-2003-7253&p=20250612&tn=0
