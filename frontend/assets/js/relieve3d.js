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


  var PARCEL_STYLE = {
    stroke: '#dc2626',
    fill: '#dc2626',
    fillAlpha: 0.14,
    outlineWidth: 5,
    clampToGround: true,
    classification: 'BOTH',
  };

  function isPolygonGeometry(geometry) {
    return Boolean(geometry && (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon'));
  }

  function shortParcelLabel(reference) {
    var match = String(reference || '').match(/A(\d{3})(\d{5})/);
    if (!match) return String(reference || '').slice(-5);
    return String(Number(match[2]));
  }

  function parcelFeature(geometry, properties) {
    if (!isPolygonGeometry(geometry)) return null;
    var props = properties || {};
    var reference = props.referenceCatastral || props.reference || props.parcelReference || '';
    return {
      type: 'Feature',
      geometry: geometry,
      properties: {
        reference: props.reference || reference,
        referenceCatastral: props.referenceCatastral || reference,
        parcelReference: props.parcelReference || String(reference || '').slice(0, 14),
        label: props.label || shortParcelLabel(reference),
        areaM2: props.areaM2 == null ? null : props.areaM2,
        source: 'Catastro INSPIRE WFS GetParcel',
      },
    };
  }

  // Contrato del evento tasaciones:geometry. En lote manda
  // memberGeometries/parcelFeatures (las mismas parcelas INSPIRE del KML);
  // geometry es solo la unión de análisis/encuadre y queda como fallback
  // compatible para emisores antiguos de parcela individual.
  function normalizeParcelFeatures(detail) {
    var input = detail || {};
    var features = [];
    if (Array.isArray(input.parcelFeatures) && input.parcelFeatures.length) {
      input.parcelFeatures.forEach(function (feature) {
        var normalized = parcelFeature(feature && feature.geometry, feature && feature.properties);
        if (normalized) features.push(normalized);
      });
    }
    if (!features.length && Array.isArray(input.memberGeometries) && input.memberGeometries.length) {
      input.memberGeometries.forEach(function (member) {
        var normalized = parcelFeature(member && member.geometry, member || {});
        if (normalized) features.push(normalized);
      });
    }
    if (!features.length && input.geometry) {
      var single = parcelFeature(input.geometry, {
        reference: input.reference,
        referenceCatastral: input.reference,
        areaM2: input.areaM2,
      });
      if (single) features.push(single);
    }
    return { type: 'FeatureCollection', features: features };
  }

  function closedRing(ring) {
    var points = (Array.isArray(ring) ? ring : [])
      .filter(function (point) {
        return Array.isArray(point) && point.length >= 2 &&
          Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1])) &&
          Number(point[0]) >= -180 && Number(point[0]) <= 180 &&
          Number(point[1]) >= -90 && Number(point[1]) <= 90;
      })
      .map(function (point) { return [Number(point[0]), Number(point[1])]; });
    if (points.length < 3) return [];
    var first = points[0];
    var last = points[points.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) points.push([first[0], first[1]]);
    return points.length >= 4 ? points : [];
  }

  // Un contorno por anillo: exterior y huecos, sin concatenar parcelas.
  function parcelRings(collection) {
    var rings = [];
    ((collection && collection.features) || []).forEach(function (feature, featureIndex) {
      var geometry = feature && feature.geometry;
      if (!isPolygonGeometry(geometry)) return;
      var polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
      (polygons || []).forEach(function (polygon, polygonIndex) {
        (polygon || []).forEach(function (ring, ringIndex) {
          var closed = closedRing(ring);
          if (!closed.length) return;
          rings.push({
            featureIndex: featureIndex,
            polygonIndex: polygonIndex,
            ringIndex: ringIndex,
            hole: ringIndex > 0,
            reference: feature.properties && (feature.properties.referenceCatastral || feature.properties.reference),
            label: feature.properties && feature.properties.label,
            areaM2: feature.properties && feature.properties.areaM2,
            coordinates: closed,
            style: PARCEL_STYLE,
          });
        });
      });
    });
    return rings;
  }

  function featureCollectionBounds(collection) {
    var bounds = null;
    ((collection && collection.features) || []).forEach(function (feature) {
      var item = geometryBounds(feature && feature.geometry);
      if (!item) return;
      if (!bounds) bounds = { west: item.west, south: item.south, east: item.east, north: item.north };
      else {
        bounds.west = Math.min(bounds.west, item.west);
        bounds.south = Math.min(bounds.south, item.south);
        bounds.east = Math.max(bounds.east, item.east);
        bounds.north = Math.max(bounds.north, item.north);
      }
    });
    if (bounds) {
      bounds.centerLon = (bounds.west + bounds.east) / 2;
      bounds.centerLat = (bounds.south + bounds.north) / 2;
    }
    return bounds;
  }

  function ringCenter(ring) {
    var points = ring && ring.coordinates ? ring.coordinates.slice(0, -1) : [];
    if (!points.length) return null;
    var lon = 0;
    var lat = 0;
    points.forEach(function (point) { lon += point[0]; lat += point[1]; });
    return [lon / points.length, lat / points.length];
  }

  // Exportación mínima para tests en Node sin convertirlo en módulo.
  if (typeof globalThis !== 'undefined') {
    globalThis.TasacionesRelieve3D = { flattenCoordinates: flattenCoordinates, geometryBounds: geometryBounds, normalizeParcelFeatures: normalizeParcelFeatures, parcelRings: parcelRings, featureCollectionBounds: featureCollectionBounds, PARCEL_STYLE: PARCEL_STYLE, FALLBACK_MESSAGE: FALLBACK_MESSAGE };
  }
  if (typeof document === 'undefined') return;

  var currentGeometry = null;
  var currentReference = null;
  var currentParcelCollection = { type: 'FeatureCollection', features: [] };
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
    var hasGeometry = Boolean(currentParcelCollection.features.length || currentGeometry);
    if (e.map2d) e.map2d.hidden = is3d || !hasGeometry;
    if (e.empty) e.empty.hidden = hasGeometry || is3d;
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
    base='/assets/vendor/cesium-1.148/';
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

  function addParcels(Cesium, targetViewer) {
    var collection = currentParcelCollection;
    var red = Cesium.Color.fromCssColorString(PARCEL_STYLE.stroke);
    return Cesium.GeoJsonDataSource.load(collection, {
      clampToGround: true,
      stroke: red,
      fill: red.withAlpha(PARCEL_STYLE.fillAlpha),
      strokeWidth: PARCEL_STYLE.outlineWidth,
    }).then(function (dataSource) {
      dataSource.name = 'tasaciones-parcelas-inspire';
      var classification = Cesium.ClassificationType && Cesium.ClassificationType.BOTH;

      // Relleno clasificado sobre terreno y 3D Tiles. El contorno de
      // polygon.outline clamped se pierde en Cesium/WebGL, así que el
      // borde visible va como polilíneas ground separadas por anillo.
      dataSource.entities.values.forEach(function (entity, index) {
        var feature = collection.features[index];
        var propRef = entity.properties && entity.properties.referenceCatastral;
        var reference = (propRef && propRef.getValue ? propRef.getValue() : propRef) ||
          (feature && feature.properties &&
            (feature.properties.referenceCatastral || feature.properties.reference));
        if (reference) entity.name = reference;
        if (entity.polygon) {
          entity.polygon.material = red.withAlpha(PARCEL_STYLE.fillAlpha);
          entity.polygon.outline = false;
          if (Cesium.HeightReference) entity.polygon.heightReference = Cesium.HeightReference.CLAMP_TO_GROUND;
          if (classification !== undefined) entity.polygon.classificationType = classification;
          entity.polygon.zIndex = 5;
        }
        if (entity.polyline) {
          entity.polyline.material = red;
          entity.polyline.width = PARCEL_STYLE.outlineWidth;
          entity.polyline.clampToGround = true;
          if (classification !== undefined) entity.polyline.classificationType = classification;
          entity.polyline.zIndex = 10;
        }
      });

      parcelRings(collection).forEach(function (ring) {
        var flat = [];
        ring.coordinates.forEach(function (point) { flat.push(point[0], point[1]); });
        var polyline = {
          positions: Cesium.Cartesian3.fromDegreesArray(flat),
          width: PARCEL_STYLE.outlineWidth,
          material: red,
          clampToGround: true,
          zIndex: 10,
        };
        if (classification !== undefined) polyline.classificationType = classification;
        dataSource.entities.add({
          id: 'parcela-contorno-' + ring.featureIndex + '-' + ring.polygonIndex + '-' + ring.ringIndex,
          name: (ring.reference || 'Parcela catastral') + (ring.hole ? ' · hueco' : ' · contorno'),
          polyline: polyline,
        });

        // Etiqueta corta solo en el anillo exterior principal de cada
        // parcela; con distancia se reduce para no saturar el lote.
        if (!ring.hole && ring.polygonIndex === 0 && ring.label && Cesium.Cartesian3.fromDegrees) {
          var center = ringCenter(ring);
          if (center) {
            var label = {
              text: String(ring.label),
              font: '600 13px sans-serif',
              fillColor: Cesium.Color.WHITE,
              showBackground: true,
              backgroundColor: red.withAlpha(0.88),
              backgroundPadding: Cesium.Cartesian2 ? new Cesium.Cartesian2(5, 3) : undefined,
              pixelOffset: Cesium.Cartesian2 ? new Cesium.Cartesian2(0, -8) : undefined,
              scaleByDistance: Cesium.NearFarScalar ? new Cesium.NearFarScalar(600, 1, 9000, 0.55) : undefined,
            };
            if (Cesium.HeightReference) label.heightReference = Cesium.HeightReference.CLAMP_TO_GROUND;
            dataSource.entities.add({
              id: 'parcela-etiqueta-' + ring.featureIndex,
              name: (ring.reference || 'Parcela catastral') + ' · etiqueta',
              position: Cesium.Cartesian3.fromDegrees(center[0], center[1]),
              label: label,
            });
          }
        }
      });

      // Sin duplicados si se recarga sobre el mismo viewer en el futuro.
      if (targetViewer.dataSources.getByName) {
        targetViewer.dataSources.getByName(dataSource.name).forEach(function (oldSource) {
          targetViewer.dataSources.remove(oldSource, true);
        });
      }
      return targetViewer.dataSources.add(dataSource);
    });
  }

  let terrainGrid=null;
  function terrainFromGrid(C, grid){
    const tilingScheme=new C.GeographicTilingScheme();
    const size=33;
    return new C.CustomHeightmapTerrainProvider({
      width:size,height:size,tilingScheme,credit:'MDT © IGN/CNIG · CC BY 4.0',
      callback(x,y,level){
        const tile=tilingScheme.tileXYToRectangle(x,y,level);
        const heights=new Float32Array(size*size);
        // The globe is clipped to the data footprint. Clamp edge nodes for tiles
        // crossing the border so they do not form an artificial cliff.
        for(let row=0;row<size;row++){
          const lat=C.Math.toDegrees(tile.north-row*tile.height/(size-1));
          const v=Math.min(grid.height-1,Math.max(0,(grid.north-lat)/grid.dy));
          const j=Math.min(grid.height-2,Math.floor(v));
          for(let col=0;col<size;col++){
            const lon=C.Math.toDegrees(tile.west+col*tile.width/(size-1));
            const u=Math.min(grid.width-1,Math.max(0,(lon-grid.west)/grid.dx));
            const i=Math.min(grid.width-2,Math.floor(u));
            const k=j*grid.width+i, m=k+grid.width;
            const a=grid.values[k]*(1-u+i)+grid.values[k+1]*(u-i);
            const b=grid.values[m]*(1-u+i)+grid.values[m+1]*(u-i);
            heights[row*size+col]=a*(1-v+j)+b*(v-j);
          }
        }
        return heights;
      }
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
    var parcelBounds = featureCollectionBounds(currentParcelCollection) || geometryBounds(currentGeometry);
    if (!parcelBounds || !currentParcelCollection.features.length) {
      showNotice('Esta parcela no tiene geometría disponible, así que no se puede situar el relieve 3D. El mapa 2D sigue disponible cuando haya cartografía.');
      setStatus('Sin geometría de parcela para el visor 3D.');
      setMode('2d');
      return;
    }
    var geometryKey = JSON.stringify(currentParcelCollection);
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
      const localTerrain=config.demo || (!config.configured && terrainGrid);
      if (!localTerrain && (!config.configured || !config.token)) {
        fallback(config.message || 'Relieve 3D no configurado: falta el token de Cesium ion. Se muestra el relieve MDT/LiDAR en 2D. Un administrador puede guardarlo en Resumen → Configuración Relieve 3D.');
        return;
      }
      var Cesium = await loadCesium(config.baseUrl);
      if(!localTerrain) Cesium.Ion.defaultAccessToken = config.token;
      destroyViewer();
      var bounds = parcelBounds;
      var modeLabel = '';
      if(localTerrain){
        const provider=new Cesium.WebMapServiceImageryProvider({
          url:'https://www.ign.es/wms-inspire/pnoa-ma',layers:'OI.OrthoimageCoverage',
          parameters:{format:'image/jpeg',transparent:false},credit:'© IGN/CNIG · PNOA'
        });
        viewer=createViewer(Cesium,{geocoder:false,baseLayer:new Cesium.ImageryLayer(provider),
          terrainProvider:terrainGrid?terrainFromGrid(Cesium,terrainGrid):new Cesium.EllipsoidTerrainProvider()});
        modeLabel='Globo 3D · PNOA sin elevación de terreno';
        if(terrainGrid){
          const g=terrainGrid;
          viewer.scene.globe.cartographicLimitRectangle=Cesium.Rectangle.fromDegrees(
            g.west,g.north-(g.height-1)*g.dy,g.west+(g.width-1)*g.dx,g.north);
          modeLabel='MDT IGN · relieve local interpolado sobre PNOA, sin edificios 3D';
        }
      } else try {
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
      await addParcels(Cesium, viewer);
      if(localTerrain && terrainGrid){
        const center=Cesium.Cartesian3.fromDegrees((bounds.west+bounds.east)/2,(bounds.south+bounds.north)/2,
          terrainGrid.values[Math.floor(terrainGrid.values.length/2)]);
        const range=Math.max(140,145000*Math.max(bounds.east-bounds.west,bounds.north-bounds.south));
        viewer.camera.lookAt(center,new Cesium.HeadingPitchRange(0,-1.03,range));
        viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
      }else flyToParcel(Cesium, viewer, bounds);
      viewerGeometryKey = geometryKey;
      if (e.attribution) {
        e.attribution.textContent = modeLabel + ' · Contornos rojos: ' + currentParcelCollection.features.length + ' parcela(s) Catastro INSPIRE (las mismas del KML) · En 2D: ortofoto PNOA y relieve MDT/LiDAR © IGN/CNIG (CC BY 4.0). Atribuciones de Cesium/Google visibles en el visor.';
      }
      setStatus('Vista activa (' + modeLabel + '): ' + currentParcelCollection.features.length + ' parcela(s) en rojo. Arrastra para girar, rueda o pellizca para acercar; «Mapa 2D» vuelve a la ortofoto.');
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
    document.addEventListener('tasaciones:mdt', function(event){
      terrainGrid=event.detail;
      if(viewer){destroyViewer(); if(!els().section.hidden) void start3d();}
    });
    document.addEventListener('tasaciones:geometry', function (event) {
      if(terrainGrid && viewer) destroyViewer();
      terrainGrid=null;
      currentGeometry = event.detail?.geometry || null;
      currentReference = event.detail?.reference || null;
      currentParcelCollection = normalizeParcelFeatures(event.detail || {});
      if (viewer && viewerGeometryKey !== JSON.stringify(currentParcelCollection)) destroyViewer();
      setMode('2d');
      var hasParcels = currentParcelCollection.features.length > 0;
      showNotice(hasParcels ? '' : 'Esta parcela no tiene geometría disponible para situar el mapa ni el relieve 3D.');
      setStatus(hasParcels ? 'Mapa 2D activo. Pulsa «Relieve 3D» para ver ' + currentParcelCollection.features.length + ' parcela(s) en rojo sobre el relieve.' : 'Sin geometría de parcela disponible.');
    });
  });
})();
