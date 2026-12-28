export function muestra(u, decisiones = []) {
  const lista = u.candidatos.map((c) => ({
    ...c,
    revision: decisiones.findLast((d) => d.unidad === u.id_uhv && d.dato === c.id),
  }));
  const aceptados = lista.filter((c) => c.revision?.accion === 'Aceptar');
  const n = new Set(aceptados.map((c) => c.finca.trim().toLowerCase())).size;
  const aptos = lista.filter((c) => !c.motivos.length);
  const avisos = [
    ...u.reservas,
    n < 6 ? 'Evidencia insuficiente' : 'Revisar representatividad y homogeneización',
  ];
  if (!aceptados.some((c) => c.tipo === 'cierre')) avisos.push('Sin cierres aceptados');
  if (aceptados.length && new Set(aceptados.map((c) => c.fuente)).size === 1)
    avisos.push('Fuente única');
  if (aceptados.filter((c) => c.tipo === 'oferta').length > aceptados.length / 2)
    avisos.push('Predominan ofertas');
  if (aceptados.length > n) avisos.push('Varias observaciones de una finca');
  const precios = aptos.map((c) => c.eurHa).sort((a, b) => a - b);
  const q = (f) => precios[Math.floor((precios.length - 1) * f)];
  if (
    precios.length >= 4 &&
    precios.some(
      (x) => x < q(0.25) - 1.5 * (q(0.75) - q(0.25)) || x > q(0.75) + 1.5 * (q(0.75) - q(0.25)),
    )
  )
    avisos.push('Precios atípicos según rango intercuartílico');
  const resumen = [
    u.recuperados + ' recuperados',
    lista.length + ' únicos',
    aptos.length + ' aptos para revisión',
    lista.filter((c) => c.sha256).length + ' con soporte',
    lista.filter((c) => !c.revision || c.revision.accion === 'Solicitar verificación').length +
      ' pendientes',
    aceptados.length + ' aceptados',
    lista.filter((c) => ['Rechazar', 'Sustituir'].includes(c.revision?.accion)).length + ' descartados',
    n + ' fincas aceptadas / 6',
  ].join(' · ');
  return { lista, resumen, avisos };
}
