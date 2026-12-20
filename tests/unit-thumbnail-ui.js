// Las imágenes se generan con el diseño de una sala temporal, sin modificar el portafolio del usuario.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,rm} from 'node:fs/promises'
import {showcase} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'
import {createPortfolio} from '../property/index.js'
import {launchBrowser} from './browser.js'

delete process.env.HABITA_ENSAYO
delete process.env.HABITA_STAFF_PIN
const options=await showcase()
const portfolio=createPortfolio(options.dataDir)
const pilot=portfolio.list().units.find(u=>u.project==='Olivo')
const {width,depth,walls,height,scale}=portfolio.list().units.find(u=>u.geometry).geometry
function project(name,geometry) {
  const {units:[unit]}=portfolio.act({type:'create',role:'inmobiliaria',project:name,district:'Ñuñoa',
    units:[{unit:'402',floor:4,bedrooms:2,bathrooms:1,area:65}],geometry})
  return unit
}
const own=project('Arrayán 2',{width,depth,walls,height,scale})
const second=project('Encina',{width,depth,walls,height,scale})
const blank=project('Terraza')
const server=await createHostServer(options)
server.listen(0,'127.0.0.1')
await once(server,'listening')
const root='http://127.0.0.1:'+server.address().port
let browser
try {
  browser=await launchBrowser()
  const page=await browser.newPage({viewport:{width:1440,height:1050},locale:'es-CL',reducedMotion:'reduce'})
  page.setDefaultTimeout(24000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  const tile=unit=>page.locator('#unit-'+unit.id)
  const preview=unit=>tile(unit).locator('unit-thumbnail')
  const capture=async name=>{
    if(!process.env.EVIDENCE)return
    await mkdir(process.env.EVIDENCE,{recursive:true})
    await page.screenshot({path:process.env.EVIDENCE+'/'+name+'.png',fullPage:true})
  }
  await page.goto(root+'/unidades.html')
  await preview(own).locator('canvas').waitFor()
  await preview(second).locator('canvas').waitFor()
  assert.equal(await preview(own).getAttribute('data-state'),'empty')
  const vacant=unit=>preview(unit).locator('img[src="/atelier/portada/vacant.webp"]')
  const checkImage=async image=>{
    await image.waitFor()
    assert.ok(await image.evaluate(async img=>{await img.decode();return img.naturalWidth>0}))
  }
  await checkImage(vacant(blank))
  assert.match(await tile(blank).innerText(),/Plano de referencia/)
  const before=await preview(own).locator('canvas').evaluate(c=>c.toDataURL())
  for(const id of [options.cover.tour,options.cover.pilot])
    await page.locator('unit-thumbnail[data-design="'+id+'"][data-state="furnished"] canvas').waitFor()
  await capture('galeria-vacia')
  await page.evaluate(async id=>{
    const {savePlan}=await import('/unit-plan.js')
    await savePlan(id,await (await fetch('/atelier/plano-ejemplo.png')).blob())
  },blank.id)
  const path=root+'/api/'+own.id
  const {version}=await (await page.request.get(path)).json()
  const saved=await page.request.post(path,{headers:{Origin:root},data:{type:'configure',version,patch:{style:'olive',work:true}}})
  assert.equal(saved.status(),200)
  await page.reload()
  await preview(blank).locator('img[alt*="sin trazado 3D"]').waitFor()
  await preview(own).locator('canvas').waitFor()
  assert.equal(await preview(own).getAttribute('data-state'),'furnished')
  const after=await preview(own).locator('canvas').evaluate(c=>c.toDataURL())
  assert.ok(before!==after)
  await page.locator('.project-search input').fill('arrayan 2')
  await preview(own).locator('canvas').waitFor()
  assert.equal(await page.locator('.project-tile').count(),1)
  await page.locator('.project-search input').clear()
  await preview(own).locator('canvas').waitFor()
  await preview(second).locator('canvas').waitFor()
  await page.setViewportSize({width:390,height:844})
  await capture('galeria-movil')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.goto(root+'/unidades.html?disenar='+own.id)
  const model=page.locator('unit-thumbnail[data-state=furnished] canvas')
  await model.waitFor()
  await model.press('ArrowRight')
  assert.equal(await model.evaluate(c=>c.getContext('webgl2').getError()),0)
  await page.setViewportSize({width:1440,height:900})
  await capture('ficha')
  // Si el navegador libera el contexto, la ficha vuelve a mostrar sus muros.
  await model.evaluate(canvas=>canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
  await page.locator('unit-thumbnail svg[role=img]').waitFor()
  assert.equal(await page.locator('unit-thumbnail line').count(),walls.length)
  // Sin respuesta del servidor se conservan la planta de Olivo, los muros
  // propios y las imágenes locales. La visita y la unidad usan ID distintos.
  await page.route('**/api/*/thumbnail',route=>route.fulfill({status:503}))
  await page.goto(root+'/unidades.html')
  await preview(pilot).scrollIntoViewIfNeeded()
  await preview(pilot).locator('img').waitFor()
  await page.locator('#unit-'+pilot.id+' unit-thumbnail:not([aria-busy])').waitFor()
  await checkImage(vacant(pilot))
  await checkImage(preview(blank).locator('img[alt*="sin trazado 3D"]'))
  await preview(own).scrollIntoViewIfNeeded()
  await preview(own).locator('canvas').waitFor()
  assert.equal(await preview(own).getAttribute('data-state'),'empty')
  assert.equal(await preview(own).evaluate(el=>el.hasAttribute('data-reference')),false)
  await page.unroute('**/api/*/thumbnail')
  // El adjunto de una ficha se busca por unidad, incluso en una visita con muebles.
  await page.evaluate(async id=>{
    const {savePlan}=await import('/unit-plan.js')
    await savePlan(id,await (await fetch('/atelier/plano-ejemplo.png')).blob())
  },pilot.id)
  await page.reload()
  await preview(pilot).scrollIntoViewIfNeeded()
  await checkImage(preview(pilot).locator('img[alt*="sin trazado 3D"]'))
  await page.evaluate(async id=>(await import('/unit-plan.js')).savePlan(id,null),pilot.id)
  // Si el equipo no puede usar WebGL, se conservan los muros y cotas reales.
  await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return type==='webgl2'?null:get.call(this,type,...args)
    }
  })
  await page.goto(root+'/unidades.html?disenar='+pilot.id)
  await page.locator('unit-thumbnail:not([aria-busy])').waitFor()
  await checkImage(page.locator('unit-thumbnail img[alt*="Olivo 604"]'))
  await page.goto(root+'/unidades.html?disenar='+own.id)
  await page.locator('unit-thumbnail:not([aria-busy])').waitFor()
  await page.locator('unit-thumbnail svg[role=img]').waitFor()
  assert.equal(await page.locator('unit-thumbnail line').count(),walls.length)
  assert.deepEqual(errors,[])
  console.log('Maquetas independientes, estado guardado, filtros y ficha 3D correctos.')
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
  await rm(options.dataDir,{recursive:true,force:true})
}
