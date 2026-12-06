# Motor de valoración

Módulos planificados: comparación, capitalización de rentas, coste de mejoras, ajustes y conciliación. Cada cálculo deberá ser reproducible y mantener trazabilidad de entradas, reglas y salidas.

## Primera versión implementada

- Hoja económica vinculada a un análisis catastral guardado.
- Comparación: media simple de precios unitarios de comparables marcados como verificados, con ajuste porcentual explícito por comparable. Se muestra también el indicador equivalente en €/ha para lectura agraria. Los no verificados quedan documentados pero no se incluyen en el cálculo.
- Capitalización de renta arrendaticia: renta anual / tasa de capitalización declarada.
- Renta neta agraria: se calcula por campaña como ingresos (superficie × producción declarada por ha × precio declarado por unidad), más ayudas declaradas, menos costes variables y fijos declarados. El indicador anual es la media de las campañas verificadas, nunca la suma de años distintos. La capitalización solo se calcula si se aporta una tasa positiva y la renta neta media es positiva.
- Coste: (coste de reposición + mejoras declaradas) × (1 − depreciación declarada).
- Conciliación manual: el valor adoptado y su justificación los introduce el responsable; el sistema no los infiere.
- Informe PDF con datos de partida, resultados, comparables, hipótesis y limitaciones.

La aplicación no valida por sí sola la autenticidad de las fuentes de mercado. Los cálculos son reproducibles y guardan la versión de reglas; no se incorporan precios, coeficientes ni comparables inventados.

La ficha muestra las subparcelas y cultivos devueltos por Catastro y permite introducir presupuestos por cultivo con producción, unidad, precio, costes, ayudas y fuente. Cada línea verificada debe indicar campaña y fuente. Las líneas se agrupan por campaña y se promedia la renta neta anual para evitar sumar campañas distintas como si fueran simultáneas. Solo las líneas marcadas como verificadas por el técnico entran en el cálculo; esa marca no constituye una verificación automática de la fuente por la plataforma. SIGPAC no se utiliza para inferir rendimientos, precios, costes ni ayudas. La estimación no modela todavía flujos plurianuales, edad de plantaciones ni valor residual de cultivos permanentes.
