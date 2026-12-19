// Portafolio temporal y ubicación municipal pública. No se consulta al
// dispositivo real, ni se crea un pedido, un despacho o una cuenta externa.
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {launchBrowser} from './browser.js'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-solar-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
const {server}=await import('../server.js')
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE||'evidence/ubicacion'
mkdirSync(folder,{recursive:true})
const browser=await launchBrowser()
const point={lat:-33.45423,lon:-70.59367}
const page=await browser.newPage({viewport:{width:1366,height:768},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce',
  geolocation:{latitude:point.lat,longitude:point.lon,accuracy:5},permissions:['geolocation']})
page.setDefaultTimeout(9000)
const report={errors:[],sizes:[]}
page.on('pageerror',e=>report.errors.push(String(e)))
const list=async()=> (await (await fetch(root+'/api/properties')).json()).units
const get=id=>fetch(root+'/api/'+id).then(r=>r.json())
const shot=async name=>{
  await page.evaluate(()=>document.fonts.ready)
  await sharp(await page.screenshot()).webp({quality:92}).toFile(join(folder,name+'.webp'))
}
const click=q=>page.locator(q).click()
const fill=(name,value)=>page.locator('[name="'+name+'"]').fill(value)
const confirm=()=>click('.site-editor [type=submit]')
const changes=()=>click('#entry [data-site]')
const wait=async name=>page.locator(name).waitFor()
const site=page.locator('.site-editor')
try {
  await page.goto(root+'/unidades.html?rol=inversionista&ejemplo=1')
  await wait('.drawing')
  await changes()
  await wait('.site-editor')
  await click('[data-gps]')
  await page.getByText(/Precisión aprox/).waitFor()
  await confirm()
  await wait('.site-error')
  assert.match(await site.innerText(), /Indica el norte/)
  await click('[data-angle="180"]')
  await fill('point','-27.14833, -109.42802')
  await confirm()
  await page.getByText(/fuera de Ñuñoa/).waitFor()
  await click('[data-locate]')
  await fill('street','Av. Irarrázaval')
  await fill('number','3550')
  await click('[data-find]')
  await wait('.site-map svg')
  await shot('mapa')
  await click('[data-gps]')
  await page.getByText(/Precisión aprox/).waitFor()
  await click('[data-locate]')
  const ring=site.locator('.site-compass')
  const box=await ring.boundingBox()
  await page.mouse.click(box.x+box.width*.87,box.y+box.height*.5)
  assert.equal(await site.locator('[name=angle]').inputValue(),'90')
  await fill('angle','123,5')
  for(const [width,height] of [[1440,900],[1159,555],[700,670],[390,844],[320,568]]){
    await page.setViewportSize({width,height})
    await page.waitForTimeout(160)
    await shot('solar-'+width)
    assert.ok(await site.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.offsetWidth<=innerWidth))
    report.sizes.push(width)
  }
  await confirm()
  await site.waitFor({state:'detached'})
  await page.setViewportSize({width:1366,height:768})
  await shot('configurado')
  await click('#next')
  await wait('.review')
  await shot('revision')
  await click('[data-action="save"]')
  await page.waitForURL(/vista=planta/)
  const [first]=await list()
  const before=await get(first.id)
  assert.deepEqual(before.unit.solar,{...point,north:123.5,zone:'America/Santiago'})
  report.solar=before.unit.solar
  await page.goto(root+'/unidades.html?unidad='+first.id)
  await changes()
  await click('[data-angle="0"]')
  await page.keyboard.press('Escape')
  await site.waitFor({state:'detached'})
  assert.deepEqual((await list())[0].solar,before.unit.solar)
  await changes()
  await click('[data-remove]')
  await click('#next')
  await page.getByText('Cambios guardados').waitFor()
  const after=await get(first.id)
  assert.ok(!after.unit.solar)
  assert.deepEqual(after.unit.geometry,before.unit.geometry)
  await page.goto(root+'/unidades.html?rol=inmobiliaria')
  await fill('project','Las Palmas')
  await fill('district','Ñuñoa')
  await fill('area','43')
  await changes()
  await fill('point',point.lat+', '+point.lon)
  await click('[data-angle="180"]')
  await shot('lote')
  await confirm()
  await click('#next')
  await click('[data-action="edit:0"]')
  await click('.unit-dialog [data-site]')
  await click('[data-angle="0"]')
  await confirm()
  assert.equal(await page.locator('[name=repeatSolar]').isChecked(),false)
  await page.locator('[name=repeatSolar]').check()
  await shot('columna')
  await click('.unit-dialog [type="submit"]')
  await page.locator('.unit-dialog').waitFor({state:'detached'})
  await click('[data-action="edit:2"]')
  await click('.unit-dialog [data-site]')
  await click('[data-angle="270"]')
  await confirm()
  await click('.unit-dialog [type="submit"]')
  await page.locator('.unit-dialog').waitFor({state:'detached'})
  await click('[data-action="save"]')
  await wait('.saved-units')
  const [,a,b,...rest]=await list()
  assert.equal(rest.length,22)
  assert.equal(a.solar.north,0)
  assert.equal(b.solar.north,180)
  assert.equal(rest[0].solar.north,270)
  for(const unit of rest.slice(1))assert.equal(unit.solar.north,unit.unit.endsWith('01')?0:180)
  report.count=rest.length+2
  report.angles=[a.solar.north,b.solar.north,rest[0].solar.north]
  report.repeat=[a,b,...rest].filter(u=>u.solar.north===0).map(u=>u.unit)
  await page.goto(root+'/unidades.html?unidad='+b.id)
  await changes()
  await wait('.site-editor')
  assert.equal(await site.locator('[name=angle]').inputValue(),'180')
  assert.deepEqual(report.errors,[])
  console.log(report)
} catch(error) {
  await shot('error')
  throw error
} finally {
  writeFileSync(join(folder,'resultado.json'),JSON.stringify(report,null,2))
  await browser.close()
  server.closeAllConnections()
  server.close()
}
