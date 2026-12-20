// Dos visitas a la misma planta. La reserva se registra en un servidor de
// prueba, sin conectarse a un CRM, a tiendas ni al modelo del equipo.
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import sharp from 'sharp'
import {dayAfter,today} from '../engine/calendar.js'
import {tracePlan} from '../public/plan-trace.js'
import {launchBrowser} from './browser.js'

const dataDir=mkdtempSync(join(tmpdir(),'habita-ventas-'))
process.env.HABITA_DATA=dataDir
process.env.PORT='0'
process.env.HABITA_LM_PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.HABITA_STAFF_PIN
process.env.HABITA_VENTAS='1'
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const dir=process.env.EVIDENCE || 'evidence/ventas'
const report={visits:[],screens:[],errors:[]}
// Los datos de la prueba se consultan con la sesión abierta en Chromium.
const get=async path=>{
  const response=await page.request.get(root+'/api/'+path)
  assert.ok(response.ok(),path)
  return response.json()
}
const post=async(path,action)=>{
  const response=await page.request.post(root+'/api/'+path,{headers:{Origin:root},data:action})
  const result=await response.json()
  assert.ok(response.ok(),result.error)
  return result
}
const sales=async()=>(await get('sales')).sales
const sale=async id=>(await sales()).find(s=>s.id===id)
const buyerA={alias:'Visita Alba',text:'Trabajo desde casa, estilo Japandi, hasta 2,5 millones.',style:'japandi',work:true,budget:2500000}
const buyerB={alias:'Visita Sur',text:'Quiero estilo Nórdico sin escritorio, hasta 3,2 millones.',style:'nordic',work:false,budget:3200000}
let page,browser
try{
  mkdirSync(dir,{recursive:true})
  browser=await launchBrowser()
  page=await browser.newPage({viewport:{width:1440,height:900},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(20000)
  const resize=(width,height)=>page.setViewportSize({width,height})
  const shot=async name=>{
    await page.evaluate(async()=>{
      await document.fonts.ready
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    })
    const file=name+'-'+page.viewportSize().width+'.webp'
    await sharp(await page.screenshot()).webp({quality:91}).toFile(join(dir,file))
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.site-header')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.id || el.tagName))
    assert.deepEqual(overflow,[],file+' · desborde horizontal en '+overflow.join(', '))
    report.screens.push(file)
  }
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('response',r=>{
    if(r.status()>=400 && r.url().startsWith(root+'/api/'))report.errors.push(r.url()+' · '+r.status())
  })
  await page.route('**/*',route=>{
    const req=route.request()
    const url=new URL(req.url())
    if(url.origin!==root)return route.abort()
    if(req.isNavigationRequest() && /Visita (Alba|Sur)|millones|escritorio/i.test(decodeURIComponent(url.href)))
      report.errors.push('Datos del comprador en la URL')
    if(req.method()==='GET')return route.continue()
    const action=req.postDataJSON()
    if(url.pathname==='/api/sales' && ['create','update','delete'].includes(action.type))return route.continue()
    if(['interpret','preview','configure'].includes(action.type)){
      if(/Visita (Alba|Sur)/.test(req.postData()))report.errors.push('Alias de gestión en el visor')
      return route.continue()
    }
    report.errors.push('Acción inesperada · '+action.type)
    return route.abort()
  })
  // Sin unidades, la sala solo invita a cargar un proyecto.
  await page.goto(root+'/ventas.html')
  await page.locator('.welcome').waitFor()
  assert.deepEqual(await page.locator('.welcome .actions a').evaluateAll(links=>links.map(a=>a.getAttribute('href'))),
    ['/unidades.html?nuevo=proyecto'])
  // Las propuestas nuevas deben conservar tanto el trazado como el diseño
  // que el ejecutivo ya guardó directamente sobre la unidad.
  const source=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
  const {data,info}=await sharp(source).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,depth,walls}=tracePlan({...info,data},65)
  const {units:[unit,other]}=await post('properties',{type:'create',role:'inmobiliaria',project:'Los Alerces',district:'Ñuñoa',
    geometry:{width,depth,walls,height:2.55,scale:'area'},
    units:['803','804'].map(unit=>({floor:8,unit,area:65,bedrooms:2,bathrooms:1}))})
  const original=await post(unit.id,{type:'configure',version:(await get(unit.id)).version,patch:{style:'clay',budget:3500000}})
  assert.deepEqual(await sales(),[])
  await page.goto(root)
  // La galería y la gestión del edificio ofrecen solo la entrada a las
  // propuestas de ese edificio. Navegar no crea propuestas.
  await page.getByRole('link',{name:'Mis proyectos',exact:true}).click()
  const salesEntries=async()=>{
    const links=await page.locator('a[href*="ventas.html"]').evaluateAll(list=>list.map(a=>a.getAttribute('href')))
    for(const href of links)assert.match(href,/^\/ventas\.html\?proyecto=[A-Z0-9]{8}$/)
    assert.doesNotMatch(await page.locator('body').innerText(),/Sala de ventas/i)
    return links
  }
  await page.locator('.project-grid').waitFor()
  assert.equal((await salesEntries()).length,1)
  await page.locator('.tile-body').click()
  await page.locator('.project-units .row').first().waitFor()
  assert.equal((await salesEntries()).length,1)
  await page.getByRole('link',{name:'Vista previa de la unidad '+unit.unit,exact:true}).click()
  await page.locator('.property-summary').waitFor()
  assert.equal((await salesEntries()).length,0)
  assert.deepEqual(await sales(),[])
  // Los enlaces directos de las visitas guardadas deben seguir funcionando.
  await page.goto(root+'/ventas.html')
  const add=page.locator('[data-new-sale]:visible').first()
  const modal=page.locator('#new-sale[open]')
  const details=page.locator('#sales-detail[open]')
  const row=id=>page.locator('#results button[data-sale="'+id+'"]')
  const close=()=>details.locator('[data-close]').first().click()
  const back=async id=>{
    const control=page.locator('a[href^="/ventas.html"]:visible').first()
    await control.waitFor()
    const target=new URL(await control.getAttribute('href'),root)
    assert.equal(target.searchParams.get('unidad'),unit.id)
    assert.equal(target.searchParams.get('propuesta'),id)
    await control.click()
    // Un borrador local aún no aplicado pide confirmar la salida.
    const leave=page.locator('#leave-viewer[open] [value=leave]')
    await Promise.race([details.waitFor(),leave.waitFor()]).catch(()=>{})
    if(await leave.isVisible())await leave.click()
    await details.waitFor()
    assert.equal(new URL(await details.locator('[data-view-design]').getAttribute('href'),root).searchParams.get('s'),id)
  }
  await add.waitFor()
  await shot('sala')
  await resize(390,844)
  await shot('sala')
  await resize(1440,900)
  const unitRoute=root+'/ventas.html?unidad='+unit.id
  await page.goto(unitRoute)
  const filter=page.locator('#unit-filter')
  await filter.waitFor()
  assert.equal(await filter.inputValue(),unit.id)
  const create=async({alias,text,style,work,budget},direct=false)=>{
    if(direct)await page.goto(unitRoute+'&nueva=1')
    else await add.click()
    await modal.waitFor()
    assert.equal(await modal.locator('[name=unitId]').inputValue(),unit.id)
    const request=modal.locator('textarea[name=brief]')
    await request.fill(text)
    assert.equal((await sales()).length,report.visits.length,'Se creó una propuesta antes de identificar la visita')
    await modal.locator('[name=alias]').fill(alias)
    await shot('nueva')
    await modal.locator('button[type=submit]').click()
    await page.locator('.chat-log .reply').first().waitFor()
    await page.locator('.chat-field textarea:enabled').waitFor()
    assert.deepEqual(await page.locator('.chat-log .asked').allTextContents(),[text])
    const query=new URL(page.url()).searchParams
    const id=query.get('s')
    assert.match(id,/^[A-Z0-9]{8}$/)
    assert.notEqual(id,unit.id)
    assert.equal(query.has('encargo'),false)
    const draft=await sale(id)
    assert.equal(draft.status,'draft')
    assert.equal(draft.saved,null)
    assert.equal(draft.alias,alias)
    assert.equal(draft.unitId,unit.id)
    assert.doesNotMatch(await page.locator('body').innerText(),/Visita (Alba|Sur)/)
    await shot('borrador')
    // La rama aislada prepara la propuesta configurada por la API versionada.
    // El guardado desde el visor se comprueba en el ensayo integrado.
    await post(id,{type:'configure',version:(await get(id)).version,patch:{style,work,budget}})
    const state=await get(id)
    assert.equal(state.sale,true)
    assert.equal(state.configured,true)
    assert.deepEqual(state.unit,unit)
    assert.doesNotMatch(JSON.stringify(state),/Visita (Alba|Sur)/)
    const summary=await sale(id)
    assert.equal(summary.status,'open')
    for(const [key,value] of Object.entries({style,work,budget})){
      assert.equal(state.settings[key],value)
      assert.equal(summary.saved[key],value)
    }
    assert.equal(summary.saved.total,state.quote.total)
    report.visits.push({alias,unit:unit.unit,style,work,budget,total:state.quote.total})
    await back(id)
    assert.ok((await details.innerText()).includes(alias))
    await close()
    return state
  }
  const first=await create(buyerA)
  await resize(390,844)
  const second=await create(buyerB,true)
  assert.notEqual(first.id,second.id)
  assert.notDeepEqual(first.settings.choices,second.settings.choices)
  assert.ok(isDeepStrictEqual(first,await get(first.id)),'La segunda visita alteró la primera')
  const update=async(id,status,next='')=>{
    await row(id).click()
    await details.locator('select[name=status]').selectOption(status)
    if(next)await details.locator('[name=next]').fill(next)
    const submit=details.locator('button[type=submit]')
    if(status==='reserved')assert.match(await submit.innerText(),/Registrar reserva/)
    await shot(next===today()?'contacto-hoy':status)
    await submit.click()
    await details.waitFor({state:'hidden'})
    await page.waitForURL(root+'/ventas.html?unidad='+unit.id)
    const result=await sale(id)
    assert.equal(result.status,status)
    assert.equal(result.next,next)
    assert.equal(result.history.at(-1).status,status)
  }
  const nextContact=dayAfter(today(),2)
  await update(first.id,'followup',today())
  await page.locator('#due').click()
  assert.equal(await row(second.id).count(),0)
  assert.equal(await row(first.id).locator('.next').innerText(),'Hoy')
  await shot('por-contactar')
  await page.locator('#due').click()
  await update(first.id,'followup',nextContact)
  await resize(1366,768)
  await update(second.id,'reserved')
  await page.reload()
  await row(first.id).waitFor()
  await row(second.id).waitFor()
  assert.match(await page.locator('#conversion').innerText(),/50\s*%/)
  const records=await sales()
  assert.equal(records.length,2)
  assert.deepEqual(records.filter(s=>s.status==='reserved').map(s=>s.alias),[buyerB.alias])
  assert.equal((await sale(first.id)).status,'followup')
  assert.equal(await add.count(),0,'La unidad reservada no debe permitir nuevas visitas')
  await page.locator('#stage-filter').selectOption('reserved')
  assert.equal(await row(first.id).count(),0)
  assert.ok((await row(second.id).innerText()).includes(buyerB.alias))
  // Filtrar una fila no cambia el denominador de la unidad.
  assert.match(await page.locator('#conversion').innerText(),/50\s*%/)
  await page.locator('#stage-filter').selectOption('')
  await page.locator('#search').fill('alba')
  assert.equal(await row(second.id).count(),0)
  assert.ok((await row(first.id).innerText()).includes(buyerA.alias))
  await page.locator('#search').fill('')
  report.reservations=1
  report.conversion=await page.locator('#conversion').innerText()
  for(const [width,height] of [[1366,768],[1174,575],[768,1024],[390,844],[320,568]]){
    await resize(width,height)
    await shot('resultado')
    await row(second.id).click()
    assert.equal(await details.locator('select[name=status]').inputValue(),'reserved')
    assert.equal(await details.locator('.delete-sale').count(),0)
    if(width===1366){
      await details.locator('summary').click()
      assert.match(await details.locator('ol').innerText(),/Al reservar · Nórdico/)
    }
    await shot('reserva')
    await close()
  }
  await resize(1440,900)
  // La ficha se puede recargar también desde la lista general sin filtro de unidad.
  await filter.selectOption('')
  await row(second.id).click()
  await details.waitFor()
  await page.reload()
  await details.waitFor()
  assert.equal(await details.locator('h2').innerText(),buyerB.alias)
  assert.equal(await filter.inputValue(),'')
  await close()
  await filter.selectOption(other.id)
  await row(first.id).waitFor({state:'hidden'})
  assert.equal(await row(second.id).count(),0)
  assert.equal(await page.locator('#conversion').innerText(),'—')
  await add.click()
  assert.equal(await modal.locator('[name=unitId] option[value="'+unit.id+'"]:disabled').count(),1)
  await modal.locator('[data-close]').first().click()
  await filter.selectOption(unit.id)
  await row(first.id).click()
  assert.equal(await details.locator('[name=next]').inputValue(),nextContact)
  assert.equal(await details.locator('[name=status] option[value=reserved]:disabled').count(),1)
  await details.locator('[data-view-design]').click()
  await page.locator('.quote').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('s'),first.id)
  await back(first.id)
  assert.ok(isDeepStrictEqual(first,await get(first.id)),'La lectura cambió la propuesta')
  assert.ok(isDeepStrictEqual(original,await get(unit.id)),'La sala cambió el diseño de la unidad')
  // La lista del edificio reúne las visitas de sus unidades y abre el visor con origen «edificio».
  await page.goto(root+'/ventas.html?proyecto='+other.id)
  await page.locator('.book h1').filter({hasText:'Los Alerces'}).waitFor()
  await row(first.id).waitFor()
  await row(second.id).waitFor()
  await row(first.id).click()
  const design=new URL(await details.locator('[data-view-design]').getAttribute('href'),root)
  assert.equal(design.searchParams.get('s'),first.id)
  assert.equal(design.searchParams.get('desde'),'edificio')
  await details.locator('[data-view-design]').click()
  await page.locator('canvas').first().waitFor()
  const exit=page.locator('a.viewer-back:visible').first()
  await exit.waitFor()
  const home=new URL(await exit.getAttribute('href'),root)
  assert.equal(home.searchParams.get('proyecto'),unit.id)
  assert.equal(home.searchParams.get('propuesta'),first.id)
  await exit.click()
  await details.waitFor()
  assert.equal(await details.locator('h2').innerText(),buyerA.alias)
  assert.equal((await sales()).length,2)
  // Cancelar conserva el seguimiento. Confirmar elimina solo esta visita.
  const remove=details.getByRole('button',{name:'Eliminar propuesta'})
  const confirmation=page.locator('#delete-sale[open]')
  await remove.click()
  assert.equal(await confirmation.locator('#delete-buyer').textContent(),buyerA.alias+' · '+unit.label)
  await shot('eliminar')
  await confirmation.getByRole('button',{name:'Cancelar'}).click()
  assert.equal((await sale(first.id)).next,nextContact)
  await resize(320,568)
  await remove.click()
  await shot('eliminar')
  await confirmation.getByRole('button',{name:'Eliminar propuesta'}).click()
  await details.waitFor({state:'hidden'})
  assert.equal(new URL(page.url()).searchParams.has('propuesta'),false)
  assert.equal(new URL(page.url()).searchParams.get('proyecto'),unit.id)
  assert.equal(await row(first.id).count(),0)
  assert.match(await page.locator('#conversion').innerText(),/100\s*%/)
  await page.reload()
  await row(second.id).waitFor()
  assert.equal(await row(first.id).count(),0)
  assert.deepEqual((await sales()).map(s=>s.id),[second.id])
  assert.ok(isDeepStrictEqual(original,await get(unit.id)))
  assert.deepEqual(report.errors,[])
  console.log(JSON.stringify(report))
}catch(error){
  report.errors.push(error.message)
  await page?.screenshot({path:join(dir,'error.png')}).catch(()=>{})
  throw error
}finally{
  writeFileSync(join(dir,'ventas.json'),JSON.stringify(report,null,2)+'\n')
  await browser?.close()
  server.closeAllConnections()
  server.close()
  rmSync(dataDir,{recursive:true,force:true})
}
