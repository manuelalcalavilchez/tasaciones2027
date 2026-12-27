from playwright.sync_api import sync_playwright
from pathlib import Path
import pymupdf as pdf
url='http://127.0.0.1:35981'
with sync_playwright() as pw:
 b=pw.chromium.launch(args=['--enable-unsafe-swiftshader'])
 c=b.new_context(base_url=url)
 r=c.request.post('/api/auth/login',data=dict(username='admin',password=__import__('os').environ['INITIAL_ADMIN_PASSWORD']))
 print('login',r.status)
 assert r.ok
 failures=[]
 for mode,refs in [('finca','04099A04000064'),('lote','04099A04000064\n04099A04000069')]:
  p=c.new_page()
  p.on('pageerror',lambda e: failures.append(str(e)[:150]))
  p.on('response',lambda r:print(r.status,r.url.split('/api/')[-1][:80]) if '/api/' in r.url else None)
  p.goto('/app/analisis-catastral.html',wait_until='domcontentloaded')
  p.fill('#unified-references',refs,timeout=8000)
  p.click('#unified-process')
  try:
   p.wait_for_selector('#analysis-result' if mode=='finca' else '#lot-result',timeout=45000)
   p.wait_for_function("!document.querySelector('#unified-process').disabled",timeout=120000)
   print(p.locator('#unified-status').inner_text(),p.locator('#process-steps').inner_text()[:600])
   p.click('#buscar-testigos',timeout=8000)
   p.wait_for_selector('#testigos select',timeout=10000)
   print(mode,p.locator('#testigos').inner_text()[:750])
   with p.expect_download(timeout=12000) as dl:p.click('#testigos section button.primary')
   f='.git/check/'+mode+'.pdf'
   dl.value.save_as(f)
   doc=pdf.open(f)
   body=''.join(page.get_text() for page in doc)
   print(len(doc),body.count('Evidencia insuficiente'),body.count('UHV-'))
   assert 'ALMENDRO SECANO' in body and 'SHA-256' in body
   for i,page in enumerate(doc):page.get_pixmap(matrix=pdf.Matrix(.6,.6)).save(f+str(i)+'.png')
   assert body.count('Evidencia insuficiente')==(2 if mode=='finca' else 3)
   p.click('#testigos button:has-text("Cerrar")')
   p.click('#show-relief-3d')
   p.wait_for_function("document.querySelector('#cesium-container canvas') || document.querySelector('#relief-3d-notice').textContent.trim()",timeout=25000)
   p.wait_for_timeout(2200)
   print('Canvas',p.locator('#cesium-container canvas:visible').count(),p.locator('#relief-3d-status').inner_text())
   assert p.locator('#cesium-container canvas:visible').count() == 1
   assert ('1 parcela' if mode=='finca' else '2 parcela') in p.locator('#relief-3d-status').inner_text()
   p.screenshot(path='.git/check/'+mode+'-visor.png')
   print('3D',p.locator('#relief-3d-notice').inner_text()[:100])
   p.click('#show-map-2d')
   p.wait_for_selector('#parcel-map .leaflet-map-pane',state='attached')
   assert p.locator('#parcel-map').is_visible()
   with p.expect_download(timeout=90000) as report:
    p.click('#generate-analysis-report' if mode=='finca' else '#generate-lot-report')
   output='.git/check/dossier-'+mode+'.pdf'
   report.value.save_as(output)
   print('Dossier',mode,len(pdf.open(output)))
  except Exception as e:
   failures.append(mode)
   print(str(e)[:260],p.locator('#testigos').inner_text(timeout=1200)[:200],p.locator('#unified-status').inner_text())
  p.close()
 b.close()
 assert not failures,failures
