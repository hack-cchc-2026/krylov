import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { launchBrowser } from './browser.js'
import { setup } from './host/harness.js'
import { step } from './host/steps.js'
import { installVoice, say, startVoice } from './host/voice.js'
import { journey } from './host-integrated.js'
import { demo } from './host/demo.js'
import { historicalProgram } from './offers/fixtures.js'

// Se compara una región del WebGL libre de botones, etiquetas y dobles.
async function pixels(page) {
  const area=await page.screenshot({clip:{x:640,y:330,width:470,height:350}})
  return sharp(area).greyscale().resize(100,80).raw().toBuffer()
}
function difference(a,b) {
  return a.reduce((sum,value,i)=>sum+Math.abs(value-b[i]),0)/a.length
}
const frames=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
const state=async(page,ctx)=>(await page.request.get(ctx.baseUrl+'/api/'+ctx.saleId)).json()
async function evidence(page,name) {
  if (!process.env.EVIDENCE) return
  await mkdir(process.env.EVIDENCE,{recursive:true})
  await page.screenshot({path:join(process.env.EVIDENCE,name+'.png')})
}

async function menu(page,open=true) {
  if (await page.locator('#unit-menu').isVisible()!==open) await page.locator('[data-action=menu]').click()
  if (open) await page.locator('#visit-settings').waitFor()
}
async function daylight(page) {
  await menu(page)
  await page.getByRole('button',{name:'De día',exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('#daylight').dataset.lighting==='day')
}
async function stage(page,ctx) {
  const before=await state(page,ctx)
  assert.equal(before.settings.work,false)
  await startVoice(page)
  const delayed=await page.evaluate(()=>voiceProbe.begin())
  assert.match(await page.locator('#voice-status').textContent(),/Actualizando/)
  assert.deepEqual(await page.evaluate(()=>[voiceProbe.stopped,voiceProbe.closed]),[1,0])
  // Otra frase antes de la respuesta no debe generar una segunda petición.
  await page.evaluate(()=>voiceProbe.begin())
  assert.equal(await page.evaluate(()=>voiceProbe.commands.length),1)
  await page.locator('[data-action="lens:inside"]').first().click()
  await menu(page)
  await page.locator('#voice-room').selectOption('bedroom')
  await page.waitForFunction(()=>document.querySelector('#voice-room').value==='bedroom' && location.search.includes('bedroom'))
  await menu(page,false)
  await page.evaluate(turn=>voiceProbe.finish(turn,'setView',{view:'kitchen'}),delayed)
  await frames(page)
  assert.equal(await page.locator('#voice-room').inputValue(),'bedroom')
  assert.equal(await page.evaluate(()=>voiceProbe.spoken.length),0)
  const stage=page.locator('#stage canvas')
  assert.doesNotMatch(await stage.getAttribute('aria-description'),/Escritorio/i)
  await startVoice(page)
  await page.evaluate(()=>{
    const probe=window.voiceProbe
    const canvas=document.querySelector('#stage canvas')
    const observe=new MutationObserver(()=>{
      if (!/escritorio/i.test(canvas.getAttribute('aria-description'))) return
      observe.disconnect()
      requestAnimationFrame(()=>requestAnimationFrame(()=>{probe.visible=performance.now()-probe.start}))
    })
    observe.observe(canvas,{attributes:true,attributeFilter:['aria-description']})
    probe.start=performance.now()
    probe.finish(probe.begin(),'previewDesign',{work:true,totalUf:55})
  })
  await page.waitForFunction(()=>window.voiceProbe.visible && document.querySelector('#voice-output').textContent)
  const {visible,spoken}=await page.evaluate(()=>({visible:Math.round(voiceProbe.visible),spoken:voiceProbe.spoken}))
  assert.equal(spoken.length,0)
  assert.match(await page.locator('#voice-output').textContent(),/Sin cotización/)
  assert.equal(await page.locator('#voice-start').isVisible(),true)
  assert.equal(await page.locator('#voice-start').getAttribute('data-mode'),'idle')
  await page.evaluate(()=>voiceProbe.begin())
  assert.deepEqual(await page.evaluate(()=>[voiceProbe.commands.filter(c=>c.type==='response.create').length,
    voiceProbe.opened,voiceProbe.closed,voiceProbe.stopped]),[2,2,2,2])
  assert.equal(await page.locator('[name=work]').count(),0)
  assert.equal(await page.locator('#voice-room').inputValue(),'workspace')
  assert.match(await stage.getAttribute('aria-description'),/Escritorio/i)
  await evidence(page,'604-trabajo')
  await page.setViewportSize({width:320,height:568})
  await frames(page)
  assert.equal(await page.evaluate(()=>{
    const controls=document.querySelector('#voice').getBoundingClientRect()
    return controls.bottom<=document.querySelector('aside.edit').getBoundingClientRect().top
  }),true,'La voz tapa el editor en pantalla pequeña')
  await evidence(page,'604-movil')
  await page.setViewportSize({width:1440,height:900})
  await frames(page)
  assert.equal((await state(page,ctx)).version,before.version)
  assert.match(await say(page,'placeOwnedItem'),/no están disponibles/)
  assert.match(await say(page,'readQuote'),/no es el precio final/)
  assert.match(await say(page,'setLighting',{lighting:'day'}),/Día/)
  await say(page,'setView',{view:'home'})
  const floor=await pixels(page)
  assert.match(await say(page,'setView',{view:'bedroom'}),/Dormitorio/)
  assert.match(await page.locator('#voice-output').textContent(),/Ver camas/)
  assert.equal(await page.locator('#voice-hints').count(),0)
  const room=await pixels(page)
  assert.match(await say(page,'setLighting',{lighting:'night'}),/Noche/)
  assert.equal(await page.locator('#daylight').getAttribute('data-lighting'),'night')
  const dark=await pixels(page)
  await evidence(page,'604-noche')
  const camera=Math.round(difference(floor,room)),night=Math.round(difference(room,dark))
  assert.ok(camera>5 && night>5,'No cambió el contenido 3D · '+JSON.stringify({camera,night}))
  assert.match(await say(page,'approve',{}),/Solo puedo simular/)
  assert.match(await say(page,'previewDesign',{work:false,role:'staff'}),/Solo puedo simular/)
  assert.match(await stage.getAttribute('aria-description'),/Escritorio/i)
  assert.deepEqual(await state(page,ctx),before)
  return {firstVisibleMs:visible,camera,night}
}

async function compareBeds(page,ctx) {
  const before=await state(page,ctx)
  const stage=page.locator('#stage canvas')
  const cards=page.locator('.chat-options button')
  const speech=await say(page,'showAlternatives',{kind:'bed'})
  assert.match(speech,/3 opciones de cama/)
  assert.equal(await cards.count(),3)
  const names=await cards.allTextContents()
  // La conversación muestra tres opciones compatibles del catálogo ampliado.
  const beds=names.map(text=>before.catalog.find(p=>p.kind==='bed' && text.includes(p.name)))
  assert.ok(beds.every(Boolean),names.join('\n'))
  assert.equal(new Set(beds.map(bed=>bed.sku)).size,3)
  for (const [index,bed] of beds.entries())
    assert.ok(names[index].includes('$'+bed.price.toLocaleString('es-CL')))
  const original=await stage.getAttribute('aria-description')
  await evidence(page,'604-camas')
  const change=page.waitForResponse(r=>r.url()===ctx.baseUrl+'/api/'+ctx.saleId &&
    r.request().method()==='POST' && r.request().postDataJSON()?.type==='preview')
  assert.match(await say(page,'previewAlternative',{position:2}),/Opción 2 en 3D/)
  const draft=await (await change).json()
  const sku=draft.settings.choices.bed
  assert.equal(beds[1].sku,sku)
  assert.equal(draft.settings.work,true)
  assert.equal(await cards.nth(1).getAttribute('aria-pressed'),'true')
  const changed=await stage.getAttribute('aria-description')
  assert.notEqual(changed,original)
  // El segundo dormitorio puede tener ya el mismo modelo.
  assert.equal(changed.split('('+sku+')').length-1,draft.quote.lines.find(line=>line.sku===sku).qty)
  await evidence(page,'604-segunda')
  assert.match(await say(page,'restoreItem'),/Opción 3 en 3D/)
  assert.equal(await stage.getAttribute('aria-description'),original)
  const count=await page.evaluate(()=>voiceProbe.opened)
  await cards.nth(0).click()
  await page.locator('[data-action="tryOption:1"][aria-pressed=true]').waitFor()
  await cards.nth(2).click()
  await page.locator('[data-action="tryOption:3"][aria-pressed=true]').waitFor()
  assert.equal(await stage.getAttribute('aria-description'),original)
  await daylight(page)
  assert.equal(await page.evaluate(()=>voiceProbe.opened),count,'Los atajos no deben usar Realtime')
  assert.deepEqual(await state(page,ctx),before)
}

async function expiredVisit(page,ctx) {
  const before=await state(page,ctx)
  assert.ok(before.settings.deadline<before.today)
  assert.equal(await page.locator('#voice-hints').count(),0)
  await menu(page)
  assert.doesNotMatch(await page.locator('#unit-menu').textContent(),/mi silla|pago|financiado/)
  await page.getByRole('button',{name:'Escribir o dictar'}).click()
  const field=page.locator('[name=brief]')
  await field.fill('Ver camas')
  await field.press('Enter')
  await page.locator('.chat-options h3').filter({hasText:'cama'}).waitFor()
  await page.locator('.draft-deadline').waitFor()
  assert.equal(await page.locator('[name=deadline]').inputValue(),before.today)
  assert.equal(await page.locator('.chat-options button').count(),3)
  assert.match(await page.locator('.chat-options').textContent(),/Precio por verificar/)
  assert.equal(await page.evaluate(()=>voiceProbe.opened),0)
  assert.match(await say(page,'previewAlternative',{position:1}),/Opción 1 en 3D.*Precio por verificar/)
  assert.equal(await page.locator('[data-action="tryOption:1"]').getAttribute('aria-pressed'),'true')
  await evidence(page,'604-fecha-vencida')
  assert.deepEqual(await state(page,ctx),before)
}

async function budgetVisit(page,ctx) {
  const before=await state(page,ctx)
  const input=page.locator('[name=brief]')
  const estimate=page.locator('.catalog-estimate')
  const subtotal=()=>estimate.locator(':scope > div b').evaluate(el=>Number(el.textContent.replace(/\D/g,'')))
  assert.ok(before.quote.total>2_000_000)
  await input.fill('Genera una cotización con 2MM')
  await input.press('Enter')
  await estimate.waitFor()
  assert.equal(await page.locator('#budget').inputValue(),'$2.000.000')
  assert.match(await estimate.textContent(),/Precios por verificar/)
  assert.match(await estimate.textContent(),/15 productos/)
  await estimate.locator('summary').click()
  const typed=await subtotal()
  assert.ok(typed>0 && typed<=2_000_000)
  assert.equal(typed,await estimate.locator('details b').evaluateAll(rows=>
    rows.reduce((sum,el)=>sum+Number(el.textContent.replace(/\D/g,'')),0)))
  await evidence(page,'604-cotizacion')
  await input.fill('Cotiza con 2,1 millones con servicios')
  await input.press('Enter')
  await page.locator('#voice-reference').filter({hasText:'2.100.000'}).waitFor()
  assert.equal(await page.locator('#budget').inputValue(),'$2.000.000')
  // Partir de la visita original sin heredar los cambios del chat.
  await page.reload()
  await page.locator('#stage canvas[aria-description]').waitFor()
  assert.match(await say(page,'previewDesign',{budgetClp:2_000_000}),/Productos estimados/)
  assert.ok(await subtotal()<=2_000_000)
  assert.match(await estimate.textContent(),/15 productos/)
  await evidence(page,'604-presupuesto-voz')
  const answer=await say(page,'previewDesign',{budgetDeltaClp:-30_000})
  assert.match(answer,/Productos estimados.*1\.970\.000.*verificar/)
  assert.equal(await page.locator('#budget').inputValue(),'$1.970.000')
  assert.match(await page.locator('#stage canvas').getAttribute('aria-description'),/Escritorio/i)
  assert.match(await say(page,'previewDesign',{budgetDeltaClp:-2_000_000}),/Revisa el tope/)
  assert.equal(await page.locator('#budget').inputValue(),'$1.970.000')
  await say(page,'previewDesign',{totalClp:2_250_000})
  assert.match(await page.locator('#voice-reference').textContent(),/2\.250\.000/)
  assert.equal(await page.locator('#budget').inputValue(),'$1.970.000')
  const camera=page.locator('#voice-room')
  const ids=await camera.locator('option').evaluateAll(options=>options.map(o=>o.value))
  assert.ok(ids.includes('workspace') && ids.includes('room2'))
  const tools=await page.evaluate(()=>voiceProbe.commands.at(-1).response.tools)
  assert.deepEqual(tools.find(t=>t.name==='setView').parameters.properties.view.enum,[...ids,'current'])
  assert.doesNotMatch(JSON.stringify(tools),/https?:|@|Arrayán|margen|customItems|1.970.000|1970000/i)
  const changes={}
  const combined=await say(page,[
    {name:'setView',args:{view:'workspace',zoom:'in'}},
    {name:'previewDesign',args:{work:true,budgetClp:1_970_000}},
    {name:'setLighting',args:{lighting:'day'}},
  ])
  assert.match(combined,/Productos estimados.*Escritorio.*Día/)
  assert.equal(await camera.inputValue(),'workspace')
  assert.equal(await page.locator('[data-zoom=reset]').textContent(),'125 %')
  await menu(page)
  await page.locator('[data-zoom=reset]').click()
  await page.locator('[data-zoom=reset]').filter({hasText:'100 %'}).waitFor()
  for (const id of ids.filter(id=>id!=='home')) {
    await menu(page)
    await camera.selectOption(id)
    await page.waitForFunction(id=>document.querySelector('#voice-room').value===id && document.body.classList.contains('near'),id)
    await frames(page)
    await menu(page,false)
    await evidence(page,'604-'+id)
    const original=await pixels(page)
    await say(page,'setView',{view:'current',zoom:'in'})
    assert.equal(await camera.inputValue(),id)
    assert.equal(await page.locator('[data-zoom=reset]').textContent(),'125 %')
    const zoomed=await pixels(page)
    changes[id]=Math.round(difference(original,zoomed))
    assert.ok(changes[id]>0,'Sin cambio visible de zoom en '+id)
    if (id==='workspace') await evidence(page,'604-zoom')
  }
  assert.match(await say(page,'setView',{view:'room99'}),/no está disponible/)
  assert.match(await say(page,'previewDesign',{budgetClp:100_000}),/Sin combinación/)
  assert.deepEqual(await state(page,ctx),before)
  return {subtotalClp:typed,zoom:changes}
}

async function objectVisit(page,ctx) {
  await page.reload()
  await page.locator('#stage canvas[aria-description]').waitFor()
  const before=await state(page,ctx)
  const cards=page.locator('.chat-options button')
  const current=page.locator('.chat-options button[aria-pressed=true]')
  const canvas=page.locator('#stage canvas')
  const writes=[]
  const record=r=>{
    if (r.url()===ctx.baseUrl+'/api/'+ctx.saleId && r.method()==='POST') writes.push(r.postDataJSON().type)
  }
  page.on('request',record)
  const original=await canvas.getAttribute('aria-description')
  assert.match(await say(page,'findProducts',{kind:'fridge'}),/opciones de refrigerador/)
  assert.equal(await cards.count(),3)
  assert.match(await current.textContent(),/Samsung/)
  const baseline=await pixels(page)
  await evidence(page,'604-refrigeradores')
  const combined=await say(page,[
    {name:'replaceObject',args:{position:1}},
    {name:'findProducts',args:{kind:'fridge'}},
    {name:'focusObject',args:{kind:'fridge'}},
  ])
  assert.match(combined,/Opción 1 en 3D.*Sube \$10\.000/)
  assert.match(await current.textContent(),/Mademsa/)
  assert.equal(await page.locator('#voice-room').inputValue(),'object')
  assert.notEqual(await canvas.getAttribute('aria-description'),original)
  assert.deepEqual(writes,['preview'])
  const delta=difference(baseline,await pixels(page))
  assert.ok(delta>3,'El cambio de refrigerador no es visible')
  await evidence(page,'604-refrigerador-1')
  assert.match(await say(page,'inspectScene',{detail:'measurements'}),/55 por 57 por 172/)
  const tools=await page.evaluate(()=>voiceProbe.commands.at(-1).response.tools)
  assert.match(tools.find(t=>t.name==='replaceObject').description,/Lista fridge.*1 actual 289990/)
  assert.ok(!tools.some(t=>['placeOwnedItem','simulateCredit'].includes(t.name)))
  assert.match(await say(page,'setView',{view:'current',zoom:'out'}),/refrigerador/)
  assert.equal(await page.locator('#voice-room').inputValue(),'object')
  assert.match(await say(page,'replaceObject',{original:true}),/Opción 3 en 3D/)
  assert.equal(await canvas.getAttribute('aria-description'),original)
  const cheaper=await say(page,'replaceObject',{kind:'fridge',sort:'cheapest',maxWidthCm:60})
  assert.match(cheaper,/Ahorras \$[\d.]+ en productos.*verificar/)
  await evidence(page,'604-refrigerador-economico')
  const selected=await canvas.getAttribute('aria-description')
  assert.match(await say(page,'replaceObject',{kind:'fridge',maxWidthCm:1,sort:'cheapest'}),/No encontré/)
  assert.equal(await canvas.getAttribute('aria-description'),selected)
  assert.equal(await cards.count(),0)
  assert.match(await say(page,'replaceObject',{position:1}),/Pide primero/)
  assert.match(await say(page,'focusObject',{kind:'chair',instance:2}),/silla de comedor/)
  assert.match(await say(page,'focusObject',{kind:'chair',instance:99}),/No encontré/)
  assert.deepEqual(writes,['preview','preview','preview'])
  page.off('request',record)
  assert.deepEqual(await state(page,ctx),before)
  return {fridgePixels:Math.round(delta),cheaper}
}

async function interrupt(page,ctx) {
  const count=await page.evaluate(()=>voiceProbe.spoken.length)
  await startVoice(page)
  // Se interrumpe una operación cuando el servidor ya recibió el borrador.
  const inFlight=Promise.withResolvers(),release=Promise.withResolvers()
  await page.route(ctx.baseUrl+'/api/'+ctx.saleId,async route=>{
    if (route.request().method()==='POST' && route.request().postDataJSON().type==='preview') {
      const response=await route.fetch()
      inFlight.resolve()
      await release.promise
      return route.fulfill({response})
    }
    return route.continue()
  })
  const late=await page.evaluate(()=>{
    const metadata=voiceProbe.begin()
    voiceProbe.finish(metadata,'previewDesign',{work:false})
    return metadata
  })
  const timeout=setTimeout(()=>inFlight.reject(new Error('El visor no solicitó la previsualización.')),12000)
  try { await inFlight.promise } finally { clearTimeout(timeout) }
  assert.equal(await page.evaluate(()=>voiceProbe.spoken.length),count)
  assert.equal(await page.evaluate(()=>voiceProbe.closed===voiceProbe.opened),true)
  const done=page.waitForResponse(r=>r.url().endsWith('/'+ctx.saleId) && r.request().method()==='POST')
  await page.locator('#voice-start').click()
  release.resolve()
  await done
  await page.evaluate(metadata=>voiceProbe.finish(metadata,'previewDesign',{work:false}),late)
  await frames(page)
  assert.equal(await page.evaluate(()=>voiceProbe.spoken.length),count)
  assert.match(await page.locator('#stage canvas').getAttribute('aria-description'),/Escritorio/i)
  await menu(page)
  const playback=page.locator('#voice-playback')
  assert.equal(await playback.inputValue(),'')
  assert.deepEqual(await playback.locator('option').evaluateAll(rows=>rows.map(r=>r.value)),['','auto','local-mx','local-es'])
  await playback.selectOption('auto')
  await menu(page,false)
  await page.evaluate(()=>{voiceProbe.holdSpeech=true})
  const answer=await say(page,'setLighting',{lighting:'day'})
  assert.match(answer,/Día/)
  assert.deepEqual(await page.evaluate(()=>[voiceProbe.lastVoice,voiceProbe.spoken]),['local-mx',[answer]])
  const cancelled=await page.evaluate(()=>voiceProbe.cancelled)
  assert.equal(await page.locator('#voice-start').getAttribute('data-mode'),'speaking')
  await page.locator('#voice-start').click()
  assert.equal(await page.evaluate(()=>voiceProbe.cancelled),cancelled+1)
  await page.evaluate(()=>{voiceProbe.holdSpeech=false})
  await menu(page)
  await playback.selectOption('local-es')
  await menu(page,false)
  await say(page,'setLighting',{lighting:'night'})
  assert.equal(await page.evaluate(()=>voiceProbe.lastVoice),'local-es')
  await page.evaluate(()=>{voiceProbe.voices=voiceProbe.voices.slice(0,2);voiceProbe.refreshVoices()})
  assert.equal(await playback.isDisabled(),true)
  assert.equal(await playback.inputValue(),'')
  assert.match(await say(page,'setLighting',{lighting:'day'}),/Día/)
  assert.equal(await page.evaluate(()=>voiceProbe.spoken.length),2)
  const payload=await page.evaluate(()=>JSON.stringify(voiceProbe.commands,(key,value)=>key==='tools'?undefined:value))
  assert.doesNotMatch(payload,/https?:|image|margen|margin|customItems|unitId|saleId|totalClp|@/)
  await startVoice(page)
  await page.locator('#voice-start').click()
  assert.equal(await page.locator('#voice-start').isVisible(),true)
  assert.equal(await page.evaluate(()=>voiceProbe.stopped===voiceProbe.opened && voiceProbe.closed===voiceProbe.opened),true)
  assert.equal(await page.locator('link[rel=preconnect][href*="api.openai.com"]').count(),0)
  await page.reload()
  await page.locator('#voice-start').waitFor()
  assert.equal(await playback.inputValue(),'local-es')
  await menu(page)
  await playback.selectOption('')
  await menu(page,false)
  await say(page,'setLighting',{lighting:'day'})
  assert.equal(await page.evaluate(()=>voiceProbe.spoken.length),0)
}

// Con las animaciones normales, comparar el primer encuadre por voz con
// el encuadre ya asentado. La transición manual entre piezas dura hasta 2050 ms.
async function pitch(page,ctx) {
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.reload()
  await page.locator('#stage canvas[aria-description]').waitFor()
  const before=await state(page,ctx)
  await say(page,'findProducts',{kind:'fridge',sort:'recommended'})
  await say(page,'replaceObject',{position:1})
  const fridge=await pixels(page)
  assert.match(await say(page,'previewDesign',{work:true,budgetClp:2_000_000}),/Productos estimados/)
  assert.equal(await page.locator('#voice-room').inputValue(),'workspace')
  const first=await pixels(page)
  await page.evaluate(()=>new Promise(resolve=>{
    const start=performance.now()
    function check(now) {
      if (now-start>2100) resolve()
      else requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  }))
  const settled=await pixels(page)
  assert.ok(difference(fridge,first)>10,'Falta pasar de la cocina al escritorio')
  assert.ok(difference(first,settled)<5,'El escritorio debe verse al recibir la respuesta')
  await evidence(page,'604-pitch-escritorio')
  await say(page,[{name:'setView',args:{view:'workspace',zoom:'reset'}},{name:'setLighting',args:{lighting:'night'}}])
  assert.equal(await page.locator('#daylight').getAttribute('data-lighting'),'night')
  assert.equal(await page.evaluate(()=>voiceProbe.spoken.length),0)
  await daylight(page)
  assert.equal(await page.evaluate(()=>voiceProbe.opened),4)
  assert.deepEqual(await state(page,ctx),before)
}

async function sequence(page,ctx) {
  const before=await state(page,ctx)
  const reset=async()=>{
    await page.goto(ctx.baseUrl+'/?s='+ctx.saleId+'&vista=3d&ambiente=inside')
    await page.locator('#stage canvas[aria-description]').waitFor()
    await page.evaluate(()=>{
      window.sweeps=[]
      new MutationObserver(records=>{
        for(const record of records) for(const el of record.addedNodes)
          if (el.className==='model-sweep') window.sweeps.push({
            step:document.querySelector('#voice-step').textContent,
            piece:document.querySelector('#voice-room option:checked').textContent,
            width:el.querySelector('canvas').width,
          })
      }).observe(document.body,{childList:true})
    })
  }
  const previews=[]
  const track=r=>{
    if (r.url()===ctx.baseUrl+'/api/'+ctx.saleId && r.method()==='POST') previews.push(r.postDataJSON())
  }
  page.on('request',track)
  await reset()
  const calls=[{name:'replaceObject',args:{kind:'washer',sort:'cheapest'}},
    {name:'replaceObject',args:{kind:'fridge',sort:'expensive'}}]
  const initial=await pixels(page)
  const spoken=say(page,calls)
  await page.locator('#voice-step').filter({hasText:'1 de 2'}).waitFor()
  await page.waitForTimeout(340)
  const moving=await pixels(page)
  const answer=await spoken
  assert.match(answer,/Lavadora.*Refrigerador.*menos en productos.*stock/)
  assert.ok(difference(initial,moving)>3 && difference(moving,await pixels(page))>3,'Falta el viaje de cámara')
  const sweeps=await page.evaluate(()=>window.sweeps)
  assert.deepEqual(sweeps.map(o=>o.piece),['Lavadora','Refrigerador'])
  assert.deepEqual(sweeps.map(o=>o.step),['1 de 2 · Lavadora','2 de 2 · Refrigerador'])
  assert.ok(sweeps.every(o=>o.width>0))
  assert.equal(await page.locator('.model-sweep').count(),0)
  assert.equal(previews.length,2)
  const [first,second]=previews.map(p=>p.patch.choices)
  assert.notEqual(first.washer,before.settings.choices.washer)
  assert.equal(first.fridge,undefined)
  assert.equal(second.washer,first.washer)
  assert.notEqual(second.fridge,before.settings.choices.fridge)
  await page.locator('#trial-undo').click()
  await page.locator('#trial-undo').waitFor({state:'hidden'})
  assert.deepEqual(previews[2].patch.choices,{...first,fridge:before.settings.choices.fridge})
  await page.reload()
  await page.locator('#stage canvas[aria-description]').waitFor()
  await startVoice(page)
  await page.evaluate(c=>voiceProbe.finish(voiceProbe.begin(),c),calls)
  await page.locator('#voice-step').filter({hasText:'1 de 2'}).waitFor()
  await page.keyboard.press('Escape')
  await frames(page)
  assert.equal(await page.locator('#voice-start').getAttribute('data-mode'),'idle')
  assert.equal(await page.locator('#voice-step').textContent(),'')
  assert.equal(previews.length,3)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.reload()
  await reset()
  await menu(page)
  await page.locator('[data-action=write]').click()
  const field=page.locator('[name=brief]')
  const send=async(text,pattern)=>{
    await field.fill(text)
    await field.press('Enter')
    await page.waitForFunction(()=>document.querySelector('[name=brief]')?.value==='')
    assert.match(await page.locator('.reply').first().textContent(),pattern)
  }
  await send('Ajusta el presupuesto a 1900000',/Productos estimados.*1\.900\.000/)
  assert.equal(await page.locator('#budget').inputValue(),'$1.900.000')
  await send('Pon el atardecer',/Atardecer · \d\d:\d\d/)
  const sunset=await page.locator('.sun-time').inputValue()
  await send('Pon las 18:00',/Luz natural · 18:00/)
  assert.equal(await page.locator('.sun-time').inputValue(),'18:00')
  const count=previews.length
  await send('Recomienda una lavadora',/Te recomiendo .*cm de ancho.*referencia.*Stock/)
  assert.equal(previews.length,count)
  await send('Pon la lavadora más bararta y el refrigerador más caro',/Lavadora.*Refrigerador.*menos en productos/)
  assert.equal(previews.length,count+2)
  assert.equal(previews.at(-1).patch.budget,1_900_000)
  assert.equal(await page.locator('.sun-time').inputValue(),'18:00')
  assert.deepEqual(await page.evaluate(()=>window.sweeps),[])
  assert.ok(previews.every(p=>p.type==='preview'))
  page.off('request',track)
  assert.deepEqual(await state(page,ctx),before)
  return {sunset,steps:sweeps.map(s=>s.piece),answer}
}

async function manual(page,ctx) {
  const before=await state(page,ctx)
  await say(page,'previewDesign',{work:true})
  const saved=await state(page,ctx)
  assert.equal(saved.version,before.version+1)
  assert.equal(saved.settings.work,true)
  const panel=page.locator('[data-test-items]')
  const mounted=await panel.elementHandle()
  const {itemId}=await step('stageWide',ctx)
  assert.match(await say(page,'placeOwnedItem',{itemId}),/espacio/)
  assert.equal(await panel.getAttribute('data-slots'),'')
  const chair=await step('stageChair',ctx)
  assert.match(await say(page,'placeOwnedItem'),/Selecciona/)
  assert.match(await say(page,'placeOwnedItem',chair),/fuera del cobro/)
  await page.locator('[data-action=preferences]').click()
  const preview=page.waitForResponse(r=>r.request().method()==='POST' && r.request().postDataJSON()?.type==='preview')
  await page.locator('#budget').fill('3100000')
  const updated=await (await preview).json()
  assert.equal(updated.settings.customItems[0].id,chair.itemId)
  await page.locator('.preview-price').waitFor()
  assert.ok(await mounted.evaluate(el=>el.isConnected))
  assert.equal(await panel.getAttribute('data-slots'),'office:0')
  const desk=await step('stageDesk',ctx)
  await say(page,'previewExternalItem',desk)
  const original=await page.locator('#stage canvas').getAttribute('aria-description')
  const subtotal=await page.locator('.preview-price b').textContent()
  await say(page,'replaceObject',{kind:'sofa',another:true})
  const undo=page.locator('#trial-undo')
  assert.ok(await undo.isVisible())
  await page.locator('[data-action=preferences]').click()
  await page.locator('#budget').fill('3200000')
  await page.locator('.preview-price').waitFor()
  await undo.click()
  await undo.waitFor({state:'hidden'})
  await frames(page)
  assert.equal(await page.locator('#budget').inputValue(),'$3.200.000')
  assert.equal(await page.locator('.preview-price b').textContent(),subtotal)
  assert.equal(await page.locator('#stage canvas').getAttribute('aria-description'),original)
  assert.equal(await panel.getAttribute('data-slots'),'office:0 desk:0')
  assert.ok(await mounted.evaluate(el=>el.isConnected))
  await say(page,'restoreItem',{slot:'desk:0'})
  const finished=await page.evaluate(()=>voiceProbe.opened)
  assert.equal(await page.evaluate(()=>voiceProbe.stopped),finished)
  await page.locator('[data-action=chat]').click()
  const field=page.locator('[name=brief]')
  await field.fill('Muéstrame la planta, no, llévame al dormitorio')
  await field.press('Enter')
  await page.locator('.reply').filter({hasText:'Dormitorio'}).waitFor()
  assert.equal(await panel.getAttribute('data-slots'),'office:0')
  await startVoice(page)
  await page.evaluate(()=>{
    const stale=voiceProbe.begin()
    dispatchEvent(new PageTransitionEvent('pagehide'))
    voiceProbe.finish(stale,'previewDesign',{work:false})
  })
  assert.equal(await panel.count(),0)
  assert.equal(await page.evaluate(()=>voiceProbe.stopped),finished+1)
  assert.deepEqual(await state(page,ctx),saved)
}

async function textOnly(page,ctx) {
  await page.evaluate(()=>{
    window.SpeechRecognition=window.webkitSpeechRecognition=undefined
  })
  await page.locator('#voice-start').click()
  await page.locator('#voice-allow').click()
  await page.locator('#voice-output').filter({hasText:'no está disponible'}).waitFor()
  assert.equal(await page.locator('aside.edit').count(),0)
  const quick=page.locator('#voice-quick input')
  await quick.fill('De noche')
  await quick.press('Enter')
  await page.waitForFunction(()=>document.querySelector('#daylight').dataset.lighting==='night')
  assert.equal(await page.locator('aside.edit').count(),0)
  await page.locator('[data-action=chat]').first().click()
  const field=page.locator('[name=brief]')
  await field.fill('Trabajo en casa, agrega escritorio y respeta 55 UF con servicios')
  await field.press('Enter')
  await page.locator('.reply').filter({hasText:'55,5 UF'}).waitFor()
  assert.match(await page.locator('#stage canvas').getAttribute('aria-description'),/Escritorio/i)
  assert.equal(await page.locator('#budget').inputValue(),'$3.000.000')
  assert.equal((await state(page,ctx)).configured,false)
  await field.fill('Usa mi silla')
  await field.press('Enter')
  await page.locator('.reply').filter({hasText:'no están disponibles'}).waitFor()
  await field.fill('muestra las propuestas de cama')
  await field.press('Enter')
  await page.locator('.chat-options').waitFor()
  await page.locator('.reply').filter({hasText:'opciones de cama'}).waitFor()
  await field.fill('Prueba la segunda')
  await field.press('Enter')
  await page.locator('[data-action="tryOption:2"][aria-pressed=true]').waitFor()
  assert.equal((await state(page,ctx)).configured,false)
}

// Otra visita temporal cubre el guardado explícito y una edición concurrente.
async function savedTrial(page,ctx) {
  const before=await state(page,ctx)
  const undo=page.locator('#trial-undo')
  await say(page,'replaceObject',{kind:'sofa',another:true})
  assert.ok(await undo.isVisible())
  assert.ok(!await page.locator('aside.edit').isVisible())
  await page.locator('[data-action=unfold]').click()
  await page.locator('form#request [type=submit]').click()
  await undo.waitFor({state:'hidden'})
  await page.locator('#voice-start').waitFor()
  const saved=await state(page,ctx)
  assert.equal(saved.version,before.version+1)
  assert.notEqual(saved.settings.choices.sofa,before.settings.choices.sofa)
  await menu(page)
  assert.equal(await page.locator('[data-action=undo]').textContent(),'Revertir propuesta guardada')
  await menu(page,false)
  await say(page,'replaceObject',{kind:'bed',another:true})
  assert.ok(await page.locator('[data-action=unfold]').isVisible())
  await menu(page)
  assert.equal(await page.locator('[data-action=undo]').count(),0)
  assert.ok(await undo.isVisible())
  await menu(page,false)
  const response=await page.request.post(ctx.baseUrl+'/api/'+ctx.saleId,{
    headers:{Origin:ctx.baseUrl},data:{type:'configure',version:saved.version,patch:{budget:3_400_000}},
  })
  assert.ok(response.ok())
  await undo.waitFor({state:'hidden'})
  const concurrent=await state(page,ctx)
  assert.equal(concurrent.version,saved.version+1)
  assert.deepEqual(concurrent.settings.choices,saved.settings.choices)
}

async function conversation(page,ctx) {
  await page.locator('[data-action=chat]').first().click()
  const field=page.locator('[name=brief]')
  async function send(text,pattern,dictate=false) {
    const previous=await page.locator('.reply').count()
    if (dictate) {
      await page.evaluate(transcript=>{
        window.SpeechRecognition=class {
          start(){ this.onresult({results:[[{transcript}]]}); this.onend() }
        }
      },text)
      await page.locator('[data-action=mic]').click()
      if (await page.locator('#voice-consent').isVisible()) await page.locator('#voice-allow').click()
      await page.waitForFunction(value=>document.querySelector('[name=brief]').value===value,text)
      assert.equal(await field.inputValue(),text)
      assert.equal(await page.locator('.reply').count(),previous)
    } else await field.fill(text)
    await field.press('Enter')
    await page.waitForFunction(n=>document.querySelectorAll('.reply').length===n+1,previous)
    assert.match(await page.locator('.reply').first().textContent(),pattern)
  }
  await send('Trabajo en casa, agrega escritorio y respeta 55 UF con servicios',/55,5 UF.*Supera/)
  await step('stageChair',ctx)
  await send('Usa mi silla',/14 piezas.*54 UF/,true)
  await step('stageDesk',ctx)
  await send('Prueba el escritorio del enlace',/2\.220\.000 conocidos.*despacho/)
  await send('Vuelve al anterior y muéstramelo de noche',/Noche.*14 piezas.*54 UF/)
  await send('¿Cuánto pago?',/14 piezas.*54 UF/)
  await send('¿Y financiado?',/0,3 UF.*90,04 UF/)
  assert.equal(await page.locator('[data-test-items]').getAttribute('data-slots'),'office:0')
  assert.equal((await state(page,ctx)).configured,false)
}

for (const {keys,typed,expired,history} of [
  {keys:[],expired:true,history:true},{keys:[],expired:true},{keys:[]},{keys:['items']},
  {keys:['offers']},{keys:['items','offers']},{keys:['items','offers'],typed:true},
]) {
  const env=await setup(keys)
  let browser
  try {
    browser=await launchBrowser()
    const page=await browser.newPage({viewport:{width:1440,height:900},locale:'es-CL',timezoneId:'America/Santiago',
      reducedMotion:'reduce',serviceWorkers:'block'})
    page.setDefaultTimeout(16000)
    const problems=[],imports=[]
    page.on('pageerror',error=>problems.push(error.message))
    page.on('console',message=>{if(message.type()==='error' && !message.text().includes('503')) problems.push(message.text())})
    page.on('request',r=>{const match=/^\/(offers|items)\/index.js$/.exec(new URL(r.url()).pathname); if(match)imports.push(match[1])})
    await page.context().route('**/*',route=>{
      if (new URL(route.request().url()).origin===env.baseUrl) return route.continue()
      // Las miniaturas externas de la tienda usan el icono de respaldo.
      if (route.request().resourceType()==='image') return route.fulfill({status:204})
      return route.abort()
    })
    let result
    if (!keys.length) {
      await page.goto(env.baseUrl)
      await page.locator('.lead .start-plan').waitFor()
      await page.locator('a[data-units]').click()
      await page.locator('.empty').waitFor()
      await page.goto(env.baseUrl+'/ventas.html')
      assert.equal(page.url(),env.baseUrl+'/ventas.html')
      await page.locator('main a[href="/unidades.html?nuevo=proyecto"]').first().waitFor()
      assert.equal(await page.locator('a[href="/unidades.html?nuevo=departamento"]').isVisible(),false)
      assert.equal(await page.locator('.site-header a[href*="vista=3d"]').count(),0)
    }
    if (typed) {
      await conversation(page,{page,...env,...await env.open604(page,{program:historicalProgram})})
      result={textTurns:6}
    } else if (keys.length===2) result=await journey({...env,page})
    else {
      if (!keys.includes('offers')) await installVoice(page)
      // El caso de 15 piezas usa el segundo dormitorio como oficina y tiene lavadora.
      const program=expired || keys.includes('offers') ? historicalProgram : undefined
      const ctx={...env,page,...await env.open604(page,{expired,program})}
      if (history) {
        await savedTrial(page,ctx)
        result={history:true}
      } else if (expired) {
        await expiredVisit(page,ctx)
        result={expired:true,...await budgetVisit(page,ctx),...await objectVisit(page,ctx)}
        await pitch(page,ctx)
        result.pitch=true
        result.sequence=await sequence(page,ctx)
        await page.emulateMedia({reducedMotion:'reduce'})
        result.demo=await demo(ctx)
      } else if (keys.includes('items')) await manual(page,ctx)
      else if (keys.includes('offers')) await textOnly(page,ctx)
      else {
        result=await stage(page,ctx)
        await compareBeds(page,ctx)
        await interrupt(page,ctx)
      }
    }
    assert.deepEqual(imports.sort(),keys.length===2 && !typed?[...keys,...keys].sort():keys)
    assert.deepEqual(problems,result?.demo?['Failed to load resource: net::ERR_INTERNET_DISCONNECTED']:[])
    console.log(JSON.stringify({modules:keys,ok:true,...result}))
  } finally {
    await browser?.close()
    await env.close()
  }
}
