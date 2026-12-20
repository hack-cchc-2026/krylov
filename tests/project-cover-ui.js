// Portadas de dos edificios homónimos en una sala temporal independiente.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {launchBrowser} from './browser.js'
import {createPortfolio} from '../property/index.js'
import {createHostServer} from '../features/host/server.js'

delete process.env.HABITA_STAFF_PIN
delete process.env.HABITA_ENSAYO
const dataDir=await mkdtemp(join(tmpdir(),'habita-portadas-'))
const portfolio=createPortfolio(dataDir)
function building(district) {
  const units=[3,1,2].map(floor=>({floor,unit:floor+'01',area:65,bedrooms:2,bathrooms:1}))
  return portfolio.act({type:'create',project:'Los Nogales',district,units}).units
}
const first=building('Providencia')
const second=building('Ñuñoa')
const server=await createHostServer({dataDir})
server.listen(0,'127.0.0.1')
await once(server,'listening')
let browser
try {
  browser=await launchBrowser()
  const page=await browser.newPage({locale:'es-CL',reducedMotion:'reduce'})
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  const tile=units=>page.locator('#unit-'+units[0].id)
  const input=page.locator('.cover-input input')
  const thumb=page.locator('.cover-thumbnail img')
  const upload=async width=>input.setInputFiles({
    name:'edificio.jpg',mimeType:'image/jpeg',
    buffer:await sharp({create:{width,height:800,channels:3,background:'#8d9678'}}).jpeg().toBuffer()
  })
  const checkFit=async()=>{
    for(const width of [320,390,740,1024,1440]) {
      await page.setViewportSize({width,height:810})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Ancho '+width)
    }
  }
  await page.goto('http://127.0.0.1:'+server.address().port+'/unidades.html')
  await tile(first).locator('.project-cover .model').waitFor()
  await tile(second).locator('.project-cover .model').waitFor()
  assert.equal(await tile(first).locator('[data-level]').count(),3)
  await checkFit()
  await tile(first).locator('.tile-body').click()
  await upload(2000)
  await thumb.waitFor()
  assert.equal(await thumb.evaluate(async img=>{await img.decode();return img.naturalWidth}),1400)
  await input.setInputFiles({name:'invalida.jpg',mimeType:'image/jpeg',buffer:Buffer.from('invalida')})
  await page.locator('.cover-field [role=alert]').filter({hasText:'JPG'}).waitFor()
  await page.reload()
  await thumb.waitFor()
  await checkFit()
  await upload(640)
  await page.waitForFunction(()=>document.querySelector('.cover-thumbnail img')?.naturalWidth===640)
  await page.locator('.route-back').click()
  await tile(second).locator('.project-cover .model').waitFor()
  const photo=tile(first).locator('.project-cover img')
  await photo.waitFor()
  assert.equal(await photo.evaluate(async img=>{await img.decode();return img.naturalWidth}),640)
  await checkFit()
  await tile(first).locator('.tile-body').click()
  await page.getByRole('button',{name:'Quitar foto del edificio'}).click()
  await page.getByLabel('Subir foto del edificio').waitFor()
  await page.locator('.route-back').click()
  await tile(first).locator('.project-cover .model').waitFor()
  assert.deepEqual(errors,[])
  console.log('OK · Maquetas, portadas por comuna, cambio, validación y eliminación.')
} finally {
  await browser?.close()
  server.close()
  await rm(dataDir,{recursive:true,force:true})
}
