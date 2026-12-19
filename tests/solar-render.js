// Prueba aislada de iluminación. Usa el mismo modelo y motor del visor, el
// plano público de ejemplo y una copia temporal del portafolio sin tiendas.
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {launchBrowser} from './browser.js'
import {tracePlan} from '../public/plan-trace.js'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-luz-'))
process.env.PORT='0'
delete process.env.OPENAI_API_KEY
delete process.env.HABITA_ENSAYO
const {server}=await import('../server.js')
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/iluminacion/visor'
mkdirSync(folder,{recursive:true})
const viewport={width:1440,height:810}
const report={viewport,scale:2,errors:[],shots:[],motion:[]}
const browser=await launchBrowser()
try {
  const {data,info}=await sharp('public/atelier/plano-ejemplo.png').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,depth,walls}=tracePlan({...info,data},65)
  const created=await fetch(root+'/api/properties',{
    method:'POST',headers:{origin:root,'content-type':'application/json'},
    body:JSON.stringify({type:'create',role:'inversionista',district:'Ñuñoa',project:'Arrayán',
      units:[{unit:'803',floor:8,bedrooms:2,bathrooms:1,area:65}],
      geometry:{width,depth,walls,height:2.55,scale:'area'}})
  })
  assert.ok(created.ok)
  const [unit]=(await created.json()).units
  for(const plan of [false,true]){
    const page=await browser.newPage({viewport,deviceScaleFactor:report.scale,reducedMotion:'no-preference'})
    page.on('pageerror',e=>report.errors.push(e.message))
    page.on('console',msg=>{if(msg.type()==='error')report.errors.push(msg.text())})
    await page.route(root+'/motor',route=>route.fulfill({contentType:'text/html',body:
      '<!doctype html><script type="importmap">{"imports":{"three":"/three/three.module.js","three/addons/":"/addons/"}}</script>'+
      '<div id="stage" style="position:fixed;inset:0;background-color:#f9f6ef"></div>'}))
    await page.goto(root+'/motor')
    const active=await page.evaluate(async id=>{
      const {createScene}=await import('/scene.js')
      const {sunAt}=await import('/solar.js')
      const state=await fetch('/api/'+id).then(r=>r.json())
      const stage=document.getElementById('stage')
      const viewer=window.viewer=createScene(stage,()=>{},state.unit?.geometry)
      viewer.display(state,true)
      const site={lat:-33.45423,lon:-70.59367,north:318}
      window.position=(clock,north=site.north)=>sunAt({...site,north},Date.parse('2026-12-16T'+clock+':00-03:00'))
      const canvas=window.canvas=stage.querySelector('canvas')
      const gl=canvas.getContext('webgl2')
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      return {plan:Boolean(state.unit?.geometry),renderer:ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)}
    },plan?unit.id:'LUCES604')
    assert.equal(active.plan,plan)
    report.renderer=active.renderer
    await page.waitForTimeout(1250)
    for(const room of ['home',plan?'inside':'piloto']){
      await page.evaluate(room=>viewer.move(room,undefined,0),room)
      const shots={}
      for(const [name,clock,north] of [
        ['referencia',null],['manana','08:00'],['tarde','19:15'],['opuesta','19:15',138],
        ['noche','23:00'],['restaurada',null]
      ]){
        const sun=await page.evaluate(([clock,north])=>{
          const point=clock?position(clock,north):null
          viewer.solar(point)
          return point
        },[clock,north])
        await page.waitForTimeout(900)
        const frame=sharp(await page.screenshot({scale:'css'}))
        const file=(plan?'plano':'olivo')+'-'+room+'-'+name
        await frame.clone().webp({quality:94}).toFile(join(folder,file+'.webp'))
        const pixels=shots[name]=await frame.greyscale().resize(160).raw().toBuffer()
        const mean=+(pixels.reduce((a,b)=>a+b)/pixels.length).toFixed(2)
        report.shots.push({file,sun,mean})
      }
      const delta=(a,b)=>shots[a].reduce((sum,c,i)=>sum+Math.abs(shots[b][i]-c),0)/shots[a].length
      assert.ok(delta('tarde','noche')>6,'No cambia la iluminación al anochecer')
      assert.ok(delta('tarde','opuesta')>.8,'Falta respuesta a la orientación')
      assert.ok(delta('referencia','restaurada')<1.5,'No se recuperó la iluminación de referencia')
      await page.evaluate(()=>viewer.solar(position('17:30')))
      await page.waitForTimeout(800)
      // Un cuadro de animación por minuto. Incluye el costo del cálculo
      // solar, las sombras, el visor y la presentación del navegador.
      const motion=await page.evaluate(async()=>{
        const frames=[]
        const sizes=new Set()
        const {sunAt}=await import('/solar.js')
        const start=Date.parse('2026-12-16T17:30:00-03:00')
        for(let n=0;n<80;n++){
          viewer.solar(sunAt({lat:-33.45423,lon:-70.59367,north:318},start+n*60000))
          await new Promise(resolve=>requestAnimationFrame(resolve))
          frames.push(performance.now())
          sizes.add(canvas.width+'×'+canvas.height)
        }
        const times=frames.slice(1).map((time,i)=>time-frames[i]).sort((a,b)=>a-b)
        return {fps:+(79000/(frames.at(-1)-frames[0])).toFixed(1),p95:Math.round(times[75]),
          worst:Math.round(times.at(-1)),sizes:[...sizes],gl:canvas.getContext('webgl2').getError()}
      })
      assert.equal(motion.sizes.length,1)
      assert.equal(motion.gl,0)
      report.motion.push({plan,room,...motion})
      console.log({plan,room,...motion})
    }
    await page.close()
    assert.deepEqual(report.errors,[])
  }
} finally {
  writeFileSync(join(folder,'result.json'),JSON.stringify(report,null,2))
  await browser.close()
  server.closeAllConnections()
  server.close()
}
