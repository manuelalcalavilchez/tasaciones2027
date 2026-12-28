const clean = value => String(value || '').replace(/[^\p{L}\p{M}\d /-]/gu,' ').trim().slice(0,100);
export function queries(rows) {
  const options = new Set();
  let missing = 0;
  for (const {data} of rows) {
    const unit = data.cadastralUnits?.[0];
    const province = clean(unit?.province);
    if (!province) { missing++; continue; }
    const town = clean(unit.municipality);
    const crops = (data.subparcels || []).map(s=>clean(s.crop)).filter(Boolean);
    for (const crop of crops.length ? crops : ['']) {
      const area = [town, province].filter(Boolean).join(' ');
      options.add(['venta finca rústica',crop,area,'España'].filter(Boolean).join(' '));
      if (town) options.add(['venta finca rústica',crop,province,'España'].filter(Boolean).join(' '));
    }
  }
  return {options:[...options], missing};
}

const authErrors = new Map([
  ['API_KEY_MISSING','Thunderbit no ha recibido la cabecera de autorización.'],
  ['API_KEY_INVALID_FORMAT','El formato de la clave no es válido. Copia la clave completa desde la consola API.'],
  ['API_KEY_NOT_FOUND','Thunderbit no encuentra esa clave. Comprueba la cuenta y el entorno en la consola API.'],
  ['API_KEY_REVOKED','La clave está revocada. Genera otra en la consola API.'],
  ['API_KEY_EXPIRED','La clave ha caducado. Genera otra en la consola API.'],
  ['API_KEY_DISABLED','La clave está deshabilitada. Revisa su estado en la consola API.'],
  ['INVALID_API_KEY','Thunderbit indica que la clave no es válida. Revisa la clave en la consola API.']
]);
const busy = new Set();
export async function thunderbit(req,res,rows,request=fetch) {
  const fail = (status,detail)=>res.status(status).json({detail});
  if (!rows.length || rows.some(r=>!r?.data)) return fail(404,'Análisis no disponible.');
  const profile = queries(rows);
  if (req.body.preview === true) return res.json(profile);
  const {query,key} = req.body;
  if (!profile.options.includes(query)) return fail(400,'Actualiza el análisis y selecciona una consulta.');
  if (typeof key !== 'string' || !/^tb_[a-f0-9]{32}$/i.test(key)) return fail(400,'Revisa el formato de la clave de Thunderbit.');
  if (busy.has(req.sessionID) || busy.size >= 8) return fail(429,'Hay búsquedas en curso. Espera un momento.');
  busy.add(req.sessionID);
  try {
    const response = await request('https://openapi.thunderbit.com/openapi/v1/search',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({query,limit:10,formats:['markdown']})
    });
    if (response.status===401 || response.status===403) {
      // Un 401 de nuestra API cerraría la sesión del visitante. Nunca reenviar el cuerpo del proveedor.
      const error=(await response.json().catch(()=>null))?.error;
      const code=[error?.code,error?.status].find(value=>authErrors.has(value));
      const detail=code ? authErrors.get(code)+' ('+code+')' :
        'Thunderbit no autorizó la búsqueda (HTTP '+response.status+'). No indicó una causa reconocible. Comprueba que la clave esté activa y tenga acceso a Search.';
      return res.status(422).json({detail,providerStatus:response.status,code:code||'THUNDERBIT_AUTH'});
    }
    if (response.status===402) return fail(402,'Créditos insuficientes en Thunderbit.');
    if (response.status===429) return fail(429,'Límite de Thunderbit alcanzado. Espera antes de repetir.');
    if (!response.ok) return fail(502,'Thunderbit no pudo completar la búsqueda.');
    const {data} = await response.json();
    if (!Array.isArray(data?.results)) return fail(502,'Respuesta de Thunderbit inesperada.');
    const results = new Map();
    for (const item of data.results.slice(0,10)) {
      if (!URL.canParse(item?.url)) continue;
      const url = new URL(item.url);
      if (!['https:','http:'].includes(url.protocol) || url.username || url.password) continue;
      url.hash='';
      for(const field of [...url.searchParams.keys()]) if(/^utm_|^gclid$|^fbclid$/i.test(field)) url.searchParams.delete(field);
      if (results.has(url.href)) continue;
      results.set(url.href,{url:url.href,title:String(item.title||url.hostname).slice(0,180),
        text:String(item.snippet||item.markdown||'').slice(0,500),read:item.success===true});
    }
    return res.json({results:[...results.values()],credits:data.credits_used,date:new Date().toISOString()});
  } catch (error) {
    return fail(502,error.name==='TimeoutError'?'Thunderbit ha tardado demasiado. Comprueba el consumo antes de repetir.':'No se pudo conectar con Thunderbit.');
  } finally {busy.delete(req.sessionID);}
}
