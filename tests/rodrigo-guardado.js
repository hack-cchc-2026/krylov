// Dos compradores del 101 usan la sala real. Solo se interceptan los fallos
// de transporte y el tiempo de respuesta de una escritura.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {rm} from 'node:fs/promises'
import {showcase} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'
import {launchBrowser} from './browser.js'

delete process.env.HABITA_STAFF_PIN
delete process.env.HABITA_ENSAYO
const options=await showcase()
const server=await createHostServer(options)
server.listen(0,'127.0.0.1')
await once(server,'listening')
const root='http://127.0.0.1:'+server.address().port
let browser
try {
  if (process.platform==='darwin') process.env.CFFIXED_USER_HOME??=options.dataDir
  browser=await launchBrowser()
  const page=await browser.newPage({locale:'es-CL',reducedMotion:'reduce'})
  page.setDefaultTimeout(10000)
  const errors=[],writes=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',request=>{
    if(request.method()==='POST' && request.postDataJSON().type==='configure')writes.push(request.postDataJSON())
  })
  const el=selector=>page.locator(selector)
  const get=async key=>(await page.request.get(root+'/api/'+key)).json()
  const post=async(key,data)=>{
    const result=await page.request.post(root+'/api/'+key,{headers:{Origin:root},data})
    assert.ok(result.ok(),await result.text())
    return result.json()
  }
  const summary=async id=>(await get('sales')).sales.find(s=>s.id===id)
  const open=async id=>{
    await page.goto(root+'/?s='+id+'&vista=planta&desde=propuestas')
    await el('#voice-start').waitFor()
  }
  await page.goto(root+'/ventas.html')
  const {units:[unit]}=await post('properties',{type:'create',role:'inmobiliaria',project:'Pepe',district:'Ñuñoa',
    units:[{floor:1,unit:'101',area:42.6,bedrooms:1,bathrooms:1}]})
  const base=await get(unit.id)
  const create=async alias=>{
    await page.goto(root+'/ventas.html?unidad='+unit.id+'&nueva=1')
    await el('#new-sale [name=alias]').fill(alias)
    await el('#new-sale button[type=submit]').click()
    await el('[data-action="sample:clay"]').waitFor()
    const id=new URL(page.url()).searchParams.get('s')
    assert.equal((await summary(id)).saved,null)
    assert.equal((await get(id)).settings.work,false)
    return id
  }
  const configured=()=>page.waitForResponse(r=>r.request().method()==='POST' &&
    r.request().postDataJSON().type==='configure' && r.ok())
  const choose=async action=>{
    const saved=configured()
    await el('[data-action="'+action+'"]').click()
    await saved
    await el('#voice-start').waitFor()
  }
  const verify=async(id,style,version,work=false)=>{
    await open(id)
    const state=await get(id),sale=await summary(id)
    assert.equal(state.version,version)
    assert.equal(state.settings.style,style)
    assert.equal(state.settings.work,work)
    assert.equal(state.placements.filter(p=>p.kind==='desk').length,Number(work))
    assert.equal(state.placements.filter(p=>p.kind==='office').length,Number(work))
    assert.equal(sale.status,'open')
    assert.equal(sale.saved.style,style)
    assert.equal(sale.saved.total,state.quote.total)
    assert.equal(sale.saved.version,version)
    assert.equal(sale.saved.work,work)
    console.log(sale.alias,style,version,state.quote.total,'escritorio',work)
    return state
  }
  const a=await create('Luz')
  await choose('sample:clay')
  await el('.opening [data-action=review]').waitFor()
  assert.equal(writes.length,1)
  const href=await el('a.viewer-back').getAttribute('href')
  await el('[data-action=menu]').click()
  assert.equal(await el('a.sales-list').getAttribute('href'),href)
  await el('a.sales-list').click()
  await el('#sales-detail[open]').waitFor()
  const b=await create('Sol')
  await choose('sample:olive')
  await el('.opening [data-action=review]').click()
  await el('.order-summary').waitFor()
  assert.equal(writes.length,2)
  const savedA=await verify(a,'clay',2)
  const savedB=await verify(b,'olive',2)
  assert.notDeepEqual(savedA.settings.choices,savedB.settings.choices)
  await el('.quote [data-action=edit]').click()
  assert.equal(await el('input[name=work]').count(),0)
  await el('[data-action=chat]').click()
  const speak=async text=>{
    const count=writes.length
    const saved=configured()
    await el('textarea[name=brief]').fill(text)
    await el('textarea[name=brief]').press('Enter')
    await saved
    await el('.chat-log .asked').filter({hasText:text}).first().waitFor()
    assert.equal(writes.length,count+1)
  }
  await speak('Agrega un escritorio')
  await verify(b,'olive',3,true)
  await el('.quote [data-action=edit]').click()
  await choose('style:clay')
  await verify(b,'clay',4,true)
  await el('.quote [data-action=edit]').click()
  await el('[data-action=chat]').click()
  await speak('Quita el escritorio')
  await verify(b,'clay',5)
  await el('.quote [data-action=edit]').click()
  await choose('style:olive')
  await verify(b,'olive',6)
  assert.deepEqual(await get(a),savedA)
  assert.deepEqual(await get(unit.id),base)
  // La segunda elección llega cuando la primera aún está en tránsito.
  const c=await create('Cielo')
  const api=root+'/api/'+c
  let release,intercept
  const delayed=new Promise(resolve=>{release=resolve})
  const received=new Promise(resolve=>{intercept=resolve})
  await page.route(api,async route=>{
    if (route.request().method()==='POST' && route.request().postDataJSON().type==='configure') {
      intercept()
      await delayed
    }
    await route.continue()
  })
  const count=writes.length
  await el('[data-action="sample:clay"]').click()
  await received
  await el('[data-action="sample:olive"]').click()
  await el('a.viewer-back').click()
  assert.equal(new URL(page.url()).searchParams.get('s'),c)
  assert.equal(writes.length,count+1)
  const done=page.waitForResponse(r=>r.url()===api && r.request().method()==='POST' &&
    r.request().postDataJSON().type==='configure' && r.request().postDataJSON().patch.style==='olive')
  release()
  assert.ok((await done).ok())
  assert.deepEqual(writes.slice(count).map(w=>w.version),[1,2])
  await page.unroute(api)
  await verify(c,'olive',3)
  // La otra pestaña gana la carrera. La elección local queda para revisar.
  await el('.quote [data-action=edit]').click()
  await page.route(api,async route=>{
    const r=route.request()
    if (r.method()==='POST' && r.postDataJSON().type==='configure') {
      assert.ok(await el('#budget').isDisabled())
      assert.ok(await el('[data-action="style:olive"]').isEnabled())
      await post(c,{type:'configure',version:3,patch:{style:'natural'}})
      return route.fulfill({status:409,json:{error:'Versión anterior'}})
    }
    await route.continue()
  })
  await el('[data-action="style:clay"]').click()
  await el('#notice.on').filter({hasText:'sin confirmar'}).waitFor()
  await el('[data-action="style:clay"][aria-pressed=true]').waitFor()
  assert.equal((await get(c)).settings.style,'natural')
  assert.equal((await get(c)).version,4)
  await page.unroute(api)
  const reviewed=configured()
  await el('#request [type=submit]').click()
  await reviewed
  await verify(c,'clay',5)
  // Una respuesta de red fallida no debe dar por persistido el ajuste.
  await el('.quote [data-action=edit]').click()
  await page.route(api,route=>{
    const r=route.request()
    return r.method()==='POST' && r.postDataJSON().type==='configure' ? route.abort() : route.continue()
  })
  await el('[data-action="style:olive"]').click()
  await el('#notice.on').waitFor()
  assert.doesNotMatch(await el('#notice').innerText(),/guardado/i)
  assert.equal((await get(c)).version,5)
  assert.ok(await el('#budget').isEnabled())
  await el('a.viewer-back').click()
  await el('dialog[open]').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('s'),c)
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
  await rm(options.dataDir,{recursive:true,force:true})
}
