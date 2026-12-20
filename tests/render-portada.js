// Genera las referencias públicas con la misma escena y las mismas propuestas
// del visor. No inicia una visita comercial ni consulta servicios externos.
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { pipeline } from 'node:stream/promises'
import sharp from 'sharp'
import { launchBrowser } from './browser.js'
import { marketStyles } from '../public/styles.js'
import { createMarketStore } from '../market/store.js'

process.env.PORT='0'
process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-fotografia-'))
delete process.env.HABITA_VENTAS
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if(!server.listening) await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const output=process.env.EVIDENCE || 'evidence/render-portada'
const cover=join(output,'portada'), thumbs=join(output,'thumbs')
for(const dir of [cover,thumbs]) mkdirSync(dir,{recursive:true})
const errors=[]
const styles=['natural','clay','olive']
const mode=process.argv[2] || 'all'
assert(['photos','movie','hero','all'].includes(mode))
let browser

// Una muestra de catálogo no es una visita registrada en la sala.
function proposals() {
  const store=createMarketStore(process.env.HABITA_DATA)
  const drafts={}
  for(const style of Object.keys(marketStyles)) {
    for(const work of styles.includes(style)?[false,true]:[false]){
      const state=store.preview('PORTADA6',{style,work})
      assert.equal(state.settings.work,work)
      assert.equal(state.settings.style,style)
      drafts[style+(work?'-desk':'')]=state
    }
  }
  if(mode==='hero'){
    for (const [style,work,budget,total,units,checked,fit] of [['natural',true,2500000,2434850,15,40,38],['clay',false,1700000,1638270,13,37,26]]) {
      const state=store.preview('PORTADA6',{style,work,budget})
      assert.deepEqual([state.quote.products,state.quote.units,state.quote.reasons],[total,units,[]])
      const alternatives=Object.values(state.alternatives).flat()
      assert.deepEqual([alternatives.length,alternatives.filter(a=>a.feasible).length],[checked,fit])
      drafts[style+(work?'-desk':'')]=state
    }
  }
  return drafts
}

async function studio(page) {
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==root) return route.abort()
    if(url.pathname==='/studio') return route.fulfill({contentType:'text/html',body:
      '<!doctype html><script type="importmap">{"imports":{"three":"/three/three.module.js","three/addons/":"/addons/"}}</script><style>body{margin:0}</style><div id="stage"></div>'})
    return route.continue()
  })
  await page.goto(root+'/studio')
  await page.evaluate(async drafts=>{
    const {createScene}=await import('/scene.js')
    // Un reloj de estudio hace que cada cuadro se tome en el mismo instante
    // del recorrido, independientemente del tiempo que demore la GPU.
    let time=1000, serial=0
    const queue=new Map()
    performance.now=()=>time
    window.requestAnimationFrame=fn=>{queue.set(++serial,fn);return serial}
    window.cancelAnimationFrame=id=>queue.delete(id)
    function tick(ms) {
      time+=ms
      const callbacks=Array.from(queue.values())
      queue.clear()
      for(const fn of callbacks) fn(time)
    }
    const stage=document.querySelector('#stage')
    const studio=window.installFilm ? {} : null
    const v=createScene(stage,()=>{},null,studio)
    const canvas=stage.querySelector('canvas'), gl=canvas.getContext('webgl2')
    // El video no tiene canal alfa. Componer la planta y el póster sobre
    // el mismo fondo antes de convertir el cuadro al formato del codificador.
    const film=document.createElement('canvas')
    const ctx=film.getContext('2d',{alpha:false})
    let background
    function pixels(movie=false,poster=false) {
      if(gl.isContextLost() || gl.getError()) throw Error('Error de WebGL')
      if(movie || poster) {
        const {width:w,height:h}=canvas
        if(film.width!==w || film.height!==h) {
          film.width=w
          film.height=h
          background=ctx.createRadialGradient(w*.5,h*.32,0,w*.5,h*.32,w*.68)
          background.addColorStop(0,'#fffdf6')
          background.addColorStop(1,'#ebe7de')
        }
        ctx.fillStyle=background
        ctx.fillRect(0,0,w,h)
        ctx.drawImage(canvas,0,0)
      }
      const image=movie?film.toDataURL('image/jpeg',.99):(poster?film:canvas).toDataURL('image/png')
      if(!image.includes('base64,')) throw Error('Lienzo vacío')
      return image.split(',')[1]
    }
    const alternative=style=>({sofa:style==='clay'?'194.828.19':'132851667'})
    window.take=({room,width,height,style='natural',desk,swap,empty,poster,align=0})=>{
      stage.style.width=width+'px'
      stage.style.height=height+'px'
      const state=drafts[style+(desk?'-desk':'')]
      v.motion(true)
      v.align(width*align)
      v.display(state,!empty,swap?alternative(style):null)
      v.move(room,undefined,0)
      // Esperar hasta que el motor complete todas las exposiciones.
      for(let i=0;queue.size && i<60;i++) tick(60)
      if(queue.size) throw Error('La cámara no se estabilizó')
      if(canvas.width!==width || canvas.height!==height) throw Error('Resolución inesperada')
      return pixels(false,poster)
    }
    window.startMovie=({style,swap})=>{
      v.motion(false)
      v.display(drafts[style],true,swap?alternative(style):null)
      v.reveal(()=>{},()=>{})
    }
    window.frameAt=ms=>{tick(ms);return pixels(true)}
    if(window.installFilm)await window.installFilm({stage,v,canvas,tick,drafts,studio,rooms:(await import("/tour.js")).rooms})
  },proposals())
}

