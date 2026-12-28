import {createHmac} from 'node:crypto';
import {isIP} from 'node:net';

const clean=(value,n)=>String(value??'').replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,n)||null;
const events=new Map([
  ['/api/auth/login','login'], ['/api/auth/logout','logout'], ['/api/demo/start','demo'],
  ['/api/auth/me','session'], ['/api/auth/verify','page'], ['/api/auth/change-password','password'],
  ['/api/admin/access-history','history']
]);
const pageName=value=>/^\/app\/[a-z0-9-]+\.html$/.test(value) ? value : null;

export function accessLogger(pool,secret) {
  let pending=0;
  let lastError=0;
  function failed(reason) {
    if(Date.now()-lastError>30000){
      lastError=Date.now();
      console.error(JSON.stringify({event:'access_log_error',reason}));
    }
  }
  return (req,res,next)=>{
    const path=req.path;
    if(!path.startsWith('/api/') || ['/api/health','/api/demo/status'].includes(path)) return next();
    const started=performance.now();
    const previous=req.session?.user;
    const demo=!!req.session?.demo;
    const sid=req.sessionID;
    const ip=req.ip;
    const reported=req.get('cf-connecting-ip') || req.get('x-forwarded-for')?.split(',')[0].trim();
    const identity=req.body?.email || req.body?.username;
    const attempted=path==='/api/auth/login' && typeof identity==='string' ? clean(identity,254) : null;
    const format=['pdf','json','zip'].includes(req.query.format)?req.query.format:null;
    const page=pageName((req.get('X-Access-Page')||'').split('?')[0]);
    let recorded=false;
    const record=()=>{
      if(recorded) return;
      recorded=true;
      const status=res.writableFinished ? res.statusCode : 499;
      if(pending>=100) return failed('queue_full');
      const user=req.session?.user || previous;
      const guest=demo || !!req.session?.demo;
      const route=typeof req.route?.path==='string'?req.route.path:null;
      const download=/\/(report\.pdf|download)$/.test(path);
      const event=events.get(path) || (download?'download':status===403 || status===401?'denied':'api');
      // Solo plantillas de rutas, sin parámetros, cuerpos de solicitud ni URL de consulta.
      const channel=(user || guest) && (req.sessionID || sid)
        ? createHmac('sha256',secret).update('access/v1/'+(req.sessionID || sid)).digest('hex').slice(0,20) : null;
      const country=req.get('CF-IPCountry');
      const args=[event==='login'?attempted:user?.username,user?.id,user?.role || (guest?'demo':null),
        channel,event,req.method,route || (events.has(path)?path:null),page,status,
        Math.round(performance.now()-started),res.getHeader('content-length')??null,
        download?(format || (path.endsWith('.pdf')?'pdf':null)):null,
        isIP(ip)?ip:null,isIP(reported)?reported:null,clean(req.get('user-agent'),360),clean(req.get('accept-language'),90),
        /^[A-Z]{2}$/.test(country||'')?country:null];
      pending++;
      pool.query({text:`INSERT INTO access_history
        (account,account_id,profile,correlation,event,method,route,page,status,duration_ms,bytes,format,observed_ip,reported_ip,agent,language,country)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,values:args,query_timeout:3500})
        .catch(()=>failed('insert')).finally(()=>pending--);
    };
    res.once('finish',record);
    res.once('close',record);
    next();
  };
}

export function pruneHistory(pool){
  const prune=()=>pool.query("DELETE FROM access_history WHERE occurred_at < NOW()-INTERVAL '90 days'")
    .catch(()=>console.error(JSON.stringify({event:'access_history_cleanup_failed'})));
  prune();
  setInterval(prune,3600000).unref();
}

export function historyQuery(filters) {
  const values=[];
  const bind=v=>{values.push(v);return '$'+values.length;};
  const conditions=["occurred_at >= NOW()-INTERVAL '90 days'"];
  for(const key of ['from','to']){
    const value=filters[key];
    if(!value)continue;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value) throw new RangeError();
    conditions.push('occurred_at '+(key==='from'?'>=':'<')+' (('+bind(value)+'::date'+(key==='to'?' + 1':'')+")::timestamp AT TIME ZONE 'Europe/Madrid')");
  }
  if(filters.event){
    if(![...events.values(),'download','denied','api','auth'].includes(filters.event)) throw new RangeError();
    conditions.push(filters.event==='auth'?"event IN ('login','logout','demo','password','denied')":'event='+bind(filters.event));
  }
  if(filters.result==='ok') conditions.push('status < 400');
  if(filters.result==='error') conditions.push('status >= 400');
  if(filters.q){
    const val=bind(String(filters.q).trim().toLowerCase().slice(0,120));
    conditions.push("strpos(lower(concat_ws(' ',account,host(observed_ip),host(reported_ip),country,correlation,route,page,format,agent,profile,status::text)),"+val+')>0');
  }
  const page=Number(filters.page || 1);
  if(!Number.isSafeInteger(page)||page<1||page>100000) throw new RangeError();
  return {text:`SELECT *,host(observed_ip) AS ip,host(reported_ip) AS reported,count(*) OVER() AS total,
    count(*) FILTER(WHERE status>=400) OVER() AS failures,
    count(*) FILTER(WHERE event='login' AND status=200) OVER() AS logins
    FROM access_history WHERE ${conditions.join(' AND ')}
    ORDER BY occurred_at DESC,id DESC LIMIT 50 OFFSET ${bind((page-1)*50)}`,values,query_timeout:7000};
}

export const historyHandler=pool=>async(req,res,next)=>{
  try{
    const active=await pool.query("SELECT 1 FROM app_users WHERE id=$1 AND active AND role='admin'",[req.session.user.id]);
    if(!active.rowCount)return res.sendStatus(403);
    const {rows}=await pool.query(historyQuery(req.query));
    return res.json({rows,days:90});
  }catch(error){
    if(error instanceof RangeError)return res.status(400).json({detail:'Filtro de histórico incorrecto.'});
    next(error);
  }
};
