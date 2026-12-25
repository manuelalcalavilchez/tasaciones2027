// Visor «Relieve 3D» con CesiumJS cargado solo bajo demanda.
// Sin token, con token inválido/cuota agotada o si Cesium falla, se avisa
// en español y se vuelve al mapa 2D con relieve MDT/LiDAR del IGN.
(function () {
  'use strict';

  var CESIUM_JS_SRI = 'sha384-V4Z1bgAL4EiJkSWxPEQELrlT66V2qpcIouGr9spPQWhLZhfGEW+PN7fBvJ+KWKIz';
  var CESIUM_CSS_SRI = 'sha384-ghEeMdcWWzRv/BPeUcX835vcKDGrxvROXisl/Btpv3GeekBUXTSPVcFJpI1Tcrgp';
  var FALLBACK_MESSAGE = 'Relieve 3D no disponible ahora mismo. Se muestra el relieve MDT/LiDAR en el mapa 2D.';

  function flattenCoordinates(geometry) {
    var points = [];
    function walk(value) {
      if (!Array.isArray(value)) return;
      if (value.length >= 2 && Number.isFinite(Number(value[0])) && Number.isFinite(Number(value[1]))) {
        points.push([Number(value[0]), Number(value[1])]);
        return;
      }
      value.forEach(walk);
    }
    if (!geometry) return points;
    if (geometry.type === 'GeometryCollection') {
      (geometry.geometries || []).forEach(function (item) {
        flattenCoordinates(item).forEach(function (point) { points.push(point); });
      });
      return points;
    }
    walk(geometry.coordinates);
    return points.filter(function (point) {
      return point[0] >= -180 && point[0] <= 180 && point[1] >= -90 && point[1] <= 90;
    });
  }

  function geometryBounds(geometry) {
    var points = flattenCoordinates(geometry);
    if (!points.length) return null;
    var bounds = { west: Infinity, south: Infinity, east: -Infinity, north: -Infinity };
    points.forEach(function (point) {
      bounds.west = Math.min(bounds.west, point[0]);
      bounds.east = Math.max(bounds.east, point[0]);
      bounds.south = Math.min(bounds.south, point[1]);
      bounds.north = Math.max(bounds.north, point[1]);
    });
    bounds.centerLon = (bounds.west + bounds.east) / 2;
    bounds.centerLat = (bounds.south + bounds.north) / 2;
    return bounds;
  }

  // Exportación mínima para tests en Node sin convertirlo en módulo.
  if (typeof globalThis !== 'undefined') {
    globalThis.TasacionesRelieve3D = { flattenCoordinates: flattenCoordinates, geometryBounds: geometryBounds, FALLBACK_MESSAGE: FALLBACK_MESSAGE };
  }
  if (typeof document === 'undefined') return;

  var currentGeometry = null;
  var currentReference = null;
  var viewer = null;
  var viewerGeometryKey = null;
  var cesiumLoading = null;
  var starting = false;

  function els() {
    return {
      panel: document.querySelector('#map-panel'),
      map2d: document.querySelector('#parcel-map'),
      empty: document.querySelector('#map-empty'),
      section: document.querySelector('#relief-3d'),
      container: document.querySelector('#cesium-container'),
      status: document.querySelector('#relief-3d-status'),
      notice: document.querySelector('#relief-3d-notice'),
      attribution: document.querySelector('#relief-3d-attribution'),
      show2d: document.querySelector('#show-map-2d'),
      show3d: document.querySelector('#show-relief-3d'),
    };
  }

  function setStatus(text) {
    var e = els();
    if (e.status) e.status.textContent = text || '';
  }

  function showNotice(text) {
    var e = els();
    if (!e.notice) return;
    e.notice.textContent = text || '';
    e.notice.hidden = !text;
  }

  function setMode(mode) {
    var e = els();
    var is3d = mode === '3d';
    if (e.map2d) e.map2d.hidden = is3d || !currentGeometry;
    if (e.empty) e.empty.hidden = Boolean(currentGeometry) || is3d;
    if (e.section) e.section.hidden = !is3d;
    if (e.show2d) { e.show2d.classList.toggle('primary', !is3d); e.show2d.setAttribute('aria-pressed', String(!is3d)); }
    if (e.show3d) { e.show3d.classList.toggle('primary', is3d); e.show3d.setAttribute('aria-pressed', String(is3d)); }
    if (!is3d) window.dispatchEvent(new Event('resize'));
  }

  function fallback(message) {
    showNotice(message || FALLBACK_MESSAGE);
    setStatus('Mapa 2D activo: ortofoto PNOA y relieve MDT/LiDAR del IGN.');
    setMode('2d');
  }

  function loadCesium(baseUrl) {
    if (window.Cesium) return Promise.resolve(window.Cesium);
    if (cesiumLoading) return cesiumLoading;
    var base = String(baseUrl || 'https://cesium.com/downloads/cesiumjs/releases/1.148/Build/Cesium/');
    if (!/^https:\/\/cesium\.com\/downloads\/cesiumjs\/releases\/1\.148\/Build\/Cesium\/$/.test(base)) {
      return Promise.reject(new Error('URL de CesiumJS no esperada'));
    }
    window.CESIUM_BASE_URL = base;
    cesiumLoading = new Promise(function (resolve, reject) {
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = base + 'Widgets/widgets.css';
      css.integrity = CESIUM_CSS_SRI;
      css.crossOrigin = 'anonymous';
      css.onload = function () {
        var script = document.createElement('script');
        script.src = base + 'Cesium.js';
        script.integrity = CESIUM_JS_SRI;
        script.crossOrigin = 'anonymous';
        script.onload = function () {
          if (window.Cesium) resolve(window.Cesium);
          else reject(new Error('CesiumJS no se inicializó'));
        };
        script.onerror = function () { reject(new Error('No se pudo descargar CesiumJS')); };
        document.head.appendChild(script);
      };
      css.onerror = function () { reject(new Error('No se pudieron descargar los estilos de CesiumJS')); };
      document.head.appendChild(css);
    }).catch(function (error) {
      cesiumLoading = null;
      throw error;
    });
    return cesiumLoading;
  }

  function destroyViewer() {
    if (viewer && !viewer.isDestroyed()) viewer.destroy();
    viewer = null;
    viewerGeometryKey = null;
    var e = els();
    if (e.container) e.container.innerHTML = '';
  }

  function addParcel(Cesium, targetViewer) {
    var feature = {
      type: 'Feature',
      geometry: currentGeometry,
      properties: { referenceCatastral: currentReference || '' },
    };
    return Cesium.GeoJsonDataSource.load(feature, {
      clampToGround: true,
      stroke: Cesium.Color.fromCssColorString('#0f766e'),
      fill: Cesium.Color.fromCssColorString('#14b8a6').withAlpha(0.22),
      strokeWidth: 4,
    }).then(function (dataSource) {
      dataSource.entities.values.forEach(function (entity) {
        if (entity.polygon) {
          entity.polygon.material = Cesium.Color.fromCssColorString('#14b8a6').withAlpha(0.22);
          entity.polygon.outline = true;
          entity.polygon.outlineColor = Cesium.Color.fromCssColorString('#0f766e');
          entity.polygon.outlineWidth = 3;
          if (Cesium.HeightReference) entity.polygon.heightReference = Cesium.HeightReference.CLAMP_TO_GROUND;
        }
        if (entity.polyline) {
          entity.polyline.material = Cesium.Color.fromCssColorString('#0f766e');
          entity.polyline.width = 4;
          entity.polyline.clampToGround = true;
        }
      });
      return targetViewer.dataSources.add(dataSource);
    });
  }

  function flyToParcel(Cesium, targetViewer, bounds) {
    var lonPad = Math.max((bounds.east - bounds.west) * 0.9, 0.0015);
    var latPad = Math.max((bounds.north - bounds.south) * 0.9, 0.0012);
    targetViewer.camera.flyTo({
      destination: Cesium.Rectangle.fromDegrees(
        bounds.west - lonPad, bounds.south - latPad,
        bounds.east + lonPad, bounds.north + latPad),
      orientation: { heading: 0, pitch: Cesium.Math.toRadians(-48), roll: 0 },
      duration: 1.2,
    });
  }

  function waitInitialTiles(tileset) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = window.setTimeout(function () {
        if (!settled) { settled = true; resolve('timeout'); }
      }, 25000);
      function done(fn, value) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        fn(value);
      }
      if (tileset.initialTilesLoaded) {
        tileset.initialTilesLoaded.addEventListener(function () { done(resolve, 'loaded'); });
      }
      if (tileset.tileFailed) {
        tileset.tileFailed.addEventListener(function (error) {
          var status = Number(error && (error.statusCode || error.status || error.response?.status));
          if ([401, 403, 404, 429].includes(status)) done(reject, new Error('Cesium ion rechazó los tiles 3D (' + status + ')'));
        });
      }
      if (tileset.readyPromise) tileset.readyPromise.then(function () {
        window.setTimeout(function () { done(resolve, 'ready'); }, 1500);
      }).catch(function (error) { done(reject, error); });
    });
  }

  function createViewer(Cesium, options) {
    var e = els();
    e.container.innerHTML = '';
    return new Cesium.Viewer(e.container, Object.assign({
      animation: false,
      timeline: false,
      baseLayerPicker: false,
      sceneModePicker: false,
      navigationHelpButton: true,
      fullscreenButton: true,
      homeButton: false,
      infoBox: false,
      selectionIndicator: false,
      shouldAnimate: false,
    }, options));
  }

  async function start3d() {
    var e = els();
    if (!currentGeometry || !geometryBounds(currentGeometry)) {
      showNotice('Esta parcela no tiene geometría disponible, así que no se puede situar el relieve 3D. El mapa 2D sigue disponible cuando haya cartografía.');
      setStatus('Sin geometría de parcela para el visor 3D.');
      setMode('2d');
      return;
    }
    var geometryKey = JSON.stringify(currentGeometry);
    setMode('3d');
    showNotice('');
    if (viewer && viewerGeometryKey === geometryKey) {
      setStatus('Relieve 3D activo. Arrastra para girar, rueda o pellizca para acercar.');
      return;
    }
    if (starting) return;
    starting = true;
    setStatus('Cargando relieve 3D…');
    try {
      var response = await fetch('/api/map-config', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (response.status === 401) throw new Error('Sesión caducada. Vuelve a iniciar sesión para ver el relieve 3D.');
      var config = await response.json().catch(function () { return {}; });
      if (!response.ok) throw new Error(config.detail || 'No se pudo leer la configuración del relieve 3D.');
      if (!config.configured || !config.token) {
        fallback(config.message || 'Relieve 3D no configurado: falta el token de Cesium ion. Se muestra el relieve MDT/LiDAR en 2D. Un administrador puede guardarlo en Resumen → Configuración Relieve 3D.');
        return;
      }
      var Cesium = await loadCesium(config.baseUrl);
      Cesium.Ion.defaultAccessToken = config.token;
      destroyViewer();
      var bounds = geometryBounds(currentGeometry);
      var modeLabel = '';
      try {
        viewer = createViewer(Cesium, {
          globe: false,
          geocoder: Cesium.IonGeocodeProviderType.GOOGLE,
        });
        var googleTileset = await Cesium.createGooglePhotorealistic3DTileset({ onlyUsingWithGoogleGeocoder: true });
        viewer.scene.primitives.add(googleTileset);
        await waitInitialTiles(googleTileset);
        modeLabel = 'Google Photorealistic 3D Tiles vía Cesium ion';
      } catch (googleError) {
        destroyViewer();
        viewer = createViewer(Cesium, {
          geocoder: false,
          terrain: Cesium.Terrain.fromWorldTerrain(),
        });
        modeLabel = 'Cesium World Terrain vía Cesium ion';
        showNotice('Google Photorealistic 3D Tiles no está disponible para este token o cuenta; se muestra Cesium World Terrain. Revisa en Cesium ion que el activo Google esté añadido y seleccionado en el token.');
      }
      await addParcel(Cesium, viewer);
      flyToParcel(Cesium, viewer, bounds);
      viewerGeometryKey = geometryKey;
      if (e.attribution) {
        e.attribution.textContent = modeLabel + ' · Contorno de parcela: Catastro INSPIRE · En 2D: ortofoto PNOA y relieve MDT/LiDAR © IGN/CNIG (CC BY 4.0). Atribuciones de Cesium/Google visibles en el visor.';
      }
      setStatus('Relieve 3D activo (' + modeLabel + '). Arrastra para girar, rueda o pellizca para acercar; «Mapa 2D» vuelve a la ortofoto.');
    } catch (error) {
      destroyViewer();
      fallback(FALLBACK_MESSAGE + ' ' + (error && error.message ? error.message : ''));
    } finally {
      starting = false;
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var e = els();
    if (!e.show3d || !e.section) return;
    document.addEventListener('fullscreenchange', function () {
      window.setTimeout(function () {
        if (viewer && !viewer.isDestroyed()) viewer.resize();
      }, 50);
    });
    e.show3d.addEventListener('click', function () { void start3d(); });
    if (e.show2d) e.show2d.addEventListener('click', function () {
      showNotice('');
      setStatus('Mapa 2D activo: ortofoto PNOA y relieve MDT/LiDAR del IGN.');
      setMode('2d');
    });
    document.addEventListener('tasaciones:geometry', function (event) {
      currentGeometry = event.detail?.geometry || null;
      currentReference = event.detail?.reference || null;
      if (viewer && viewerGeometryKey !== JSON.stringify(currentGeometry)) destroyViewer();
      setMode('2d');
      showNotice(currentGeometry ? '' : 'Esta parcela no tiene geometría disponible para situar el mapa ni el relieve 3D.');
      setStatus(currentGeometry ? 'Mapa 2D activo. Pulsa «Relieve 3D» para cargar CesiumJS bajo demanda.' : 'Sin geometría de parcela disponible.');
    });
  });
})();
