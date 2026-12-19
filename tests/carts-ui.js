// Prueba optativa en un equipo de escritorio. Abre las mismas ventanas de
// invitado que el comprador y las cierra sin comenzar el pago.
import { launchBrowser } from './browser.js'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import sharp from 'sharp'
process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-local-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
const {server}=await import('../server.js')
if(!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const url='http://127.0.0.1:'+server.address().port
const dir=process.env.EVIDENCE || 'evidence/transaccion'
mkdirSync(dir,{recursive:true})
let browser
try{
  browser=await launchBrowser()
  const page=await browser.newPage({viewport:{width:1536,height:900},locale:'es-CL',reducedMotion:'reduce'})
  const errors=[]
  const shot=async name=>sharp(await page.screenshot()).webp({quality:93}).toFile(join(dir,name+'.webp'))
  page.on('pageerror',err=>errors.push(err.message))
  const buyer=page.frameLocator('#home')
  const vendor=page.frameLocator('#vendor')
  const click=key=>buyer.locator('[data-action="'+key+'"]').first().click()
  await page.goto(url+'/duo.html?vista=planta')
  await buyer.locator('[data-action="lens:home"][aria-pressed=true]').waitFor()
  const session=new URL(page.url()).searchParams.get('s')
  const read=()=>fetch(url+'/api/'+session).then(r=>r.json())
  const initial=await read()
  if (initial.version===1 && initial.catalog.some(p=>p.status==='unknown' || Date.now()-Date.parse(p.checkedAt)>3600000)) {
    await buyer.locator('.check-price:enabled').waitFor({timeout:90000})
    assert.ok((await read()).version>1)
  }
  await click('start')
  await click('review')
  await click('prepare')
  await buyer.locator('[data-cart=start]').waitFor({timeout:50000})
  assert.equal(await vendor.locator('[data-cart]').count(),0)
  await shot('abrir')
  const before=await read()
  const done=page.waitForResponse(async r=>{
    if(r.request().method()!=='POST' || r.request().postDataJSON()?.type!=='carts') return false
    const response=await r.json()
    return response.error || response.entries?.length && response.entries.every(e=>e.phase!=='loading')
  },{timeout:235000})
  await buyer.locator('[data-cart=start]').click()
  const report=await (await done).json()
  writeFileSync(join(dir,'panel.json'),JSON.stringify(report,null,2))
  console.log(report.entries?.map(e=>[e.supplier,e.phase,e.subtotal])||report.error)
  await page.waitForTimeout(500)
  await shot('carritos')
  assert.ok(report.entries?.length===3 && report.entries.every(e=>e.exact && e.subtotal))
  assert.equal(await buyer.locator('[data-cart=focus]').count(),3)
  await buyer.locator('summary').filter({hasText:'Despacho a tu dirección'}).click()
  await buyer.locator('.cart-address-actions').scrollIntoViewIfNeeded()
  await shot('despacho')
  assert.equal(await vendor.locator('.shipping-address').count(),0)
  await page.setViewportSize({width:390,height:844})
  await buyer.locator('.shipping-address').scrollIntoViewIfNeeded()
  await shot('despacho-movil')
  assert.ok(await buyer.locator('aside').evaluate(a=>a.scrollWidth<=a.clientWidth+1))
  // Comprobar el aislamiento sin enviar la dirección a ninguna tienda.
  const address='Calle de prueba'
  await buyer.locator('.shipping-address [name=street]').fill(address)
  await buyer.locator('.shipping-address [name=number]').fill('101')
  assert.ok(!JSON.stringify(await read()).includes(address))
  assert.ok(!await buyer.locator('body').evaluate((el,street)=>JSON.stringify(sessionStorage).includes(street),address))
  await page.reload()
  await buyer.locator('.basket').first().waitFor({timeout:12000})
  assert.equal(await buyer.locator('.basket').count(),3)
  assert.equal(await buyer.locator('.shipping-address [name=street]').inputValue(),'')
  assert.deepEqual(await read(),before)
  await page.setViewportSize({width:1536,height:900})
  const first=buyer.locator('.basket').first()
  await first.locator('summary').click()
  page.once('dialog',d=>d.message().includes('carritos abiertos')?d.accept():d.dismiss())
  await first.locator('[data-action="cartChange:sofa"]').click()
  await buyer.locator('[data-action^="compare:"]').first().waitFor({timeout:5000})
  assert.equal((await read()).prepared,null)
  await shot('alternativas')
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
