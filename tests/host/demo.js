import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { say, startVoice } from './voice.js'

// Proyectamos cada ejemplar con la cámara actual, sin intervenir la selección
// del visor. El clic debe atravesar el lienzo y abrir la ficha esperada.
export async function demo({page,baseUrl,saleId,unitId}) {
  await page.route('**/scene.js',async route=>{
    const response=await route.fetch()
    const body=(await response.text()).replace('camera.updateMatrixWorld()',`
      camera.updateMatrixWorld()
      window.projectPiece=slot=>{
        const {mesh,item}=pieces.find(piece=>piece.slot===slot)
        const height=item.kind==='chair' ? .45 : item.height/100
        const point=mesh.localToWorld(vector(0,height,0)).project(camera)
        const rect=canvas.getBoundingClientRect()
        return {x:rect.left+(1+point.x)*rect.width/2,y:rect.top+(1-point.y)*rect.height/2}
      }
    `)
    await route.fulfill({response,body})
  })
  await page.goto(baseUrl+'/?s='+saleId+'&vista=planta')
  await page.locator('#stage canvas[aria-description]').waitFor()
  const api=async path=>(await page.request.get(baseUrl+'/api/'+path)).json()
  const other=(await api('properties')).units.find(unit=>unit.unit==='603')
  const control=()=>Promise.all([api(saleId),api(other.id),api('sales')])
  const before=await control()
  assert.equal(before[0].unit.id,unitId)
  assert.ok(before[0].configured && before[0].settings.work)
  const canvas=page.locator('#stage canvas')
  const models=()=>canvas.getAttribute('aria-description')
  const subtotal=()=>page.locator('.preview-price b').textContent()
  const card=page.locator('.product-title')
  const undo=page.locator('#trial-undo')
  const mic=page.locator('#voice-start')
  const click=action=>page.locator('[data-action="'+action+'"]').first().click()
  const frames=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  const capture=async name=>{
    await frames()
    if (process.env.EVIDENCE) {
      await mkdir(process.env.EVIDENCE,{recursive:true})
      await page.screenshot({path:join(process.env.EVIDENCE,name+'.png')})
    }
  }
  // Excluir el panel, los controles flotantes y los textos al comparar la vista.
  const picture=async()=>{
    await frames()
    return sharp(await page.screenshot({clip:{x:475,y:95,width:704,height:444}})).greyscale().resize(176,111).raw().toBuffer()
  }
  const distance=(a,b)=>a.reduce((sum,n,i)=>sum+Math.abs(n-b[i]),0)/a.length
  async function clickPiece(slot) {
    await frames()
    const {x,y}=await page.evaluate(slot=>window.projectPiece(slot),slot)
    assert.ok(await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.matches('#stage canvas'),[x,y]),slot)
    await page.mouse.click(x,y)
  }
  async function pick(slot,title) {
    await clickPiece(slot)
    await card.filter({hasText:title}).waitFor()
    assert.equal(await page.locator('#voice-room').inputValue(),'object')
  }
  async function close(room='home') {
    await click('home')
    await page.locator('nav [data-action="view:'+room+'"].active').waitFor()
    assert.equal(await undo.isVisible(),false)
    await frames()
  }
  const writes=[]
  const record=r=>{
    if (r.method()==='POST' && !r.url().endsWith('/voice') && r.url().startsWith(baseUrl))
      writes.push(r.url().endsWith('/'+saleId)?r.postDataJSON().type:r.url())
  }
  page.on('request',record)
  await page.setViewportSize({width:1280,height:720})
  await say(page,'setLighting',{lighting:'day'})
  assert.equal(await page.locator('#voice-playback').isVisible(),false)
  assert.equal(await page.locator('#voice-camera').isVisible(),false)
  await click('view:inside')
  await capture('living')
  // El marco de retorno debe recordar también el giro y la rueda.
  await page.mouse.move(692,321)
  await page.mouse.down()
  await page.mouse.move(706,325,{steps:4})
  await page.mouse.up()
  await page.mouse.wheel(0,-90)
  await frames()
  const living=await picture()
  await pick('coffee:0','HOLMERUD')
  await capture('mesa')
  assert.ok(await page.locator('.product-details').isVisible())
  assert.match(await page.locator('.product-details').textContent(),/SKU/)
  assert.equal(await page.locator('.product-details .source-link').first().isVisible(),false)
  const initial=await picture()
  await page.locator('[data-action^="compare:"]').filter({hasText:'LACK'}).click()
  await card.filter({hasText:'LACK'}).waitFor()
  await capture('comparar')
  assert.match(await page.locator('.measurement').textContent(),/^90 cm de ancho$/)
  const changed=await picture()
  assert.ok(distance(initial,changed)>3)
  await click('before')
  assert.match(await card.textContent(),/HOLMERUD/)
  await click('after')
  assert.ok(distance(changed,await picture())<2,'La cámara se desplazó al comparar')
  await say(page,'setLighting',{lighting:'night'})
  assert.match(await card.textContent(),/LACK/)
  await capture('mesa-noche')
  await close('inside')
  assert.equal(await page.locator('#daylight').getAttribute('data-lighting'),'night')
  await capture('volver')
  await say(page,'setLighting',{lighting:'day'})
  const returned=distance(living,await picture())
  assert.ok(returned<3,'Se perdió el encuadre del living · '+returned)
  await click('view:home')
  const plan=await picture()
  for (const [slot,name,file] of [
    ['desk:0','Escritorio','escritorio'],['sofa:0','Sofá','sofa'],['bed:0','Cama','cama'],
    ['night:0','Velador','velador-1'],['night:1','Velador','velador-2'],
    ['chair:0','Silla','silla-1'],['chair:1','Silla','silla-2'],
  ]) {
    await pick(slot,name)
    await capture(file)
    if (name==='Escritorio') {
      assert.match(await page.locator('.product-shop').textContent(),/100 × 48 × 76 cm/)
      assert.match(await page.locator('.product-amount').textContent(),/1 unidad · \$99.990/)
    }
    if (name==='Silla') {
      assert.match(await page.locator('.product-shop').textContent(),/46 × 51 × 80 cm/)
      assert.match(await page.locator('.product-amount').textContent(),/2 sillas · \$119.980 el par/)
      await page.locator('[data-action^="compare:"]').filter({hasText:'SANDSBERG'}).click()
      await card.filter({hasText:'SANDSBERG'}).waitFor()
      assert.equal(await page.locator('.product-amount strong').textContent(),'2 sillas · $25.980 el par · $94.000 menos en productos')
      assert.match(await page.locator('.product-amount').textContent(),/Precio por verificar.*Despacho/)
      assert.ok(await page.locator('[data-action=accept]').isDisabled())
      assert.match(await page.locator('#accept-reason').textContent(),/precio/)
      assert.ok(await page.locator('[data-action^="compare:"]').last().evaluate(el=>el.getBoundingClientRect().bottom<innerHeight))
      await capture('precio')
      await undo.click()
      await card.filter({hasText:'LISABO'}).waitFor()
    }
    await close()
    assert.ok(distance(plan,await picture())<2,'Se perdió la planta al cerrar '+name)
  }
  await say(page,'findProducts',{kind:'bed'})
  const firstBed=await page.locator('[data-action="tryOption:1"]').textContent()
  const model=before[0].catalog.find(p=>p.kind==='bed' && firstBed.includes(p.name))
  assert.ok(model && model.sku!==before[0].settings.choices.bed)
  await click('tryOption:1')
  await page.locator('[data-action="tryOption:1"][aria-pressed=true]').waitFor()
  const bed=await models(),price=await subtotal()
  assert.ok(bed.includes(model.name+' ('+model.sku+')'))
  await capture('cama-probada')
  // Retener una previsualización ya calculada. El clic posterior en el
  // velador debe ganar aunque la respuesta de la cama llegue después.
  const url=baseUrl+'/api/'+saleId
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const hold=async route=>{
    if (route.request().method()!=='POST') return route.continue()
    const response=await route.fetch()
    started.resolve()
    await release.promise
    await route.fulfill({response})
  }
  await page.route(url,hold)
  await click('tryOption:2')
  const timer=setTimeout(()=>started.reject(new Error('Falta la segunda prueba de cama')),10000)
  try { await started.promise } finally { clearTimeout(timer) }
  const count=writes.length
  await clickPiece('night:0')
  await page.locator('.chat-options h3').filter({hasText:'velador'}).waitFor()
  const done=page.waitForResponse(r=>r.url()===url && r.request().method()==='POST')
  release.resolve()
  await done
  await page.unroute(url,hold)
  await frames()
  assert.match(await page.locator('.chat-options h3').textContent(),/velador/)
  assert.equal(writes.length,count,'Cambiar el foco volvió a cotizar')
  assert.equal(await models(),bed)
  assert.equal(await subtotal(),price)
  await capture('velador')
  const field=page.locator('[name=brief]')
  await field.fill('Conserva mi texto')
  const history=await page.locator('.chat-log').textContent()
  const view=await picture()
  await click('fold')
  assert.equal(await page.locator('aside').isVisible(),false)
  assert.ok(await undo.isVisible() && await mic.isVisible())
  await capture('grande')
  await click('unfold')
  assert.ok(distance(view,await picture())<2)
  assert.equal(await field.inputValue(),'Conserva mi texto')
  assert.equal(await page.locator('.chat-log').textContent(),history)
  assert.equal(await models(),bed)
  assert.equal(await subtotal(),price)
  assert.equal(writes.length,count)
  await click('menu')
  assert.equal(await page.locator('[data-action=undo]').count(),0)
  await page.keyboard.press('Escape')
  await startVoice(page)
  const late=await page.evaluate(()=>voiceProbe.begin())
  assert.equal(await mic.getAttribute('data-mode'),'working')
  await page.keyboard.press('Escape')
  assert.equal(await mic.getAttribute('data-mode'),'idle')
  assert.ok(await page.locator('aside.edit').isVisible())
  assert.equal(await page.locator('#leave-viewer').count(),0)
  await page.evaluate(turn=>voiceProbe.finish(turn,'replaceObject',{kind:'bed',position:2}),late)
  await frames()
  assert.equal(await models(),bed)
  assert.equal(writes.length,count)
  const offline=route=>route.abort('internetdisconnected')
  await page.route('**/api/visits/*/voice',offline)
  const failed=page.waitForEvent('requestfailed',request=>request.url().endsWith('/'+saleId+'/voice'))
  await mic.click()
  assert.equal((await failed).failure().errorText,'net::ERR_INTERNET_DISCONNECTED')
  await page.locator('#voice-output').filter({hasText:'escribir'}).waitFor()
  await page.unroute('**/api/visits/*/voice',offline)
  assert.equal(await field.inputValue(),'Conserva mi texto')
  assert.equal(await models(),bed)
  assert.equal(await subtotal(),price)
  await page.evaluate(()=>{
    voiceProbe.media=navigator.mediaDevices.getUserMedia
    navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Sin permiso','NotAllowedError')}
  })
  await mic.click()
  await page.locator('#voice-output').filter({hasText:'permiso del micrófono'}).waitFor()
  assert.equal(await field.inputValue(),'Conserva mi texto')
  assert.equal(await models(),bed)
  await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=voiceProbe.media})
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('aside.edit').isVisible())
  assert.ok(!await page.locator('#voice-quick').isVisible())
  await page.keyboard.press('Escape')
  await page.locator('#leave-viewer [value=leave]').click()
  await page.locator('aside.edit').waitFor({state:'hidden'})
  assert.ok(!await undo.isVisible())
  const base=await models()
  await say(page,'replaceObject',{kind:'sofa',another:true})
  const first=await models(),firstPrice=await subtotal()
  assert.notEqual(first,base)
  await capture('sofa-prueba')
  await say(page,'replaceObject',{kind:'sofa',position:2})
  assert.notEqual(await models(),first)
  await undo.click()
  await undo.waitFor({state:'hidden'})
  assert.equal(await models(),first,'A → B → C debe volver a B')
  assert.equal(await subtotal(),firstPrice)
  await say(page,'replaceObject',{original:true})
  assert.equal(await models(),base)
  await say(page,'replaceObject',{kind:'sofa',another:true})
  await say(page,'setView',{view:'kitchen'})
  const kitchen=await picture()
  await undo.click()
  await undo.waitFor({state:'hidden'})
  assert.equal(await models(),base)
  assert.equal(await subtotal(),'$'+before[0].quote.total.toLocaleString('es-CL'))
  assert.equal(await page.locator('#voice-room').inputValue(),'kitchen')
  assert.ok(distance(kitchen,await picture())<3,'Deshacer movió la cámara')
  await capture('sofa-deshacer')
  await page.setViewportSize({width:1440,height:900})
  await say(page,'findProducts',{kind:'desk'})
  await capture('escritorio-1440')
  await page.setViewportSize({width:390,height:844})
  await say(page,'findProducts',{kind:'sofa'})
  await capture('movil')
  const clear=()=>page.evaluate(()=>{
    const button=document.querySelector('#voice-start').getBoundingClientRect()
    const rect=selector=>document.querySelector(selector).getBoundingClientRect()
    const editing=rect('aside.edit').height>0
    const top=editing?rect('aside.edit').top:rect('.visit-return nav').top
    const bottom=editing?rect('#stage').bottom:innerHeight*.78
    return button.right<=innerWidth && button.bottom<top && button.top>=bottom &&
      document.elementFromPoint(button.left+5,button.top+button.height/2)?.closest('button')?.id==='voice-start'
  })
  assert.ok(await clear())
  await click('fold')
  await capture('movil-grande')
  assert.ok(await clear())
  await click('unfold')
  assert.deepEqual(await control(),before)
  assert.ok(writes.length>0 && writes.every(type=>type==='preview'),JSON.stringify(writes))
  page.off('request',record)
  return {canvasClicks:9,returnDifference:returned,previews:writes.length,isolated603:true}
}
