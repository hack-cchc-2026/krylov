// «Agregar un mueble» desde el enlace de un producto, de extremo a extremo.
// La tienda y la respuesta de visión son simuladas: nunca se usan tiendas,
// claves ni servicios reales. Requiere Chromium con WebGL (BROWSER_PATH).
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,rm} from 'node:fs/promises'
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

const product='https://www.ikea.com/cl/es/p/lisabo-mesa-chapa-fresno-70442648/'
const studio='https://www.ikea.com/cl/es/images/products/lisabo-mesa__estudio.jpg'
const scene='https://www.ikea.com/cl/es/images/products/lisabo-mesa__ambiente.jpg'
const html=`<html><head><script type="application/ld+json">${JSON.stringify({
  '@type':'Product',name:'LISABO Mesa, chapa de fresno',sku:'704.426.48',width:'140 cm',height:'74 cm',
  image:[{contentUrl:scene},{contentUrl:studio}]})}</script></head><body></body></html>`
const picture=body=>sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900">${body}</svg>`)).jpeg().toBuffer()
const images={
  [studio]:await picture('<rect width="100%" height="100%" fill="#fff"/><rect x="180" y="300" width="540" height="40" fill="#b07a4a"/>'+
    '<rect x="200" y="340" width="30" height="330" fill="#b07a4a"/><rect x="670" y="340" width="30" height="330" fill="#b07a4a"/>'),
  [scene]:await picture([...Array(9)].map((_,i)=>`<rect x="${i*100}" width="100" height="900" fill="${i%2?'#56705f':'#cdb894'}"/>`).join('')+
    '<rect x="100" y="420" width="700" height="60" fill="#7a4e2c"/>'),
}
const raw={name:'Mesa de comedor',inferred:'Patas traseras por simetría.',parts:[
  {name:'Tablero',shape:'box',material:'wood',size:[120,4,70],position:[0,71,0],mirror:'none'},
  {name:'Pata',shape:'leg',material:'wood',size:[4,69,4],position:[55,34.5,30],mirror:'xz'},
].map(part=>({...part,rotation:[0,0,0],bend:0,arch:0,color:'#b07a4a'}))}

const store=[],vision=[]
globalThis.fetch=async (url,options={})=>{
  if(url==='https://api.openai.com/v1/responses') {
    vision.push(JSON.parse(options.body))
    return Response.json({status:'completed',usage:{input_tokens:1500,output_tokens:400},
      output:[{content:[{type:'output_text',text:JSON.stringify(raw)}]}]})
  }
  store.push(url)
  if(url===product)return new Response(html,{headers:{'content-type':'text/html; charset=utf-8'}})
  if(images[url])return new Response(images[url],{headers:{'content-type':'image/jpeg'}})
  return new Response('no',{status:404})
}

