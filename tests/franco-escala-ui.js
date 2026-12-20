// Escala del plano de ejemplo de 65 m²: la cota conocida (10 m sobre 1.000 px)
// acompaña al ejemplo intacto, su espejo, el lote y las réplicas. Un plano
// propio sin cota queda estimado y explica cómo verificarlo.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {launchBrowser} from './browser.js'
import {createHostServer} from '../features/host/server.js'

delete process.env.HABITA_ENSAYO
delete process.env.HABITA_STAFF_PIN
const dataDir=await mkdtemp(join(tmpdir(),'habita-escala-'))
const server=await createHostServer({dataDir})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const root='http://127.0.0.1:'+server.address().port
const dir=process.env.EVIDENCE || 'evidence/escala'
await mkdir(dir,{recursive:true})
const report={errors:[],shots:[],units:{}}
const measured={pixels:1000,meters:10}
let browser
try {
  browser=await launchBrowser()
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(20000)
  page.on('pageerror',error=>report.errors.push(error.message))
  const el=selector=>page.locator(selector)
  const click=action=>el('[data-action="'+action+'"]').first().click()
  const items=async()=>(await (await page.request.get(root+'/api/properties')).json()).units
  const post=async data=>{
    const response=await page.request.post(root+'/api/properties',{headers:{Origin:root},data})
    const body=await response.json()
    assert.equal(response.status(),200,body.error)
    return body.units
  }
  const shot=async name=>{
    await page.evaluate(()=>document.fonts.ready)
    await sharp(await page.screenshot()).webp({quality:90}).toFile(join(dir,name+'.webp'))
    report.shots.push(name)
  }
  const waitModel=()=>el('.plan-frame canvas').waitFor()
  const saveAndList=async()=>{
    await click('save')
    await page.waitForURL(url=>url.pathname==='/ventas.html')
    const id=new URL(page.url()).searchParams.get('proyecto')
    return (await items()).find(u=>u.id===id)
  }
  const verified=(u,mirror='none')=>{
    assert.deepEqual(u.plan,{status:'verified',source:'unit',mirror,calibration:measured},u.label)
    assert.equal(u.geometry.scale,'width')
    assert.deepEqual([u.geometry.width,u.geometry.depth],[10,6.5])
  }

  // 1. Ejemplo intacto, una unidad: verificado desde la revisión y al reabrir.
  await page.goto(root+'/unidades.html?nuevo=proyecto&ejemplo=1')
  await waitModel()
  await el('#next').click()
  await el('.review').waitFor()
  assert.match(await el('.review figcaption').innerText(),/Escala por cota de 10,00 m/)
  assert.equal(await el('.review .seal-mini').textContent(),'Plano verificado')
  assert.equal(await el('.review .scale-hint').count(),0)
  await shot('ejemplo-revision')
  const single=await saveAndList()
  verified(single)
  await page.goto(root+'/unidades.html?unidad='+single.id)
  await waitModel()
  await el('[data-view=map]').click()
  assert.equal((await el('.plan-seal').textContent()).trim(),'Plano verificado')
  assert.match(await el('.plan-outline').innerText(),/10,00 m = 1\.000 px/)
  await shot('ejemplo-reabierto')

  // 2. El espejo del ejemplo conserva la cota: el tamaño no cambia.
  await page.goto(root+'/unidades.html?nuevo=proyecto&ejemplo=1')
  await waitModel()
  await el('[data-view="mirror:x"]').click()
  await el('#next').click()
  await el('.review').waitFor()
  const mirrored=await saveAndList()
  verified(mirrored,'x')
  assert.ok(mirrored.geometry.walls.some(w=>w.x1===w.x2 && w.x1>0)!==single.geometry.walls.some(w=>w.x1===w.x2 && w.x1>0) ||
    JSON.stringify(mirrored.geometry.walls)!==JSON.stringify(single.geometry.walls),'El espejo debe cambiar los muros')

  // 3. Lote con la tipología del ejemplo: todas las unidades comparten la cota.
  await page.goto(root+'/unidades.html?nuevo=proyecto&ejemplo=1&modo=floors')
  await waitModel()
  await el('#next').click()
  await el('.review').waitFor()
  await click('save')
  await page.waitForURL(url=>url.pathname==='/ventas.html')
  const anchor=(await items()).find(u=>u.id===new URL(page.url()).searchParams.get('proyecto'))
  const batch=(await items()).filter(u=>u.project===anchor.project)
  assert.equal(batch.length,24)
  for(const u of batch)verified(u)
  await page.goto(root+'/unidades.html?proyecto='+anchor.id+'&todos=1')
  await el('.project-units').waitFor()
  assert.deepEqual([...new Set(await el('.project-units .seal-mini').allTextContents())],['Plano verificado'])
  await shot('lote-verificado')

  // 4. Replicar la planta del ejemplo en otra unidad del proyecto hereda la cota.
  const [target]=await post({type:'create',role:'inmobiliaria',project:single.project,district:single.district,
    units:[{unit:'804',floor:8,area:65,bedrooms:2,bathrooms:1}]})
  const [replica]=await post({type:'applyTypical',typicalId:single.id,unitIds:[target.id],mirror:'x'})
  assert.deepEqual(replica.plan,{status:'verified',source:'typical',typicalId:single.id,mirror:'x',calibration:measured})

  // 5. Un plano propio sin cota queda estimado y explica cómo verificarlo.
  const own={name:'propio.png',mimeType:'image/png',buffer:await sharp(Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="700"><rect width="900" height="700" fill="white"/>'+
    '<path d="M50 50 H850 V650 H50 Z M350 50 V210 M350 300 V480 M350 570 V650 M50 350 H350" stroke="black" stroke-width="12" fill="none"/></svg>'
  )).png().toBuffer()}
  await page.goto(root+'/unidades.html?nuevo=proyecto')
  await el('[name=project]').fill('Plano propio')
  await el('[name=district]').fill('Ñuñoa')
  await el('#next').click()
  await el('[name=unit]').fill('301')
  await el('[name=area]').fill('48')
  await el('#next').click()
  await el('input[name=drawing]').setInputFiles(own)
  await waitModel()
  await el('[data-view=map]').click()
  assert.match(await el('.plan-reasons').innerText(),/Muros → Cota/)
  await el('#next').click()
  await el('.review').waitFor()
  assert.equal(await el('.review .seal-mini').textContent(),'Escala por verificar')
  assert.match(await el('.review .scale-hint').innerText(),/Muros → Cota/)
  await shot('propio-revision')
  const estimated=await saveAndList()
  assert.deepEqual(estimated.plan,{status:'pending',source:'unit',mirror:'none'})
  assert.equal(estimated.geometry.scale,'area')
  report.units={single:single.id,mirrored:mirrored.id,batch:batch.length,replica:replica.id,estimated:estimated.id}
  assert.deepEqual(report.errors,[])
  console.log(JSON.stringify(report))
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
  await rm(dataDir,{recursive:true,force:true})
  await writeFile(join(dir,'escala.json'),JSON.stringify(report,null,2))
}
