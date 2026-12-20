// Visita de extremo a extremo. Se ejecuta el detector real y se sustituye
// únicamente la respuesta de visión. Nunca se usan claves ni servicios reales.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,rm,readFile} from 'node:fs/promises'
import sharp from 'sharp'
import {showcase} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'
import {launchBrowser} from './browser.js'

delete process.env.HABITA_STAFF_PIN
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const {dataDir,cover}=await showcase()
const server=await createHostServer({dataDir,cover})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const root='http://127.0.0.1:'+server.address().port
const raw={name:'Silla de madera',inferred:'Dimensiones estimadas',parts:[
  {name:'Pata',shape:'leg',material:'wood',size:[4,43,4],position:[20,21.5,20],mirror:'xz'},
  {name:'Asiento',shape:'rounded',material:'wood',size:[47,4,47],position:[0,45,0],mirror:'none'},
  {name:'Respaldo',shape:'rounded',material:'wood',size:[46,40,3],position:[0,67,-22],mirror:'none'}
].map(part=>({...part,rotation:[0,0,0],bend:0,arch:0,color:'#ac7844'}))}
let calls=0,browser,page
globalThis.fetch=async (url,options)=>{
  assert.equal(url,'https://api.openai.com/v1/responses')
  const request=JSON.parse(options.body)
  assert.equal(request.model,'gpt-6.1-terra')
  assert.equal(request.store,false)
  calls++
  return Response.json({status:'completed',
    usage:{input_tokens:1500,output_tokens:400,input_tokens_details:{cached_tokens:1000,cache_write_tokens:250}},
    output:[{content:[{type:'output_text',text:JSON.stringify(raw)}]}]})
}
const capture=async name=>{
  if(!process.env.EVIDENCE)return
  await mkdir(process.env.EVIDENCE,{recursive:true})
  await page.screenshot({path:process.env.EVIDENCE+'/'+name+'.png'})
}
try {
  browser=await launchBrowser()
  page=await browser.newPage({locale:'es-CL',viewport:{width:1366,height:860},reducedMotion:process.env.PHOTO_MOTION?'no-preference':'reduce',hasTouch:true})
  page.setDefaultTimeout(12000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  const el=selector=>page.locator(selector)
  const open=async()=>{
    await el('[data-action=menu]').click()
    await el('[data-action=photo]').click()
    await el('dialog.mesa[open]').waitFor()
    await el('#tabPhoto').waitFor()
    assert.ok(await el('#tabLink').isVisible())
    assert.ok(await el('#drop').isVisible())
  }
  const added=index=>el('#addedFurniture [data-photo-index="'+index+'"]')
  const save=async()=>{
    await el('[data-action=unfold]').click()
    await el('#request [type=submit]').click()
    await el('#request').waitFor({state:'hidden'})
  }
  const reload=async()=>{
    await page.reload()
    await el('#voice-start').waitFor()
  }
  const state=async()=> (await page.request.get(root+'/api/'+cover.tour)).json()
  // Observar la cámara y la transformación sin modificar el objeto desde la prueba.
  await page.route('**/scene.js',async route=>{
    const response=await route.fetch()
    const body=(await response.text()).replace('camera.updateMatrixWorld()',`
      camera.updateMatrixWorld()
      window.visibleModels=()=>scene.children.filter(o=>o.visible && o.userData.originalSize).map(o=>o.name)
      window.projectFloor=(x,z)=>{
        const p=vector(x,0,z).project(camera),r=canvas.getBoundingClientRect()
        return [r.left+(p.x+1)*r.width/2,r.top+(1-p.y)*r.height/2]
      }
      window.photoState=()=>{
        const t=photo.transform()
        if(!t)return null
        const p=vector(t.x,t.height/200,t.z).project(camera),r=canvas.getBoundingClientRect()
        return {...t,view,aspect:camera.aspect,eye:camera.position.toArray(),flying:!!flight,
          u:r.left+(p.x+1)*r.width/2,v:r.top+(1-p.y)*r.height/2}
      }
    `)
    await route.fulfill({response,body})
  })
  const asset=()=>page.evaluate(()=>window.photoState())
  const idle=async()=>{
    await page.waitForFunction(()=>window.photoState?.() && !window.photoState().flying)
    await page.waitForTimeout(240)
    return asset()
  }
  await page.goto(root)
  await el('.plan-example').click()
  await el('#voice-start').waitFor()
  const initial=await state()
  await open()
  await capture('01-upload')
  const buffer=process.env.TEST_FURNITURE_PHOTO ? await readFile(process.env.TEST_FURNITURE_PHOTO) :
    await sharp({create:{width:1200,height:900,channels:3,background:'#e3ded7'}}).jpeg().toBuffer()
  await el('#bringFiles').setInputFiles({name:'foto.jpg',mimeType:'image/jpeg',buffer})
  await el('#generate').waitFor()
  const detected=await el('#shots button').count()>1
  if(process.env.TEST_FURNITURE_PHOTO)assert.ok(detected)
  if(detected) {
    await el('#shots button').first().click()
    assert.equal(await el('#target').inputValue(),'Auto')
    await el('#shots button').nth(1).click()
    assert.notEqual(await el('#target').inputValue(),'Auto')
    await el('#target').selectOption('Lavadora')
    assert.equal(await el('#shots button').first().getAttribute('aria-pressed'),'true')
    assert.equal(await el('#target').inputValue(),'Lavadora')
    await el('#shots button').nth(1).click()
  } else assert.equal(await el('#target').inputValue(),'Auto')
  await capture('02-detection')
  await page.setViewportSize({width:390,height:810})
  await capture('03-mobile')
  assert.equal(calls,0)
  await el('#generate').click()
  await el('[data-phase=issue]').waitFor()
  assert.equal(calls,0)
  process.env.OPENAI_API_KEY='mock-key-not-for-network'
  await el('#generate').click()
  await el('#photoEdit').waitFor()
  assert.equal(calls,1)
  assert.equal((await state()).settings.photoModel,undefined)
  assert.equal(await el('#photoTitle').innerText(),raw.name)
  assert.match(await el('#photoDimensions').innerText(),/47 × 47 × 87/)
  assert.doesNotMatch(await el('#photoEdit').innerText(),/mock-key|openai|gpt-|token|USD|terra/i)
  const first=await idle()
  assert.equal(first.view,'inside')
  assert.ok(first.eye[1]<2.5)
  assert.equal(await el('#photoMove').getAttribute('aria-pressed'),'true')
  await capture('04-model-mobile')
  await page.setViewportSize({width:1366,height:860})
  await page.waitForFunction(()=>window.photoState().aspect>1)
  await idle()
  await capture('05-editor')

  // El trazo de selección permite agarrar la pieza por el centro en planta.
  // Medimos la escala con el primer gesto para no depender del zoom inicial.
  await el('#photo2D').click()
  await el('.furniture-plan').waitFor()
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.furniture-plan')).opacity==='1')
  // Espera al primer cuadro cenital de la silla cuadrada.
  await page.waitForFunction(()=>{
    const {width,height}=document.querySelector('.photo-selection .perimeter').getBoundingClientRect()
    return width>0 && Math.abs(width-height)<.5
  })
  const mark=el('.photo-selection .perimeter')
  const center=async()=>{
    const {x,y,width,height}=await mark.boundingBox()
    return [x+width/2,y+height/2]
  }
  async function dragPlan(x,y) {
    await page.mouse.move(...await center())
    await page.mouse.down()
    await page.mouse.move(x,y,{steps:10})
    await page.mouse.up()
    await page.evaluate(()=>new Promise(requestAnimationFrame))
    return asset()
  }
  const [u,v]=await center()
  const offset=await dragPlan(u+48,v)
  assert.ok(offset.x>first.x+.1)
  const pixels=48/(offset.x-first.x)
  // Tabique entre el estar y el dormitorio. Soltar sobre él conserva la
  // vista previa bloqueada, incluso tras el antiguo plazo de aviso.
  const wall=await dragPlan(u+(-1.55-first.x)*pixels,v+(1.8-first.z)*pixels)
  assert.ok(Math.abs(wall.x+1.55)<.06 && Math.abs(wall.z-1.8)<.06)
  await page.waitForTimeout(1550)
  assert.ok(await el('#photoApply').isDisabled())
  assert.ok(await el('#photoMessage[data-issue]').isVisible())
  assert.ok(await el('#request [type=submit]').isHidden())
  assert.equal((await state()).settings.photoModel,undefined)
  await capture('05-muro')
  await el('#photoTurn').click()
  assert.ok(await el('#photoApply').isDisabled())
  await el('#photoMove').click()
  const across=await dragPlan(u+(-3.3-first.x)*pixels,v+(-.53-first.z)*pixels)
  assert.ok(Math.abs(across.x+3.3)<.06 && Math.abs(across.z+.53)<.06)
  assert.ok(await el('#photoApply').isEnabled(),await el('#photoMessage').innerText())
  await capture('05-planta')
  await el('#photo3D').click()
  const back=await idle()
  for(const key of ['x','z','angle','width','depth','height'])assert.equal(back[key],across[key])
  await el('#photoReset').click()
  await idle()
  assert.equal((await asset()).x,first.x)

  const mouseDrag=async (modifier,dx,dy)=>{
    const {u,v}=await asset()
    if(modifier)await page.keyboard.down(modifier)
    await page.mouse.move(u,v)
    await page.mouse.down()
    await page.mouse.move(u+dx,v+dy,{steps:10})
    await page.mouse.up()
    if(modifier)await page.keyboard.up(modifier)
    await page.waitForTimeout(160)
    return asset()
  }
  // En el interior también se puede arrastrar más allá del muro exterior.
  const [fx,fy]=await page.evaluate(t=>window.projectFloor(t.x,t.z),first)
  const [tx,ty]=await page.evaluate(()=>window.projectFloor(5.6,0))
  const outside=await mouseDrag(null,tx-fx,ty-fy)
  assert.ok(Math.abs(outside.x-5.6)<.06 && Math.abs(outside.z)<.06)
  assert.ok(await el('#photoApply').isDisabled())
  await capture('05-muro-3d')
  await el('#photoReset').click()
  await idle()
  const shifted=await mouseDrag('Shift',70,0)
  assert.ok(Math.abs(shifted.angle%90)>1 && Math.abs(shifted.width-47)<.1)
  await capture('06-rotated')
  const smaller=await mouseDrag('Control',0,64)
  assert.ok(smaller.width<47 && smaller.height<87)
  await el('#photoReset').click()
  await idle()
  assert.equal((await asset()).angle,first.angle)
  await el('#photoResize').click()
  await el('#photoExact').click()
  const inputSize=async (name,value)=>{
    const input=el('#photo'+name)
    await input.fill(String(value))
    await input.press('Tab')
  }
  const scaleControl=el('#photoScale')
  await scaleControl.focus()
  await page.keyboard.press('ArrowLeft')
  assert.ok(parseFloat(await el('#photoWidth').inputValue())<47)
  await el('#photoReset').click()
  await el('#photoResize').click()
  await el('#photoExact').click()
  assert.equal(await el('#photoWidth').inputValue(),'47')
  await inputSize('Height',300)
  assert.equal(await el('#photoHeight').inputValue(),'300')
  assert.equal(await el('#photoHeight').getAttribute('aria-invalid'),'true')
  assert.ok(await el('#photoApply').isDisabled())
  await inputSize('Height',88)
  assert.ok(await el('#photoApply').isEnabled())
  await inputSize('Width',55)
  await el('#photoCancel').click()
  await open()
  await added(0).click()
  await el('#turnSide').click()
  await el('#turnFront').click()
  const download=page.waitForEvent('download')
  await el('#download').click()
  const glb=await readFile(await (await download).path())
  assert.equal(glb.subarray(0,4).toString(),'glTF')
  await el('#adjust').click()
  assert.equal(await el('#photoWidth').inputValue(),'47')
  await el('#photoRoom').selectOption({label:'Dormitorio 2'})
  const beforeMove=await idle()
  await capture('07-bedroom')
  const moved=await mouseDrag(null,66,4)
  assert.ok(Math.hypot(moved.x-beforeMove.x,moved.z-beforeMove.z)>.04,JSON.stringify({beforeMove,moved}))
  await el('#photoFocus').click()
  await page.setViewportSize({width:390,height:810})
  await page.waitForFunction(()=>window.photoState().aspect<1)
  const mobile=await idle()
  assert.ok(Math.abs(mobile.u-195)<40 && mobile.v>140 && mobile.v<560)
  await capture('08-editor-mobile')
  const touch=await page.context().newCDPSession(page)
  const start={x:mobile.u,y:mobile.v}
  await el('#photoTurn').click()
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]})
  for(let i=1;i<=8;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[
    {x:start.x+7*i,y:start.y}
  ]})
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  assert.notEqual((await asset()).angle,mobile.angle)
  await inputSize('Angle',37.5)
  await capture('09-turn')
  await el('#photoRename').click()
  await el('#photoName').fill('  ')
  await el('#photoName').press('Enter')
  assert.ok(await el('#photoApply').isDisabled())
  assert.ok(await el('#photoName').isVisible())
  await el('#photoName').fill('Mi silla de roble')
  await el('#photoName').press('Enter')
  await el('#photoResize').click()
  await el('#photoExact').click()
  await inputSize('Width',55)
  await inputSize('Height',92)
  await capture('10-adjusted')
  await el('#photoMore').click()
  const adjustedDownload=page.waitForEvent('download')
  await el('#photoExport').click()
  const adjusted=await readFile(await (await adjustedDownload).path())
  const json=JSON.parse(adjusted.subarray(20,20+adjusted.readUInt32LE(12)).toString())
  const node=json.nodes.find(n=>n.name==='Mi silla de roble')
  assert.ok(node && Math.abs(node.matrix[0]-55/47)<.001)
  assert.ok(Math.abs(node.matrix[5]-92/87)<.001)
  assert.ok(await el('#photoApply').isEnabled(),await el('#photoMessage').innerText())
  await el('#photoApply').click()
  await el('#photoEdit').waitFor({state:'hidden',timeout:4000})
  await page.waitForTimeout(350)
  await capture('10-applied-mobile')
  await el('#adjustHere').click({trial:true})
  const confirmation=await el('#notice').boundingBox()
  const mic=await el('#voice-start').boundingBox()
  assert.ok(confirmation.y+confirmation.height<mic.y)
  await page.setViewportSize({width:320,height:710})
  await capture('10-compact')
  const edit=await el('#adjustHere').boundingBox(),unfold=await el('[data-action=unfold]').boundingBox()
  assert.ok(unfold.x+unfold.width<edit.x)
  await page.setViewportSize({width:1366,height:860})
  await idle()
  await capture('11-result')
  assert.ok(await el('nav [data-action="view:bedroom2"].active').isVisible())
  const visible=await asset()
  await page.mouse.click(visible.u,visible.v)
  await el('#photoEdit').waitFor({timeout:4000})
  assert.equal(await el('#photoTitle').innerText(),'Mi silla de roble')
  await idle()
  // Al superar la altura del techo se ve el cambio, pero no se puede aplicar.
  const excessive=await mouseDrag('Control',0,-345)
  assert.ok(excessive.height>255)
  assert.ok(await el('#photoApply').isDisabled())
  await el('#photoMove').focus()
  await page.keyboard.press('ArrowLeft')
  assert.ok(await el('#photoApply').isDisabled())
  await page.keyboard.press('Escape')
  await el('#photoEdit').waitFor({state:'hidden'})
  await save()
  const saved=await state()
  assert.equal(saved.settings.photoModel.parts.length,6)
  const change=saved.settings.photoModel.transform
  assert.equal(change.width,55)
  assert.equal(change.height,92)
  assert.equal(change.angle,37.5)
  assert.equal(saved.settings.photoModel.name,'Mi silla de roble')
  assert.ok(change.x< -1.6 && change.z<0,JSON.stringify(change))
  assert.equal(initial.quote.total,saved.quote.total)
  assert.deepEqual(initial.quote.lines,saved.quote.lines)
  assert.doesNotMatch(JSON.stringify(saved.settings),/data:image|mock-key/)
  await reload()
  await el('button.catalog-nav').click()
  const owned=el('aside.review.catalog-active [data-action=focusPhoto]')
  await owned.waitFor()
  await capture('12-catalog')
  assert.match(await owned.innerText(),/Mi silla de roble/)
  await owned.click()
  await el('#photoEdit').waitFor()
  await idle()
  assert.equal(await el('#photoTitle').innerText(),'Mi silla de roble')
  assert.equal((await asset()).angle,37.5)
  await el('#photoCancel').click()
  await el('[data-action=menu]').click()
  const menuItem=el('#unit-menu [data-action=focusPhoto]')
  await menuItem.waitFor()
  assert.match(await menuItem.innerText(),/Mi silla de roble/)
  await menuItem.click()
  await el('#photoEdit').waitFor()
  await idle()
  await el('#photoCancel').click()
  // Una segunda generación se suma al borrador sin sustituir la silla editada.
  await open()
  assert.match(await added(0).innerText(),/Mi silla de roble/)
  assert.equal(calls,1)
  await el('#bringFiles').setInputFiles({name:'segunda.jpg',mimeType:'image/jpeg',buffer})
  await el('#generate').click()
  await el('#photoEdit').waitFor()
  assert.equal(calls,2)
  assert.equal(await el('#photoTitle').innerText(),raw.name)
  assert.match(await el('#photoDimensions').innerText(),/47 × 47 × 87/)
  assert.ok(await el('#photoApply').isEnabled(),await el('#photoMessage').innerText())
  await el('#photoApply').click()
  await el('#photoEdit').waitFor({state:'hidden'})
  await save()
  await reload()
  const pair=await state()
  assert.equal(pair.settings.photoModels.length,2)
  const [original,second]=pair.settings.photoModels
  assert.deepEqual(original,saved.settings.photoModel)
  assert.equal(second.name,raw.name)
  assert.notDeepEqual([second.transform.x,second.transform.z],[change.x,change.z])
  assert.deepEqual(pair.quote.lines,initial.quote.lines)
  assert.equal(pair.quote.total,initial.quote.total)
  await page.waitForFunction(()=>window.visibleModels?.().length===2)
  assert.deepEqual((await page.evaluate(()=>window.visibleModels())).sort(),[original.name,second.name].sort())
  await open()
  assert.match(await added(0).innerText(),/Mi silla de roble/)
  assert.match(await added(1).innerText(),/Silla de madera/)
  await capture('13-dos-muebles')
  await added(0).click()
  assert.match(await el('#size').innerText(),/55 × 47 × 92/)
  await el('#adjust').click()
  await el('#photoEdit').waitFor()
  assert.equal(await el('#photoTitle').innerText(),original.name)
  await el('#photoCancel').click()
  await open()
  await added(1).click()
  assert.match(await el('#size').innerText(),/47 × 47 × 87/)
  await el('#undo').click()
  await el('dialog.mesa[open]').waitFor({state:'hidden'})
  await save()
  await reload()
  const remaining=await state()
  assert.deepEqual(remaining.settings.photoModel,saved.settings.photoModel)
  assert.ok(!remaining.settings.photoModels?.length)
  await page.waitForFunction(()=>window.visibleModels?.().length===1)
  assert.deepEqual(await page.evaluate(()=>window.visibleModels()),[original.name])
  await open()
  assert.equal(await added(1).count(),0)
  await added(0).click()
  assert.match(await el('#size').innerText(),/55 × 47 × 92/)
  await el('#undo').click()
  await el('dialog.mesa[open]').waitFor({state:'hidden'})
  assert.equal(calls,2)
  await save()
  await reload()
  assert.equal((await state()).settings.photoModel,null)
  await open()
  assert.equal(await added(0).count(),0)
  assert.deepEqual(errors,[])
  console.log('Foto, selección, reintento, GLB, edición, dos muebles simultáneos, guardado y retiro independiente verificados. Crédito utilizado: 0.')
} catch(error) {
  if(page) {
    console.error(await page.locator('dialog[open],#photoEdit:not([hidden])').allInnerTexts())
    console.error(await page.evaluate(()=>window.photoState?.()))
    await capture('error')
  }
  throw error
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
  await rm(dataDir,{recursive:true,force:true})
}
