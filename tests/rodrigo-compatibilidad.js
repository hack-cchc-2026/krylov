// Integración con el motor de retiradas y las líneas por SKU de Clemente.
// En Rodrigo solo, el servidor anterior permite comprobar el rechazo sin escritura.
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {test,before,after} from 'node:test'
import * as furniture from '../public/photo/furniture.js'
import {money} from '../public/ui.js'
import {launchBrowser} from './browser.js'
import {setup} from './host/harness.js'
import {installVoice,say} from './host/voice.js'
import {separateKitchen} from './separate-kitchen.js'

let host,browser
before(async()=>{
  host=await setup(null)
  browser=await launchBrowser()
})
after(async()=>{
  await browser?.close()
  await host?.close()
})

const line=(s,sku)=>s.quote.lines.find(l=>l.sku===sku)
const places=(s,kind)=>s.placements.filter(p=>p.kind===kind)
async function visit(t,alias,geometry=separateKitchen) {
  const root=host.baseUrl
  const page=await browser.newPage({locale:'es-CL',viewport:{width:1366,height:860},reducedMotion:'reduce'})
  const writes=[],errors=[]
  t.after(async()=>{
    await page.close()
    assert.deepEqual(errors,[])
  })
  page.setDefaultTimeout(15000)
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/*',route=>route.request().url().startsWith(root+'/')?route.continue():route.abort())
  await installVoice(page)
  await page.goto(root+'/ventas.html')
  async function api(key,data) {
    const url=root+'/api/'+key
    const response=data?await page.request.post(url,{headers:{Origin:root},data}):await page.request.get(url)
    assert.ok(response.ok(),await response.text())
    return response.json()
  }
  const area=geometry?geometry.width*geometry.depth:42.6
  const bedrooms=geometry?geometry.program.bedrooms ?? 0:1
  const {units:[unit]}=await api('properties',{type:'create',role:'inmobiliaria',project:alias,district:'Ñuñoa',
    geometry:geometry ?? undefined,units:[{unit:'101',floor:1,area,bedrooms,bathrooms:1}]})
  const {sale:{id}}=await api('sales',{type:'create',unitId:unit.id,alias,requestId:crypto.randomUUID()})
  const read=()=>api(id)
  const configure=async patch=>api(id,{type:'configure',version:(await read()).version,patch})
  const url=root+'/api/'+id
  page.on('request',r=>{
    if (r.url()===url && r.method()==='POST' && !['preview','interpret'].includes(r.postDataJSON().type))
      writes.push(r.postDataJSON())
  })
  const el=selector=>page.locator(selector)
  const click=selector=>el(selector).click()
  const row=sku=>furniture.activeFurniture ? el('.order-item[data-sku="'+sku+'"]') :
    el('.order-item').filter({hasText:'SKU '+sku})
  async function open() {
    await page.goto(root+'/?s='+id+'&vista=planta&desde=propuestas')
    await el('#voice-start').waitFor()
  }
  async function checkScene(state) {
    const scene=await el('#stage canvas').getAttribute('aria-description')
    for(const {sku,qty} of state.quote.lines)assert.equal(scene.split('('+sku+')').length-1,qty,sku)
    assert.equal(state.catalog.reduce((n,p)=>n+scene.split('('+p.sku+')').length-1,0),state.quote.units)
  }
  async function orders(state) {
    await open()
    await page.reload()
    await el('#voice-start').waitFor()
    assert.deepEqual(await read(),state)
    await checkScene(state)
    await click('[data-action=review]:visible')
    assert.equal(await el('.order-summary .quote-value strong').innerText(),money(state.quote.total))
    assert.equal(await el('.order-item').count(),state.quote.lines.length)
    for(const {sku,qty,subtotal} of state.quote.lines) {
      assert.ok((await row(sku).textContent()).includes(qty+' × '+money(subtotal/qty)))
      assert.equal(await row(sku).locator('.order-cost b').textContent(),money(subtotal))
    }
    assert.equal(state.quote.lines.reduce((n,l)=>n+l.subtotal,0),state.quote.total)
    console.log(alias,state.version,state.quote.total,state.settings.removedFurniture,
      state.quote.lines.filter(l=>['chair','desk','office','console','tv'].includes(l.kind)).map(l=>l.sku+' × '+l.qty))
  }
  async function pick(sku) {
    const group=el('.order-group').filter({has:row(sku)})
    if (await group.getAttribute('open')===null) await group.locator('summary').click()
    await row(sku).getByText('Cambiar').click()
    await el('aside.detail .product-title').waitFor()
  }
  const exclude=sku=>click('.exclude-piece [data-action="exclude:'+sku+'"]')
  async function save(selector,type='configure') {
    const before=await read(),count=writes.length
    const fromCard=await el('aside.detail').isVisible()
    const pending=page.waitForResponse(r=>r.url()===url && r.request().method()==='POST')
    await click(selector)
    const response=await pending
    assert.ok(response.ok(),await response.text())
    const next=await response.json()
    assert.equal(writes.length,count+1)
    assert.equal(writes.at(-1).type,type)
    assert.equal(writes.at(-1).version,before.version)
    assert.equal(next.version,before.version+1)
    assert.deepEqual(next.excluded,before.excluded)
    if (fromCard) {
      await el('.order-summary .quote-value strong').filter({hasText:money(next.quote.total)}).waitFor()
      await checkScene(next)
    }
    return next
  }
  async function undo(initial) {
    await open()
    await click('[data-action=menu]')
    const next=await save('[data-action=undo]','undo')
    assert.deepEqual(next.placements,initial.placements)
    assert.deepEqual(next.quote,initial.quote)
    assert.deepEqual(next.settings,initial.settings)
    return next
  }
  async function capture(name) {
    if(!process.env.EVIDENCE)return
    await mkdir(process.env.EVIDENCE,{recursive:true})
    await page.screenshot({path:join(process.env.EVIDENCE,name+'.png')})
  }
  async function ask(text) {
    await open()
    await click('.quote [data-action=edit]')
    await click('[data-action=chat]')
    await el('select[name=mode]').selectOption('local')
    const field=el('textarea[name=brief]')
    await field.fill(text)
    await field.press('Enter')
    await page.waitForFunction(()=>!document.querySelector('textarea[name=brief]').value)
    const reply=await el('.chat-log .reply').first().innerText()
    console.log(text,reply)
    return reply
  }
  return {page,el,click,open,read,configure,orders,pick,exclude,save,undo,capture,writes,id,ask}
}

async function mixedChairs(t) {
  const {id,page,el,click,read,configure,orders,pick,exclude,save,undo,capture,writes}=await visit(t,'Sillas')
  const a='306.054.23',b='004.572.35'
  await configure({work:false,seats:4})
  // El configurador elige una familia. Sembramos dos SKU en el diseño de prueba
  // como en room-quote, sin sustituir la distribución, la API ni el cotizador.
  const file=join(host.dataDir,'sales',id+'.json')
  const fixture=JSON.parse(await readFile(file))
  const chairs=places(fixture.state.design,'chair')
  assert.equal(chairs.length,4)
  chairs[0].sku=chairs[1].sku=a
  await writeFile(file,JSON.stringify(fixture))
  const initial=await read()
  assert.equal(initial.settings.choices.chair,b)
  const check=async (state,removed)=>{
    assert.deepEqual(state.settings.removedFurniture,removed)
    assert.deepEqual(places(state,'chair'),chairs.filter(p=>!removed.includes(p.id)))
    assert.equal(line(state,a)?.qty ?? 0,2-removed.length)
    assert.deepEqual(line(state,b),line(initial,b))
    assert.equal(state.quote.total,initial.quote.total-removed.length*line(initial,a).subtotal/2)
    await orders(state)
  }
  await check(initial,[])
  for(const sku of [a,b]) {
    await pick(sku)
    assert.equal(await el('.product-title').textContent(),initial.catalog.find(p=>p.sku===sku).name)
    assert.ok((await el('.product-amount').innerText()).includes(money(line(initial,sku).subtotal)))
    await say(page,'setView',{view:'home'})
    assert.equal(await el('.product-title').textContent(),initial.catalog.find(p=>p.sku===sku).name)
    await capture(sku===a?'sandsberg':'lisabo')
    await exclude(sku)
    const field=el('#remove-furniture select')
    const keys=chairs.filter(p=>(p.sku ?? b)===sku).map(p=>p.id)
    assert.deepEqual(await field.locator('option:enabled').evaluateAll(items=>items.map(i=>i.value)),keys)
    assert.equal(await field.inputValue(),'')
    await click('#remove-furniture [value=cancel]')
    assert.deepEqual(await read(),initial)
    assert.equal(writes.length,0)
    await click('.quote-back')
    assert.equal(await el('.order-item:has(:focus)').getAttribute('data-sku'),sku)
  }
  await pick(a)
  await exclude(a)
  await el('#remove-furniture select').selectOption(chairs[1].id)
  await check(await save('#remove-furniture [value=one]'),[chairs[1].id])
  await capture('una-sandsberg')
  await check(await undo(initial),[])
  await pick(a)
  await exclude(a)
  await check(await save('#remove-furniture [value=all]'),chairs.slice(0,2).map(p=>p.id))
  await capture('solo-lisabo')
  await check(await undo(initial),[])
  // Una segunda sesión retira una silla con el selector aún abierto.
  await pick(a)
  await exclude(a)
  const updated=await configure({removedFurniture:[chairs[1].id]})
  await el('#remove-furniture').filter({hasText:'La propuesta cambió'}).waitFor()
  assert.equal(await el('#remove-furniture [value=all]').count(),0)
  assert.equal(await el('#remove-furniture option:enabled').getAttribute('value'),chairs[0].id)
  await click('#remove-furniture [value=cancel]')
  assert.deepEqual(await read(),updated)
  assert.equal(writes.length,4)
}

async function restoreWorkspace(t) {
  const {page,ask,open,read,configure,orders,pick,save,capture,writes}=await visit(t,'Escritorio')
  const first=await read()
  assert.equal(first.settings.work,false)
  assert.equal(places(first,'desk').length,0)
  const previous=places(first,'rug')[0].id
  await configure({removedFurniture:[previous]})
  const voice=()=>say(page,'previewDesign',{work:true})
  async function check(work,version) {
    const state=await read()
    console.log('Puesto',state.version,state.placements.filter(p=>['desk','office'].includes(p.kind)).map(p=>p.id))
    assert.equal(state.version,version)
    assert.equal(writes.length,version-2)
    assert.equal(state.settings.work,work)
    assert.deepEqual(state.settings.removedFurniture,[previous])
    for(const kind of ['desk','office']) {
      assert.equal(places(state,kind).length,Number(work))
      assert.equal(line(state,state.settings.choices[kind])?.qty ?? 0,Number(work))
    }
    assert.equal(places(state,'chair').length,2)
    await orders(state)
    return state
  }
  await ask('Agrega un escritorio')
  const initial=await check(true,3)
  const remove=async (s,kind)=>{
    const sku=s.settings.choices[kind]
    await pick(sku)
    const next=await save('.exclude-piece [data-action="exclude:'+sku+'"]')
    assert.equal(next.quote.total,s.quote.total-line(s,sku).subtotal)
    assert.deepEqual(next.settings.removedFurniture,[previous,places(s,kind)[0].id])
    await orders(next)
  }
  await remove(initial,'desk')
  await ask('Agrega un escritorio')
  await capture('escritorio')
  const restored=await check(true,5)
  assert.deepEqual(restored.quote,initial.quote)
  assert.deepEqual(restored.placements,initial.placements)
  await remove(restored,'office')
  await open()
  assert.match(await voice(),/Puesto de trabajo guardado/)
  await check(true,7)
  await open()
  await voice()
  assert.equal(writes.length,5)
  await check(true,7)
  await ask('Quita el escritorio')
  await check(false,8)
  await ask('Agrega un escritorio')
  const added=await check(true,9)
  await remove(added,'desk')
  await open()
  await say(page,'previewDesign',{style:'clay'})
  const clay=await read()
  assert.equal(clay.settings.style,'clay')
  assert.equal(places(clay,'desk').length,0)
  assert.deepEqual(clay.settings.removedFurniture,[previous,places(added,'desk')[0].id])
  await orders(clay)
  await open()
  await voice()
  const complete=await check(true,12)
  assert.equal(complete.settings.style,'clay')
}

async function removeTV(t) {
  const {el,click,read,configure,orders,pick,exclude,save,undo,capture,writes}=await visit(t,'Televisor')
  const previous=places(await read(),'rug')[0].id
  const initial=await configure({removedFurniture:[previous]})
  const {tv,console:rack}=initial.settings.choices
  assert.equal(tv,'132106787')
  await orders(initial)
  await pick(tv)
  assert.match(await el('.product-amount').innerText(),/rack/i)
  await exclude(tv)
  const dialog=el('#remove-furniture')
  await dialog.waitFor()
  assert.ok(await dialog.isVisible(),await el('#notice').textContent())
  assert.match(await dialog.innerText(),/rack/i)
  assert.match(await dialog.innerText(),/televisor/i)
  await capture('televisor')
  await click('#remove-furniture [value=cancel]')
  assert.equal(writes.length,0)
  assert.deepEqual(await read(),initial)
  await exclude(tv)
  const removed=await save('#remove-furniture [value=one]')
  const expected=[previous,places(initial,'console')[0].id]
  assert.deepEqual(writes.at(-1).patch.removedFurniture,expected)
  assert.deepEqual(removed.settings.removedFurniture,expected)
  assert.equal(places(removed,'console').length,0)
  assert.equal(line(removed,tv),undefined)
  assert.equal(line(removed,rack),undefined)
  assert.equal(removed.quote.total,initial.quote.total-line(initial,tv).subtotal-line(initial,rack).subtotal)
  await orders(removed)
  await capture('sin-rack')
  await orders(await undo(initial))
  await pick(rack)
  const direct=await save('.exclude-piece [data-action="exclude:'+rack+'"]')
  assert.deepEqual(direct.quote,removed.quote)
  await undo(initial)
  for(const [locked,selected] of [['tv',rack],['console',tv]]) {
    const state=await configure({locks:[locked]})
    await orders(state)
    await pick(selected)
    await exclude(selected)
    await el('#notice').filter({hasText:/libera/i}).waitFor()
    assert.deepEqual(await read(),state)
    assert.equal(writes.length,4)
  }
}

test('sin espacio para el puesto, ni confirma el alta ni guarda una propuesta parcial',async t=>{
  const geometry={width:4,depth:5,height:2.55,scale:'width',
    walls:[[-2,-2.5,2,-2.5],[2,-2.5,2,2.5],[2,2.5,-2,2.5],[-2,2.5,-2,-2.5]]
      .map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.12})),
    program:{labels:[{id:'r1',type:'studio',x:0,z:0}]}}
  const {page,open,read,configure,capture,writes}=await visit(t,'Estudio',geometry)
  const initial=await configure({work:false})
  await open()
  const reply=await say(page,'previewDesign',{work:true})
  console.log('Estudio de 20 m²',reply)
  assert.match(reply,/espacio/i)
  assert.doesNotMatch(reply,/guardado|agregado/i)
  assert.deepEqual(writes,[])
  assert.deepEqual(await read(),initial)
  await capture('sin-espacio')
})

// La rama con el motor de Clemente siempre exige retiradas reales, sin
// interceptar respuestas ni aceptar una simulación si falla el guardado.
if (furniture.activeFurniture) {
  test('Cambiar conserva el SKU y permite retirar una o todas las sillas del modelo elegido',mixedChairs)
  test('escritorio y silla de oficina se recuperan por texto y por voz',restoreWorkspace)
  test('el intérprete conserva las claves antiguas ajenas y deja el encargo compuesto en borrador',async t=>{
    const {read,configure,ask,writes,save,orders}=await visit(t,'Olivo',null)
    const initial=await configure({work:true,removedFurniture:['chair:1','desk:0','office:0']})
    assert.match(await ask('Necesito un escritorio para trabajar en casa'),/Puesto de trabajo en el borrador/)
    assert.deepEqual(writes,[])
    assert.deepEqual(await read(),initial)
    const saved=await save('#request button[type=submit]')
    assert.deepEqual(saved.settings.removedFurniture,['chair:1'])
    for(const kind of ['chair','desk','office'])assert.equal(places(saved,kind).length,1)
    await orders(saved)
  })
  test('el televisor requiere confirmar el retiro del rack, admite cancelar y respeta los bloqueos',removeTV)
} else {
  test('el visor anterior pide confirmación y conserva la propuesta si el motor rechaza la retirada',async t=>{
    const {el,page,id,click,read,configure,orders,pick,exclude,writes}=await visit(t,'Motor anterior')
    const initial=await configure({work:false})
    await orders(initial)
    await pick(initial.settings.choices.tv)
    await exclude(initial.settings.choices.tv)
    await click('#remove-furniture [value=cancel]')
    assert.equal(writes.length,0)
    await exclude(initial.settings.choices.tv)
    const pending=page.waitForResponse(r=>r.url()===host.baseUrl+'/api/'+id && r.request().method()==='POST')
    await click('#remove-furniture [value=one]')
    assert.equal((await pending).status(),400)
    await el('#notice').filter({hasText:'Ajuste desconocido.'}).waitFor()
    assert.deepEqual(writes[0].patch.removedFurniture,[places(initial,'console')[0].id])
    assert.deepEqual(await read(),initial)
  })
}
