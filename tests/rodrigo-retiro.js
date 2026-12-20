// Pepe 101. Primero se intenta el retiro real. Si la versión de mercado
// todavía rechaza removedFurniture, se prueba el contrato en el navegador.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {rm} from 'node:fs/promises'
import {showcase} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'
import {evaluate} from '../market/quote.js'
import {furnitureKey} from '../public/photo/furniture.js'
import {money} from '../public/ui.js'
import {launchBrowser} from './browser.js'

function removing(initial,patch) {
  const settings={...initial.settings,...patch}
  const placements=initial.placements.map((p,i)=>({...p,id:furnitureKey(initial.placements,i)}))
    .filter(p=>!settings.removedFurniture.includes(p.id))
  // Mantener el cálculo de productos y subtotales del mercado.
  return {...initial,...evaluate(settings,initial.catalog,null,false,{placements,missing:[]})}
}

async function simulateRemovals(page,api,initial) {
  const history=[]
  let current=initial
  await page.route(api+'/events**',route=>route.fulfill({
    contentType:'text/event-stream',body:'retry: 60000\ndata: '+JSON.stringify(current)+'\n\n',
  }))
  await page.route(api,route=>{
    const request=route.request()
    if(request.method()==='GET')return route.fulfill({json:current})
    const {version,type,patch}=request.postDataJSON()
    if(version!==current.version)return route.fulfill({status:409,json:{error:'Cambió la propuesta.'}})
    if(type==='configure' && Array.isArray(patch.removedFurniture)) {
      history.push(current)
      current=removing(initial,patch)
    } else if(type==='undo' && history.length)current=history.pop()
    else return route.fulfill({status:400,json:{error:'Acción inesperada.'}})
    current={...current,version:version+1,canUndo:!!history.length}
    return route.fulfill({json:current})
  })
}

