import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {showcase} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'
import {launchBrowser} from './browser.js'
import {installVoice,say} from './host/voice.js'

// Observamos la API pública y los cuadros de la escena real. El lienzo WebGL
// se lee después del render de cada cuadro, antes de que se vacíe su búfer.
async function observeScene(page) {
  await page.addInitScript(()=>{
    const probe=window.sceneProbe={calls:[],sweeps:0}
    probe.record=visible=>{
      const source=document.querySelector('#stage canvas')
      const frames=[]
      const start=performance.now()
      requestAnimationFrame(function sample(now) {
        const frame=document.createElement('canvas')
        frame.width=640
        frame.height=360
        const context=frame.getContext('2d')
        // Conservar la proporción de la planta en pantallas de distinto ancho.
        const width=source.width/source.height*frame.height
        context.drawImage(source,(frame.width-width)/2,0,width,frame.height)
        frames.push(frame)
        if (now-start<600) return requestAnimationFrame(sample)
        const painted=frames.filter(f=>f.getContext('2d').getImageData(320,180,1,1).data[3])
        if (visible) probe.frames=[probe.empty,...painted]
        else probe.empty=painted.at(-1)
      })
    }
    new MutationObserver(changes=>{
      for (const change of changes) for (const element of change.addedNodes)
        if (element.classList?.contains('model-sweep')) probe.sweeps++
    }).observe(document,{subtree:true,childList:true})
  })
  await page.route('**/scene.js',route=>route.fulfill({contentType:'application/javascript',body:`
    import {createScene as create} from './scene.js?original'
    export function createScene(...args) {
      const scene=create(...args)
      for (const method of ['display','furnish','reveal']) {
        const original=scene[method]
        scene[method]=(...args)=>{
          sceneProbe.calls.push({method,style:args[0]?.settings?.style,visible:args[1],at:performance.now()})
          const result=original.apply(scene,args)
          if (sceneProbe.recording) sceneProbe.record(args[1])
          return result
        }
      }
      return scene
    }
  `}))
}

async function checkFrames(page,method,reduced) {
  await page.waitForFunction(()=>!!sceneProbe.frames)
  const {calls,sweeps,progress,images}=await page.evaluate(capture=>{
    sceneProbe.recording=false
    const {calls,sweeps,frames}=window.sceneProbe
    const pixels=frames.map(frame=>frame.getContext('2d').getImageData(0,0,frame.width,frame.height).data)
    // Se mide la distancia al cuadro vacío en función del cambio completo.
    const distances=pixels.map(frame=>{
      let sum=0
      for(let i=0;i<frame.length;i+=4)sum+=Math.abs(frame[i+1]-pixels[0][i+1])
      return sum
    })
    const progress=distances.map(n=>n/distances.at(-1))
    const middle=progress.reduce((i,n,j)=>Math.abs(n-.5)<Math.abs(progress[i]-.5)?j:i,0)
    const images=capture?[frames[0],frames[middle],frames.at(-1)].map(frame=>frame.toDataURL().split(',')[1]):[]
    return {calls,sweeps,progress,images}
  },!!process.env.EVIDENCE)
  if (images.length) {
    await mkdir(process.env.EVIDENCE,{recursive:true})
    for (const [i,name] of ['antes','medio','final'].entries())
      await writeFile(join(process.env.EVIDENCE,method+'-'+name+'.png'),Buffer.from(images[i],'base64'))
  }
  console.log(method,calls,progress.map(n=>Math.round(100*n)))
  assert.equal(sweeps,0)
  assert.equal(calls.length,1,'El visor no debe volver a dibujar la propuesta durante la entrada')
  assert.equal(calls[0].style,'clay')
  assert.equal(calls[0].visible,true)
  assert.equal(progress.at(-1),1)
  if (!reduced) {
    assert.equal(calls[0].method,'furnish')
    assert.ok(progress.some(n=>n>.2 && n<.8),'Falta el cuadro intermedio con muebles parcialmente visibles')
  }
}

