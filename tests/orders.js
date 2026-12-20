import { launchBrowser } from './browser.js'
import { verifyDestination } from './destination.js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openProposal, proposalRoom } from './host/proposal.js'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const host=await proposalRoom()
const root=host.baseUrl
const folder=process.env.EVIDENCE || 'evidence/pedidos'
mkdirSync(folder,{recursive:true})
const report={styles:[],errors:[]}
const capture=process.env.RECORD==='1'
const viewport={width:1536,height:900}
let browser,page
try {
  browser=await launchBrowser()
  await verifyDestination(browser)
  report.localCheckoutFields=true
  const context=await browser.newContext({viewport,locale:'es-CL',
    timezoneId:'America/Santiago',reducedMotion:capture?'no-preference':'reduce',
    recordVideo:capture?{dir:host.dataDir,size:viewport}:undefined})
  page=await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('console',m=>{if (m.type()==='error') report.errors.push(m.text())})
  page.on('response',r=>{
    if (r.url().startsWith(root+'/api/') && r.status()>=400) report.errors.push([r.status(),r.url()])
  })
  const images=new Map()
  await page.route('**/*',route=>{
    const request=route.request()
    if(request.url().startsWith(root+'/'))return route.continue()
    if(request.resourceType()==='image' && images.has(request.url()))
      return route.fulfill({path:images.get(request.url()),contentType:'image/webp'})
    report.errors.push(request.url())
    return route.abort()
  })
  const button=action=>page.locator('[data-action="'+action+'"]')
  const click=async action=>{
    if (capture) {
      await button(action).hover()
      await page.waitForTimeout(560)
    }
    await button(action).click()
  }
  const shot=async key=>{
    await page.waitForTimeout(capture?2300:600)
    await sharp(await page.screenshot()).webp({quality:93}).toFile(join(folder,key+'.webp'))
  }
  const {id,unit,other,api,read,draft}=await openProposal(page,root)
  const control=await api(other.id)
  assert.ok(draft.market)
  // Usar las fotos del catálogo local sin depender de las tiendas en línea.
  for(const item of draft.catalog)if(item.image)
    images.set(new URL(item.image,root).href,join('public','atelier','piezas',item.sku+'.webp'))
  const money=value=>'$'+value.toLocaleString('es-CL')
  const responseFor=type=>page.waitForResponse(r=>r.url()===root+'/api/'+id &&
    r.request().method()==='POST' && r.request().postDataJSON().type===type && r.ok())
  const refresh=responseFor('refresh')
  await click('refresh')
  const refreshed=await (await refresh).json()
  assert.equal(refreshed.version,draft.version+1)
  report.verified=refreshed.catalog.filter(p=>p.status==='listed').length
  report.catalog=refreshed.catalog.length
  assert.equal(report.verified,report.catalog)
  // Cada elección se guarda en la misma propuesta y mantiene el selector abierto.
  let version=refreshed.version
  for (const name of ['natural','clay','olive','natural']) {
    const saved=responseFor('configure')
    await click('sample:'+name)
    const state=await (await saved).json()
    version++
    assert.equal(state.version,version)
    assert.equal(state.settings.style,name)
    await page.locator('[data-action="sample:'+name+'"][aria-pressed=true]').waitFor()
    const total=await page.locator('.sum strong').textContent()
    assert.equal(total,money(state.quote.total))
    report.styles.push({name,total})
    await shot(name)
  }
  assert.equal(report.styles[0].total,money(refreshed.quote.total))
  assert.equal(report.styles[0].total,report.styles.at(-1).total)
  await click('edit')
  const district=page.locator('input[name=district]')
  const preview=responseFor('preview')
  await district.fill('concon')
  assert.equal((await (await preview).json()).settings.district,'Concón')
  await district.fill('Las Condes')
  await page.locator('select[name=priority]').selectOption('near')
  await page.locator('.preview-price').waitFor()
  await shot('preferencias')
  await page.locator('form#request button[type=submit]').click()
  await page.locator('.quote').waitFor()
  const chosen=await read()
  report.initialSubtotal=chosen.quote.total
  assert.equal(chosen.settings.district,'Las Condes')
  assert.equal(chosen.settings.priority,'near')
  assert.equal(chosen.settings.work,false)
  assert.equal(chosen.quote.units,13)
  await click('review')
  const groups=page.locator('details.order-group')
  await groups.first().waitFor()
  const bySeller=await groups.evaluateAll(rows=>rows.map(row=>({
    seller:row.dataset.seller,skus:[...row.querySelectorAll('.order-item')].map(item=>item.dataset.sku),
    total:row.querySelector('summary strong').textContent
  })))
  assert.deepEqual(bySeller,chosen.quote.schedule.map(g=>({seller:g.seller,skus:g.skus,total:money(g.subtotal)})))
  const store=page.locator('details.order-group:has([data-action="pick:sofa"])')
  await store.locator(':scope > summary').click()
  await store.locator('.order-item').first().waitFor()
  await shot('vendedor')
  if(!capture){
    await click('pick:sofa')
    await page.locator('.quote-back').click()
    await store.locator('.order-item').first().waitFor()
    assert.ok(await store.evaluate(el=>el.open))
    assert.ok(await page.locator('[data-action="pick:sofa"]').evaluate(el=>document.activeElement===el))
  }
  await click('pick:sofa')
  if (capture) await page.waitForTimeout(1500)
  const next=chosen.catalog.find(p=>p.kind==='sofa' && p.styles.includes('clay') &&
    p.status==='listed' && p.sku!==chosen.settings.choices.sofa)
  assert.ok(next)
  await click('compare:'+next.sku)
  await page.locator('.product-title').filter({hasText:next.name}).waitFor()
  assert.equal(await page.locator('.product-thumb').getAttribute('href'),next.url)
  await page.locator('.product-thumb img').evaluate(img=>img.decode())
  await shot('alternativa')
  await click('accept')
  await page.locator('.quote').waitFor()
  const revised=await read()
  assert.equal(revised.settings.choices.sofa,next.sku)
  assert.notEqual(revised.quote.total,chosen.quote.total)
  assert.ok((await page.locator('canvas[aria-description]').first().getAttribute('aria-description')).includes('('+next.sku+')'))
  await shot('cambio')
  await click('review')
  await shot('cotizacion')
  await click('prepare')
  await page.locator('.order-code').first().waitFor({state:'attached'})
  assert.equal(await page.locator('.order-code').count(),revised.quote.schedule.length)
  await page.locator('.store-carts [data-cart=start]').waitFor({timeout:4000})
  assert.equal(await page.locator('iframe,.provider-link').count(),0)
  assert.equal(await page.locator('.shipping-address').isVisible(),false)
  const done=await read()
  assert.ok(done.prepared && !done.approved)
  const scene=await page.locator('canvas[aria-description]').first().getAttribute('aria-description')
  for (const line of done.quote.lines) assert.equal(scene.split('('+line.sku+')').length-1,line.qty,line.sku)
  assert.equal(done.quote.total,done.prepared.orders.reduce((sum,o)=>sum+o.subtotal,0))
  const links=await page.locator('.order-item a').evaluateAll(nodes=>nodes.map(n=>n.href))
  assert.deepEqual(links.sort(),done.quote.lines.map(l=>done.catalog.find(i=>i.sku===l.sku).url).sort())
  assert.ok(done.prepared.orders.every(o=>!o.reference))
  report.orders=done.prepared.orders
  report.subtotal=done.quote.total
  assert.doesNotMatch(await page.locator('#app').innerText(),/Simulación|simulados|Autorizada|recibidos|Instalación estimada/i)
  await shot('pedidos')
  await page.reload()
  await page.locator('.order-code').first().waitFor({state:'attached'})
  const [pdf]=await Promise.all([page.waitForEvent('download'),click('print')])
  assert.match(pdf.suggestedFilename(),/Olivo-604.*\.pdf$/)
  await pdf.saveAs(join(folder,'Olivo-604.pdf'))
  await page.setViewportSize({width:390,height:844})
  await shot('movil')
  assert.ok(await page.locator('aside').evaluate(a=>a.scrollWidth<=a.clientWidth+1))
  await page.locator('details.order-group>summary').first().click()
  const fees=page.locator('details.order-fees').first()
  await fees.locator('summary').click()
  assert.ok(await fees.locator('input[name=delivery]').evaluate(el=>!el.value && !el.checkValidity()))
  await fees.locator('input[name=delivery]').fill('$19.990')
  await fees.locator('input[name=assembly]').fill('0')
  assert.equal(await fees.locator('input[name=delivery]').inputValue(),'19.990')
  assert.equal(await fees.locator('output').innerText(),'$'+(done.prepared.orders[0].subtotal+19990).toLocaleString('es-CL'))
  await shot('costos')
  await fees.locator('input[name=delivery]').fill('-500')
  assert.equal(await fees.locator('output').innerText(),'Por completar')
  assert.ok(await fees.locator('input[name=delivery]').evaluate(el=>!el.checkValidity()))
  assert.equal(await page.locator('.order-total').count(),0)
  await fees.locator('summary').click()
  await click('reopen')
  await page.locator('[data-action=prepare]').waitFor()
  assert.equal((await read()).prepared,null)
  await page.setViewportSize({width:1536,height:900})
  // La sala recibe un cambio de disponibilidad sin abrir un panel de proveedor.
  const reopened=await read()
  const start=Date.now()
  await api(id,{type:'exclude',sku:next.sku,version:reopened.version})
  await button('accept').waitFor()
  report.replacementMs=Date.now()-start
  await shot('imprevisto')
  await click('accept')
  await page.locator('.quote').waitFor()
  const fixed=await read()
  assert.ok(fixed.quote.feasible)
  assert.notEqual(fixed.settings.choices.sofa,next.sku)
  assert.equal(fixed.catalog.find(i=>i.sku===next.sku).availability,'listed')
  report.replacement={sku:fixed.settings.choices.sofa,subtotal:fixed.quote.total}
  await click('review')
  await page.locator('.omitted summary').click()
  await click('restore:'+next.sku)
  await page.locator('.omitted').waitFor({state:'detached'})
  assert.deepEqual((await read()).excluded,[])
  assert.deepEqual(await api(other.id),control)
  const summary=(await api('sales')).sales.find(s=>s.id===id)
  assert.equal(summary.unitId,unit.id)
  assert.equal(summary.saved.total,fixed.quote.total)
  assert.deepEqual(report.errors,[])
  if (capture) {
    await page.waitForTimeout(2000)
    const video=page.video()
    await context.close()
    await video.saveAs(join(folder,'pedidos.webm'))
  }
} catch(error) {
  if(page && !page.isClosed())await page.screenshot({path:join(folder,'error.png')})
  throw error
} finally {
  console.log(JSON.stringify(report,null,2))
  writeFileSync(join(folder,'prueba.json'),JSON.stringify(report,null,2))
  await browser?.close()
  await host.close()
}
