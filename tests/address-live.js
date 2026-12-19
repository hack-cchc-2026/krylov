// Prueba voluntaria con una única dirección pública. El navegador de compra
// y la sesión local se cierran al terminar. No se confirma ningún pedido.
import { launchBrowser } from './browser.js'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import sharp from 'sharp'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-address-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if(!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const dir=process.env.EVIDENCE || 'evidence/domicilio'
mkdirSync(dir,{recursive:true})
const record=process.env.RECORD==='1'
const report={errors:[]}
const browser=await launchBrowser()
const viewport={width:1440,height:920}
let page,box
const shot=async name=>{
  await sharp(await page.screenshot()).webp({quality:96}).toFile(join(dir,name+'.webp'))
  assert.ok(await page.evaluate(()=>[document.body,...document.querySelectorAll('aside')].every(el=>el.scrollWidth<=el.clientWidth+1)),'Desborde en '+name)
}
const session='ENVIO026'
const url=root+'/api/'+session
const state=()=>fetch(url).then(r=>r.json())
const post=async(type,patch)=>{
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Origin:root},
    body:JSON.stringify({type,patch,version:(await state()).version})})
  assert.equal(r.ok,true)
  return r.json()
}
const click=key=>page.locator('[data-action="'+key+'"]').first().click()
const wait=ms=>page.waitForTimeout(record?ms:130)
try {
  await post('refresh')
  const s=await post('configure',{district:'Ñuñoa',choices:{fridge:'856904418',washer:'856904276'}})
  assert.ok(s.quote.feasible,s.quote.reasons.join(', '))
  page=await browser.newPage({viewport,locale:'es-CL',timezoneId:'America/Santiago',
    reducedMotion:record?'no-preference':'reduce',recordVideo:record?{dir:process.env.HABITA_DATA,size:viewport}:undefined})
  page.setDefaultTimeout(48000)
  page.on('pageerror',err=>report.errors.push(err.message))
  box=page.locator('.route-box')
  await page.goto(root+'/?s='+session)
  if(record)await wait(2150)
  await click('review')
  await wait(1400)
  await box.locator('summary').first().click()
  await page.locator('[data-check-mode=items]').click()
  await wait(650)
  await box.locator('[data-route=appliances]').click()
  await box.locator('[name=street]').fill('Av. Irarrázaval')
  await box.locator('[name=number]').fill('3550')
  await box.locator('[data-destination=find]').click()
  await box.locator('.point-map svg').waitFor()
  await box.locator('[name=confirmed]').check()
  await wait(550)
  await box.locator('[name=share][value=Mademsa]').check()
  await box.locator('[name=share][value=Electrolux]').check()
  await box.locator('[data-route=search]').scrollIntoViewIfNeeded()
  await wait(1200)
  await shot('mapa')
  const response=page.waitForResponse(async r=>{
    if(r.request().method()!=='POST' || r.request().postDataJSON().op!=='status')return false
    return !!(await r.json()).result
  },{timeout:80000})
  const start=Date.now()
  await box.locator('[data-route=search]').click()
  const result=(await (await response).json()).result
  report.elapsed=Date.now()-start
  report.result=result
  await box.locator('.route-head').waitFor()
  await box.locator('.route-head').evaluate(el=>el.scrollIntoView({block:'start'}))
  await wait(1300)
  await shot('cotizacion')
  assert.equal(result.quick,true)
  assert.equal(result.rows.length,2)
  assert.deepEqual(result.consulted.sort(),['Electrolux','Mademsa'])
  const models=result.rows.flatMap(row=>[row,...row.options])
  assert.equal(models.length,4)
  for(const m of models){
    assert.ok(m.addressMatched && m.scope==='address' && m.stock==='destination',m.sku+' sin confirmación')
    assert.equal(m.delivered,m.subtotal+m.cost)
    assert.ok(m.calendar.some(o=>o.date===m.date && o.cost===m.cost))
  }
  assert.deepEqual(await state(),s,'La consulta no puede cambiar la propuesta ni registrar el domicilio.')
  assert.doesNotMatch(JSON.stringify(result),/Irarrázaval|-33\.45423|"number":|"street":|orderFormId/)
  assert.ok(!await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('Irarrázaval')))
  await box.locator('.home-quote summary').first().click()
  await wait(1400)
  await shot('calendario')
  await box.locator('.home-quote summary').first().click()
  if(!record) {
    await page.setViewportSize({width:390,height:844})
    await box.locator('.route-head').evaluate(el=>el.scrollIntoView({block:'start'}))
    await wait(500)
    await shot('movil')
    await page.setViewportSize(viewport)
  }
  assert.ok(result.joint?.total)
  assert.equal(result.joint.total,result.rows.reduce((sum,m)=>sum+m.subtotal+m.calendar.find(o=>o.date===result.joint.date).cost,0))
  await box.locator('.route-options summary').first().click()
  const alt=result.rows.find(row=>row.kind==='fridge').options[0]
  await box.locator('[data-action="deliveryCompare:'+alt.sku+'"]').scrollIntoViewIfNeeded()
  await wait(1100)
  await click('deliveryCompare:'+alt.sku)
  await page.locator('[data-action=accept]').first().waitFor()
  await page.waitForTimeout(record?2800:900)
  const shown=page.locator('.product-delivery')
  const price=n=>n.toLocaleString('es-CL')
  const original=result.rows.find(row=>row.kind==='fridge')
  assert.ok((await shown.innerText()).includes(price(alt.delivered)))
  assert.ok((await shown.innerText()).includes(price(alt.cost)))
  if(original.date===alt.date && alt.delivered!==original.delivered)
    assert.ok((await shown.innerText()).includes(price(Math.abs(alt.delivered-original.delivered))))
  await shot('comparar')
  await click('before')
  assert.ok((await shown.innerText()).includes(price(original.delivered)))
  await wait(1100)
  await click('after')
  await wait(1000)
  if(!record){
    await page.setViewportSize({width:390,height:844})
    await wait(350)
    await shot('comparar-movil')
    for(const width of [390,320,760,1017,1220]){
      await page.setViewportSize({width,height:844})
      assert.ok(await page.locator('.comparison').evaluate(el=>{
        const rect=el.getBoundingClientRect()
        return rect.left>=0 && rect.right<=innerWidth && el.scrollWidth<=el.clientWidth+1
      }),'Comparación recortada a '+width+' px')
    }
    await page.setViewportSize(viewport)
  }
  assert.equal((await state()).settings.choices.fridge,'856904418')
  await click('accept')
  await page.waitForFunction(async url=>(await (await fetch(url)).json()).settings.choices.fridge==='856904420',url)
  await page.waitForTimeout(record?1950:600)
  await shot('cambio')
  const updated=await state()
  assert.equal(updated.quote.total,alt.total)
  assert.equal(updated.prepared,null)
  assert.deepEqual(report.errors,[])
  console.log('Domicilios verificados',models.map(m=>[m.sku,m.date,m.delivered]),report.elapsed,'ms')
} catch(error) {
  console.log(report.errors,await box?.innerText({timeout:500}).catch(()=>'Sin formulario'))
  await page?.screenshot({path:join(dir,'error.png')})
  throw error
} finally {
  writeFileSync(join(dir,'resultado.json'),JSON.stringify(report,null,2)+'\n')
  if(record && page) {
    const video=page.video()
    await page.context().close()
    await video.saveAs(join(dir,'consulta.webm'))
  }
  await browser.close()
  server.closeAllConnections()
  server.close()
}
