for(const area of document.querySelectorAll('.table-wrap')){
  area.tabIndex=0;
  const bar=document.createElement('div');
  bar.className='archivo-control';
  bar.innerHTML='<button class="button" aria-label="Columnas anteriores">←</button><span></span><button class="button" aria-label="Columnas siguientes">→</button>';
  area.before(bar);
  const [prev,label,next]=bar.children;
  prev.onclick=()=>area.scrollBy({left:-area.clientWidth*.65,behavior:'smooth'});
  next.onclick=()=>area.scrollBy({left:area.clientWidth*.65,behavior:'smooth'});
  function update(){
    const max=area.scrollWidth-area.clientWidth;
    bar.hidden=max<2;
    prev.disabled=area.scrollLeft<1; next.disabled=area.scrollLeft>=max-1;
    label.textContent='Desplazar columnas · '+Math.round(100*area.scrollLeft/(max||1))+' %';
  }
  area.addEventListener('scroll',update);
  const observer=new ResizeObserver(update);
  observer.observe(area);observer.observe(area.querySelector('table'));update();
}
