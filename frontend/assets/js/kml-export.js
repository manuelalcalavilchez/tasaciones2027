/*
 * Exportación KML de parcelas catastrales INSPIRE.
 *
 * Regla de producto: el KML de un lote contiene UNA parcela cerrada por
 * Placemark. Nunca se exporta la unión geométrica del lote (que disuelve
 * lindes internas) ni la unión de recintos SIGPAC (que puede incluir
 * caminos completos y crear brazos/corredores ajenos a las parcelas).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TasacionesKml = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STYLE_ID = 'parcela-catastral-roja';
  // KML usa color aabbggrr: #dc2626 -> ff2626dc; relleno al ~8 % -> 142626dc.
  const STYLE = `<Style id="${STYLE_ID}"><LineStyle><color>ff2626dc</color><width>3</width></LineStyle><PolyStyle><color>142626dc</color><fill>1</fill><outline>1</outline></PolyStyle></Style>`;

  function xmlEscape(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function formatAreaM2(value) {
    const area = Number(value);
    if (!Number.isFinite(area)) return null;
    const rounded = Math.round(area);
    return `${String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} m²`;
  }

  // GeoJSON guarda [lon, lat]; KML exige lon,lat[,alt]. Se descartan puntos
  // no finitos o fuera de rango, duplicados consecutivos y se cierra el anillo.
  function normaliseRing(points) {
    if (!Array.isArray(points)) return [];
    const ring = [];
    for (const point of points) {
      if (!Array.isArray(point) || point.length < 2) continue;
      const lon = Number(point[0]);
      const lat = Number(point[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      if (Math.abs(lon) > 180 || Math.abs(lat) > 90) continue;
      const previous = ring[ring.length - 1];
      if (previous && previous[0] === lon && previous[1] === lat) continue;
      ring.push([lon, lat]);
    }
    if (ring.length && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) {
      ring.push([...ring[0]]);
    }
    // Un anillo válido necesita al menos 3 vértices distintos + cierre.
    const distinct = new Set(ring.map(([lon, lat]) => `${lon},${lat}`));
    return distinct.size >= 3 ? ring : [];
  }

  function ringToKml(points) {
    const ring = normaliseRing(points);
    if (!ring.length) return '';
    const coordinates = ring.map(([lon, lat]) => `${lon},${lat},0`).join(' ');
    return `<LinearRing><coordinates>${coordinates}</coordinates></LinearRing>`;
  }

  function polygonToKml(rings) {
    if (!Array.isArray(rings) || !rings.length) return '';
    const outer = ringToKml(rings[0]);
    if (!outer) return '';
    const inner = rings.slice(1)
      .map((ring) => ringToKml(ring))
      .filter(Boolean)
      .map((ring) => `<innerBoundaryIs>${ring}</innerBoundaryIs>`)
      .join('');
    return `<Polygon><tessellate>1</tessellate><outerBoundaryIs>${outer}</outerBoundaryIs>${inner}</Polygon>`;
  }

  function geometryToKmlBody(geometry) {
    if (!geometry || typeof geometry !== 'object') return '';
    if (geometry.type === 'Polygon') return polygonToKml(geometry.coordinates);
    if (geometry.type === 'MultiPolygon') {
      const polygons = (geometry.coordinates || []).map(polygonToKml).filter(Boolean);
      if (!polygons.length) return '';
      // La geometría INSPIRE de una parcela simple llega como MultiPolygon
      // de un solo polígono: se exporta como Polygon cerrado, sin envoltorio.
      if (polygons.length === 1) return polygons[0];
      return `<MultiGeometry>${polygons.join('')}</MultiGeometry>`;
    }
    if (geometry.type === 'GeometryCollection') {
      const bodies = (geometry.geometries || []).map(geometryToKmlBody).filter(Boolean);
      if (!bodies.length) return '';
      if (bodies.length === 1) return bodies[0];
      return `<MultiGeometry>${bodies.join('')}</MultiGeometry>`;
    }
    return '';
  }

  function memberReference(member = {}) {
    return member.referenceCatastral || member.reference || member.parcelReference || 'Parcela catastral';
  }

  function memberParcelReference(member = {}) {
    return member.parcelReference || String(member.referenceCatastral || member.reference || '').slice(0, 14) || null;
  }

  function placemarkToKml(member = {}) {
    const body = geometryToKmlBody(member.geometry);
    if (!body) return '';
    const reference = memberReference(member);
    const parcelReference = memberParcelReference(member);
    const area = formatAreaM2(member.areaM2);
    const description = [
      `Referencia catastral: ${reference}`,
      parcelReference && parcelReference !== reference ? `Referencia de parcela: ${parcelReference}` : '',
      area ? `Superficie oficial Catastro INSPIRE: ${area}` : '',
      member.place ? `Localización: ${member.place}` : '',
      'Fuente: Catastro INSPIRE WFS GetParcel (geometría parcelaria cerrada).',
    ].filter(Boolean).join('\n');
    const extended = [
      `<Data name="referencia_catastral"><value>${xmlEscape(reference)}</value></Data>`,
      parcelReference ? `<Data name="referencia_parcela"><value>${xmlEscape(parcelReference)}</value></Data>` : '',
      Number.isFinite(Number(member.areaM2)) && member.areaM2 != null
        ? `<Data name="superficie_oficial_m2"><value>${xmlEscape(Number(member.areaM2))}</value></Data>`
        : '',
      '<Data name="fuente_geometria"><value>Catastro INSPIRE WFS GetParcel</value></Data>',
    ].join('');
    return `<Placemark><name>${xmlEscape(reference)}</name><description>${xmlEscape(description)}</description><styleUrl>#${STYLE_ID}</styleUrl><ExtendedData>${extended}</ExtendedData>${body}</Placemark>`;
  }

  function validMembers(members) {
    return (Array.isArray(members) ? members : []).filter((member) => member && geometryToKmlBody(member.geometry));
  }

  function buildKml({ title, description, folderName, members } = {}) {
    const valid = validMembers(members);
    if (!valid.length) return '';
    const placemarks = valid.map(placemarkToKml).join('');
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<kml xmlns="http://www.opengis.net/kml/2.2">',
      '<Document>',
      `<name>${xmlEscape(title || 'Parcelas catastrales INSPIRE')}</name>`,
      description ? `<description>${xmlEscape(description)}</description>` : '',
      STYLE,
      '<Folder>',
      `<name>${xmlEscape(folderName || `Parcelas catastrales INSPIRE (${valid.length})`)}</name>`,
      placemarks,
      '</Folder>',
      '</Document>',
      '</kml>',
      '',
    ].join('\n');
  }

  function buildParcelKml({ reference, parcelReference, areaM2, geometry, place } = {}) {
    return buildKml({
      title: reference || parcelReference || 'Parcela catastral',
      description: 'Parcela catastral cerrada. Fuente: Catastro INSPIRE WFS GetParcel.',
      folderName: 'Parcela catastral INSPIRE (1)',
      members: [{ referenceCatastral: reference, parcelReference, areaM2, geometry, place }],
    });
  }

  function buildLotKml({ lotName, members, lotType } = {}) {
    const valid = validMembers(members);
    const sigpacNote = lotType === 'sigpac' || lotType === 'lote_sigpac'
      ? ' Se exportan las parcelas catastrales INSPIRE de origen del lote SIGPAC, no la unión de recintos SIGPAC ni caminos.'
      : ' No se exporta la unión geométrica del lote.';
    return buildKml({
      title: lotName || 'Lote de parcelas catastrales',
      description: `${valid.length} parcelas catastrales cerradas, una por Placemark. Fuente: Catastro INSPIRE WFS GetParcel.${sigpacNote}`,
      folderName: `Parcelas catastrales INSPIRE (${valid.length})`,
      members: valid,
    });
  }

  return {
    STYLE_ID,
    xmlEscape,
    normaliseRing,
    polygonToKml,
    geometryToKmlBody,
    placemarkToKml,
    buildKml,
    buildParcelKml,
    buildLotKml,
  };
});
