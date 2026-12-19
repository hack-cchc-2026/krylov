// Alterna propuestas comerciales reales del servidor local durante un giro.
// Tiempo síncrono de construcción, intervalo entre presentaciones y actualización de la ficha.
import {launchBrowser} from './browser.js'
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {marketStyles} from '../public/styles.js'
import sharp from 'sharp'

process.env.PORT='0'
process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-cambios-'))
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/cine2/cambios'
mkdirSync(folder,{recursive:true})
const viewport={width:1440,height:810}
const report={viewport,errors:[]}
const browser=await launchBrowser()
try{
  const address=root+'/api/CAMBIOS1'
  const state=await (await fetch(address)).json()
  const offers={}
  for(const style of Object.keys(marketStyles)){
    const draft=await fetch(address,{method:'POST',headers:{'Content-Type':'application/json',Origin:root},
      body:JSON.stringify({type:'preview',version:state.version,patch:{style}})})
    assert.equal(draft.status,200)
    offers[style]=await draft.json()
  }
  const page=await browser.newPage({viewport,locale:'es-CL',deviceScaleFactor:2,reducedMotion:'no-preference'})
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('console',e=>{if(e.type()==='error')report.errors.push(e.text())})
  await page.route(root+'/motor',route=>route.fulfill({contentType:'text/html',body:
    '<!doctype html><link rel="stylesheet" href="/typography.css"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/brand.css"><script type="importmap">{"imports":{"three":"/three/three.module.js","three/addons/":"/addons/"}}</script><div id="stage" style="position:fixed;inset:0"></div>'}))
  page.setDefaultTimeout(6000)
  await page.goto(root+'/motor')
  report.gpu=await page.evaluate(async offers=>{
    window.prepared={count:0,done:false}
    window.Worker=class extends Worker {
      constructor(url,params){
        super(url,params)
        const start=performance.now()
        this.addEventListener('error',e=>prepared.error=e.message)
        this.addEventListener('message',({data})=>{
          if(data)prepared.count++
          else {prepared.done=true;prepared.elapsed=Math.round(performance.now()-start)}
        })
      }
    }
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
    const {createScene}=await import('/scene.js')
    const stage=document.querySelector('#stage')
    const viewer=window.viewer=createScene(stage,()=>{})
    window.offers=offers
    viewer.display(offers.natural,true)
    viewer.move('inside',undefined,0)
    const canvas=window.canvas=stage.querySelector('canvas')
    const ctx=canvas.getContext('webgl2')
    const ext=ctx.getExtension('WEBGL_debug_renderer_info')
    return {renderer:ext?ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL):'WebGL 2',width:canvas.width,height:canvas.height}
  },offers)
  await page.waitForTimeout(2700)
  report.prepared=await page.evaluate(()=>prepared)
  report.changes=await page.evaluate(async()=>{
    const results=[]
    const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
    const proposals=Object.keys(offers).slice(1).concat('natural','clay','natural').map(style=>({style}))
    for(const kind of ['sofa','bed','night','tv']){
      const alternative=offers.natural.alternatives[kind][0].sku
      proposals.push({style:'natural',kind,preview:{[kind]:alternative}},{style:'natural',kind})
    }
    window.ticks=[]
    const key=(event,key)=>document.dispatchEvent(new KeyboardEvent(event,{key}))
    key('keydown','ArrowLeft')
    await delay(100)
    for(const [i,{style,kind,preview}] of proposals.entries()){
      const side=i%2?'ArrowRight':'ArrowLeft'
      key('keyup',i%2?'ArrowLeft':'ArrowRight')
      key('keydown',side)
      const start=performance.now()
      const pos=ticks.length-1
      viewer.display(offers[style],true,preview,kind)
      const cpu=performance.now()-start
      const required=offers[style].quote.lines.map(l=>preview?.[l.kind] ?? l.sku)
      const fresh=()=>required.every(sku=>canvas.getAttribute('aria-description').includes('('+sku+')'))
      while(!fresh() && performance.now()-start<2500)await new Promise(resolve=>requestAnimationFrame(resolve))
      const ready=performance.now()-start
      await delay(300)
      const frames=ticks.slice(Math.max(0,pos))
      const gaps=frames.slice(1).map((f,i)=>f-frames[i]).sort((a,b)=>a-b)
      results.push({style,kind:kind && kind+(preview?'→':'←'),cpu:+cpu.toFixed(1),ready:+ready.toFixed(1),first:Math.round(frames[1]-start),worst:Math.round(gaps.at(-1)),p95:Math.round(gaps[Math.floor(.95*gaps.length)]),valid:fresh(),draws:frames.length-1})
    }
    key('keyup','ArrowRight')
    return results
  })
  report.final=await page.evaluate(()=>({...prepared,errorGL:canvas.getContext('webgl2').getError()}))
  await page.evaluate(()=>{viewer.motion(true);viewer.display(offers.clay,true);viewer.move('kitchen',undefined,0)})
  await page.waitForTimeout(1400)
  const save=async(name)=>sharp(await page.screenshot()).webp({lossless:true}).toFile(join(folder,name+'.webp'))
  await save('cocina')
  assert.equal(await page.locator('#stage svg:has(path[stroke-dasharray])').isVisible(),false)
  await page.evaluate(()=>{
    const sofa=offers.natural.alternatives.sofa[0].sku
    viewer.display(offers.natural,true,{sofa},'sofa')
    viewer.focus('sofa')
  })
  const outline=page.locator('#stage svg:has(path[stroke-dasharray])')
  await outline.waitFor({state:'visible'})
  await page.waitForTimeout(680)
  assert.equal((await outline.locator('path').getAttribute('d')).match(/M/g).length,12)
  assert.equal(await page.locator('.measurement').isVisible(),true)
  await save('alternativa')
  await page.evaluate(()=>viewer.compare(.4))
  await page.waitForFunction(()=>document.querySelector('#stage svg:has(path[stroke-dasharray])').style.clipPath.includes('40%'))
  await page.evaluate(()=>viewer.compare(1))
  await outline.waitFor({state:'hidden'})
  await page.evaluate(()=>{viewer.compare(null);viewer.display(offers.natural,true)})
  assert.equal(await page.locator('.measurement').isVisible(),false)
  console.log(report.gpu,report.prepared,report.final)
  console.table(report.changes)
  assert.ok(report.changes.every(c=>c.valid && c.draws>0))
  assert.equal(report.final.errorGL,0)
  assert.equal(report.final.done,true,report.final.error)
  assert.deepEqual(report.errors,[])
}finally{
  writeFileSync(join(folder,'cambios.json'),JSON.stringify(report,null,2)+'\n')
  await browser.close()
  server.closeAllConnections()
  server.close()
}
