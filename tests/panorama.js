import { launchBrowser } from './browser.js'
import { marketStyles } from '../public/styles.js'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import sharp from 'sharp'

process.env.HABITA_DATA = mkdtempSync(join(tmpdir(),'habita-panorama-'))
process.env.PORT='0'
delete process.env.OPENAI_API_KEY
delete process.env.HABITA_ENSAYO
const {server}=await import('../server.js')
if (!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/panorama'
mkdirSync(folder,{recursive:true})
const report={styles:{},layouts:[],errors:[]}
const viewport={width:1440,height:900}
const record=process.env.RECORD==='1'
let browser
try {
  browser=await launchBrowser()
  const page=await browser.newPage({viewport,locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'no-preference',
    recordVideo:record?{dir:process.env.HABITA_DATA,size:viewport}:undefined})
  page.setDefaultTimeout(18000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('console',m=>{if (m.type()==='error') report.errors.push(m.text())})
  page.on('response',r=>{if (r.status()>=400) report.errors.push(r.url())})
  // Observar matrices y factores enviados al hardware sin exponer controles de prueba en la aplicación.
  await page.addInitScript(()=>{
    const proto=WebGL2RenderingContext.prototype
    const locations=new WeakSet(), exposure=new WeakSet()
    const scalar=proto.uniform1f
    window.sampleCount=0
    const lookup=proto.getUniformLocation, matrix=proto.uniformMatrix4fv, blend=proto.blendColor
    window.eyes=[]
    window.mixes=[]
    proto.getUniformLocation=function(program,name) {
      const location=lookup.apply(this,arguments)
      if (location && name==='world') locations.add(location)
      if (location && name==='sampleIndex') exposure.add(location)
      return location
    }
    proto.uniform1f=function(location,n) {
      if (exposure.has(location)) window.sampleCount=n
      return scalar.apply(this,arguments)
    }
    proto.uniformMatrix4fv=function(location,transpose,data) {
      if (locations.has(location)) window.eyes.push([...data])
      return matrix.apply(this,arguments)
    }
    proto.blendColor=function(r,g,b,a) {
      if (a>0 && a<1) window.mixes.push(a)
      return blend.apply(this,arguments)
    }
  })
  const wait=ms=>page.waitForTimeout(ms)
  const canvas=page.locator('#stage canvas')
  const button=key=>page.locator('[data-action="'+key+'"]').first()
  const click=key=>button(key).click()
  const eye=()=>page.evaluate(()=>window.eyes.at(-1))
  const shot=async name=>{
    const image=await page.screenshot()
    await sharp(image).webp({quality:95}).toFile(join(folder,name+'.webp'))
    return image
  }
  const measure=async (a,b)=>{
    // El área central excluye controles y recoge la mayoría de la planta.
    const pixels=buffer=>sharp(buffer).extract({left:100,top:165,width:775,height:550}).resize(310).removeAlpha().raw().toBuffer()
    const x=await pixels(a), y=await pixels(b)
    return Number((x.reduce((sum,v,i)=>sum+Math.abs(v-y[i]),0)/x.length).toFixed(3))
  }
  await page.goto(root+'/?vista=3d')
  await page.locator('.catalogue').waitFor()
  await page.evaluate(()=>document.fonts.ready)
  await wait(1250)
  assert.equal(await button('lens:inside').getAttribute('aria-pressed'),'true')
  // Si una lámina translúcida cambia la versión de material en cada
  // cuadro, el acumulador se reinicia incluso al detenerse la cámara.
  await page.waitForFunction(()=>window.sampleCount===12)
  report.samples=await page.evaluate(()=>window.sampleCount)
  const initial=await eye()
  assert.equal(initial?.length,16)
  const inside=await shot('interior')
  await click('lens:vacant')
  await wait(1050)
  const blankRoom=await shot('interior-vacio')
  assert.deepEqual(await eye(),initial)
  assert.equal(await canvas.getAttribute('aria-description'),'Unidad sin amoblar')
  assert.ok(await measure(inside,blankRoom)>5)
  await click('lens:furnished')
  await wait(1050)
  assert.deepEqual(await eye(),initial)
  report.interiorError=await measure(inside,await shot('interior-recuperado'))
  report.mixes=await page.evaluate(()=>window.mixes.length)
  assert.ok(report.mixes>1)
  assert.ok(report.interiorError<1)
  await page.evaluate(()=>{window.eyes=[]})
  await click('lens:home')
  await wait(2000)
  const angles=await page.evaluate(()=>window.eyes)
  const distinct=new Set(angles.map(p=>p[13].toFixed(3)))
  report.cameraHeights=distinct.size
  assert.ok(distinct.size>7)
  const plan=await eye()
  assert.ok(plan[13]>8)
  const equipped=await shot('planta')
  await click('lens:vacant')
  await wait(1100)
  const empty=await shot('planta-vacia')
  assert.deepEqual(await eye(),plan)
  report.plantDifference=await measure(equipped,empty)
  assert.ok(report.plantDifference>4)
  await click('lens:furnished')
  await wait(1100)
  assert.deepEqual(await eye(),plan)
  report.plantError=await measure(equipped,await shot('planta-recuperada'))
  assert.ok(report.plantError<1)
  const box=await canvas.boundingBox()
  await page.mouse.move(box.width*.62,box.height*.45)
  await page.mouse.down()
  await page.mouse.move(box.width*.42,box.height*.59,{steps:10})
  await page.mouse.up()
  await wait(760)
  const orbit=await eye()
  assert.notDeepEqual(orbit,plan)
  await shot('orbita')
  await click('lens:inside')
  await wait(1900)
  assert.deepEqual(await eye(),initial)
  await click('lens:home')
  await wait(1900)
  assert.deepEqual(await eye(),orbit)
  await shot('orbita-recuperada')
  await click('lens:home')
  await wait(1800)
  for (const key of Object.keys(marketStyles)) {
    await click('sample:'+key)
    await page.locator('[data-action="sample:'+key+'"][aria-pressed=true]').waitFor()
    await wait(780)
    report.styles[key]=await page.locator('.sum strong').innerText()
    assert.deepEqual(await eye(),plan)
    await shot('planta-'+key)
  }
  assert.equal(Object.keys(report.styles).length,8)
  // Probar ambas posiciones sin movimiento y con el teléfono en vertical.
  await click('menu')
  await page.locator('.view-options summary').click()
  await click('motion')
  assert.equal(await page.locator('[data-action=motion]').getAttribute('aria-checked'),'true')
  await page.keyboard.press('Escape')
  const before=await page.evaluate(()=>window.mixes.length)
  await click('lens:vacant')
  await wait(340)
  await click('lens:furnished')
  await wait(340)
  assert.equal(await page.evaluate(()=>window.mixes.length),before)
  await click('lens:inside')
  await wait(760)
  assert.deepEqual(await eye(),initial)
  for (const [width,height] of [[320,568],[375,667],[390,844],[680,640],[940,768],[1366,768],[1920,1080]]) {
    await page.setViewportSize({width,height})
    await wait(650)
    const layout=await page.evaluate(()=>{
      const el=document.querySelector('.opening')
      const names=['.opening','.gallery','.lenses','.catalogue','.catalogue button','.brief-actions','.perspectives']
      const clipped=names.filter(selector=>[...document.querySelectorAll(selector)].some(n=>n.scrollWidth>n.clientWidth+1))
      return {width:innerWidth,height:innerHeight,clipped,scroll:el.scrollHeight-el.clientHeight}
    })
    report.layouts.push(layout)
    await shot('vista-'+width)
    if (width===390 || width===1366) {
      await click('lens:home')
      await wait(900)
      await shot('planta-'+width)
      await click('lens:inside')
      await wait(900)
    }
  }
  await click('lens:home')
  await wait(700)
  await click('start')
  await page.locator('.quote').waitFor()
  assert.equal(await button('view:home').evaluate(el=>el.classList.contains('active')),true)
  assert.ok((await eye())[13]>8)
  await wait(600)
  const proposal=await eye()
  const frame=await canvas.boundingBox()
  await click('wipe')
  await wait(580)
  await shot('comparacion')
  for (const value of [1,0]) {
    await click('wipeTo:'+value)
    await wait(450)
    assert.equal(await page.locator('input[name="wipe"]').inputValue(),String(value*100))
    assert.equal(await button('wipeTo:'+value).getAttribute('aria-pressed'),'true')
    assert.deepEqual(await eye(),proposal)
    assert.deepEqual(await canvas.boundingBox(),frame)
  }
  await page.setViewportSize({width:390,height:844})
  await click('wipeTo:0')
  await wait(550)
  await shot('comparacion-movil')
  await click('wipe')
  await page.locator('.quote').waitFor()
  await page.mouse.move(210,360)
  await page.mouse.down()
  await page.mouse.move(140,390,{steps:8})
  await page.mouse.up()
  await wait(540)
  const custom=await eye()
  await click('view:inside')
  await wait(520)
  assert.ok((await eye())[13]<2.5)
  await click('view:home')
  await wait(540)
  assert.deepEqual(await eye(),custom)
  assert.equal(await canvas.evaluate(c=>c.getContext('webgl2').getError()),0)
  await page.goto(root+'/?vista=planta')
  await page.locator('.catalogue').waitFor()
  await wait(670)
  assert.equal(await button('lens:home').getAttribute('aria-pressed'),'true')
  assert.equal(await button('lens:furnished').getAttribute('aria-pressed'),'true')
  assert.ok((await eye())[13]>8)
  if (record) {
    const video=page.video()
    await page.context().close()
    await video.saveAs(join(folder,'panorama.webm'))
  }
  assert.deepEqual(report.errors,[])
  for (const layout of report.layouts) {
    assert.deepEqual(layout.clipped,[],'Recorte horizontal a '+layout.width)
    assert.equal(layout.scroll,0,'Falta espacio a '+layout.width)
  }
} finally {
  console.log(report)
  writeFileSync(join(folder,'verificacion.json'),JSON.stringify(report,null,2))
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
