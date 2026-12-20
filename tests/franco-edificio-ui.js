// Recorrido por edificio: alta → Propuestas del edificio → nueva propuesta →
// visor → regreso. Usa una sala temporal y no requiere el guardado automático.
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
const dataDir=await mkdtemp(join(tmpdir(),'habita-edificio-'))
const server=await createHostServer({dataDir})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const root='http://127.0.0.1:'+server.address().port
const dir=process.env.EVIDENCE || 'evidence/edificio'
await mkdir(dir,{recursive:true})
const report={errors:[],shots:[],sales:{}}
let browser
try {
  browser=await launchBrowser()
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(20000)
  page.on('pageerror',error=>report.errors.push(error.message))
  page.on('response',res=>{
    const url=new URL(res.url())
    if(url.origin===root && res.status()>=400 && url.pathname!=='/api/indicators/uf')report.errors.push(url.pathname+' '+res.status())
  })
  page.on('request',request=>{
    if(request.isNavigationRequest() && /Visita|Comprador/i.test(decodeURIComponent(request.url())))
      report.errors.push('Alias en la URL · '+request.url())
  })
  const el=selector=>page.locator(selector)
  const click=action=>el('[data-action="'+action+'"]').click()
  const units=async()=>(await (await page.request.get(root+'/api/properties')).json()).units
  const sales=async()=>(await (await page.request.get(root+'/api/sales')).json()).sales
  const shot=async name=>{
    await page.evaluate(()=>document.fonts.ready)
    await sharp(await page.screenshot()).webp({quality:90}).toFile(join(dir,name+'.webp'))
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Ancho de '+name)
    report.shots.push(name)
  }
  const query=()=>new URL(page.url()).searchParams
  const details=el('#sales-detail[open]')
  const modal=el('#new-sale[open]')

  // 1. Alta por pisos con el plano de ejemplo: termina en Propuestas de ese edificio.
  await page.goto(root+'/unidades.html?nuevo=proyecto')
  await el('[name=project]').fill('Pepe')
  await el('[name=district]').fill('Ñuñoa')
  await click('mode:floors')
  await el('#next').click()
  await el('[name=first]').fill('1')
  await el('[name=last]').fill('1')
  await el('[name=count]').fill('2')
  await el('#next').click()
  await click('example')
  await el('.plan-frame canvas').waitFor()
  await el('#next').click()
  await el('.review').waitFor()
  const save=el('[data-action=save]')
  assert.match(await save.innerText(),/ir a propuestas/i)
  await save.click()
  await page.waitForURL(url=>url.pathname==='/ventas.html')
  await el('.book').waitFor()
  const pepe=(await units()).filter(u=>u.project==='Pepe')
  assert.deepEqual(pepe.map(u=>u.unit).sort(),['101','102'])
  const [p101,p102]=['101','102'].map(code=>pepe.find(u=>u.unit===code))
  assert.ok(pepe.some(u=>u.id===query().get('proyecto')),'La ruta identifica el edificio con una de sus unidades')
  assert.equal(await el('.book h1').innerText(),'Pepe')
  assert.equal((await sales()).length,0,'Guardar el proyecto no debe crear propuestas')
  assert.ok(await el('[data-new-sale]').isVisible())
  await el('#message').filter({hasText:'2 unidades guardadas'}).waitFor()
  await shot('propuestas-vacio')
  await page.reload()
  await el('.book').waitFor()
  assert.equal((await sales()).length,0,'Recargar no debe crear propuestas')
  // El encabezado vuelve a la gestión del mismo edificio.
  assert.match(await el('.route-back').getAttribute('href'),/^\/unidades\.html\?proyecto=[A-Z0-9]{8}&todos=1$/)

  // Otro edificio con su propio 101.
  const created=await page.request.post(root+'/api/properties',{headers:{Origin:root},
    data:{type:'create',role:'inmobiliaria',project:'Otro',district:'Ñuñoa',units:[{unit:'101',floor:1,area:42.6,bedrooms:1,bathrooms:1}]}})
  assert.equal(created.status(),200)
  const [o101]=(await created.json()).units

  // 2. Con varias unidades la elección del departamento es explícita.
  const create=async(code,alias)=>{
    await el('[data-new-sale]').first().click()
    await modal.waitFor()
    const select=modal.locator('[name=unitId]')
    assert.equal(await select.inputValue(),'','Debe elegirse el departamento')
    const options=await select.locator('option:not([disabled])').allTextContents()
    assert.deepEqual(options.map(t=>t.split(' · ')[0]).sort(),['Pepe 101','Pepe 102'])
    await modal.locator('[name=alias]').fill(alias)
    await modal.locator('button[type=submit]').click()
    assert.equal(await modal.isVisible(),true,'Sin departamento no se envía')
    await select.selectOption({label:'Pepe '+code+' · Ñuñoa'})
    if(code==='102')await shot('nueva-propuesta')
    // Un doble clic no crea dos propuestas.
    const before=(await sales()).length
    await modal.locator('button[type=submit]').dblclick()
    await page.waitForURL(url=>url.pathname==='/' && url.searchParams.has('s'))
    assert.equal((await sales()).length,before+1)
    const id=query().get('s')
    assert.equal(query().get('desde'),'edificio')
    assert.equal(query().get('vista'),'planta')
    const sale=(await sales()).find(s=>s.id===id)
    assert.equal(sale.unitId,code==='102'?p102.id:p101.id)
    assert.equal(sale.alias,alias)
    await el('canvas[aria-label*="Pepe '+code+'"]').waitFor()
    return id
  }
  const back=async id=>{
    const control=el('a.viewer-back:visible').first()
    await control.waitFor()
    const target=new URL(await control.getAttribute('href'),root)
    assert.equal(target.pathname,'/ventas.html')
    assert.equal(target.searchParams.get('propuesta'),id)
    assert.ok(pepe.some(u=>u.id===target.searchParams.get('proyecto')))
    await control.click()
    await details.waitFor()
    assert.equal(await el('.book h1').innerText(),'Pepe')
    assert.equal(new URL(await details.locator('[data-view-design]').getAttribute('href'),root).searchParams.get('s'),id)
    const filter=await el('#unit-filter option').allTextContents()
    assert.deepEqual(filter.slice(1).map(t=>t.split(' · ')[0]),['Pepe 101','Pepe 102'])
  }
  const a=await create('102','Visita A')
  await shot('visor-102')
  await back(a)
  await shot('regreso-102')
  await details.locator('[data-close]').first().click()

  // 3. Dos propuestas para el mismo 101: distintas e independientes.
  const b=await create('101','Visita B')
  await back(b)
  await details.locator('[data-close]').first().click()
  const c=await create('101','Visita C')
  assert.notEqual(b,c)
  await back(c)
  await details.locator('[data-close]').first().click()
  await el('#results [data-sale="'+b+'"]').click()
  await details.locator('[data-view-design]').click()
  await page.waitForURL(url=>url.searchParams.get('s')===b)
  assert.equal(query().get('desde'),'edificio')
  await el('canvas[aria-label*="Pepe 101"]').waitFor()
  await back(b)
  assert.equal(await el('#results [data-sale]').count(),3)
  report.sales={a,b,c}

  // 4. El otro edificio solo muestra lo suyo y no abre una propuesta ajena.
  await page.goto(root+'/ventas.html?proyecto='+o101.id+'&propuesta='+a)
  await el('.book').waitFor()
  assert.equal(await el('.book h1').innerText(),'Otro')
  assert.equal(await el('#sales-detail[open]').count(),0)
  await el('#message').filter({hasText:'No encontramos esa propuesta en este edificio.'}).waitFor()
  assert.equal(query().has('propuesta'),false)
  assert.equal(await el('#results [data-sale]').count(),0)
  await el('[data-new-sale]').first().click()
  assert.equal(await modal.locator('[name=unitId]').inputValue(),o101.id,'Con un solo departamento queda seleccionado')
  await modal.locator('[data-close]').first().click()
  // La sala global y la ruta por unidad siguen disponibles.
  await page.goto(root+'/ventas.html?unidad='+p101.id)
  await el('#results [data-sale]').first().waitFor()
  assert.equal(await el('#results [data-sale]').count(),2)
  await page.goto(root+'/ventas.html')
  await el('#results [data-sale]').first().waitFor()
  assert.equal(await el('#results [data-sale]').count(),3)

  // 5. Mis proyectos ofrece Propuestas en la ficha de cada edificio.
  await page.goto(root+'/unidades.html')
  await el('.project-grid').waitFor()
  const entries=await el('.project-tile .tile-sales').evaluateAll(links=>links.map(a=>a.getAttribute('href')))
  assert.equal(entries.length,2)
  assert.ok(entries.includes('/ventas.html?proyecto='+o101.id))
  await shot('mis-proyectos')
  await page.setViewportSize({width:390,height:844})
  await shot('mis-proyectos-movil')
  await page.setViewportSize({width:1440,height:900})
  await el('.tile-body[aria-label="Ver unidades · Pepe"]').click()
  await el('.project-model .sales-entry').waitFor()
  await shot('edificio')
  await el('.project-model .sales-entry').click()
  await page.waitForURL(url=>url.pathname==='/ventas.html')
  assert.equal(await el('.book h1').innerText(),'Pepe')
  assert.equal((await sales()).length,3,'Navegar no crea propuestas')

  // 6. Una unidad individual también termina en sus propuestas, con la unidad seleccionada.
  await page.goto(root+'/unidades.html?nuevo=proyecto')
  await el('[name=project]').fill('Solo')
  await el('[name=district]').fill('Ñuñoa')
  await el('#next').click()
  await el('[name=unit]').fill('101')
  await el('[name=area]').fill('42,6')
  await el('#next').click()
  await el('#next').click()
  await el('.review').waitFor()
  assert.match(await el('[data-action=save]').innerText(),/Guardar e ir a propuestas/)
  await click('save')
  await page.waitForURL(url=>url.pathname==='/ventas.html')
  await el('.book').waitFor()
  assert.equal(await el('.book h1').innerText(),'Solo')
  await el('#message').filter({hasText:'Unidad 101 guardada'}).waitFor()
  await el('[data-new-sale]').first().click()
  assert.notEqual(await modal.locator('[name=unitId]').inputValue(),'')
  await shot('unidad-individual')
  assert.equal((await sales()).length,3)
  assert.deepEqual(report.errors,[])
  console.log(JSON.stringify(report))
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
  await rm(dataDir,{recursive:true,force:true})
  await writeFile(join(dir,'edificio.json'),JSON.stringify(report,null,2))
}
