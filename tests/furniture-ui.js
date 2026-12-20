// Propuesta temporal. La prueba selecciona una de dos sillas idénticas
// desde la cámara real y observa las mallas sin cambiar sus posiciones.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,rm} from 'node:fs/promises'
import {showcase} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'
import {furnitureKey} from '../public/photo/furniture.js'
import {launchBrowser} from './browser.js'

delete process.env.OPENAI_API_KEY
delete process.env.HABITA_STAFF_PIN
delete process.env.HABITA_ENSAYO
const {dataDir,cover}=await showcase()
const server=await createHostServer({dataDir,cover})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const root='http://127.0.0.1:'+server.address().port
let browser,page
const errors=[]
const capture=async name=>{
  if(!process.env.EVIDENCE)return
  await mkdir(process.env.EVIDENCE,{recursive:true})
  await page.screenshot({path:process.env.EVIDENCE+'/'+name+'.png'})
}
try {
  if(process.platform==='darwin')process.env.CFFIXED_USER_HOME??=dataDir
  browser=await launchBrowser()
  page=await browser.newPage({locale:'es-CL',viewport:{width:1366,height:860},reducedMotion:'reduce'})
  page.setDefaultTimeout(12000)
  page.on('pageerror',error=>errors.push(error.message))
  const el=selector=>page.locator(selector)
  const state=async()=>(await page.request.get(root+'/api/'+cover.tour)).json()
  await page.route('**/scene.js',async route=>{
    const response=await route.fetch()
    const body=(await response.text()).replace('camera.updateMatrixWorld()',`
      camera.updateMatrixWorld()
      window.chairs=()=>pieces.filter(p=>p.item.kind==='chair').map(({item,mesh})=>{
        const {x,z}=mesh.position
        const p=vector(x,item.height/200,z).project(camera),r=canvas.getBoundingClientRect()
        return {x,z,angle:mesh.rotation.y*180/Math.PI,
          u:r.left+(p.x+1)*r.width/2,v:r.top+(1-p.y)*r.height/2}
      })
    `)
    await route.fulfill({response,body})
  })
  async function chairs() {
    await page.waitForFunction(()=>window.chairs?.().length>=2)
    return page.evaluate(()=>window.chairs())
  }
  await page.goto(root)
  await el('.plan-example').click()
  await el('#voice-start').waitFor()
  const initial=await state()
  const [first,second]=await chairs()
  const item=initial.catalog.find(p=>p.sku===initial.settings.choices.chair)
  const size=[item.width,item.depth,item.height].join(' × ')+' cm'
  await page.mouse.click(second.u,second.v)
  await el('[data-action=moveFurniture]').click()
  await el('#photoEdit').waitFor()
  assert.equal(await el('#photoDimensions').innerText(),size)
  await el('#photoMore').click()
  assert.ok(await el('#photoExport').isHidden())
  assert.ok(await el('#photoRemove').isVisible())
  await page.keyboard.press('Escape')
  assert.ok(await el('#photoResize').isHidden() || await el('#photoResize').isDisabled())
  await el('#photoMove').focus()
  await page.keyboard.press('Control+ArrowUp')
  await page.keyboard.press('Meta+ArrowRight')
  assert.equal(await el('#photoDimensions').innerText(),size)
  const [untouched,selected]=await chairs()
  assert.deepEqual([untouched.x,untouched.z,selected.x,selected.z],[first.x,first.z,second.x,second.z])
  await capture('silla-01-interior')

  // Al cruzar el muro exterior se conserva el borrador bloqueado hasta
  // regresar a un espacio libre, incluso al cambiar de vista.
  await el('#photo2D').click()
  await el('.furniture-plan').waitFor()
  await page.mouse.click(80,350)
  assert.ok(await el('#photoApply').isDisabled())
  assert.ok(await el('#photoMessage[data-issue]').isVisible())
  await el('#photo3D').click()
  assert.ok(await el('#photoApply').isDisabled())
  await el('#photo2D').click()
  await el('#photoRoom').selectOption({label:'Dormitorio 2'})
  await el('#photoTurn').click()
  const angle=(Number(await el('#photoAngle').inputValue())+180)%360
  await el('#photoAngle').fill(String(angle))
  await el('#photoAngle').press('Tab')
  assert.ok(await el('#photoApply').isEnabled(),await el('#photoMessage').innerText())
  await capture('silla-02-planta')
  await el('#photo3D').click()
  assert.equal(Number(await el('#photoAngle').inputValue()),angle)
  assert.equal(await el('#photoDimensions').innerText(),size)
  assert.deepEqual((await state()).placements,initial.placements)
  await el('#photoApply').click()
  await el('#photoEdit').waitFor({state:'hidden'})
  const saved=await state()
  assert.equal(saved.version,initial.version+1)
  const index=initial.placements.map(p=>p.kind).indexOf('chair',initial.placements.findIndex(p=>p.kind==='chair')+1)
  const key=furnitureKey(initial.placements,index)
  assert.deepEqual(Object.keys(saved.settings.furnitureMoves),[key])
  const moved=saved.settings.furnitureMoves[key]
  assert.ok(moved.x< -1.6 && moved.z<0)
  assert.deepEqual(moved,{x:moved.x,z:moved.z,angle})
  const expected=initial.placements.with(index,{...initial.placements[index],...moved})
  assert.deepEqual(saved.placements,expected)
  assert.equal(saved.quote.total,initial.quote.total)
  assert.deepEqual(saved.quote.lines,initial.quote.lines)

  await page.reload()
  await el('#voice-start').waitFor()
  const [still,placed]=await chairs()
  assert.deepEqual([still.x,still.z,still.angle],[first.x,first.z,first.angle])
  assert.deepEqual([placed.x,placed.z],[moved.x,moved.z])
  assert.ok(Math.abs(placed.angle-angle)<.001)
  await el('[data-action=menu]').click()
  await el('[data-action=arrangeFurniture]').focus()
  await page.keyboard.press('ArrowRight')
  assert.ok(await el('.arrange-items[open]').isVisible())
  await el('[data-action=moveFurniture][data-index="'+index+'"]').click()
  await el('#photoEdit').waitFor()
  await el('#photo2D').click()
  await el('#photoRoom').selectOption({label:'Living'})
  await el('#photo3D').click()
  await page.waitForFunction(()=>window.chairs()[1].x> -1.55)
  await el('#photoCancel').click()
  await page.waitForFunction(x=>window.chairs()[1].x===x,moved.x)
  const cancelled=await state()
  assert.equal(cancelled.version,saved.version)
  assert.deepEqual(cancelled.placements,expected)

  // El diseño base de la unidad también permite distribuir sus muebles
  // aunque no tenga una propuesta comercial ni habilite la carga de fotos.
  await page.setViewportSize({width:390,height:810})
  await page.goto(root+'/?vista=planta&s='+initial.unit.id+'&desde=inicio')
  await el('#voice-start').waitFor()
  assert.ok(await el('[data-action=photo]').isHidden())
  await chairs()
  await el('[data-action=menu]').click()
  await el('[data-action=arrangeFurniture]').click()
  await el('[data-action=moveFurniture][data-index="'+index+'"]').click()
  await el('#photo2D').click()
  assert.ok(await el('#photoMore').isHidden())
  await el('#photoRoom').selectOption({label:'Dormitorio 2'})
  await el('#photoTurn').click()
  assert.ok(await el('#photoApply').isEnabled(),await el('#photoMessage').innerText())
  await capture('silla-03-unidad')
  await el('#photo3D').click()
  await page.keyboard.press('Escape')
  await el('#photoEdit').waitFor({state:'hidden'})
  assert.deepEqual((await state()).placements,expected)
  assert.deepEqual(errors,[])
  console.log('Segunda silla movida y girada en 2D y 3D. Se verificaron restricciones, medidas y cotización.',{antes:initial.version,aplicada:saved.version,cancelada:cancelled.version})
} catch(error) {
  if(page) {
    await capture('silla-error')
    console.error(errors,await page.locator('#photoEdit:not([hidden])').allInnerTexts())
  }
  throw error
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
  await rm(dataDir,{recursive:true,force:true})
}