let browser,page
const capture=async name=>{
  if(!process.env.EVIDENCE)return
  await mkdir(process.env.EVIDENCE,{recursive:true})
  await page.screenshot({path:process.env.EVIDENCE+'/'+name+'.png'})
}
try {
  if(process.platform==='darwin')process.env.CFFIXED_USER_HOME??=dataDir
  browser=await launchBrowser()
  page=await browser.newPage({locale:'es-CL',viewport:{width:1366,height:860},reducedMotion:'reduce'})
  page.setDefaultTimeout(15000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  const el=selector=>page.locator(selector)
  const state=async()=>(await page.request.get(root+'/api/'+cover.tour)).json()
  await page.goto(root)
  await el('.plan-example').click()
  await el('#voice-start').waitFor()
  const initial=await state()
  const add=el('header [data-action=photo]')
  await add.waitFor()
  assert.equal((await add.innerText()).trim(),'Agregar un mueble')
  await add.click()
  await el('dialog.mesa[open]').waitFor()
  assert.equal(await el('#mesaTitle').innerText(),'Agrega un mueble')
  assert.equal(await el('#tabPhoto').getAttribute('aria-selected'),'true')
  assert.ok(await el('#drop').isVisible())
  await capture('enlace-01-pestanas')

  // Una tienda fuera de la lista se rechaza sin salir del servidor.
  await el('#tabLink').click()
  assert.ok(await el('#linkForm').isVisible())
  assert.ok(!await el('#drop').isVisible())
  await el('#linkUrl').fill('https://tienda.example/producto/1')
  await el('#linkRead').click()
  await el('[data-phase=issue]').waitFor()
  assert.match(await el('#mesaState').innerText(),/solo se leen fichas/)
  assert.ok(await el('#linkForm').isVisible())
  assert.equal(store.length,0)

  await el('#linkUrl').fill(product)
  await el('#linkRead').click()
  await el('#listing').waitFor()
  assert.match(await el('#listingTitle').innerText(),/LISABO Mesa/)
  assert.equal(await el('#listingStore').getAttribute('href'),product)
  assert.equal(await el('#listingStore').getAttribute('rel'),'noopener noreferrer')
  assert.deepEqual(await Promise.all(['Width','Depth','Height'].map(id=>el('#dim'+id).inputValue())),['140','','74'])
  assert.ok(!await el('#dimWidth').isEditable())
  assert.ok(!await el('#dimHeight').isEditable())
  assert.ok(await el('#dimDepth').isEditable())
  assert.equal(await el('#shots button').count(),2)
  const chosen=el('#shots button').first()
  assert.equal(await chosen.getAttribute('aria-pressed'),'true')
  assert.equal(await chosen.locator('.auto').count(),1)
  assert.match(await el('#shot').getAttribute('src'),/\/listing\/image\/[0-9a-f-]{36}$/)
  assert.equal(await el('#target').inputValue(),'Mesa')
  assert.match(await el('#privacy').innerText(),/El enlace no se envía/)
  // El navegador solo habla con HABITA: las fotos llegan desde el propio servidor.
  assert.ok(await page.evaluate(()=>performance.getEntriesByType('resource').every(entry=>entry.name.startsWith(location.origin))))
  await capture('enlace-02-ficha')

  // Se puede completar el fondo que la tienda no declara, dentro del rango.
  await el('#dimDepth').fill('900')
  process.env.OPENAI_API_KEY='mock-key-not-for-network'
  await el('#generate').click()
  await el('[data-phase=issue]').waitFor()
  assert.match(await el('#mesaState').innerText(),/entre 1 y 500/)
  assert.equal(vision.length,0)
  await el('#dimDepth').fill('80')
  await el('#generate').click()
  await el('#photoEdit').waitFor()
  assert.equal(vision.length,1)
  const sent=vision[0].input[0].content
  assert.deepEqual(sent.map(part=>part.type),['input_image','input_text'])
  assert.match(sent[1].text,/^Target: Mesa\./)
  assert.match(sent[1].text,/width 140 cm \(X\), depth 80 cm \(Z\), height 74 cm \(Y\)/)
  assert.doesNotMatch(JSON.stringify(vision[0]),/ikea|lisabo/i)
  assert.match(await el('#photoDimensions').innerText(),/140 × 80 × 74/)
  assert.ok(await el('#photoResize').isHidden() || await el('#photoResize').isDisabled())
  await el('#photo2D').click()
  await el('.furniture-plan').waitFor()
  await el('#photoMove').focus()
  await page.keyboard.press('Control+ArrowUp')
  await page.keyboard.press('Meta+ArrowRight')
  assert.match(await el('#photoDimensions').innerText(),/140 × 80 × 74/)
  await el('[data-nudge=ArrowRight]').click()
  await el('#photoTurn').click()
  const angle=(Number(await el('#photoAngle').inputValue())+180)%360
  await el('#photoAngle').fill(String(angle))
  await el('#photoAngle').press('Tab')
  await el('#photo3D').click()
  assert.equal(Number(await el('#photoAngle').inputValue()),angle)
  assert.match(await el('#photoDimensions').innerText(),/140 × 80 × 74/)
  await capture('enlace-03-modelo')

  assert.ok(await el('#photoApply').isEnabled(),await el('#photoMessage').innerText())
  assert.equal((await state()).version,initial.version)
  // Al perder la conexión se conserva la colocación para volver a aplicarla.
  const url=root+'/api/'+cover.tour
  const disconnect=route=>route.request().method()==='POST' && route.request().postDataJSON().type==='configure'
    ? route.abort('failed') : route.continue()
  await page.route(url,disconnect)
  await el('#photoApply').click()
  await el('#photoMessage[data-issue]').waitFor()
  assert.equal((await state()).version,initial.version)
  assert.equal(Number(await el('#photoAngle').inputValue()),angle)
  assert.ok(await el('#photoApply').isEnabled())
  await page.unroute(url,disconnect)
  await el('#photoApply').click()
  await el('#photoEdit').waitFor({state:'hidden',timeout:4000})
  const saved=await state()
  assert.equal(saved.version,initial.version+1)
  assert.deepEqual(saved.settings.photoModel.source,{store:'IKEA Chile',url:product,dimensions:{width:140,depth:80,height:74}})
  const {width,depth,height,angle:savedAngle}=saved.settings.photoModel.transform
  assert.deepEqual({width,depth,height,angle:savedAngle},{width:140,depth:80,height:74,angle})
  assert.equal(saved.settings.photoModel.target,'Mesa')
  assert.equal(initial.quote.total,saved.quote.total)
  assert.deepEqual(initial.quote.lines,saved.quote.lines)
  assert.doesNotMatch(JSON.stringify(saved.settings),/data:image|mock-key|listing\/image/)

  // La próxima carga y el detalle de la referencia guardada están disponibles a la vez.
  await add.click()
  await el('#tabPhoto').waitFor()
  assert.ok(await el('#tabLink').isVisible())
  await el('#tabLink').click()
  assert.ok(await el('#linkForm').isVisible())
  await el('#addedFurniture [data-photo-index="0"]').click()
  await el('#sourceLink').waitFor()
  assert.equal(await el('#sourceLink').getAttribute('href'),product)
  assert.match(await el('#size').innerText(),/según la ficha|140 × 80 × 74/)
  await capture('enlace-04-origen')
  await el('#mesaClose').click()

  await page.reload()
  await el('#voice-start').waitFor()
  assert.deepEqual((await state()).settings.photoModel,saved.settings.photoModel)
  await el('button.catalog-nav').click()
  const owned=el('aside.review.catalog-active [data-action=focusPhoto]')
  await owned.waitFor()
  assert.match(await owned.innerText(),/De IKEA Chile/)
  await capture('enlace-05-catalogo')
  await owned.click()
  await el('#photoEdit').waitFor()
  assert.ok(await el('#photoResize').isHidden() || await el('#photoResize').isDisabled())
  await el('#photoCancel').click()
  assert.equal((await state()).version,saved.version)
  assert.equal(vision.length,1)

  assert.deepEqual(errors,[])
  console.log('Agregar un mueble por enlace: ficha leída, foto elegida, medidas aplicadas y origen guardado.')
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
  await rm(dataDir,{recursive:true,force:true})
}
