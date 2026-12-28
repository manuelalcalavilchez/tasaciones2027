import { booleanPointInPolygon as dentro } from '@turf/boolean-point-in-polygon';
import { area } from '@turf/area';
import { intersect } from '@turf/intersect';

const normal = (x) =>
  String(x || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
const feature = (geometry) => ({ type: 'Feature', properties: {}, geometry });
function cruce(a, b) {
  if (!a || !b) return null;
  return intersect({ type: 'FeatureCollection', features: [feature(a), feature(b)] })?.geometry;
}
// Punto medio de la envolvente para la búsqueda preliminar. No representa límites ni accesos.
function centro(g) {
  if (!g) return null;
  const p = g.coordinates.flat(g.type === 'Polygon' ? 1 : 2);
  return [0, 1].map((i) => {
    const v = p.map((x) => x[i]);
    return (Math.min(...v) + Math.max(...v)) / 2;
  });
}
function contexto(t) {
  if (!t) return null;
  const { estado, pendiente_pct, altitud_m, orientacion } = t.terrain || {};
  return {
    fecha: t.queriedAt,
    estado,
    pendiente_pct,
    altitud_m,
    orientacion,
    capas: t.protectedAreas?.layers?.map(({ nombre, estado, aviso }) => ({ nombre, estado, aviso })),
  };
}
export function perfil(id, modo, rows, lote) {
  const alertas = [],
    parcelas = [],
    unidades = [],
    vistos = new Set();
  let bloqueo = false;
  for (const row of rows) {
    const d = row.data,
      ref = d.parcelReference || row.parcel_reference;
    const g = row.geometry_geojson || d.geometry;
    if (!ref || vistos.has(ref)) {
      alertas.push('Referencia ausente o repetida: ' + ref);
      bloqueo = true;
      continue;
    }
    vistos.add(ref);
    if (!g || parcelas.some((p) => cruce(g, p.geometria_geojson))) {
      alertas.push('Geometría ausente o solapamiento entre parcelas. No sumar superficies.');
      bloqueo = true;
    }
    const cat = d.subparcels || [],
      sig = d.sigpac?.recintos || [];
    const a = d.cadastralUnits?.[0] || {};
    const p = {
      referencia_catastral: ref,
      provincia: a.province,
      municipio: a.municipality,
      fuente: d.queriedAt,
      version: d.dataVersion,
      geometria_geojson: g,
      centro_busqueda: centro(g),
      superficie_m2: d.parcel?.areaM2,
      subparcelas: cat,
      construcciones: d.constructions?.length,
      territorial: contexto(d.territorial),
      recintos: sig.map((r) => ({
        id: r.sigpacReference,
        uso: r.useCode,
        solape: r.solape_m2,
        riego: r.irrigationCoefficient,
        pendiente: r.pendiente_valor,
        unidad: r.pendiente_unidad,
        campana: r.campana_recinto,
      })),
    };
    if (sig.length && p.superficie_m2) {
      const sumaSig = sig.reduce((s, r) => s + Number(r.solape_m2 || 0), 0);
      if (Math.round(sumaSig) !== Math.round(p.superficie_m2))
        alertas.push(
          ref +
            ' · Solapes SIGPAC ' +
            sumaSig.toFixed(2) +
            ' m² frente a ' +
            p.superficie_m2 +
            ' m². Revisar cobertura y residual.',
        );
    }
    if (d.sigpac?.status && d.sigpac.status !== 'ok') {
      p.estado_sigpac = d.sigpac.status;
      alertas.push(
        ref +
          ' � SIGPAC sin verificar completamente. ' +
          (d.sigpac.warnings?.find((x) => typeof x === 'string' && x.trim()) ||
            'Contrastar atributos y campa�a.'),
      );
    }
    parcelas.push(p);
    let partes = cat.map((c) => ({ id: c.code, uso: c.crop, m2: c.surfaceM2, origen: 'Catastro', g }));
    if (!sig.length) alertas.push(ref + ' · Sin contraste SIGPAC');
    if (sig.length && cat.length)
      alertas.push(
        ref +
          ' · Verificar cultivo y régimen con SIGPAC. Sin correspondencia geométrica de subparcelas.',
      );
    if (!cat.length || lote?.lot_type === 'sigpac') {
      partes = [];
      const prev = [];
      for (const r of sig) {
        if (
          lote?.lot_type === 'sigpac' &&
          !lote.data.recintos.some((x) => x.sigpacReference === r.sigpacReference)
        )
          continue;
        const inter = cruce(g, r.geometry);
        if (!inter) continue;
        if (prev.some((x) => cruce(x, inter))) {
          bloqueo = true;
          alertas.push(ref + ' · Solape SIGPAC');
          continue;
        }
        prev.push(inter);
        partes.push({
          id: r.sigpacReference,
          uso: r.useCode,
          m2: area(inter),
          origen: 'SIGPAC',
          g: inter,
        });
      }
    }
    const suma = partes.reduce((n, x) => n + Number(x.m2 || 0), 0);
    if (!p.superficie_m2 || Math.round(suma) !== Math.round(p.superficie_m2)) {
      alertas.push(
        ref +
          ' · Revisar superficies. Porciones ' +
          Math.round(suma) +
          ' m² / parcela ' +
          (p.superficie_m2 ?? 'desconocida'),
      );
      if (suma > p.superficie_m2) bloqueo = true;
    }
    if (!partes.length) partes.push({ origen: 'Sin desglose', g });
    for (const x of partes) {
      const uso = normal(x.uso);
      const regimen = uso.match(/\b(secano|regadio)\b/)?.[1] || 'desconocido';
      const cultivo = uso.replace(/\b(secano|regadio)\b/g, '').trim();
      const reservas = [];
      if (!cultivo || regimen === 'desconocido') reservas.push('Cultivo o régimen sin confirmar');
      if (regimen === 'regadio') reservas.push('Agua efectiva sin acreditar');
      if (!(x.m2 > 0) || !x.g) reservas.push('Superficie o geometría ausente');
      if (p.construcciones) reservas.push('Verificar separación de construcciones');
      unidades.push({
        id_uhv: 'UHV-' + (unidades.length + 1),
        ref,
        elemento: x.id,
        origen: x.origen,
        etiqueta: [ref, x.id, x.uso || 'Sin uso confirmado'].join(' · '),
        cultivo_principal: cultivo,
        regimen_hidrico: regimen,
        riego_efectivo_acreditado: false,
        superficie_total_ha: x.m2 > 0 ? x.m2 / 10000 : null,
        centro: centro(x.g),
        reservas,
      });
    }
  }
  if (lote?.lot_type === 'sigpac') {
    alertas.push('Recintos acotados a parcelas originales. Verificar límites del lote SIGPAC.');
    bloqueo = true;
  }
  return {
    id_analisis: id,
    modo,
    fecha_analisis_iso: new Date().toISOString(),
    parcelas,
    territorial_lote: contexto(lote?.data?.territorial),
    unidades_homogeneas: unidades,
    calidad_global: { alertas, bloqueo },
    valoracion: false,
  };
}

export function clasificar(u, rows, perfil, km, dias) {
  const grupos = new Map();
  for (const r of rows) {
    const key = [normal(r.finca), r.tipo, r.tipo === 'cierre' ? r.fecha : ''].join('|');
    if (!grupos.has(key)) grupos.set(key, []);
    grupos.get(key).push(r);
  }
  const candidatos = [];
  for (const group of grupos.values()) {
    const [r, ...historial] = group.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
    const motivos = [];
    if (
      rows.some(
        (x) =>
          x.id !== r.id &&
          normal(x.finca) !== normal(r.finca) &&
          (x.sha256 === r.sha256 ||
            (Math.abs(x.lat - r.lat) < 0.0001 &&
              Math.abs(x.lon - r.lon) < 0.0001 &&
              Math.abs(x.m2 - r.m2) <= 0.01 * r.m2 &&
              normal(x.cultivo) === normal(r.cultivo))),
      )
    )
      motivos.push('Posible duplicado espacial o documental');
    if (
      perfil.parcelas.some(
        (p) => p.geometria_geojson && dentro([r.lon, r.lat], feature(p.geometria_geojson)),
      )
    )
      motivos.push('Punto en la parcela analizada');
    if (
      r.tipo === 'oferta' &&
      rows.some((x) => x.tipo === 'cierre' && normal(x.finca) === normal(r.finca) && x.fecha >= r.fecha)
    )
      motivos.push('Oferta histórica con cierre');
    if (historial.some((x) => x.fecha === r.fecha && Number(x.euros) !== Number(r.euros)))
      motivos.push('Precios contradictorios');
    if (perfil.calidad_global.bloqueo || u.reservas.length)
      motivos.push('Unidad pendiente de contraste');
    if (!r.activa || !r.libre || !r.sin_conflicto || !r.mejoras_separadas)
      motivos.push('Baja, conflicto, operación especial o mejoras');
    if (perfil.parcelas.some((p) => normal(p.referencia_catastral) === normal(r.finca)))
      motivos.push('Finca objeto');
    if (normal(r.cultivo) !== u.cultivo_principal || r.regimen !== u.regimen_hidrico)
      motivos.push('Uso o régimen incompatible');
    if (r.regimen === 'regadio' && !r.agua_acreditada) motivos.push('Sin acreditación de agua');
    const m = u.superficie_total_ha * 10000;
    const factores = {
      superficie: Math.min(m, r.m2) / Math.max(m, r.m2),
      proximidad: 1 - r.metros / (km * 1000),
      actualidad: 1 - r.edad / dias,
    };
    candidatos.push({
      ...r,
      historial,
      motivos,
      factores,
      eurHa: (r.euros * 10000) / r.m2,
      similitud: Math.round((100 * Object.values(factores).reduce((a, b) => a + b)) / 3),
    });
  }
  return candidatos.sort((a, b) => a.motivos.length - b.motivos.length || b.similitud - a.similitud);
}

export function escalonar(u, datos, p, km, dias, progresiva) {
  const etapas = [];
  const clasificados = clasificar(u, datos, p, km, dias);
  for (const f of progresiva ? [0.25, 0.5, 1] : [1]) {
    const radio = km * f,
      plazo = Math.ceil(dias * f);
    const registros = datos.filter((r) => r.metros <= radio * 1000 && r.edad <= plazo);
    // Clasificar antes de recortar evita reactivar anuncios con cierres o bajas posteriores.
    const candidatos = clasificados.filter((c) => c.metros <= radio * 1000 && c.edad <= plazo);
    const aptos = new Set(candidatos.filter((c) => !c.motivos.length).map((c) => normal(c.finca))).size;
    etapas.push({ km: radio, dias: plazo, recuperados: registros.length, aptos });
    if (aptos >= 6 || f === 1) return { etapas, recuperados: registros.length, candidatos };
  }
}
