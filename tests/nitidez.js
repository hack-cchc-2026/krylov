// Recorre la misma unidad y geometría del visor, sin que el panel ni
// el compositor de Chrome reduzcan la captura del lienzo en una pantalla 2x.
import { launchBrowser } from './browser.js'
import { mkdirSync,mkdtempSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import sharp from 'sharp'

process.env.PORT='0'
process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-nitidez-'))
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if (!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/nitidez'
mkdirSync(folder,{recursive:true})
const viewport={width:1440,height:810}
const errors=[]
const browser=await launchBrowser()
try {
  const path=root+'/api/NITIDEZ1'
  const data=await (await fetch(path)).json()
  const state=await (await fetch(path,{method:'POST',headers:{'Content-Type':'application/json',Origin:root},
    body:JSON.stringify({type:'configure',version:data.version,patch:{district:'Ñuñoa'}})})).json()
  for(const dpr of [1,2]){
    const page=await browser.newPage({viewport,locale:'es-CL',deviceScaleFactor:dpr,reducedMotion:'no-preference'})
    const report={viewport,dpr,frames:[],errors}
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',e=>{if(e.type()==='error') errors.push(e.text())})
    await page.route(root+'/motor',route=>route.fulfill({contentType:'text/html',body:
      '<!doctype html><script type="importmap">{"imports":{"three":"/three/three.module.js","three/addons/":"/addons/"}}</script><div id="stage" style="position:fixed;inset:0"></div>'}))
    await page.goto(root+'/motor')
    report.gpu=await page.evaluate(async state=>{
      const proto=WebGL2RenderingContext.prototype
      const {getUniformLocation,uniform2f,drawArrays,bindFramebuffer}=proto
      const sizes=new WeakMap(),targets=new WeakMap(),depth=new WeakSet()
      let buffer
      window.frames3D=[]
      proto.getUniformLocation=function(program,name) {
        const loc=getUniformLocation.apply(this,arguments)
        if(loc && name==='depthMap')depth.add(program)
        if(loc && name==='resolution')sizes.set(loc,program)
        return loc
      }
      proto.uniform2f=function(loc,x,y){
        if(depth.has(sizes.get(loc)))buffer=[x,y]
        return uniform2f.apply(this,arguments)
      }
      proto.bindFramebuffer=function(target,fbo){
        if(target!==this.READ_FRAMEBUFFER)targets.set(this,fbo)
        return bindFramebuffer.apply(this,arguments)
      }
      proto.drawArrays=function(mode,first,count){
        const status=drawArrays.apply(this,arguments)
        if(!targets.get(this) && count===3 && buffer && this.canvas===window.canvas) {
          const now=performance.now()
          const last=window.frames3D.at(-1)
          // Durante el fundido hay dos pasadas en el mismo cuadro.
          if(!last || last.raf!==document.timeline.currentTime)window.frames3D.push({now,raf:document.timeline.currentTime,buffer})
        }
        return status
      }
      const {createScene}=await import('/scene.js')
      const stage=document.querySelector('#stage')
      const viewer=window.viewer=createScene(stage,()=>{})
      viewer.display(state,true)
      window.offer=state
      const canvas=window.canvas=stage.querySelector('canvas')
      const gl=canvas.getContext('webgl2')
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      return {renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'WebGL 2',width:canvas.width,height:canvas.height}
    },state)
    const wait=ms=>page.waitForTimeout(ms)
    const run=async(key,action)=>{
      await wait(950)
      await page.evaluate(()=>window.frames3D=[])
      await action()
      const frames=await page.evaluate(()=>window.frames3D)
      const times=frames.map(f=>f.now)
      const deltas=times.slice(1).map((n,i)=>n-times[i]).sort((a,b)=>a-b)
      assert.ok(deltas.length>4,key+' sin recorrido')
      const perSecond=+(1000*deltas.length/(times.at(-1)-times[0])).toFixed(1)
      const p95=Math.round(deltas[Math.floor(.95*deltas.length)]),worst=Math.round(deltas.at(-1))
      const sizes={}
      for(const frame of frames){
        const res=frame.buffer.join('×')
        sizes[res]=(sizes[res] || 0)+1
      }
      const entry={key,draws:times.length,perSecond,p95,worst,sizes}
      assert.deepEqual(Object.keys(sizes),[report.gpu.width+'×'+report.gpu.height],key+' cambia de resolución')
      report.frames.push(entry)
      console.log(dpr,key,perSecond,p95,worst,sizes)
    }
    const capture=async key=>{
      await wait(1100)
      // Desplazamiento subpíxel mínimo, sin cambiar la perspectiva visible.
      // Se captura el primer cuadro de movimiento y su referencia quieta.
      const images=await page.evaluate(async()=>{
        const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
        window.viewer.align(0)
        await frame()
        const still=canvas.toDataURL()
        canvas.dispatchEvent(new WheelEvent('wheel',{deltaY:1e-8}))
        await frame()
        return [still,canvas.toDataURL()]
      })
      const [still,first]=images.map(src=>Buffer.from(src.split(',')[1],'base64'))
      const [a,b]=await Promise.all([still,first].map(bytes=>sharp(bytes).removeAlpha().raw().toBuffer()))
      let delta=0
      for(let i=0;i<a.length;i++) delta+=Math.abs(a[i]-b[i])
      report[key]=+(delta/a.length).toFixed(3)
      console.log(dpr,key,report[key])
      await sharp(still).webp({lossless:true}).toFile(join(folder,dpr+'x-'+key+'-reposo.webp'))
      await sharp(first).webp({lossless:true}).toFile(join(folder,dpr+'x-'+key+'-inicio.webp'))
    }
    await wait(2500)
    console.log(report.gpu)
    await capture('planta')
    await run('orbitar',async()=>{
      await page.mouse.move(800,400)
      await page.mouse.down()
      await page.mouse.move(675,428,{steps:45})
      await page.mouse.up()
    })
    await run('zoom',async()=>{
      await page.evaluate(async()=>{
        for(let i=0;i<52;i++){
          canvas.dispatchEvent(new WheelEvent('wheel',{deltaY:-4}))
          await new Promise(resolve=>requestAnimationFrame(resolve))
        }
      })
    })
    await run('entrar',async()=>{
      await page.evaluate(()=>viewer.navigate('inside'))
      await wait(1450)
    })
    await capture('interior')
    await run('giro',async()=>{
      await page.keyboard.down('ArrowRight')
      await wait(1760)
      await page.keyboard.up('ArrowRight')
    })
    for(const key of ['living','kitchen','bedroom','bathroom','inside']){
      await run(key,async()=>{
        await page.evaluate(key=>viewer.move(key,undefined,1300),key)
        await wait(1290)
      })
      if(key==='bathroom')await capture('bano')
    }
    await run('vaciar',async()=>{
      await page.evaluate(()=>viewer.furnish(offer,false))
      await wait(360)
    })
    await run('amoblar',async()=>{
      await page.evaluate(()=>viewer.furnish(offer,true))
      await wait(360)
    })
    await run('comparar',async()=>{
      await page.evaluate(async()=>{
        for(let i=0;i<40;i++){
          viewer.compare(.2+.6*i/40)
          await new Promise(resolve=>requestAnimationFrame(resolve))
        }
      })
    })
    await page.evaluate(()=>viewer.compare(null))
    await run('transformar',async()=>{
      await page.evaluate(()=>new Promise(resolve=>viewer.reveal(resolve,()=>{})))
    })
    await wait(1300)
    await page.evaluate(()=>window.frames3D=[])
    await wait(510)
    report.idleDraws=await page.evaluate(()=>window.frames3D.length)
    assert.equal(report.idleDraws,0)
    // El cambio de altura al abrir/cerrar Pedidos no debe presentar un lienzo vacío.
    report.resize = await page.evaluate(async()=>{
      const stage = canvas.parentElement
      const paints = []
      const observer = new MutationObserver(()=>{
        const frame = window.frames3D.at(-1)
        paints.push({height:canvas.height,drawn:frame?.raf===document.timeline.currentTime && frame.buffer[1]===canvas.height})
      })
      observer.observe(canvas,{attributes:true,attributeFilter:['height']})
      for (const bottom of ['88px','0px']) {
        stage.style.bottom=bottom
        await new Promise(resolve=>setTimeout(resolve,350))
      }
      observer.disconnect()
      return paints
    })
    assert.equal(report.resize.length,2)
    assert.ok(report.resize.every(p=>p.drawn),'Redimensionado sin dibujar en el mismo cuadro')
    assert.equal(await page.evaluate(()=>canvas.getContext('webgl2').getError()),0)
    writeFileSync(join(folder,dpr+'x.json'),JSON.stringify(report,null,2)+'\n')
    await page.close()
    assert.deepEqual(errors,[])
  }
}finally{
  await browser.close()
  server.closeAllConnections()
  server.close()
}
