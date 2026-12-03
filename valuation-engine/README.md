# Motor de valoración

Módulos planificados: comparación, capitalización de rentas, coste de mejoras, ajustes y conciliación. Cada cálculo deberá ser reproducible y mantener trazabilidad de entradas, reglas y salidas.

## Primera versión implementada

- Hoja económica vinculada a un análisis catastral guardado.
- Comparación: media simple de €/m² de comparables marcados como verificados, con ajuste porcentual explícito por comparable. Los no verificados quedan documentados pero no se incluyen en el cálculo.
- Capitalización: renta anual / tasa de capitalización declarada.
- Coste: (coste de reposición + mejoras declaradas) × (1 − depreciación declarada).
- Conciliación manual: el valor adoptado y su justificación los introduce el responsable; el sistema no los infiere.
- Informe PDF con datos de partida, resultados, comparables, hipótesis y limitaciones.

La aplicación no valida por sí sola la autenticidad de las fuentes de mercado. Los cálculos son reproducibles y guardan la versión de reglas; no se incorporan precios, coeficientes ni comparables inventados.

La ficha también muestra las subparcelas y cultivos devueltos por Catastro, y permite documentar rendimientos, mejoras, instalaciones, reservas y afecciones. Estos campos son descriptivos: no generan rentas, precios ni deducciones automáticas.