delete process.env.HABITA_STAFF_PIN
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const options=await showcase()
const server=await createHostServer(options)
server.listen(0,'127.0.0.1')
await once(server,'listening')
const root='http://127.0.0.1:'+server.address().port
let browser
try {
  if(process.platform==='darwin')process.env.CFFIXED_USER_HOME??=options.dataDir
  browser=await launchBrowser()
  const page=await browser.newPage({locale:'es-CL',reducedMotion:'reduce'})
  page.setDefaultTimeout(12000)
  const errors=[],writes=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('https://**',route=>route.abort())
  await page.goto(root+'/ventas.html')
  const post=async (path,data)=>(await page.request.post(root+'/api/'+path,{
    headers:{Origin:root},data,failOnStatusCode:true,
  })).json()
  const {units:[unit]}=await post('properties',{type:'create',role:'inmobiliaria',project:'Pepe',
    district:'Ñuñoa',units:[{unit:'101',floor:1,area:42.6,bedrooms:1,bathrooms:1}]})
  const {sale:{id}}=await post('sales',{type:'create',unitId:unit.id,alias:'Pepe',requestId:crypto.randomUUID()})
  const api=root+'/api/'+id
  const read=()=>page.evaluate(async url=>(await fetch(url,{cache:'no-store'})).json(),api)
  const initial=await post(id,{type:'configure',version:(await read()).version,patch:{style:'clay',work:false}})
  const {chair:sku}=initial.settings.choices
  const item=initial.catalog.find(p=>p.sku===sku)
  const keys=['chair:0','chair:1']
  const indices=state=>state.placements.flatMap((place,i)=>
    (place.sku ?? state.settings.choices[place.kind])===sku?[i]:[])
  const [first,second]=indices(initial)
  assert.deepEqual(indices(initial).map(i=>furnitureKey(initial.placements,i)),keys)
  const view=root+'/?s='+id+'&vista=planta&desde=propuestas'
  const el=selector=>page.locator(selector)
  const click=selector=>el(selector).click()
  const dialog=el('#remove-furniture')
  const one=dialog.locator('[value=one]'),all=dialog.locator('[value=all]')
  page.on('request',request=>{
    if(request.url()===api && request.method()==='POST')writes.push(request.postDataJSON())
  })
  const reopen=async()=>{
    await page.goto(view)
    await el('#voice-start').waitFor()
  }
  const edit=async index=>{
    await click('[data-action=menu]')
    await click('[data-action=arrangeFurniture]')
    await click('[data-action=moveFurniture][data-index="'+index+'"]')
    assert.equal(await el('#photoTitle').innerText(),item.name)
    await click('#photoMore')
  }
  const choice=async()=>{
    await dialog.waitFor()
    assert.ok((await dialog.innerText()).includes(item.name))
    assert.equal(await one.innerText(),'Quitar esta silla')
    assert.equal(await all.innerText(),'Quitar todas (2)')
  }
  const action=async (button,type,expected)=>{
    const count=writes.length
    const version=(await read()).version
    const response=page.waitForResponse(r=>r.url()===api && r.request().method()==='POST')
    await button.click()
    const result=await response
    assert.equal(writes.length,count+1)
    const sent=writes.at(-1)
    assert.equal(sent.type,type)
    assert.equal(sent.version,version)
    if(expected)assert.deepEqual(sent.patch.removedFurniture.toSorted(),expected)
    if(result.ok())assert.equal((await result.json()).version,version+1)
    return result
  }
  const orders=async removed=>{
    await reopen()
    const state=await read()
    const qty=2-removed.length
    const active=indices(state)
    assert.deepEqual((state.settings.removedFurniture ?? []).toSorted(),removed)
    assert.deepEqual(active.map(i=>furnitureKey(state.placements,i)),keys.filter(k=>!removed.includes(k)))
    if(qty===1) {
      const {x,z,angle}=state.placements[active[0]],original=initial.placements[first]
      assert.deepEqual([x,z,angle],[original.x,original.z,original.angle])
    }
    assert.deepEqual(state.excluded,initial.excluded)
    const subtotal=initial.quote.total-removed.length*item.price
    assert.equal(state.quote.total,subtotal)
    assert.equal(state.quote.units,initial.quote.units-removed.length)
    const models=await el('#stage canvas[aria-description]').getAttribute('aria-description')
    assert.equal(models.split('('+sku+')').length-1,qty)
    await click('[data-action=review]:visible')
    assert.equal(await el('.order-summary .quote-value strong').innerText(),money(subtotal))
    const line=el('.order-item').filter({has:el('.line-sku').filter({hasText:'SKU '+sku})})
    assert.equal(await line.count(),Number(qty>0))
    if(qty) {
      assert.equal((await line.locator('a').textContent()).trim(),item.name)
      assert.ok((await line.textContent()).includes(qty+' × '+money(item.price)))
      assert.equal(await line.locator('.order-cost b').textContent(),money(qty*item.price))
    }
    console.log('Pepe 101 · Pedidos',{version:state.version,sku,qty,subtotal})
  }
  const undo=async()=>{
    await reopen()
    await click('[data-action=menu]')
    assert.ok((await action(el('[data-action=undo]'),'undo')).ok())
  }
  const grouped=async()=>{
    const row=el('.order-group').filter({has:el('[data-action="pick:chair"]')})
    await row.locator('summary').click()
    await row.locator('[data-action="pick:chair"]').click()
    await click('.exclude-piece [data-action="exclude:'+sku+'"]')
    await choice()
  }

  await reopen()
  await edit(second)
  await click('#photoRemove')
  await choice()
  await dialog.locator('[value=cancel]').click()
  assert.equal(writes.length,0)
  assert.equal((await read()).version,initial.version)
  await click('#photoMore')
  await click('#photoRemove')
  const attempt=await action(one,'configure',[keys[1]])
  if(!attempt.ok()) {
    assert.equal(attempt.status(),400)
    assert.equal((await attempt.json()).error,'Ajuste desconocido.')
    await el('#photoMessage[data-issue]').filter({hasText:'Ajuste desconocido.'}).waitFor()
    assert.ok(await el('#photoEdit').isVisible())
    assert.deepEqual((await read()).placements,initial.placements)
    assert.equal((await read()).version,initial.version)
    assert.equal(writes.length,1)
    await click('#photoCancel')
    console.log('El servidor rechazó el campo sin quitar la silla. Continúa el ensayo con retiro simulado.')
    await simulateRemovals(page,api,initial)
    await reopen()
    await edit(second)
    await click('#photoRemove')
    assert.ok((await action(one,'configure',[keys[1]])).ok())
  }
  await el('#photoEdit').waitFor({state:'hidden'})
  await orders([keys[1]])
  // La silla que quedó se retira sola. Se conservan las dos claves y
  // cada paso puede deshacerse por separado.
  await reopen()
  await edit(first)
  assert.ok((await action(el('#photoRemove'),'configure',keys)).ok())
  await el('#photoEdit').waitFor({state:'hidden'})
  await orders(keys)
  await undo()
  await orders([keys[1]])
  await undo()
  await orders([])
  // La línea agrupada no identifica a la primera silla por defecto.
  await grouped()
  const instance=dialog.locator('[name=instance]')
  assert.equal(await instance.inputValue(),'')
  assert.ok(await one.isDisabled())
  await instance.selectOption(keys[1])
  assert.ok(await one.isEnabled())
  assert.ok((await action(one,'configure',[keys[1]])).ok())
  await orders([keys[1]])
  await undo()
  await orders([])
  await grouped()
  assert.ok((await action(all,'configure',keys)).ok())
  await orders(keys)
  await undo()
  await orders([])
  // Otra pestaña quita la segunda silla mientras sigue abierto el selector.
  // La comprobación al confirmar debe volver a pedir una decisión para una sola.
  await grouped()
  const current=await read()
  const updated=removing(current,{removedFurniture:[keys[1]]})
  updated.version++
  await page.route(api,route=>route.request().method()==='GET'?route.fulfill({json:updated}):route.fallback())
  await all.click()
  await dialog.getByText(/La propuesta cambió/).waitFor()
  assert.equal(await all.count(),0)
  assert.equal(await instance.inputValue(),'')
  assert.deepEqual(await instance.locator('option:enabled').evaluateAll(list=>list.map(o=>o.value)),[keys[0]])
  await dialog.locator('[value=cancel]').click()
  assert.equal(writes.length,attempt.ok()?8:9)
  assert.ok(writes.every(({type})=>['configure','undo'].includes(type)))
  // Una tercera silla, de otro modelo, no pertenece al grupo seleccionado.
  const other=initial.catalog.find(p=>p.kind==='chair' && p.sku!==sku)
  const mixed={...initial,placements:[...initial.placements,
    {...initial.placements[first],id:'chair:2',sku:other.sku}]}
  await page.route(api+'/events**',route=>route.fulfill({
    contentType:'text/event-stream',body:'retry: 60000\ndata: '+JSON.stringify(mixed)+'\n\n',
  }))
  await reopen()
  await edit(second)
  await click('#photoRemove')
  await choice()
  assert.deepEqual(await instance.locator('option:enabled').evaluateAll(list=>list.map(o=>o.value)),keys)
  await dialog.locator('[value=cancel]').click()
  await click('#photoCancel')
  // La cama con SKU propio abre el formulario del recinto. El retiro no
  // debe arrastrar a la cama del dormitorio principal de otro modelo.
  const tour=options.cover.tour
  const bedApi=root+'/api/'+tour
  const arrayan=await (await page.request.get(bedApi)).json()
  const bed=arrayan.placements.find(p=>p.kind==='bed' && p.sku)
  assert.notEqual(bed.sku,arrayan.settings.choices.bed)
  await page.goto(root+'/?s='+tour+'&vista=cotizacion&desde=propuestas')
  const bedLine=el('.order-group').filter({has:el('[data-action="pickBed:'+bed.sku+'"]')})
  await bedLine.locator('summary').click()
  await bedLine.locator('[data-action="pickBed:'+bed.sku+'"]').click()
  const bedRow=el('.bed-row').filter({has:el('[data-bed-id="'+bed.id+'"]')})
  assert.ok(await bedRow.locator('[data-action=moveFurniture]').isVisible())
  const pending=page.waitForResponse(r=>r.url()===bedApi && r.request().method()==='POST')
  await bedRow.locator('[data-action=removeBed]').click()
  const response=await pending
  const change=response.request().postDataJSON()
  assert.equal(change.type,'configure')
  assert.deepEqual(change.patch.removedFurniture,[bed.id])
  assert.equal(response.status(),attempt.status())
  if(response.ok()) {
    const remaining=(await response.json()).placements.filter(p=>p.kind==='bed')
    assert.deepEqual(remaining,arrayan.placements.filter(p=>p.kind==='bed' && p.id!==bed.id))
  } else await el('#notice').filter({hasText:'Ajuste desconocido.'}).waitFor()
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
  await rm(options.dataDir,{recursive:true,force:true})
}