delete process.env.HABITA_STAFF_PIN
delete process.env.HABITA_ENSAYO
const options=await showcase()
const server=await createHostServer({...options,voiceSecret:async()=>({
  value:'ek_prueba',expires_at:Math.floor(Date.now()/1000)+60,
})})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const root='http://127.0.0.1:'+server.address().port
let browser
try {
  if (process.platform==='darwin') process.env.CFFIXED_USER_HOME??=options.dataDir
  browser=await launchBrowser()
  const page=await browser.newPage({locale:'es-CL',reducedMotion:'no-preference'})
  await installVoice(page,{session:false})
  await observeScene(page)
  page.setDefaultTimeout(30000)
  const errors=[],writes=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',request=>{
    if (request.method()==='POST' && /^\/api\/[A-Z0-9]{8}$/.test(new URL(request.url()).pathname)
        && request.postDataJSON().type==='configure') writes.push(request.url())
  })
  await page.goto(root+'/ventas.html')
  const state=async id=>(await page.request.get(root+'/api/'+id)).json()
  const unitId=(await state(options.cover.pilot)).unit.id
  const post=async (key,data)=>{
    const response=await page.request.post(root+'/api/'+key,{headers:{Origin:root},data})
    assert.ok(response.ok(),await response.text())
    return response.json()
  }
  const create=async alias=>(await post('sales',{
    type:'create',unitId,alias,requestId:crypto.randomUUID(),
  })).sale.id
  const open=async id=>{
    await page.goto(root+'/?s='+id+'&vista=planta&desde=propuestas')
    await page.locator('#voice-start').waitFor()
    assert.equal(await page.locator('#voice-room').inputValue(),'home')
  }
  const voice=style=>say(page,'previewDesign',{style})
  let reference
  for (const method of ['clic','voz','reducido']) {
    const reduced=method==='reducido'
    if (reduced) await page.emulateMedia({reducedMotion:'reduce'})
    const id=await create(method)
    await open(id)
    const before=await state(id)
    assert.equal(before.configured,false)
    assert.equal(before.settings.work,false)
    await page.evaluate(()=>{sceneProbe.recording=true})
    await page.locator('[data-action="lens:vacant"]').click()
    // Dejar que termine el fundido de salida antes de comenzar a medir.
    await page.waitForFunction(()=>!!sceneProbe.empty)
    await page.evaluate(()=>{sceneProbe.calls=[]})
    writes.length=0
    if (method==='clic') await page.locator('[data-action="sample:clay"]').click()
    else assert.doesNotMatch(await voice('clay'),/Revisa la selección/)
    await checkFrames(page,method,reduced)
    assert.equal(await page.locator('#voice-room').inputValue(),'home')
    const saved=await state(id)
    assert.deepEqual(writes,[root+'/api/'+id])
    assert.equal(saved.version,before.version+1)
    assert.equal(saved.configured,true)
    assert.equal(saved.settings.style,'clay')
    assert.equal(saved.settings.work,false)
    const design={settings:saved.settings,placements:saved.placements,total:saved.quote.total}
    reference??=design
    assert.deepEqual(design,reference)
    const description=await page.locator('#stage canvas').getAttribute('aria-description')
    if (method==='voz') {
      await page.evaluate(()=>{sceneProbe.calls=[]})
      await voice('clay')
      assert.ok(await page.evaluate(()=>!sceneProbe.sweeps && !sceneProbe.calls.length))
      assert.deepEqual(await state(id),saved)
    }
    await page.locator('a.viewer-back:visible').click()
    assert.equal(await page.locator('#leave-viewer').isVisible(),false)
    await page.locator('#sales-detail[open]').waitFor()
    assert.equal(new URL(page.url()).searchParams.get('propuesta'),id)
    await open(id)
    assert.equal(await page.locator('#stage canvas').getAttribute('aria-description'),description)
    assert.deepEqual(await state(id),saved)
    assert.ok(await page.evaluate(()=>sceneProbe.calls.some(c=>c.style==='clay' && c.visible)))
    assert.equal(writes.length,1)
    console.log(method,'Arcilla',before.version,'→',saved.version,'subtotal',saved.quote.total)
    if (method==='voz') {
      await page.evaluate(()=>{sceneProbe.calls=[]})
      await voice('olive')
      assert.equal(await page.evaluate(()=>sceneProbe.sweeps),1,'El cambio entre estilos necesita un barrido')
      assert.deepEqual(await page.evaluate(()=>sceneProbe.calls.map(c=>c.method)),['display'])
      const olive=await state(id)
      assert.equal(olive.settings.style,'olive')
      assert.equal(olive.version,saved.version+1)
      assert.notDeepEqual(olive.settings.choices,saved.settings.choices)
      assert.equal(writes.length,2)
      assert.match(await say(page,'previewDesign',{budgetClp:2_000_000}),/Productos|combinación/)
      assert.deepEqual(await state(id),olive)
      assert.equal(writes.length,2)
    }
  }
  // Una consulta de otra propuesta de la misma unidad puede tener la misma
  // versión. El visor debe descartar su respuesta incluso antes de dibujarla.
  const previous=await create('Anterior')
  const active=await create('Actual')
  await open(active)
  writes.length=0
  const before=await state(active)
  let intercepted=false
  await page.route(root+'/api/'+active,async route=>{
    const request=route.request()
    if (request.method()!=='POST' || request.postDataJSON().type!=='preview') return route.continue()
    const stale=await post(previous,request.postDataJSON())
    assert.equal(stale.version,before.version)
    intercepted=true
    await route.fulfill({json:stale})
  })
  await page.evaluate(()=>{sceneProbe.calls=[]})
  await voice('clay')
  assert.ok(intercepted)
  assert.deepEqual(await page.evaluate(()=>sceneProbe.calls),[])
  assert.deepEqual(writes,[])
  assert.deepEqual(await state(active),before)
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
  await rm(options.dataDir,{recursive:true,force:true})
}