async function still(page,key,room,width,height,settings={}) {
  const {factor=1,crop=1,small,dir=cover,...args}=settings
  const w=Math.round(width*factor), h=Math.round(height*factor)
  const data=await page.evaluate(opts=>window.take(opts),{...args,room,width:w,height:h})
  assert.deepEqual(errors,[])
  const photo=sharp(Buffer.from(data,'base64'))
  if(crop<1) {
    const cw=Math.round(w*crop), ch=Math.round(h*crop)
    photo.extract({left:Math.round((w-cw)/2),top:Math.round((h-ch)*.54),width:cw,height:ch})
  }
  if(room!=='home')photo.flatten({background:'#f9f6ef'})
  const save=(name,x,y,quality)=>photo.clone().resize(x,y).webp({quality,effort:5,smartSubsample:true}).toFile(join(dir,name+'.webp'))
  await save(key,width,height,93)
  if(small) await save(key+'-sm',...small,90)
  console.log(key)
}

async function photos(page) {
  for(const style of styles) {
    for (const swap of [false,true]) {
      const key=(swap?'swap-':'pilot-')+style
      await still(page,key,'piloto',3264,2040,{style,swap,align:.218,small:[1616,1010]})
      for(const desk of [false,true]){
        const suffix=style==='natural'&&!swap?'':'-'+key
        await still(page,(desk?'desk':'baseline')+suffix,'ventana',1616,1010,
          {style,desk,swap,align:.057,factor:2})
        const plan='furnished'+(style==='natural'?'':'-'+style)+(swap?'-swap':'')+(desk?'-desk':'')
        await still(page,plan,'home',1560,1200,{style,desk,swap,factor:1.5})
      }
    }
    for(const room of ['inside','bedroom','kitchen']){
      await still(page,style+(room==='inside'?'':'-'+room),room,2088,1392,
        {style,factor:1.25,small:[1062,708]})
    }
  }
  await still(page,'vacant','home',1560,1200,{empty:true,factor:1.5})
  await still(page,'empty','ventana',1616,1010,{empty:true,align:.057,factor:2})
  for(const style of Object.keys(marketStyles))
    await still(page,style,'inside',384,303,{style,factor:4,crop:.65,dir:thumbs})
}

// La portada se reproduce sin audio. Tanto el inventario como las dos
// visitas se filman con un reloj fijo para sincronizar los textos en HTML.
async function proposal(page) {
  async function* shots() {
    for(let i=0;i<2130;i++){
      const image=await page.evaluate(i=>window.proposalFrame(i),i)
      yield Buffer.from(image,'base64')
      if(i%120===0)console.log('Fotograma',i)
    }
    assert.deepEqual(errors,[])
  }
  // Ambas versiones se codifican desde el mismo render a 60 fps.
  const stream=(size,crf,rate,buffer,name)=>[
    '-vf','scale='+size+':flags=lanczos:out_range=tv:out_color_matrix=bt709,format=yuv420p',
    '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709',
    '-c:v','libx264','-preset','fast','-crf',crf,'-maxrate',rate,'-bufsize',buffer,
    '-movflags','+faststart',join(cover,name)]
  const encoder=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','60','-vcodec','mjpeg','-i','pipe:0',
    ...stream('3840:2160','19','20M','30M','propuesta-4k.mp4'),
    ...stream('1920:1080','20','8M','12M','propuesta.mp4')],{stdio:['pipe','ignore','inherit']})
  const [[code]]=await Promise.all([once(encoder,'close'),pipeline(shots(),encoder.stdin)])
  assert.equal(code,0)
}

// Enviar cada cuadro directamente a FFmpeg mantiene acotado el uso de disco.
async function* frames(page) {
  let last=0
  for(let i=0;i<404;i++){
    const t=Math.min(i,385)*4480/385
    const data=await page.evaluate(ms=>window.frameAt(ms),t-last)
    last=t
    yield Buffer.from(data,'base64')
  }
  assert.deepEqual(errors,[])
}

async function movie(page,style,swap) {
  const suffix=style==='natural'&&!swap?'':(swap?'-swap-':'-pilot-')+style
  const name='armado'+suffix+'.mp4'
  await still(page,'armado','home',1920,1200,{empty:true,poster:true,factor:1.25})
  await page.evaluate(opts=>window.startMovie(opts),{style,swap})
  await encode(frames(page),name)
}

async function encode(source,name) {
  const encoder=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','60','-vcodec','mjpeg','-i','pipe:0',
    '-vf','scale=1920:1200:flags=lanczos:out_range=tv:out_color_matrix=bt709,format=yuv420p',
    '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-c:v','libx264',
    '-preset','slow','-crf','20','-movflags','+faststart',join(cover,name)],{stdio:['pipe','ignore','inherit']})
  const [[code]]=await Promise.all([once(encoder,'close'),pipeline(source,encoder.stdin)])
  assert.equal(code,0)
  console.log(name)
}

try {
  browser=await launchBrowser()
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1})
  if(mode==='hero') {
    const {drawInventory}=await import('./render-inventory.js')
    const {installFilm,proposalCamera}=await import('./render-proposal.js')
    for(const fn of [proposalCamera,drawInventory,installFilm])
      await page.addInitScript({content:'window.'+fn.name+'='+fn.toString()})
  }
  await studio(page)
  if(mode==='hero') await proposal(page)
  if(mode==='all'||mode==='photos')await photos(page)
  if(mode==='all'||mode==='movie'){
    for(const style of styles) for(const swap of [false,true]){
      await movie(page,style,swap)
    }
  }
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
