import test from 'node:test';
import assert from 'node:assert/strict';
import { enlacesPara, normalizarAnuncio, resumen } from '../testigos/captura.js';

const anuncio = {
  nombre_portal:'idealista', url_anuncio:'https://idealista.com/inmueble/123/?utm_source=prueba&fbclid=1#fotos',
  fecha_consulta_iso:'2025-01-21', precio_eur:48000, superficie_valor:3.2,
  unidad_superficie_original:'ha', municipio:'Tabernas', provincia:'Almería',
  confirmacion_acceso_legitimo:true, permite_conservar_expediente:true,
};

test('enlaces: ruta regional comprobada, búsqueda web explícita y rango manual', () => {
  const criteria = { municipio:'Tabernas', provincia:'Almería', unidad:{ superficie_total_ha:4.8,cultivo_principal:'olivar',regimen_hidrico:'secano' } };
  const result = enlacesPara(criteria);
  assert.deepEqual(result.rango_superficie_m2_sugerido,{min:14400,max:120000});
  assert.equal(result.enlaces[0].url,'https://www.idealista.com/venta-terrenos/almeria-provincia/');
  assert.equal(result.enlaces[1].tipo_enlace,'busqueda_web');
  assert.match(new URL(result.enlaces[1].url).searchParams.get('q'),/site:milanuncios\.com.*Tabernas Almería olivar secano/);
  assert.ok(result.enlaces.every(e=>e.filtros_no_aplicados_en_url.includes('Rango de superficie')));
  assert.deepEqual(enlacesPara(criteria,{min:8000,max:10000}).rango_superficie_m2,{min:8000,max:10000});
  assert.throws(()=>enlacesPara(criteria,{min:10000,max:8000}),{status:400});
});

test('importación conserva unidades, elimina rastreadores y exige permisos explícitos', () => {
  const normalized = normalizarAnuncio(anuncio);
  assert.equal(normalized.m2,32000);
  assert.equal(normalized.precio*10000/normalized.m2,15000);
  assert.equal(normalized.url,'https://www.idealista.com/inmueble/123');
  assert.equal(normalizarAnuncio({...anuncio,unidad_superficie_original:'m2',superficie_valor:32000}).m2,32000);
  assert.throws(()=>normalizarAnuncio({...anuncio,confirmacion_acceso_legitimo:false}),{status:400});
  assert.throws(()=>normalizarAnuncio({...anuncio,permite_conservar_expediente:false}),{status:400});
  assert.throws(()=>normalizarAnuncio({...anuncio,url_anuncio:'https://idealista.com.ejemplo.net/inmueble/123/'}),{status:400});
  assert.throws(()=>normalizarAnuncio({...anuncio,coordenadas_wgs84:{lon:1,lat:''}}),{status:400});
  assert.match(normalizarAnuncio({...anuncio,regimen_hidrico_declarado:'regadio'}).alertas.join(' '),/agua no acreditada/);
});

test('el contador excluye duplicados y mantiene la insuficiencia de anuncios sin acreditar', () => {
  for (const n of [0,1,5,6]) {
    const rows = [...Array.from({length:n},()=>({estado:'aceptado'})),{estado:'aceptado',es_duplicado:true}];
    const result = resumen(rows);
    assert.equal(result.aceptados,n);
    assert.equal(result.umbral_revision_alcanzado,n>=6);
    assert.equal(result.muestra_suficiente,false);
    assert.match(result.alertas.join(' '),/evidencia acreditada/);
  }
});
