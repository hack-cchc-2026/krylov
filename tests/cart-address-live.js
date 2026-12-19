// Integración voluntaria, navegador y servidor reales. Solo se envía la dirección
// municipal a los dos carritos de línea blanca, sin identificación ni compra.
import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { mkdtempSync,mkdirSync,writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright-core'
import { launchBrowser } from './browser.js'
import { today,dayAfter } from '../engine/calendar.js'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-carrito-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const folder=process.env.EVIDENCE || 'evidence/carrito-domicilio'
mkdirSync(folder,{recursive:true})
const stores=[
  {supplier:'Mademsa',sku:'856904418',origin:'https://www.tiendamademsa.cl',channel:'5'},
  {supplier:'Electrolux',sku:'856904276',origin:'https://www.electrolux.cl',channel:'6'},
]
const report={checkedAt:new Date().toISOString(),errors:[],carts:[],deliveries:[],cleared:[]}
const {server}=await import('../server.js')
if(!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const origin='http://127.0.0.1:'+server.address().port
const url=origin+'/api/CARRO001'
const read=()=>fetch(url).then(r=>r.json())
async function act(type,patch){
  const {version}=await read()
  const r=await fetch(url,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({type,patch,version})})
  const s=await r.json()
  assert.ok(r.ok,s.error)
  return s
}

// Se observa el lanzamiento real de Chrome sin sustituir ninguna respuesta.
// Solo se desasocian direcciones en las sesiones creadas por este ensayo.
const launches=mock.method(chromium,'launch')
async function windowFor(shop) {
  const launch=launches.mock.calls.find(c=>c.arguments[0]?.headless===false)
  const b=await launch?.result
  return b?.contexts()[0]?.pages().find(tab=>tab.url()===shop.origin+'/checkout/#/cart')
}
async function clearAddress(shop) {
  const tab=await windowFor(shop)
  if(!tab) return
  const api=shop.origin+'/api/checkout/pub/orderForm',suffix='?sc='+shop.channel
  const cart=await (await tab.request.get(api+suffix,{maxRedirects:0})).json()
  const [a]=cart.shippingData?.selectedAddresses || []
  if(!a?.street) return
  assert.equal(cart.loggedIn,false)
  assert.ok(!cart.clientProfileData && /^[a-f0-9]{32}$/.test(cart.orderFormId))
  assert.equal(a.street,'Av. Irarrázaval')
  assert.equal(a.number,'3550')
  assert.equal(a.neighborhood,'Ñuñoa')
  assert.ok(cart.items.some(i=>i.id===shop.sku && i.quantity===1))
  const r=await tab.request.post(api+'/'+cart.orderFormId+'/attachments/shippingData'+suffix,
    {maxRedirects:0,data:{selectedAddresses:[]}})
  assert.equal((await r.json()).shippingData.selectedAddresses.length,0)
  report.cleared.push(shop.supplier)
}

let browser,page
try {
  await act('refresh')
  const proposal=await act('configure',{style:'natural',budget:4000000,district:'Ñuñoa',keys:today(),
    deadline:dayAfter(today(),16),choices:{fridge:stores[0].sku,washer:stores[1].sku}})
  assert.ok(proposal.quote.feasible,proposal.quote.reasons.join(', '))
  browser=await launchBrowser()
  page=await browser.newPage({viewport:{width:1480,height:960},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.on('pageerror',e=>report.errors.push(e.message))
  const shot=name=>page.screenshot({path:join(folder,name+'.png')})
  await page.goto(origin+'/?s=CARRO001&vista=planta')
  await page.locator('[data-action=review]').first().click()
  for(let n=0;n<2;n++) {
    const saved=page.waitForResponse(r=>r.url()===url && r.request().method()==='POST' &&
      r.request().postDataJSON()?.type==='prepare',{timeout:60000})
    await page.locator('[data-action=prepare]').first().click()
    const result=await (await saved).json()
    if(result.prepared) break
    console.log('Revisión de precios',result.notice||result.error)
  }
  const before=await read()
  assert.ok(before.prepared,before.notice)
  const settled=page.waitForResponse(async r=>{
    if(r.url()!==url || r.request().method()!=='POST' || r.request().postDataJSON()?.type!=='carts')return false
    const data=await r.json()
    return data.error || data.entries?.length && data.entries.every(e=>e.phase!=='loading')
  },{timeout:220000})
  await page.locator('[data-cart=start]').click()
  const carts=await (await settled).json()
  assert.ok(carts.entries,carts.error)
  report.carts=carts.entries.map(({supplier,phase,exact,subtotal})=>({supplier,phase,exact,subtotal}))
  console.log(report.carts)
  const form=page.locator('details.cart-place')
  await form.locator('summary').click()
  await form.locator('[data-destination=public]').click()
  await form.locator('[name=confirmed]').check()
  assert.equal(await form.locator('[name=street]').inputValue(),'Av. Irarrázaval')
  assert.equal(await form.locator('[name=number]').inputValue(),'3550')
  await form.locator('.cart-address-actions').scrollIntoViewIfNeeded()
  await shot('permiso')
  for(const shop of stores) {
    const {supplier,sku}=shop
    const entry=carts.entries.find(e=>e.supplier===supplier)
    assert.ok(entry?.direct && entry.phase==='ready' && entry.exact,supplier)
    const done=page.waitForResponse(r=>{
      if(r.url()!==url || r.request().method()!=='POST') return false
      const action=r.request().postDataJSON()
      return action.type==='carts' && action.op==='attach' && action.supplier===supplier && action.keepAddress===true
    },{timeout:55000})
    await form.locator('[data-cart=attach]').filter({hasText:supplier}).click()
    const response=await (await done).json()
    assert.ok(!response.error,response.error)
    const {addressQuote:q,subtotal,lines}=response.entries.find(e=>e.supplier===supplier)
    assert.ok(q?.inCart && q.stockVerified && q.addressMatched && q.subtotal===subtotal)
    assert.equal(lines[0].sku,sku)
    assert.equal(lines[0].actual,1)
    assert.deepEqual(q.selected,{date:q.date,cost:q.cost})
    const total=subtotal+q.cost
    const basket=page.locator('.basket').filter({has:page.locator('details[data-shop="'+supplier+'"]')})
    const result=basket.locator('.cart-delivered')
    assert.ok((await result.innerText()).includes(total.toLocaleString('es-CL')))
    const record={supplier,sku,subtotal,delivery:q.cost,date:q.date,total}
    report.deliveries.push(record)
    console.log(record)
    const tab=await windowFor(shop)
    assert.ok(tab)
    await tab.screenshot({path:join(folder,supplier+'.png'),fullPage:true,animations:'disabled'})
    await basket.evaluate(el=>el.scrollIntoView({block:'center'}))
    await shot('cotizacion-'+supplier)
  }
  assert.equal(await page.locator('.cart-delivered').count(),2)
  await page.setViewportSize({width:390,height:844})
  await page.locator('.cart-delivered').last().evaluate(el=>el.scrollIntoView({block:'center'}))
  assert.ok(await page.locator('aside').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await shot('movil')
  assert.deepEqual(await read(),before)
  assert.ok(!await page.evaluate(()=>/Irarrázaval|33\.45423/.test(JSON.stringify([localStorage,sessionStorage]))))
  await form.locator('[name=confirmed]').uncheck()
  assert.equal(await page.locator('.cart-delivered').count(),0)
  assert.deepEqual(report.errors,[])
} catch(error) {
  report.errors.push(error.message)
  await page?.screenshot({path:join(folder,'revisar.png')}).catch(()=>{})
  throw error
} finally {
  const clean=await Promise.allSettled(stores.map(clearAddress))
  for(const result of clean) if(result.status==='rejected') report.errors.push('Error al cerrar '+result.reason.message)
  writeFileSync(join(folder,'resultado.json'),JSON.stringify(report,null,2)+'\n')
  await browser?.close()
  server.closeAllConnections()
  server.close()
  launches.mock.restore()
  if(report.deliveries.length===2) assert.equal(report.cleared.length,2)
}
