(()=>{
  const el=id=>document.getElementById(id);
  const names={login:'Inicio de sesión',logout:'Cierre de sesión',session:'Consulta de sesión',page:'Página privada',demo:'Inicio de demo',download:'Descarga',denied:'Acceso denegado',history:'Consulta del histórico',password:'Cambio de contraseña',api:'Petición API'};
  const date=new Intl.DateTimeFormat('es-ES',{dateStyle:'short',timeStyle:'medium',timeZone:'Europe/Madrid'});
  const device=ua=>ua?.match(/(Edg|OPR|Firefox|Chrome|Version)\/[\d.]+/)?.[0]?.replace('Version/','Safari/') || 'Ver agente';
  const add=(parent,type,value)=>{
    const child=document.createElement(type);
    child.textContent=value??'—';
    parent.append(child);
    return child;
  };
  function render(row){
    const tr=document.createElement('tr');
    add(tr,'td',date.format(new Date(row.occurred_at)));
    add(add(tr,'td',row.account || (row.profile==='demo'?'Demo':'Sin identificar')),'small',row.profile);
    add(add(tr,'td',names[row.event] || row.event),'small',row.page || row.format?.toUpperCase() || row.route);
    const status={400:'Solicitud inválida',401:row.event==='login'?'Credenciales incorrectas':'Sin sesión',403:'Denegado',429:'Límite de intentos',499:'Interrumpido'};
    const result=add(tr,'td',status[row.status] || (row.status<400?'Correcto':'Error'));
    if(row.status>=400) result.className='bad';
    add(result,'small',row.source==='api'?'HTTP '+row.status:'Registro previo');
    add(add(tr,'td',row.reported),'small',row.country);
    const detail=add(add(tr,'td',''),'details','');
    add(detail,'summary',row.agent?device(row.agent):'Detalle');
    for(const [label,value] of Object.entries({'IP observada':row.ip,'Cuenta ID':row.account_id,'Sesión técnica':row.correlation,
      Método:row.method,Ruta:row.route,'Duración (ms)':row.duration_ms,'Bytes enviados':row.bytes,Idioma:row.language,
      Agente:row.agent,Origen:row.source})){
      if(value!=null)add(detail,'small',label+' · '+value);
    }
    return tr;
  }
  let page=1, active;
  async function load(n){
    active?.abort();
    const req=active=new AbortController();
    const params=new URLSearchParams(new FormData(el('filters')));
    params.set('page',n);
    el('message').textContent='Consultando…';
    try{
      const response=await fetch('/api/admin/access-history?'+params,{signal:req.signal,cache:'no-store'});
      if(!response.ok)throw Error(response.status===403?'Acceso exclusivo para administradores.':'No se pudo consultar el histórico.');
      const {rows}=await response.json();
      if(active!==req)return;
      page=n;
      el('history').hidden=false;
      el('rows').replaceChildren(...rows.map(render));
      el('rows').closest('.scroll').scrollTop=0;
      for(const field of ['total','logins','failures'])el(field).textContent=Number(rows[0]?.[field]||0).toLocaleString('es-ES');
      el('message').textContent=rows.length?'Actualizado · '+date.format(new Date()):'Sin registros para estos filtros.';
      el('prev').disabled=n===1;
      el('next').disabled=n*50>=Number(rows[0]?.total||0);
      el('page').textContent='Página '+n;
    }catch(error){
      if(req.signal.aborted)return;
      el('rows').replaceChildren();
      el('history').hidden=error.message.startsWith('Acceso exclusivo');
      for(const field of ['total','logins','failures'])el(field).textContent='—';
      el('message').textContent=error.message;
    }
  }
  el('filters').onsubmit=e=>{e.preventDefault();load(1);};
  el('filters').onreset=()=>queueMicrotask(()=>load(1));
  el('prev').onclick=()=>load(page-1);
  el('next').onclick=()=>load(page+1);
  load(1);
})();
