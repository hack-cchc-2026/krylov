// Consultas comunales y cotización de la dirección municipal en un carro
// anónimo temporal de Mademsa. No se reservan productos ni se compra.
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchBrowser } from './browser.js'
import { dayAfter, today } from '../engine/calendar.js'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-fechas-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if (!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/logistica'
mkdirSync(folder,{recursive:true})
const observations={errors:[]}
const deadline=dayAfter(today(),6)
const day=new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',month:'long',day:'numeric'}).format(new Date(deadline+'T12:00Z'))
let browser
try {
  browser=await launchBrowser()
  const page=await browser.newPage({locale:'es-CL',timezoneId:'America/Santiago',viewport:{width:1440,height:900},reducedMotion:'reduce'})
  page.setDefaultTimeout(95000)
  page.on('pageerror',e=>observations.errors.push(e.message))
  const click=action=>page.locator('[data-action="'+action+'"]').first().click()
  const shot=key=>page.screenshot({path:join(folder,key+'.png')})
  const read=id=>fetch(root+'/api/'+id).then(r=>r.json())
  const act=async(id,type,patch)=>{
    const state=await read(id)
    const r=await fetch(root+'/api/'+id,{method:'POST',headers:{'Content-Type':'application/json',Origin:root},
      body:JSON.stringify({type,patch,version:state.version})})
    const result=await r.json()
    assert.ok(r.ok,result.error)
    return result
  }
  const start=async(id,choices={})=>{
    const state=await act(id,'configure',{district:'Ñuñoa',keys:today(),deadline,choices})
    await page.goto(root+'/?s='+id+'&vista=planta')
    await click('review')
    await page.locator('.route-box>summary').click()
    await page.locator('[data-check-mode=items]').click()
    return state
  }
  const box=page.locator('.route-box')
  const search=async name=>{
    const result=page.waitForResponse(async r=>{
      if(!r.url().startsWith(root+'/api/') || r.request().method()!=='POST')return false
      const data=r.request().postDataJSON()
      return data.type==='dispatch' && data.op==='status' && !!(await r.json()).result
    })
    await box.locator('[data-route=search]').click()
    const {result:report}=await (await result).json()
    observations[name]=report
    console.log(JSON.stringify(report))
    assert.equal(report.rows.length,1)
    assert.equal(report.deadline,deadline)
    assert.doesNotMatch(JSON.stringify(report),/Irarrázaval|-33\.45423|"number":|"street":/)
    await box.locator('.route-head').waitFor()
    await box.locator('.route-head').evaluate(e=>e.scrollIntoView({block:'start'}))
    await shot(name)
    return report
  }
  // Renovar la lista antes del recorrido evita cambiar una versión en medio de la prueba.
  await act('FECHAS01','refresh')
  const initial=await start('FECHAS01',{bed:'16015895'})
  await box.locator('[name=piece]').selectOption('bed')
  const beds=await search('camas')
  assert.equal(beds.rows[0].scope,'district')
  assert.ok(beds.rows[0].date)
  if(beds.changes.bed){
    const target=beds.changes.bed
    assert.ok(beds.rows[0].options.some(o=>o.sku===target && o.date<=deadline && o.status==='onTime'))
    await click('deliveryCompare:'+target)
    await page.locator('[data-action=accept]').first().waitFor()
    assert.equal((await read(initial.id)).settings.choices.bed,initial.settings.choices.bed)
    await shot('comparar')
    await click('accept')
    await page.waitForFunction(async id=>(await (await fetch('/api/'+id)).json()).settings.choices.bed!== '16015895',initial.id)
    const after=await read(initial.id)
    assert.equal(after.settings.choices.bed,target)
    assert.equal(after.quote.total,beds.rows[0].options.find(o=>o.sku===target).total)
    assert.equal(after.prepared,null)
    observations.newTotal=after.quote.total
  }
  await page.goto(root+'/?s=FECHAS02&vista=planta')
  await click('chat')
  const tip=page.locator('[data-action="suggest:0"]')
  assert.ok((await tip.innerText()).includes(day))
  const message=page.waitForResponse(r=>r.request().method()==='POST' && r.request().postDataJSON()?.type==='interpret')
  await tip.click()
  const plan=await (await message).json()
  observations.advice=plan
  console.log(JSON.stringify(plan))
  assert.equal(plan.logistics,true)
  assert.equal(plan.patch.deadline,deadline)
  assert.match(plan.message,/comuna/)
  const draft=await read('FECHAS02')
  assert.equal(draft.configured,false)
  if(beds.changes.bed && draft.settings.choices.bed==='16015895') assert.equal(plan.patch.choices.bed,beds.changes.bed)
  await page.locator('.chat-log .reply').first().waitFor()
  if(plan.comparison){
    assert.equal(await page.locator('.delivery-dates b').last().innerText(),plan.comparison.to.name)
    assert.match(await page.locator('.delivery-gain').innerText(),/antes/)
  }
  await shot('conversacion')
  await page.setViewportSize({width:390,height:844})
  await shot('chat-movil')
  assert.ok(await page.locator('.chat-log').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
  await page.setViewportSize({width:1440,height:900})
  await start('FECHAS03',{fridge:'856904418'})
  await box.locator('[name=piece]').selectOption('fridge')
  await box.locator('[name=scope]').selectOption('point')
  await box.locator('[data-destination=public]').click()
  await box.locator('[name=confirmed]').check()
  await box.locator('[name=share][value=Mademsa]').check()
  const point=await search('domicilio')
  assert.equal(point.rows[0].sku,'856904418')
  assert.equal(point.rows[0].scope,'address')
  assert.deepEqual(point.consulted,['Mademsa'])
  if(point.rows[0].status==='coverage')assert.equal(point.rows[0].date,undefined)
  await page.setViewportSize({width:390,height:844})
  await box.locator('.route-head').evaluate(e=>e.scrollIntoView({block:'start'}))
  await shot('movil')
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1))
  assert.deepEqual(observations.errors,[])
} finally {
  writeFileSync(join(folder,'consulta.json'),JSON.stringify(observations,null,2))
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
