import { launchBrowser } from './browser.js'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import sharp from 'sharp'

process.env.HABITA_ENSAYO = '1'
process.env.HABITA_DATA = mkdtempSync(join(tmpdir(), 'habita-tour-'))
process.env.PORT = '0'
delete process.env.OPENAI_API_KEY
const { server } = await import('../server.js')
if (!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root = 'http://127.0.0.1:' + server.address().port
const folder = process.env.EVIDENCE || 'evidence/recorrido'
mkdirSync(folder, { recursive:true })
const report = { frames:[], errors:[] }
const record = process.env.RECORD === '1'
let browser
try {
  browser = await launchBrowser()
  const viewport = {width: 1600,height: 900}
  const page = await browser.newPage({
    viewport, locale:'es-CL', timezoneId:'America/Santiago',
    recordVideo: record ? {dir:process.env.HABITA_DATA, size:viewport} : undefined,
  })
  page.setDefaultTimeout(15000)
  page.on('console', m=>{ if(m.type()==='error') report.errors.push(m.text()) })
  page.on('pageerror', e=>report.errors.push(e.message))
  await page.route('**/*',route=>{
    if(route.request().url().startsWith(root+'/')) return route.continue()
    report.errors.push(route.request().url())
    return route.abort()
  })
  // Contar únicamente el dibujo final que llega al lienzo. Los pases
  // intermedios y los ciclos de animación sin dibujo no cuentan.
  await page.addInitScript(()=>{
    const proto = WebGL2RenderingContext.prototype
    const draw = proto.drawArrays, bind = proto.bindFramebuffer
    const targets = new WeakMap()
    window.frames3D = []
    proto.bindFramebuffer = function(type,destination) {
      if (type!==this.READ_FRAMEBUFFER) targets.set(this,destination)
      return bind.apply(this,arguments)
    }
    proto.drawArrays = function(mode,start,count) {
      const result = draw.apply(this,arguments)
      if (count===3 && this.canvas.isConnected && !targets.get(this)) window.frames3D.push(performance.now())
      return result
    }
  })
  const canvas = page.locator('#stage canvas')
  const wait = ms=> page.waitForTimeout(ms)
  const button = action=>page.locator('[data-action="'+action+'"]').first()
  const click = action=>button(action).click()
  const shot = async key=>{
    assert.equal(await page.locator('.reference-shot').count(),0)
    assert.equal(await canvas.isVisible(),true)
    const file = join(folder,key+'.webp')
    await sharp(await page.screenshot()).webp({quality:97}).toFile(file)
    return sharp(file).resize(320,180).extract({left:68,top:54,width:112,height:66}).removeAlpha().raw().toBuffer()
  }
  function difference(a,b) {
    let total = 0
    for(let i=0;i<a.length;i++) total+=Math.abs(a[i]-b[i])
    return Number((total/a.length).toFixed(2))
  }
  async function travel(key,action) {
    await page.evaluate(()=>{window.frames3D=[]})
    await action()
    const times = await page.evaluate(()=>window.frames3D)
    const deltas = times.slice(1).map((v,i)=>v-times[i]).sort((a,b)=>a-b)
    assert.ok(deltas.length>4, 'Sin cuadros en '+key)
    report.frames.push({key, draws:times.length,
      perSecond:Math.round(1000*deltas.length/(times.at(-1)-times[0])),
      p95:Math.round(deltas[Math.floor(.95*deltas.length)]), worst:Math.round(deltas.at(-1))})
  }
  await page.goto(root+'/?vista=3d')
  await page.locator('.opening').waitFor()
  await wait(1350)
  const natural = await shot('natural')
  for(const name of ['clay','olive','natural']) {
    await click('sample:'+name)
    await page.locator('[data-action="sample:'+name+'"][aria-pressed=true]').waitFor()
    await wait(record?1450:700)
    const pixels = await shot('estilo-'+name)
    report[name] = difference(natural,pixels)
  }
  assert.ok(report.clay>10 && report.olive>10 && report.natural<2,'El cambio de estilo no es reversible')
  await click('start')
  await page.locator('.quote').waitFor()
  await wait(800)
  const original = await shot('living')
  await travel('caminar',async()=>{
    await page.keyboard.down('ArrowUp')
    await wait(725)
    await page.keyboard.up('ArrowUp')
  })
  await wait(650)
  const close = await shot('cerca')
  assert.ok(difference(original,close)>8,'El encuadre no cambió al avanzar')
  const route = async key=>{
    await travel(key,async()=>{
      await click('view:'+key)
      await wait(1380)
    })
    await wait(record?1150:460)
    await shot('ambiente-'+key)
  }
  for(const key of ['living','kitchen','bedroom','inside']) await route(key)
  // Selección directa de la pieza en pantalla, sin pulsar la cotización.
  const box = await canvas.boundingBox()
  await page.mouse.click(box.x+box.width*.51,box.y+box.height*.63)
  await button('compare:SOFA-2').waitFor()
  await wait(1400)
  const before = await shot('duna')
  await click('compare:SOFA-2')
  await wait(record?1400:800)
  const after = await shot('greda')
  assert.ok(difference(before,after)>5)
  await click('accept')
  await page.locator('.quote').waitFor()
  assert.equal(await button('view:inside').evaluate(b=>b.classList.contains('active')),true)
  await wait(1350)
  await shot('confirmada')
  assert.match(await canvas.getAttribute('aria-description'),/SOFA-2/)
  const id = new URL(page.url()).searchParams.get('s')
  const state = await fetch(root+'/api/'+id).then(r=>r.json())
  assert.equal(state.settings.choices.sofa,'SOFA-2')
  assert.equal(state.approved,null)
  await route('inside')
  // Al girar desde el centro, el televisor debe reflejar la nueva propuesta.
  await page.keyboard.down('ArrowUp')
  await wait(1070)
  await page.keyboard.up('ArrowUp')
  await travel('giro',async()=>{
    await page.keyboard.down('ArrowRight')
    await wait(1870)
    await page.keyboard.up('ArrowRight')
  })
  await wait(880)
  await shot('giro')
  if (record) await route('inside')
  assert.equal(await canvas.evaluate(c=>c.getContext('webgl2').getError()),0)
  assert.deepEqual(report.errors,[])
  console.log(report)
  if (record) {
    const video = page.video()
    await page.context().close()
    await video.saveAs(join(folder,'recorrido.webm'))
  }
} finally {
  writeFileSync(join(folder,'recorrido.json'),JSON.stringify(report,null,2))
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
