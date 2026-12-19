// Recorrido con servidor y perfil desechables. Imágenes y geometría se obtienen
// de las mismas rutas que usa el comprador al ingresar una nueva propiedad.
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {launchBrowser} from './browser.js'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-plans-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if(!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/planos'
mkdirSync(folder,{recursive:true})
const viewport={width:1440,height:920},record=!!process.env.RECORD
const live=!!process.env.CHECK_LOGISTICS
const report={errors:[],shots:[]}
let browser,page
try {
  browser=await launchBrowser()
  page=await browser.newPage({viewport,locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:record?'no-preference':'reduce',
    recordVideo:record?{dir:process.env.HABITA_DATA,size:viewport}:undefined})
  page.setDefaultTimeout(22000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('request',req=>{
    if(req.url().endsWith('/api/properties') && req.postData()?.includes('data:image'))report.errors.push('Se envió la imagen.')
  })
  const shot=async (name,ms=300)=>{
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForTimeout(ms)
    await sharp(await page.screenshot()).webp({quality:95}).toFile(join(folder,name+'.webp'))
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth+1),'Desborde en '+name)
    report.shots.push(name)
    console.log(name)
  }
  const click=action=>page.locator('[data-action="'+action+'"]').first().click()
  const view=name=>page.locator('[data-view="'+name+'"]').click()
  const fill=(name,value)=>page.locator('[name="'+name+'"]').first().fill(String(value))
  const items=async()=> (await fetch(root+'/api/properties').then(r=>r.json())).units
  const url='/unidades.html?rol=inversionista'
  const waitModel=()=>page.waitForSelector('.plan-frame canvas')
  const next=()=>page.locator('#next').click()
  await page.goto(root+url+'&ejemplo=1')
  await waitModel()
  await shot('maqueta',950)
  if(!record){
    await page.setViewportSize({width:1017,height:624})
    await shot('portatil')
    for(const selector of ['#next','.plan-outline']) {
      const box=await page.locator(selector).boundingBox()
      assert.ok(box.y+box.height<=624,selector+' queda fuera del portátil')
    }
    await page.setViewportSize(viewport)
  }
  await view('map')
  const segments=page.locator('[data-wall]')
  assert.equal(await segments.count(),15)
  await shot('trazado',650)
  await view('bedroom')
  await shot('asignacion',record?1300:360)
  await view('map')
  if(!record) {
    await segments.nth(3).focus()
    await page.keyboard.press('Enter')
    assert.equal(await segments.count(),14)
    await view('undo')
    assert.equal(await segments.count(),15)
    await view('calibrate')
    await fill('width','11,00')
    await fill('height','2,70')
    await page.locator('.plan-metrics [type=submit]').click()
    assert.match(await page.locator('output').innerText(),/11,00 × 7,15/)
    await view('calibrate')
    await fill('height','2,55')
    await page.locator('.plan-metrics [type=submit]').click()
    await view('calibrate')
    await view('area')
    await page.setViewportSize({width:390,height:844})
    await page.locator('.drawing').scrollIntoViewIfNeeded()
    await shot('trazado-movil')
    await page.setViewportSize(viewport)
  }
  await view('model')
  await waitModel()
  assert.equal((await items()).length,0)
  await next()
  await page.locator('.plan-ready').waitFor()
  await shot('revision')
  await click('save')
  await page.locator('.opening .catalogue').waitFor()
  const [unit]=await items()
  assert.equal(unit.geometry.width,10)
  assert.equal(unit.geometry.rooms.length,4)
  const state=()=>fetch(root+'/api/'+unit.id).then(r=>r.json())
  assert.equal(await page.locator('canvas[aria-label^="Planta 3D ·"]').count(),1)
  await shot('planta',record?3200:1850)
  await click('lens:vacant')
  await shot('planta-vacia',950)
  assert.equal(await page.locator('#stage canvas').getAttribute('aria-description'),'Unidad sin amoblar')
  await click('lens:furnished')
  await page.waitForTimeout(630)
  await click('lens:inside')
  await shot('interior',record?2900:1450)
  if(live) {
    await click('chat')
    const response=page.waitForResponse(r=>r.request().method()==='POST' && r.request().postDataJSON()?.type==='interpret',{timeout:99000})
    await click('suggest:0')
    const advice=await (await response).json()
    assert.equal(advice.logistics,true)
    await page.locator('.chat-log .reply').first().waitFor()
    const initial=await state()
    assert.equal(initial.configured,false)
    report.advice=advice
    console.log(advice.message)
    await shot('atraso',record?4500:1650)
    if(advice.comparison) {
      assert.equal(advice.comparison.district,'Ñuñoa')
      assert.ok(advice.comparison.from.date>advice.patch.deadline && advice.comparison.to.date<=advice.patch.deadline)
      assert.ok(advice.patch.choices.bed && initial.settings.choices.bed!==advice.patch.choices.bed)
    }
    if(advice.delay) {
      assert.ok(advice.delay.to.date>advice.patch.deadline)
      assert.equal(initial.settings.choices.bed,advice.delay.original)
      assert.ok(!advice.patch.choices.bed)
      await click('later')
      await page.locator('.chat-log .reply').first().filter({hasText:'Borrador al'}).waitFor()
      assert.equal((await state()).configured,false)
      await shot('reprogramacion',record?2700:950)
    }
    await page.locator('#request [type=submit]').click()
  } else {
    await click('sample:japandi')
    await page.locator('[data-action="sample:japandi"][aria-pressed=true]').waitFor()
    await shot('japandi',1250)
    await click('lens:vacant')
    await shot('interior-vacio',910)
    await click('lens:furnished')
    await page.waitForTimeout(800)
    await click('start')
  }
  await page.locator('.quote').waitFor()
  for(const [name,room] of [['dormitorio','bedroom'],['cocina','kitchen'],['comedor','living']]) {
    await click('view:'+room)
    await shot(name,record?2700:1250)
  }
  const draft=await state()
  if(live) {
    if(report.advice.comparison) assert.equal(draft.settings.choices.bed,report.advice.patch.choices.bed)
    if(report.advice.delay)assert.equal(draft.settings.choices.bed,report.advice.delay.sku)
    assert.equal(draft.settings.deadline,report.advice.delay?.to.date || report.advice.patch.deadline)
    assert.equal(draft.prepared,null)
  } else assert.equal(draft.settings.style,'japandi')
  assert.equal(draft.quote.feasible,true)
  assert.equal(draft.placements.length+1,draft.quote.units)
  report.plan={width:draft.unit.geometry.width,depth:draft.unit.geometry.depth,walls:draft.unit.geometry.walls.length,
    area:draft.unit.area,rooms:draft.unit.geometry.rooms.length,units:draft.quote.units,total:draft.quote.total}
  if(record) {
    const video=page.video()
    await page.close()
    await video.saveAs(join(folder,'recorrido.webm'))
  } else {
    await page.goto(root+'/unidades.html?unidad='+unit.id)
    await waitModel()
    await click('plan')
    await page.getByRole('button',{name:'Cerrar',exact:true}).click()
    await fill('area','52')
    await view('bedroom')
    await page.locator('[data-room][aria-pressed=false]').click()
    await next()
    await page.getByText('Cambios guardados').waitFor()
    const edited=await state()
    assert.ok(edited.unit.geometry.width<10)
    assert.ok(edited.placements.find(p=>p.kind==='bed').z<0)
    assert.ok(edited.placements.find(p=>p.kind==='desk').z>0)
    await page.goto(root+'/unidades.html?rol=inmobiliaria')
    await fill('project','Mirador')
    await fill('district','Providencia')
    await fill('last','2')
    await fill('count','2')
    await fill('area','65')
    await page.locator('[data-layout-open]').click()
    await page.locator('dialog [name=bedrooms]').fill('2')
    await page.locator('[data-layout-apply]').click()
    await page.locator('input[name=drawing]').setInputFiles('public/atelier/plano-ejemplo.png')
    await waitModel()
    await shot('pisos')
    await next()
    await click('save')
    await page.locator('.group').first().waitFor()
    const batch=(await items()).filter(u=>u.project==='Mirador')
    assert.equal(batch.length,4)
    assert.ok(batch.every(u=>u.geometry.walls.length===15))
    await page.setViewportSize({width:390,height:844})
    await page.goto(root+'/?s='+batch[1].id+'&vista=planta')
    await page.locator('.catalogue').waitFor()
    await shot('planta-movil',1500)
  }
  assert.deepEqual(report.errors,[])
  writeFileSync(join(folder,'verificacion.json'),JSON.stringify(report,null,2))
  console.log(report.plan)
} catch(e) {
  console.log(report.errors)
  if(page && !page.isClosed())await page.screenshot({path:join(folder,'error.png')})
  throw e
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
