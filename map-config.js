// Configuración privada del visor 3D (Cesium ion).
//
// El token se guarda cifrado con AES-256-GCM dentro del JSON existente
// app_config, bajo una clave privada que nunca sale por /api/config ni por
// los endpoints de administración. Solo GET /api/map-config, con sesión,
// lo devuelve al navegador porque CesiumJS lo necesita en cliente; por eso
// debe ser un token dedicado, restringido por URL y con scopes públicos
// mínimos (assets:read y geocode para el geocoder de Google).
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

export const PRIVATE_MAP_CONFIG_KEY = '__privateMapConfig';
export const CESIUM_VERSION = '1.148.1';
export const CESIUM_BASE_URL = 'https://cesium.com/downloads/cesiumjs/releases/1.148/Build/Cesium/';
export const CESIUM_ALLOWED_URL = 'https://tasaciones.tecnologiaalcala.com';
export const CESIUM_ASSETS = Object.freeze({
  worldTerrain: 1,
  imagery: 2,
  googlePhotorealistic: 2275207,
});
export const CESIUM_SCOPES = Object.freeze(['assets:read', 'geocode']);

const PRIVATE_KEY_PATTERN = /(^__private|token|secret|password|passwd|api[_-]?key|credential)/i;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function sanitizePublicConfig(data) {
  if (!isPlainObject(data)) return {};
  const clean = {};
  for (const [key, value] of Object.entries(data)) {
    if (key === PRIVATE_MAP_CONFIG_KEY || PRIVATE_KEY_PATTERN.test(key)) continue;
    clean[key] = value;
  }
  return clean;
}

export function mergePublicConfig(existingData, incomingData) {
  const merged = sanitizePublicConfig(incomingData);
  if (isPlainObject(existingData) && existingData[PRIVATE_MAP_CONFIG_KEY]) {
    merged[PRIVATE_MAP_CONFIG_KEY] = existingData[PRIVATE_MAP_CONFIG_KEY];
  }
  return merged;
}

function deriveKey(secret) {
  if (!secret || String(secret).length < 16) {
    throw new Error('Falta un secreto de servidor suficiente para cifrar la configuración del mapa 3D.');
  }
  return Buffer.from(hkdfSync(
    'sha256',
    String(secret),
    'tasaciones-map-config-v1',
    'cesium-ion-token',
    32,
  ));
}

export function validateCesiumToken(token) {
  const value = String(token ?? '').trim();
  if (value.length < 20 || value.length > 4096 || /\s/.test(value)) {
    const error = new Error('Token de Cesium ion no válido: pega el token completo, sin espacios.');
    error.status = 422;
    throw error;
  }
  return value;
}

export function encryptCesiumToken(token, secret, now = new Date()) {
  const value = validateCesiumToken(token);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(secret), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return {
    provider: 'cesium-ion',
    version: 1,
    algorithm: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    updatedAt: now.toISOString(),
  };
}

export function decryptCesiumToken(stored, secret) {
  if (!isPlainObject(stored) || stored.provider !== 'cesium-ion' || !stored.ciphertext) return null;
  const decipher = createDecipheriv(
    'aes-256-gcm',
    deriveKey(secret),
    Buffer.from(String(stored.iv || ''), 'base64'),
  );
  decipher.setAuthTag(Buffer.from(String(stored.tag || ''), 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(String(stored.ciphertext), 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

export function storedCesiumConfig(data) {
  if (!isPlainObject(data)) return null;
  const stored = data[PRIVATE_MAP_CONFIG_KEY]?.cesiumIon;
  return isPlainObject(stored) && stored.ciphertext ? stored : null;
}

export function cesiumConfigStatus(data) {
  const stored = storedCesiumConfig(data);
  return {
    provider: 'cesium-ion',
    configured: Boolean(stored),
    updatedAt: stored?.updatedAt || null,
    masked: stored ? '••••••••' : null,
    allowedUrl: CESIUM_ALLOWED_URL,
    scopes: [...CESIUM_SCOPES],
    assets: { ...CESIUM_ASSETS },
    cesiumVersion: CESIUM_VERSION,
  };
}

export function withCesiumToken(data, token, secret, now = new Date()) {
  const next = isPlainObject(data) ? { ...data } : {};
  next[PRIVATE_MAP_CONFIG_KEY] = {
    ...(isPlainObject(next[PRIVATE_MAP_CONFIG_KEY]) ? next[PRIVATE_MAP_CONFIG_KEY] : {}),
    cesiumIon: encryptCesiumToken(token, secret, now),
  };
  return next;
}

export function withoutCesiumToken(data) {
  const next = isPlainObject(data) ? { ...data } : {};
  if (isPlainObject(next[PRIVATE_MAP_CONFIG_KEY])) {
    const privateConfig = { ...next[PRIVATE_MAP_CONFIG_KEY] };
    delete privateConfig.cesiumIon;
    if (Object.keys(privateConfig).length) next[PRIVATE_MAP_CONFIG_KEY] = privateConfig;
    else delete next[PRIVATE_MAP_CONFIG_KEY];
  }
  return next;
}
