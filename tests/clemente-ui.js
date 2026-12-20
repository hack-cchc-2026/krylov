// Dos propuestas aisladas de Pepe 101. Solo se simula el lector de fichas.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {createHostServer} from '../features/host/server.js'
import {createMarketStore} from '../market/store.js'
import {tracePlan} from '../public/plan-trace.js'
import {launchBrowser} from './browser.js'

delete process.env.HABITA_STAFF_PIN
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const day=()=>'2026-12-20'
const table='306.378.34',tv='132106787'
const queries=[]
const reader=async items=>{
  queries.push(items.map(p=>p.sku))
  return new Map(items.map(p=>[p.sku,{
    price:p.sku===tv?184_990:p.price,seller:p.seller,
    checkedAt:'2026-12-20T14:00:00Z',validUntil:day(),
    availability:p.sku===table?'unknown':'listed',error:p.sku===table?'Solo en tienda física':null,
  }]))
}
const dataDir=await mkdtemp(join(tmpdir(),'habita-clemente-'))
const server=await createHostServer({dataDir,storeFactory:(dir,_reader,_clock,...args)=>createMarketStore(dir,reader,day,...args)})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const root='http://127.0.0.1:'+server.address().port
let browser,page
const errors=[]
try {
  browser=await launchBrowser()
  page=await browser.newPage({locale:'es-CL',viewport:{width:1366,height:860},reducedMotion:'reduce'})
  page.setDefaultTimeout(15000)
  page.on('pageerror',error=>errors.push(error.message))
  const el=selector=>page.locator(selector)
  async function api(id,data) {
    const url=root+'/api/'+id
    const response=data ? await page.request.post(url,{headers:{Origin:root},data}) : await page.request.get(url)
    assert.ok(response.ok(),await response.text())
    return response.json()
  }
  await page.route('**/*',route=>route.request().url().startsWith(root+'/') ? route.continue() : route.abort())
  // Proyectar el centro de la malla con la cámara real, como en furniture-ui.js.
  await page.route('**/scene.js',async route=>{
    const response=await route.fetch()
    const body=(await response.text()).replace('camera.updateMatrixWorld()',`
      camera.updateMatrixWorld()
      window.chairs=()=>pieces.filter(p=>p.item.kind==='chair').map(({item,mesh})=>{
        const {x,z}=mesh.position
        const p=vector(x,item.height/200,z).project(camera),r=canvas.getBoundingClientRect()
        return {x,z,angle:mesh.rotation.y*180/Math.PI,u:r.left+(p.x+1)*r.width/2,v:r.top+(1-p.y)*r.height/2}
      })
    `)
    await route.fulfill({response,body})
  })
  await page.goto(root+'/ventas.html')
  const {info,data}=await sharp('public/atelier/plano-ejemplo.png').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,depth,walls}=tracePlan({...info,data},65)
  const {units:[unit]}=await api('properties',{type:'create',role:'inmobiliaria',project:'Pepe',district:'Ñuñoa',
    geometry:{width,depth,walls,scale:'area',height:2.55},units:[{unit:'101',floor:1,area:65,bedrooms:2,bathrooms:1}]})
  await page.reload()
  await el('[data-new-sale]').click()
  await el('#new-sale [name=unitId]').selectOption(unit.id)
  await el('#new-sale [name=alias]').fill('Ana')
  await el('#new-sale button[type=submit]').click()
  await el('canvas[aria-label*="Pepe 101"]').waitFor()
  const id=new URL(page.url()).searchParams.get('s')
  const {sale:other}=await api('sales',{type:'create',unitId:unit.id,alias:'Bruno',requestId:'visita-bruno'})
  const untouched=await api(other.id)
  const change=async(type,patch)=>api(id,{type,version:(await api(id)).version,patch})
  const initial=await change('configure',{seats:2,budget:3_000_000})
  assert.equal(initial.settings.work,false)
  const [first,second]=initial.placements.filter(p=>p.kind==='chair')
  const position={x:-3.3,z:-.53,angle:37.625}
  const moved=await change('configure',{furnitureMoves:{[first.id]:position}})
  assert.equal(moved.quote.total,initial.quote.total)
  const sku=second.sku ?? moved.settings.choices.chair
  const chairs=moved.quote.lines.find(l=>l.sku===sku)
  assert.equal(chairs.qty,2)
  const price=chairs.subtotal/2
  const money=n=>'$'+n.toLocaleString('es-CL')
  const line=code=>el('.order-item').filter({hasText:'SKU '+code})
  const exclude=el('.exclude-piece [data-action="exclude:'+sku+'"]')
  const orders=()=>el('[data-action=review]').click()
  async function reopen(quantity) {
    await page.goto(root+'/?vista=planta&s='+id)
    await el('#voice-start').waitFor()
    await page.waitForFunction(n=>window.chairs?.().length===n,quantity)
    const state=await api(id)
    const scene=await page.evaluate(()=>window.chairs())
    if(quantity){
      assert.equal(scene[0].x,position.x)
      assert.equal(scene[0].z,position.z)
      assert.ok(Math.abs(scene[0].angle-position.angle)<.001)
    }
    const expected=moved.quote.total-(2-quantity)*price
    assert.equal(state.quote.total,expected)
    assert.equal(state.quote.lines.find(l=>l.sku===sku)?.qty ?? 0,quantity)
    assert.deepEqual(state.excluded,[])
    await orders()
    assert.equal(await el('.quote-value strong').innerText(),money(expected))
    assert.equal(await line(sku).count(),quantity?1:0)
    if(quantity)assert.ok((await line(sku).textContent()).includes(quantity+' × '+money(price)))
    console.log('Pepe 101 ·',quantity,quantity===1?'silla ·':'sillas ·',state.quote.units,'productos ·',money(expected))
    return scene
  }
  const [,chair]=await reopen(2)
  await el('.order-top [data-action=home]').click()
  await page.mouse.click(chair.u,chair.v)
  await exclude.waitFor()
  assert.match(await el('aside.detail').innerText(),/2 unidades/i)
  async function changeChair(quantity) {
    await el('details.order-group:has([data-action="pick:chair"]) summary').first().click()
    await line(sku).getByText('Cambiar').click()
    await exclude.waitFor()
    assert.equal(await el('.exclude-piece').getAttribute('data-qty'),String(quantity))
    assert.match(await el('.quote-back').innerText(),quantity===1?/1 unidad/i:/2 unidades/i)
  }
  await el('aside.detail [data-action=review]').click()
  await changeChair(2)

  // El visor de Rodrigo enviará esta lista completa desde la ficha.
  const single={removedFurniture:[second.id]}
  const preview=await change('preview',single)
  assert.deepEqual(await api(id),moved)
  const saved=await change('configure',single)
  assert.deepEqual(saved.placements,preview.placements)
  assert.deepEqual(saved.quote,preview.quote)
  await reopen(1)
  await changeChair(1)
  assert.deepEqual((await change('undo')).placements,moved.placements)
  const group=[first.id,second.id]
  await change('configure',{removedFurniture:group})
  await reopen(0)
  assert.deepEqual(await api(other.id),untouched)

  await change('configure',{removedFurniture:moved.placements.map(p=>p.id)})
  await page.goto(root+'/?vista=cotizacion&s='+id)
  assert.equal(await el('.quote-value strong').innerText(),money(0))
  assert.match(await el('.quote-scope').innerText(),/^0 productos/)
  assert.ok(await el('[data-action=prepare]').isDisabled())
  assert.equal(await el('.order-item').count(),0)
  assert.deepEqual((await change('undo')).settings.removedFurniture,group)
  await page.reload()
  const prepare=()=>el('[data-action=prepare]').click()
  await prepare()
  await el('.order-summary').filter({hasText:'Cambió el precio'}).waitFor()
  assert.match(await el('.order-summary').innerText(),/solo en tienda física/i)
  assert.match(await line(table).textContent(),/solo en tienda física/i)
  const blocked=await api(id)
  assert.equal(blocked.prepared,null)
  assert.ok(!queries.at(-1).includes(sku))
  assert.equal(blocked.quote.total,moved.quote.total-chairs.subtotal-5000)
  assert.equal(await el('.quote-value strong').innerText(),money(blocked.quote.total))
  const dining=blocked.placements.find(p=>(p.sku ?? blocked.settings.choices[p.kind])===table)
  const updated=await change('configure',{removedFurniture:[...group,dining.id]})
  await page.goto(root+'/?vista=cotizacion&s='+id)
  assert.equal(await el('.quote-value strong').innerText(),money(updated.quote.total))
  await prepare()
  await el('.order-code').first().waitFor({state:'attached'})
  const ready=await api(id)
  assert.ok(ready.prepared && !ready.approved)
  assert.equal(ready.quote.total,updated.quote.total)
  assert.deepEqual(queries.at(-1).sort(),ready.quote.lines.map(l=>l.sku).sort())
  assert.ok(!queries.at(-1).includes(table))
  assert.deepEqual(ready.prepared.orders.map(o=>o.skus),ready.quote.schedule.map(g=>g.skus))
  assert.ok(ready.prepared.orders.every(o=>!o.reference))
  assert.equal(ready.prepared.orders.reduce((sum,o)=>sum+o.subtotal,0),ready.quote.total)
  const scene=await el('canvas[aria-description]').first().getAttribute('aria-description')
  for(const l of ready.quote.lines)assert.equal(scene.split('('+l.sku+')').length-1,l.qty,l.sku)
  assert.deepEqual(await api(other.id),untouched)
  assert.deepEqual(errors,[])
  console.log('Mesa solo en tienda física y cambio de precio de TV detectados. Tras retirar la mesa,',
    ready.prepared.orders.length,'pedidos simulados por',money(ready.quote.total))
} catch(error) {
  console.error(errors,await page?.locator('body').innerText())
  throw error
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
  await rm(dataDir,{recursive:true,force:true})
}
