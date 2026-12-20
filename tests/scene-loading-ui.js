// Comprueba la maqueta del editor y el primer cuadro del recorrido con un
// acabado retrasado. Se mantienen los mapas originales y la sesión de prueba.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {rm} from 'node:fs/promises'
import {showcase} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'
import {launchBrowser} from './browser.js'

delete process.env.HABITA_STAFF_PIN
delete process.env.HABITA_ENSAYO
const options=await showcase()
const server=await createHostServer(options)
server.listen(0,'127.0.0.1')
await once(server,'listening')
const root='http://127.0.0.1:'+server.address().port
const linen=Promise.withResolvers()
let browser
try {
  browser=await launchBrowser()
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
  page.setDefaultTimeout(15000)
  const errors=[],maps=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',request=>{
    const {pathname}=new URL(request.url())
    if(pathname.startsWith('/finishes/') || pathname==='/atelier/natural.webp')maps.push(pathname)
  })
  await page.goto(root+'/unidades.html?nuevo=proyecto')
  const state=await (await page.request.get(root+'/api/'+options.cover.tour)).json()
  assert.ok(state.unit.geometry)
  const result=await page.evaluate(async plan=>{
    const {previewModel}=await import('/plan-preview.js')
    const slot=document.createElement('div')
    slot.style.cssText='position:fixed;inset:0'
    document.body.append(slot)
    const dispose=previewModel(slot,plan)
    const gl=slot.querySelector('canvas').getContext('webgl2')
    const error=gl.getError()
    dispose()
    return {error,closed:!slot.querySelector('canvas')}
  },state.unit.geometry)
  assert.deepEqual(result,{error:0,closed:true})
  const structure=['plaster','plaster-normal','oak','wood','wood-normal','wood-rough']
    .map(name=>'/finishes/'+name+'.webp')
  assert.deepEqual(maps.sort(),structure.sort())

  maps.length=0
  await page.route('**/finishes/linen-normal.webp',async route=>{
    await linen.promise
    await route.continue()
  })
  // El piso se puede preparar en la GPU mientras aún falta el tejido.
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype
    const upload=gl.texSubImage2D
    window.uploads=[]
    gl.texSubImage2D=function(...args){
      const image=args.at(-1)
      if(image instanceof HTMLImageElement)window.uploads.push(new URL(image.src).pathname)
      return upload.apply(this,args)
    }
  })
  const request=page.waitForRequest('**/finishes/linen-normal.webp')
  await page.goto(root+'/?s='+options.cover.pilot+'&vista=3d',{waitUntil:'commit'})
  await request
  await page.waitForFunction(()=>window.uploads.includes('/finishes/wood.webp'))
  assert.ok(await page.locator('#app > .loading').isVisible())
  linen.resolve()
  await page.locator('#stage canvas[aria-description]').waitFor()
  assert.ok(await page.locator('#app > .loading').count()===0)
  assert.deepEqual(maps.sort(),[...structure,'/atelier/natural.webp','/finishes/andes.webp',
    '/finishes/oak-normal.webp','/finishes/linen.webp','/finishes/linen-normal.webp'].sort())
  assert.deepEqual(errors,[])
  console.log('Maqueta, carga progresiva y primer cuadro con los acabados originales correctos.')
} finally {
  linen.resolve()
  await browser?.close()
  server.closeAllConnections()
  server.close()
  await rm(options.dataDir,{recursive:true,force:true})
}
