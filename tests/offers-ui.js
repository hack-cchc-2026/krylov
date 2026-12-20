// Prueba de pantalla de offers con el navegador real, el portafolio, las visitas y la tienda REALES
// (envuelta con los precios de ensayo, UF fija de $40.000 «solo ensayo»). El host de la página es
// el v1 local de tests/offers/host-page.js: no programa respuestas del producto.
//   BROWSER_PATH=<chromium> node tests/offers-ui.js        (capturas en evidence/offers)
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import sharp from 'sharp'
import {launchBrowser} from './browser.js'
import {startHost,call} from './offers/host.js'
import {step,forbidden,seed604,saveVisit} from './offers/journey.js'
import {ownedChair,externalDesk,termsOf,referenceOf,SERVICES_CLP} from './offers/fixtures.js'

const dir=process.env.EVIDENCE || 'evidence/offers'
mkdirSync(dir,{recursive:true})
const host=await startHost()
const errors=[],screens=[]
let browser,page
try {
  browser=await launchBrowser()
  page=await browser.newPage({viewport:{width:1280,height:900},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(20000)
  page.on('pageerror',e=>errors.push(e.message))
  // Las respuestas 409 (borrador sin guardar) y 403 (vista interna para un comprador) las provoca la prueba.
  // El favicon no existe en el host de prueba. Cualquier otro error HTTP o de consola es un fallo.
  const expected=[]
  page.on('response',r=>{
    if(r.status()<400)return
    const known=r.url().endsWith('/favicon.ico') || r.status()===409 && r.url().endsWith('/offers/proposal') ||
      r.status()===403 && r.url().endsWith('/offers/internal')
    if(known)expected.push(r.url())
    else errors.push(r.status()+' '+r.url())
  })
  page.on('console',m=>{if(m.type()==='error' && !/Failed to load resource/.test(m.text()))errors.push(m.text())})
  page.on('requestfailed',r=>errors.push('falló '+r.url()))

  const panel=page.locator('.offers')
  const total=()=>panel.locator('[data-field=total]')
  const units=()=>panel.locator('[data-field=units]')
  const text=async selector=>(await panel.locator(selector).innerText()).replace(/\s+/g,' ')
  const shot=async name=>{
    await page.evaluate(async()=>{
      await document.fonts.ready
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    })
    const width=page.viewportSize().width
    const file=name+'-'+width+'.webp'
    await sharp(await page.screenshot({fullPage:true})).webp({quality:90}).toFile(join(dir,file))
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+1)
    assert.equal(overflow,false,file+' · desborde horizontal')
    screens.push(file)
  }
  // Espera a que el panel refleje el total pedido (el cálculo es asíncrono).
  const expectTotal=async clp=>{
    await page.waitForFunction(value=>document.querySelector('.offers [data-field=total]')?.getAttribute('data-clp')===value,String(clp))
  }
  const setTerms=async terms=>{
    const current=(await call(host.baseUrl,'/api/visits/'+ids.saleId+'/offers/terms')).body.terms
    const result=await call(host.baseUrl,'/api/visits/'+ids.saleId+'/offers/terms',{method:'PUT',body:{version:current.termsVersion,...terms}})
    assert.equal(result.status,200,JSON.stringify(result.body))
  }

  // 1. El 604 completo: 15 piezas, $2.140.000 más $80.000 = 55,5 UF.
  const ids=await step('open604',{page,baseUrl:host.baseUrl,dataDir:host.dataDir})
  await expectTotal(2220000)
  assert.equal(await units().getAttribute('data-value'),'15')
  assert.match(await text('[data-field=total]'),/\$2\.220\.000/)
  assert.match(await text('[data-field=uf]'),/55,5 UF/)
  assert.match(await text('[data-field=uf]'),/\$40\.000/,'la UF se muestra con su valor')
  assert.equal(await panel.locator('[data-field=price-status]').getAttribute('data-status'),'verified')
  assert.match(await text('[data-field=price-status]'),/Total verificado/)
  assert.equal(await panel.locator('[data-action=approve]').isDisabled(),true,'sin propuesta no se aprueba')
  assert.equal(await panel.locator('[data-action=order]').isDisabled(),true)
  await shot('01-604-completo')

  // 2. La silla propia sustituye una de $60.000: 14 por comprar, 54 UF.
  await page.evaluate(item=>window.__scene.customItems([item]),ownedChair)
  await expectTotal(2160000)
  assert.equal(await units().getAttribute('data-value'),'14')
  assert.match(await text('[data-field=uf]'),/54 UF/)
  assert.match(await text('[data-field=owned]'),/no se cobran/)
  await shot('02-silla-propia')

  // 3. Escritorio externo de $140.000 sin despacho: el total pasa a «Por confirmar».
  await page.evaluate(items=>window.__scene.customItems(items),[ownedChair,externalDesk()])
  await page.waitForFunction(()=>document.querySelector('.offers [data-field=total]')?.getAttribute('data-clp')==='')
  assert.match(await text('[data-field=total]'),/Por confirmar/)
  assert.match(await text('[data-field=known]'),/\$2\.220\.000/)
  assert.match(await text('[data-field=pending]'),/Despacho de la pieza externa \(escritorio\) por confirmar/)
  assert.equal(await panel.locator('[data-field=price-status]').getAttribute('data-status'),'provisional')
  assert.equal(await panel.locator('[data-action=approve]').isDisabled(),true)
  // Un borrador sin guardar no se puede proponer: el servidor lo dice y el panel lo muestra.
  await panel.locator('[data-action=save]').click()
  await panel.locator('[data-field=error]').waitFor()
  assert.match(await text('[data-field=error]'),/sin guardar/)
  await shot('03-escritorio-externo-pendiente')

  // 4. Restaurar solo el escritorio: vuelve a 54 UF y conserva la silla.
  await page.evaluate(item=>window.__scene.customItems([item]),ownedChair)
  await expectTotal(2160000)
  assert.equal(await panel.locator('[data-field=error]').count(),0,'el error se limpia al cambiar la escena')
  assert.equal(await units().getAttribute('data-value'),'14')
  assert.equal(await panel.locator('[data-field=owned]').count(),1)

  // 5. Promoción: una referencia que incluye la silla propia no equivale; sin la silla, ahorra 6 UF.
  await page.evaluate(item=>window.__scene.customItems([item]),ownedChair)
  await expectTotal(2160000)
  assert.match(await text('[data-field=promotion]'),/Sin evidencia/)
  assert.match(await text('[data-field=promotion]'),/no equivale/)
  await setTerms(termsOf({reference:referenceOf(['office'])}))
  await page.evaluate(item=>window.__scene.customItems([item]),ownedChair)
  await panel.locator('[data-field=promotion] strong',{hasText:'Ahorro de 6 UF'}).waitFor()
  assert.match(await text('[data-field=promotion]'),/Cotización comparable/)
  await shot('04-promocion')

  // 6. Crédito hipotético: +54 UF → 0,30 al mes y 90,04 UF.
  assert.equal(await panel.locator('[data-field=credit-input]').inputValue(),'54')
  assert.match(await text('[data-field=credit-result]'),/0,30\d* UF al mes/)
  assert.match(await text('[data-field=credit-result]'),/90,04\d* UF/)
  assert.match(await text('[data-field=credit-note]'),/Hipotético, sujeto a evaluación del banco\. 4,5 % nominal anual, 300 cuotas/)
  assert.doesNotMatch(await panel.innerText(),/BancoEstado/i)
  await panel.locator('[data-field=credit-input]').fill('10')
  await page.waitForFunction(()=>/0,055\d* UF al mes/.test(document.querySelector('.offers [data-field=credit-result]')?.textContent ?? ''))
  // Una respuesta nueva no borra lo que el comprador escribe.
  assert.equal(await panel.locator('[data-field=credit-input]').inputValue(),'10')

  // 7. Guardar la visita como el visor y proponer. Tocar la escena después invalida la propuesta.
  await page.evaluate(()=>window.__scene.save())
  await page.waitForFunction(()=>window.__host.read().patch && Object.keys(window.__host.read().patch).length===0)
  await panel.locator('[data-action=save]:not([disabled])').click()
  await panel.locator('[data-field=proposal][data-status=saved]').waitFor()
  await panel.locator('[data-action=approve]:not([disabled])').waitFor()
  await page.evaluate(()=>window.__scene.customItems(window.__host.read().state.settings.customItems))
  await panel.locator('[data-field=proposal][data-status=stale]').waitFor()
  assert.equal(await panel.locator('[data-action=approve]').isDisabled(),true,'una propuesta que ya no coincide no se aprueba')
  await shot('05-propuesta-obsoleta')

  // 8. El recorrido compartido: total de la pantalla = recálculo, doble clic = una sola orden.
  const result=await step('checkOrder',{page,baseUrl:host.baseUrl,dataDir:host.dataDir,saleId:ids.saleId,unitId:ids.unitId})
  assert.equal(result.units,14)
  assert.equal(result.totalClp,2080000+SERVICES_CLP,'catálogo sin la silla propia más servicios')
  assert.equal(host.offers.read(ids.saleId).history.filter(h=>h.type==='order').length,1,'doble clic: una sola orden')
  assert.match(await text('[data-field=order]'),/Orden de prueba PRUEBA-/)
  assert.match(await text('[data-field=order]'),/no enviada a ninguna tienda/)
  assert.equal(await panel.locator('[data-action=order]').isDisabled(),true)
  await shot('06-orden-de-prueba')

  // 9. Impresión: el resumen sale en PDF con la nota informativa y sin datos internos.
  const pdf=await page.pdf({format:'A4',printBackground:true})
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc=await getDocument({data:new Uint8Array(pdf),useSystemFonts:true,verbosity:0}).promise
  let printed=''
  for(let n=1;n<=doc.numPages;n++)printed+=(await (await doc.getPage(n)).getTextContent()).items.map(i=>i.str).join(' ')+' '
  assert.match(printed,/Propuesta de equipamiento/)
  assert.match(printed,/\$2\.160\.000/)
  assert.match(printed,/no califica tributariamente el arriendo/)
  assert.match(printed,/Res\. Ex\. SII/)
  assert.match(printed,/Orden de prueba PRUEBA-/)
  assert.doesNotMatch(printed,/Tu propuesta|Imprimir resumen|Vista interna/,'al imprimir solo sale la hoja de la propuesta')
  assert.doesNotMatch(printed,forbidden,'el PDF no contiene datos internos')
  assert.doesNotMatch(printed,/comisi|margen|costo variable|cobrado/i)

  // 10. Voz: readQuote y simulateCredit con los mismos argumentos que los reales.
  const voice=await page.evaluate(async()=>({
    quote:await window.__offers.run('readQuote',{}),
    credit:await window.__offers.run('simulateCredit',{extraUf:54}),
    unknown:await window.__offers.run('issueOrder',{}),
    extraArg:await window.__offers.run('readQuote',{foo:true}),
    badCredit:await window.__offers.run('simulateCredit',{extraUf:-3}),
    extraCredit:await window.__offers.run('simulateCredit',{extraUf:5,months:12})
  }))
  assert.equal(voice.quote.ok,true)
  assert.deepEqual(Object.keys(voice.quote.data).sort(),['knownClp','pending','totalClp','ufClp','ufDate','units'])
  assert.equal(voice.quote.data.totalClp,2160000)
  assert.equal(voice.quote.data.units,14)
  assert.equal(voice.quote.data.ufClp,40000)
  assert.equal(Math.round(voice.credit.data.monthlyDeltaUf*100)/100,0.3)
  assert.equal(Math.round(voice.credit.data.totalDeltaUf*100)/100,90.04)
  for(const key of ['unknown','extraArg','badCredit','extraCredit'])assert.equal(voice[key].ok,false,key)
  assert.doesNotMatch(JSON.stringify(voice),forbidden)

  // 11. Vista interna: aparte del panel del comprador, con margen y cobro real.
  assert.equal(await page.locator('.offers-internal').count(),0,'no se carga hasta que el ejecutivo la pide')
  await panel.locator('[data-action=internal]').click()
  const internal=page.locator('.offers-internal')
  await internal.locator('[data-field=internal-contribution]').waitFor()
  assert.match(await internal.locator('[data-field=internal-contribution]').innerText(),/3 UF/)
  assert.match(await internal.locator('[data-field=internal-commission]').innerText(),/4 UF/)
  assert.match(await internal.locator('[data-field=internal-collected]').innerText(),/0 UF/,'lo cobrado de verdad parte en cero')
  assert.equal(await panel.locator('.offers-internal').count(),0,'la vista interna no vive dentro del panel del comprador')
  await shot('07-vista-interna')
  await internal.locator('[data-action=internal-close]').click()
  await page.waitForFunction(()=>!document.querySelector('.offers-internal'))
  assert.doesNotMatch(await panel.innerText(),forbidden,'el panel del comprador no filtra datos internos')

  // 12. Un comprador (rol distinto de staff) no abre la vista interna.
  await page.route('**/offers/internal',route=>route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({error:'Esta información es interna.'})}))
  await panel.locator('[data-action=internal]').click()
  await page.locator('.offers-internal [data-field=internal-error]').waitFor()
  assert.match(await page.locator('.offers-internal').innerText(),/Esta información es interna/)
  assert.doesNotMatch(await page.locator('.offers-internal').innerText(),/Contribución proyectada/)
  await page.locator('.offers-internal [data-action=internal-close]').click()
  await page.unroute('**/offers/internal')

  // 13. Teléfono: sin desborde y con las acciones a la vista.
  await page.setViewportSize({width:390,height:844})
  await shot('08-telefono')
  await page.setViewportSize({width:1280,height:900})

  // 14. destroy() deja la página como estaba.
  await page.evaluate(()=>window.__offers.destroy())
  const left=await page.evaluate(()=>({panel:document.querySelectorAll('.offers').length,print:document.querySelectorAll('.offers-print').length,
    css:document.querySelectorAll('#offers-styles').length,printing:document.documentElement.classList.contains('offers-printing')}))
  assert.deepEqual(left,{panel:0,print:0,css:0,printing:false})
  const after=await page.evaluate(()=>window.__offers.run('readQuote',{}))
  assert.equal(after.ok,false,'después de destroy ya no responde')

  // 15. Con la tienda sin envolver cada dormitorio conserva el nombre y
  // precio de su cama. El total incluye una sola vez los cargos por tienda.
  const plain=await startHost({fixtures:false})
  try {
    const {saleId}=await seed604(plain.baseUrl,{historical:false})
    const state=await saveVisit(plain.baseUrl,saleId)
    await page.goto(plain.baseUrl+'/?s='+saleId)
    await expectTotal(state.quote.total+SERVICES_CLP)
    assert.equal(await units().getAttribute('data-value'),'17')
    assert.match(await text('[data-field=promotion]'),/Solo la referencia incluye lavadora/)
    await panel.locator('.offers-detail summary').click()
    const beds=state.placements.filter(item=>item.kind==='bed')
    assert.equal(beds.length,2)
    for(const bed of beds) {
      const sku=bed.sku ?? state.settings.choices.bed
      const item=state.catalog.find(p=>p.sku===sku)
      const row=panel.locator('[data-position="'+bed.id+'"] td')
      assert.deepEqual(await row.allTextContents(),[item.name,'$'+item.price.toLocaleString('es-CL')])
    }
    await shot('09-camas-por-dormitorio')
    await page.setViewportSize({width:390,height:844})
    await shot('10-camas-movil')
  } finally {await plain.close()}

  assert.deepEqual(errors,[],'errores de la página: '+errors.join(' | '))
  assert.equal(expected.filter(u=>u.endsWith('/offers/proposal')).length,1)
  console.log(JSON.stringify({ok:true,screens,order:result},null,2))
} catch(error) {
  if(page)await page.screenshot({path:join(dir,'fallo.png'),fullPage:true}).catch(()=>{})
  console.error(error)
  process.exitCode=1
} finally {
  await browser?.close()
  await host.close()
}
