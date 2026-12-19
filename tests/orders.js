import { launchBrowser } from './browser.js'
import { verifyDestination } from './destination.js'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import sharp from 'sharp'

process.env.HABITA_DATA = mkdtempSync(join(tmpdir(),'habita-market-'))
process.env.PORT='0'
delete process.env.OPENAI_API_KEY
delete process.env.HABITA_ENSAYO
const {server}=await import('../server.js')
if (!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/pedidos'
mkdirSync(folder,{recursive:true})
const report={styles:[],errors:[],images:[]}
const capture=process.env.RECORD==='1'
const viewport={width:1536,height:900}
let browser
try {
  browser=await launchBrowser()
  await verifyDestination(browser)
  report.localCheckoutFields=true
  const context=await browser.newContext({viewport,locale:'es-CL',
    timezoneId:'America/Santiago',reducedMotion:capture?'no-preference':'reduce',
    recordVideo:capture?{dir:process.env.HABITA_DATA,size:viewport}:undefined})
  const page=await context.newPage()
  page.setDefaultTimeout(35000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('console',m=>{if (m.type()==='error') report.errors.push(m.text())})
  page.on('response',r=>{if (!r.url().startsWith(root+'/')) report.images.push([r.status(),r.url()])})
  await page.route('**/*',route=>{
    const r=route.request()
    if (r.url().startsWith(root+'/') || r.resourceType()==='image' && r.method()==='GET' &&
      ['www.ikea.com','www.rosen.cl','media.falabella.com','electroluxcl.vtexassets.com'].includes(new URL(r.url()).hostname))
      return route.continue()
    report.errors.push(r.url())
    return route.abort()
  })
  const buyer=page.frameLocator('#home')
  const vendor=page.frameLocator('#vendor')
  const button=(a,frame=buyer)=>frame.locator('[data-action="'+a+'"]').first()
  const click=async(a,frame)=>{
    if (capture) {
      await button(a,frame).hover()
      await page.waitForTimeout(560)
    }
    await button(a,frame).click()
  }
  const shot=async key=>{
    await page.waitForTimeout(capture?2300:600)
    await sharp(await page.screenshot()).webp({quality:93}).toFile(join(folder,key+'.webp'))
  }
  await page.goto(root+'/duo.html?vista=3d')
  await buyer.locator('.opening').waitFor()
  const session=new URL(page.url()).searchParams.get('s')
  const read=()=>fetch(root+'/api/'+session).then(r=>r.json())
  const current=await read()
  assert.equal(current.market,true)
  assert.match(await page.locator('#home').getAttribute('src'),/vista=3d/)
  // El estilo inicial ya aparece seleccionado aunque la consulta de las
  // tiendas siga en curso. Comparamos los cuatro estilos con el mismo catálogo.
  if (current.version===1 && await button('refresh').isEnabled()) await click('refresh')
  await buyer.locator('.check-price:enabled').waitFor({timeout:90000})
  const refreshed=await read()
  assert.ok(refreshed.version>1)
  report.verified=refreshed.catalog.filter(p=>p.status==='listed').length
  report.catalog=refreshed.catalog.length
  for (const name of ['natural','clay','olive','natural']) {
    await click('sample:'+name)
    await buyer.locator('[data-action="sample:'+name+'"][aria-pressed=true]').waitFor()
    const total=await buyer.locator('.sum strong').textContent()
    report.styles.push({name,total})
    await shot(name)
  }
  assert.equal((await read()).version,refreshed.version)
  assert.equal(report.styles[0].total,'$'+refreshed.quote.total.toLocaleString('es-CL'))
  assert.equal(report.styles[0].total,report.styles.at(-1).total)
  await click('edit')
  const district=buyer.locator('input[name=district]')
  await district.fill('concon')
  await buyer.locator('.preview-price').filter({hasText:'Concón'}).waitFor()
  await district.fill('Las Condes')
  await buyer.locator('select[name=priority]').selectOption('near')
  await buyer.locator('input[name=work]').check()
  await buyer.locator('.preview-price').waitFor()
  await shot('preferencias')
  await buyer.locator('form#request button[type=submit]').click()
  await buyer.locator('.quote').waitFor()
  await vendor.locator('.order-item').first().waitFor()
  const chosen=await read()
  report.initialSubtotal=chosen.quote.total
  assert.equal(chosen.settings.district,'Las Condes')
  assert.equal(chosen.settings.priority,'near')
  assert.equal(chosen.quote.units,15)
  const sellers=vendor.locator('[name=seller]')
  await sellers.selectOption('Rosen Chile')
  assert.equal(await vendor.locator('.order-group:visible').count(),1)
  assert.equal(await vendor.locator('.order-item:visible').count(),1)
  await shot('vendedor')
  await sellers.selectOption('')
  assert.equal(await vendor.locator('.order-group:visible').count(),chosen.quote.schedule.length)
  if (capture) await page.waitForTimeout(1800)
  await click('review')
  const store=buyer.locator('details.order-group:has([data-action="pick:sofa"])')
  await store.locator(':scope > summary').click()
  await store.locator('.order-item').first().waitFor()
  if(!capture){
    await click('pick:sofa')
    await buyer.locator('.quote-back').click()
    await store.locator('.order-item').first().waitFor()
    assert.ok(await store.evaluate(el=>el.open))
    assert.ok(await buyer.locator('[data-action="pick:sofa"]').evaluate(el=>document.activeElement===el))
  }
  await click('pick:sofa')
  if (capture) await page.waitForTimeout(1500)
  const next=chosen.catalog.find(p=>p.kind==='sofa'&&p.styles.includes('clay')&&p.status==='listed'&&p.sku!==chosen.settings.choices.sofa)
  await click('compare:'+next.sku)
  await buyer.locator('.product-thumb img').evaluate(img=>img.decode())
  await shot('alternativa')
  await click('accept')
  await buyer.locator('.quote').waitFor()
  const revised=await read()
  assert.equal(revised.settings.choices.sofa,next.sku)
  assert.notEqual(revised.quote.total,chosen.quote.total)
  await vendor.getByText('SKU '+next.sku,{exact:false}).first().waitFor()
  await shot('cambio')
  await click('review')
  await shot('cotizacion')
  await click('prepare')
  await buyer.locator('.order-code').first().waitFor({state:'attached'})
  await vendor.locator('.order-code').first().waitFor()
  await buyer.locator('.store-carts [data-cart=start]').waitFor({timeout:4000})
  assert.equal(await vendor.locator('.store-carts,.shipping-address').count(),0)
  assert.equal(await buyer.locator('.shipping-address').isVisible(),false)
  const done=await read()
  assert.ok(done.prepared && !done.approved)
  const scene=await buyer.locator('canvas[aria-description]').first().getAttribute('aria-description')
  for (const line of done.quote.lines) assert.equal(scene.split('('+line.sku+')').length-1,line.qty,line.sku)
  assert.equal(done.quote.total,done.prepared.orders.reduce((sum,o)=>sum+o.subtotal,0))
  const links=await buyer.locator('.order-item a').evaluateAll(nodes=>nodes.map(n=>n.href))
  assert.deepEqual(links.sort(),done.quote.lines.map(l=>done.catalog.find(i=>i.sku===l.sku).url).sort())
  assert.ok(done.prepared.orders.every(o=>!o.reference))
  report.orders=done.prepared.orders
  report.subtotal=done.quote.total
  assert.doesNotMatch(await buyer.locator('#app').innerText(),/Simulación|simulados|Autorizada|recibidos|Instalación estimada/i)
  await shot('pedidos')
  await page.goto(root+'/?s='+session)
  await page.locator('.order-code').first().waitFor({state:'attached'})
  await page.pdf({path:join(folder,'Olivo-604.pdf'),format:'A4',preferCSSPageSize:true})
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
  await click('reopen',page)
  await page.locator('[data-action=prepare]').waitFor()
  assert.equal((await read()).prepared,null)
  await page.setViewportSize({width:1536,height:900})
  await page.goto(root+'/duo.html?s='+session)
  await buyer.locator('.quote').waitFor()
  const start=Date.now()
  await click('exclude:'+next.sku,vendor)
  await button('accept').waitFor()
  report.replacementMs=Date.now()-start
  await shot('imprevisto')
  await click('accept')
  await buyer.locator('.quote').waitFor()
  const fixed=await read()
  assert.ok(fixed.quote.feasible)
  assert.notEqual(fixed.settings.choices.sofa,next.sku)
  assert.equal(fixed.catalog.find(i=>i.sku===next.sku).availability,'listed')
  report.replacement={sku:fixed.settings.choices.sofa,subtotal:fixed.quote.total}
  await vendor.locator('.omitted summary').click()
  await click('restore:'+next.sku,vendor)
  await vendor.locator('.omitted').waitFor({state:'detached'})
  assert.deepEqual((await read()).excluded,[])
  assert.deepEqual(report.errors,[])
  if (capture) {
    await page.waitForTimeout(2000)
    const video=page.video()
    await context.close()
    await video.saveAs(join(folder,'pedidos.webm'))
  }
} finally {
  console.log(JSON.stringify(report,null,2))
  writeFileSync(join(folder,'prueba.json'),JSON.stringify(report,null,2))
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
