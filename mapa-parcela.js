// Mapa de parcela con ortofoto oficial PNOA/IGN (T07).
// No dibuja el contorno: devuelve la imagen validada y los datos de encuadre
// (bbox, centroide, escala aproximada, atribución) para que el PDF superponga
// el contorno, la escala gráfica y el norte sobre la extensión real.
import { createHash } from 'node:crypto';

export const PNOA_WMS_URL = 'https://www.ign.es/wms-inspire/pnoa-ma';
export const PNOA_CAPA_DEFECTO = 'OI.OrthoimageCoverage';
export const ATRIBUCION_PNOA = '© Instituto Geográfico Nacional (IGN) / Centro Nacional de Información Geográfica (CNIG) — Ortofotografía PNOA';
const TAMANO_MINIMO_BYTES = 1024;
const cache = new Map();

export function limpiarCacheMapaParcela() { cache.clear(); }
export function tamanoCacheMapaParcela() { return cache.size; }

function anillos(geometry) {
  if (geometry?.type === 'Polygon') return [geometry.coordinates || []];
  if (geometry?.type === 'MultiPolygon') return geometry.coordinates || [];
  return [];
}
function puntosValidos(geometry) {
  const pts = [];
  for (const poligono of anillos(geometry)) for (const anillo of poligono || []) for (const p of anillo || []) {
    if (Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])) && Math.abs(Number(p[0])) <= 180 && Math.abs(Number(p[1])) <= 90) pts.push([Number(p[0]), Number(p[1])]);
  }
  return pts;
}
// Web Mercator (EPSG:3857) sin dependencias.
function aMercator([lon, lat]) {
  const R = 6378137;
  const latRad = Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI / 180;
  return [R * lon * Math.PI / 180, R * Math.log(Math.tan(Math.PI / 4 + latRad / 2))];
}
function deMercator([x, y]) {
  const R = 6378137;
  return [x / R * 180 / Math.PI, (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI];
}
export function centroideGeometria(geometry) {
  // Centroide por área (shoelace) de los anillos exteriores; huecos restan.
  let areaTotal = 0, cx = 0, cy = 0;
  for (const poligono of anillos(geometry)) {
    (poligono || []).forEach((anillo, indice) => {
      if (!Array.isArray(anillo) || anillo.length < 4) return;
      let a = 0, x = 0, y = 0;
      for (let i = 0; i < anillo.length - 1; i++) {
        const [x1, y1] = anillo[i], [x2, y2] = anillo[i + 1];
        const cruz = x1 * y2 - x2 * y1;
        a += cruz; x += (x1 + x2) * cruz; y += (y1 + y2) * cruz;
      }
      if (!a) return;
      const signo = indice === 0 ? 1 : -1;
      const areaAnillo = signo * Math.abs(a / 2);
      cx += (x / (3 * a)) * areaAnillo; cy += (y / (3 * a)) * areaAnillo; areaTotal += areaAnillo;
    });
  }
  if (areaTotal > 0) return { lon: Number((cx / areaTotal).toFixed(7)), lat: Number((cy / areaTotal).toFixed(7)), crs: 'EPSG:4326', metodo: 'centroide por área de la geometría parcelaria' };
  const pts = puntosValidos(geometry);
  if (!pts.length) return null;
  const lon = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const lat = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return { lon: Number(lon.toFixed(7)), lat: Number(lat.toFixed(7)), crs: 'EPSG:4326', metodo: 'media de vértices (geometría sin área calculable)' };
}

export function extensionMapa(geometry, { ancho = 1100, alto = 760, margenPct = 0.25, margenMinM = 35 } = {}) {
  const pts = puntosValidos(geometry);
  if (pts.length < 3) throw new Error('No hay geometría parcelaria válida para encuadrar el mapa.');
  const merc = pts.map(aMercator);
  let minX = Math.min(...merc.map(p => p[0])), maxX = Math.max(...merc.map(p => p[0]));
  let minY = Math.min(...merc.map(p => p[1])), maxY = Math.max(...merc.map(p => p[1]));
  const padX = Math.max((maxX - minX) * margenPct, margenMinM);
  const padY = Math.max((maxY - minY) * margenPct, margenMinM);
  minX -= padX; maxX += padX; minY -= padY; maxY += padY;
  const aspecto = ancho / alto;
  let spanX = maxX - minX, spanY = maxY - minY;
  if (spanX / spanY < aspecto) spanX = spanY * aspecto; else spanY = spanX / aspecto;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const bbox = [cx - spanX / 2, cy - spanY / 2, cx + spanX / 2, cy + spanY / 2];
  const [lonMin, latMin] = deMercator([bbox[0], bbox[1]]);
  const [lonMax, latMax] = deMercator([bbox[2], bbox[3]]);
  const centroide = centroideGeometria(geometry);
  // Escala aproximada a 96 dpi: ancho real en el terreno (corrección cos lat)
  // frente a ancho impreso de la imagen.
  const anchoTerrenoM = spanX * Math.cos((centroide?.lat ?? (latMin + latMax) / 2) * Math.PI / 180);
  const anchoImpresoM = ancho * 0.0254 / 96;
  const escala = Math.max(1, Math.round(anchoTerrenoM / anchoImpresoM));
  return {
    bbox, bbox_crs: 'EPSG:3857',
    bbox_lonlat: [lonMin, latMin, lonMax, latMax].map(v => Number(v.toFixed(7))),
    centroide, escalaAprox: escala, escala_aprox: escala, escala_texto: `1:${escala.toLocaleString('es-ES')}`,
    ancho_terreno_m: Number(anchoTerrenoM.toFixed(1)),
    margen: { porcentaje: margenPct, minimo_m: margenMinM },
  };
}

export function hashGeometriaMapa(geometry, estilo, ancho, alto) {
  return createHash('sha256').update(JSON.stringify({ geometry, estilo, ancho, alto })).digest('hex');
}

export function construirPeticionWmsPnoa(geometry, { ancho = 1100, alto = 760, estilo = PNOA_CAPA_DEFECTO, margenPct, margenMinM } = {}) {
  const ext = extensionMapa(geometry, { ancho, alto, margenPct, margenMinM });
  const url = new URL(PNOA_WMS_URL);
  const params = {
    SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: estilo, STYLES: '',
    CRS: 'EPSG:3857', BBOX: ext.bbox.map(v => v.toFixed(2)).join(','),
    WIDTH: String(ancho), HEIGHT: String(alto), FORMAT: 'image/png', TRANSPARENT: 'false',
  };
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return { url: url.toString(), ...ext, ancho, alto, estilo };
}

function validarImagen(buffer, contentType) {
  const ct = String(contentType || '').toLowerCase();
  if (!ct.startsWith('image/')) return `content-type no es imagen (${contentType || 'sin content-type'})`;
  if (!buffer || buffer.length < TAMANO_MINIMO_BYTES) return `imagen demasiado pequeña (${buffer?.length || 0} bytes; mínimo ${TAMANO_MINIMO_BYTES})`;
  const esPng = buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  const esJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (!esPng && !esJpeg) return 'el cuerpo no es PNG ni JPEG (posible HTML/XML de error disfrazado)';
  // Blanco/uniforme: se mira el cuerpo tras la cabecera (la cabecera PNG ya
  // aporta bytes distintos y enmascaraba una imagen en blanco, defecto D09).
  const cuerpo = buffer.subarray(64, Math.min(buffer.length, 65536));
  if (cuerpo.length) {
    const frecuencias = new Map();
    for (const byte of cuerpo) frecuencias.set(byte, (frecuencias.get(byte) || 0) + 1);
    const dominante = Math.max(...frecuencias.values()) / cuerpo.length;
    if (frecuencias.size < 4 || dominante > 0.99) return 'imagen en blanco o uniforme';
  }
  return null;
}

export async function obtenerMapaParcela(geometry, opciones = {}) {
  const {
    fetchImpl = globalThis.fetch, ancho = 1100, alto = 760,
    estilo = PNOA_CAPA_DEFECTO, timeoutMs = 15000, reintentos = 2,
    margenPct, margenMinM, usarCache = true,
  } = opciones;
  let peticion;
  try { peticion = construirPeticionWmsPnoa(geometry, { ancho, alto, estilo, margenPct, margenMinM }); }
  catch (error) {
    return { estado: 'no_disponible', incompleto: true, motivo: error.message, intentos: 0, atribucion: ATRIBUCION_PNOA, fuente: 'IGN/CNIG — PNOA (WMS INSPIRE)', fecha_consulta: new Date().toISOString() };
  }
  const clave = hashGeometriaMapa(geometry, estilo, ancho, alto);
  if (usarCache && cache.has(clave)) return { ...cache.get(clave), desde_cache: true, intentos: 0 };
  const maxIntentos = 1 + Math.max(0, Math.min(2, reintentos));
  let ultimoMotivo = 'sin respuesta del servicio WMS';
  for (let intento = 1; intento <= maxIntentos; intento++) {
    const controlador = new AbortController();
    const temporizador = setTimeout(() => controlador.abort(new Error(`timeout tras ${timeoutMs} ms`)), timeoutMs);
    try {
      const respuesta = await fetchImpl(peticion.url, {
        headers: { 'User-Agent': 'TerritorialAnalysisPlatform/1.0 (+https://tecnologiaalcala.com)', Accept: 'image/png,image/jpeg' },
        signal: controlador.signal,
      });
      if (!respuesta.ok) throw new Error(`WMS PNOA HTTP ${respuesta.status}`);
      const buffer = Buffer.from(await respuesta.arrayBuffer());
      const problema = validarImagen(buffer, respuesta.headers?.get?.('content-type'));
      if (problema) throw new Error(`Respuesta WMS no válida: ${problema}`);
      const resultado = {
        estado: 'correcto', incompleto: false, buffer, base64: buffer.toString('base64'),
        content_type: respuesta.headers.get('content-type'), bytes: buffer.length,
        bbox: peticion.bbox, bbox_crs: peticion.bbox_crs, bbox_lonlat: peticion.bbox_lonlat,
        centroide: peticion.centroide, escalaAprox: peticion.escalaAprox, escala_aprox: peticion.escala_aprox,
        escala_texto: peticion.escala_texto, ancho_terreno_m: peticion.ancho_terreno_m,
        ancho, alto, estilo, atribucion: ATRIBUCION_PNOA,
        fuente: 'IGN/CNIG — Ortofotografía PNOA (WMS INSPIRE)', url_solicitud: peticion.url,
        fecha_imagen: null, fecha_imagen_nota: 'El servicio WMS no aporta fecha de vuelo en la respuesta GetMap.',
        fecha_consulta: new Date().toISOString(), desde_cache: false, intentos: intento, hash: clave,
      };
      if (usarCache) cache.set(clave, resultado);
      return resultado;
    } catch (error) {
      ultimoMotivo = controlador.signal.aborted ? `timeout tras ${timeoutMs} ms` : (error.message || String(error));
    } finally { clearTimeout(temporizador); }
  }
  return {
    estado: 'no_disponible', incompleto: true, motivo: ultimoMotivo, intentos: maxIntentos,
    bbox: peticion.bbox, bbox_crs: peticion.bbox_crs, bbox_lonlat: peticion.bbox_lonlat,
    centroide: peticion.centroide, escalaAprox: peticion.escalaAprox, escala_aprox: peticion.escala_aprox,
    escala_texto: peticion.escala_texto, ancho, alto, estilo, atribucion: ATRIBUCION_PNOA,
    fuente: 'IGN/CNIG — Ortofotografía PNOA (WMS INSPIRE)', url_solicitud: peticion.url,
    fecha_consulta: new Date().toISOString(), desde_cache: false, hash: clave,
  };
}
