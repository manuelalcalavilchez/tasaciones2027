const buttons = document.querySelectorAll('[data-demo]');
fetch('/api/demo/status').then(r=>r.ok?r.json():{}).then(({enabled})=>{
  if(!enabled) return;
  for(const button of buttons){
    button.hidden=false;
    button.addEventListener('click',async ()=>{
      buttons.forEach(el=>el.disabled=true);
      try{
        const r=await fetch('/api/demo/start',{method:'POST',headers:{'X-Demo':'start'}});
        if(r.status===403){const user=await fetch('/api/auth/me').then(r=>r.json());if(user.role==='demo') return location.assign('/app/analisis-catastral.html');}
        if(r.ok) return location.assign('/app/analisis-catastral.html');
        throw Error(r.status===403?'Cierra tu sesión privada antes de usar el acceso público.':'Acceso público ocupado. Inténtalo más tarde.');
      }catch(error){alert(error.message);buttons.forEach(el=>el.disabled=false);}
    });
  }
}).catch(()=>{});
