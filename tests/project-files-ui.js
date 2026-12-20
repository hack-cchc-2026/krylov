// El segundo navegador no comparte caché, cookies ni almacenamiento con el primero.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,readFile,rm,rename} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {library} from '../features/host/showcase.js'
import {createHostServer} from '../features/host/server.js'
import {launchBrowser} from './browser.js'

delete process.env.HABITA_STAFF_PIN
delete process.env.HABITA_ENSAYO
const dir=await mkdtemp(join(tmpdir(),'habita-adjuntos-'))
const options=await library(dir)
const plan=await readFile('public/atelier/plano-ejemplo.png')
const cover=await sharp({create:{width:2048,height:1100,channels:3,background:'#aa8056'}}).jpeg().toBuffer()
let server,browser,root,page
const errors=[]
async function launch(){
  const next=await library(dir)
  assert.deepEqual(next.cover,options.cover)
  server=await createHostServer(next)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  root='http://127.0.0.1:'+server.address().port
  browser=await launchBrowser()
  page=await browser.newPage({locale:'es-CL',reducedMotion:'reduce'})
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(root+'/unidades.html')
  await page.locator('.project-grid').waitFor()
}
async function close(){
  await browser?.close()
  if(server?.listening){
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
  }
}
const get=async path=>page.request.get(root+path)
const original=async (id,kind)=>{
  const result=await get('/api/units/'+id+'/'+kind+'/original')
  assert.match(result.headers()['content-disposition'],/attachment/)
  return result.body()
}
try {
  await rename(options.dataDir,join(dir,'visitas','4173'))
  await launch()
  const first=root
  const rows=['601','602','603'].map(unit=>({unit,area:65,bedrooms:2,bathrooms:1,floor:6}))
  const create=await page.request.post(root+'/api/properties',{headers:{Origin:root},
    data:{type:'create',project:'Fresno',district:'Ñuñoa',units:rows}})
  const {units:[a,b,c]}=await create.json()
  await page.goto(root+'/unidades.html?unidad='+a.id)
  await page.locator('[name=drawing]').setInputFiles({name:'fuente.png',mimeType:'image/png',buffer:plan})
  await page.locator('.plan-frame canvas').waitFor()
  await page.locator('#next').click()
  await page.getByText('Cambios guardados').waitFor()
  await page.goto(root+'/unidades.html?proyecto='+a.id)
  await page.locator('.cover-input input').setInputFiles({name:'foto.jpg',mimeType:'image/jpeg',buffer:cover})
  await page.getByText('Portada guardada').waitFor()
  // Simular una ficha anterior con una imagen local y una portada obsoleta.
  await page.evaluate(async ([a,b,tour])=>{
    const img=await (await fetch('/atelier/plano-ejemplo.png')).blob()
    await new Promise((resolve,reject)=>{
      const req=indexedDB.open('habita-plans',1)
      req.onsuccess=()=>{
        const tx=req.result.transaction('plans','readwrite')
        const store=tx.objectStore('plans')
        store.put(img,b)
        store.put({ids:[a,b],image:img},['cover',tour,'fresno','Ñuñoa'])
        tx.oncomplete=()=>{req.result.close();resolve()}
        tx.onabort=reject
      }
    })
  },[a.id,b.id,options.cover.tour])
  await page.goto(root+'/unidades.html')
  await page.locator('.project-cover img').waitFor()
  assert.deepEqual(await original(b.id,'plan'),plan)
  const status=await page.request.post(root+'/api/properties',{headers:{Origin:root},
    data:{type:'applyTypical',typicalId:a.id,unitIds:[c.id],mirror:'x'}})
  assert.equal(status.status(),200)
  await close()
  await launch()
  assert.notEqual(root,first)
  await page.locator('.project-cover img').waitFor()
  for(const u of [a,b,c]) {
    assert.deepEqual(await original(u.id,'plan'),plan)
    assert.deepEqual(await original(u.id,'cover'),cover)
  }
  await page.goto(root+'/unidades.html?unidad='+a.id)
  await page.getByRole('link',{name:'Descargar original'}).waitFor()
  await page.locator('[data-action=plan]').click()
  assert.equal(await page.locator('.drawing-modal img').evaluate(async img=>{await img.decode();return img.naturalWidth}),1280)
  await page.keyboard.press('Escape')
  await page.locator('[data-action=remove-plan]').click()
  await page.locator('#next').click()
  await page.getByText('Cambios guardados').waitFor()
  assert.equal((await get('/api/units/'+a.id+'/plan')).status(),204)
  assert.deepEqual(await original(c.id,'plan'),plan)
  assert.deepEqual(errors,[])
  console.log('Dos navegadores y puertos, migración, originales idénticos, réplica y retiro independientes.')
} finally {
  await close()
  await rm(dir,{recursive:true,force:true})
}
