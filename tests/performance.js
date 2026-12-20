// Mide presentaciones del visor comercial de Olivo, sin grabación ni tiempos
// en reposo. Se cuentan los pases de pantalla completa, no las llamadas a RAF.
import {launchBrowser} from './browser.js'
import {mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {showcase} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import sharp from 'sharp'

delete process.env.HABITA_STAFF_PIN
delete process.env.HABITA_ENSAYO
const options=await showcase()
const server=await createHostServer(options)
server.listen(0,'127.0.0.1')
if (!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/fluidez'
mkdirSync(folder,{recursive:true})
const viewport={width:1600,height:900}
const report={viewport,frames:[],errors:[]}
const browser=await launchBrowser()
try{
  const page=await browser.newPage({viewport,locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'no-preference'})
  page.on('pageerror',err=>report.errors.push(err.message))
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype
    const bind=gl.bindFramebuffer,draw=gl.drawArrays
    const buffers=new WeakMap()
    window.ticks=[]
    gl.bindFramebuffer=function(target,buffer){
      if(target!==this.READ_FRAMEBUFFER)buffers.set(this,buffer)
      return bind.apply(this,arguments)
    }
    gl.drawArrays=function(mode,first,count){
      const ret=draw.apply(this,arguments)
      if(!buffers.get(this) && count===3 && this.canvas.closest('#stage'))window.ticks.push(performance.now())
      return ret
    }
  })
  const wait=ms=>page.waitForTimeout(ms)
  const button=key=>page.locator('[data-action="'+key+'"]').first()
  const click=key=>button(key).click()
  const shot=async key=>sharp(await page.screenshot()).webp({quality:96}).toFile(join(folder,key+'.webp'))
  const run=async(key,action)=>{
    await page.evaluate(()=>window.ticks=[])
    await action()
    const times=await page.evaluate(()=>window.ticks)
    const deltas=times.slice(1).map((n,i)=>n-times[i]).sort((a,b)=>a-b)
    assert.ok(deltas.length>5,key+' sin recorrido')
    const perSecond=Math.round(1000*deltas.length/(times.at(-1)-times[0]))
    const p95=Math.round(deltas[Math.floor(.95*deltas.length)]),worst=Math.round(deltas.at(-1))
    const entry={key,draws:times.length,perSecond,p95,worst}
    report.frames.push(entry)
    console.log(entry)
    await wait(1100)
    await shot(key)
  }
  // Entrar por la portada para obtener la cookie de la sala y configurar Olivo.
  const pilot=options.cover.pilot
  assert.equal((await page.request.get(root)).status(),200)
  const data=root+'/api/'+pilot
  const state=await (await page.request.get(data)).json()
  assert.equal(state.id,pilot)
  const response=await page.request.post(data,{headers:{Origin:root},
    data:{type:'configure',version:state.version,patch:{district:'Ñuñoa'}}})
  assert.equal(response.status(),200)
  await page.goto(root+'/?s='+pilot+'&vista=planta')
  await page.locator('.quote').waitFor()
  await wait(2100)
  const canvas=page.locator('#stage canvas')
  report.gpu=await canvas.evaluate(e=>{
    const gl=e.getContext('webgl2')
    const ext=gl.getExtension('WEBGL_debug_renderer_info')
    return {renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'WebGL 2',width:e.width,height:e.height}
  })
  await click('view:inside')
  await wait(3000)
  await shot('inicio')
  const hold=async(key,duration)=>{
    await page.keyboard.down(key)
    await wait(duration)
    await page.keyboard.up(key)
  }
  await run('caminar',()=>hold('ArrowUp',920))
  for(const key of ['living','kitchen','bedroom','inside']){
    await run(key,async()=>{
      await click('view:'+key)
      await wait(1360)
    })
  }
  await run('giro',()=>hold('ArrowRight',1850))
  const finished=await page.evaluate(()=>window.ticks.length)
  await wait(500)
  report.idleDraws=await page.evaluate(()=>window.ticks.length)-finished
  assert.equal(report.idleDraws,0,'El visor sigue dibujando en reposo')
  assert.equal(await canvas.evaluate(c=>c.getContext('webgl2').getError()),0)
  assert.deepEqual(report.errors,[])
}finally{
  writeFileSync(join(folder,'rendimiento.json'),JSON.stringify(report,null,2)+'\n')
  await browser.close()
  server.closeAllConnections()
  server.close()
  rmSync(options.dataDir,{recursive:true,force:true})
}
