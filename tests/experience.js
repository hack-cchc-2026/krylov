// Prueba de interfaz con el catálogo local. No actualiza fichas, prepara
// carritos ni guarda propiedades del usuario.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { launchBrowser } from './browser.js'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-experiencia-'))
process.env.PORT='0'
process.env.HABITA_LM_PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.HABITA_VENTAS
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const id='REVIEW01'
const endpoint=root+'/api/'+id
const dir=process.env.EVIDENCE || 'evidence/experiencia/suite'
const sizes=[
  [320,568],[375,667],[390,844],[431,860],[768,1024],[840,650],[1017,624],
  [1119,605],[1159,555],[1280,720],[1366,768],[1440,900],[1920,1080]
]
const report={source:'catalogo-local',forms:[],quotes:[],errors:[]}
mkdirSync(dir,{recursive:true})

async function typography(page,name){
  const fonts=await page.evaluate(async()=>{
    await document.fonts.ready
    const controls=[...document.querySelectorAll('body,h1,h2,h3,.brand,.wordmark,button,a,label,input,select,textarea,summary')]
      .filter(el=>el.getClientRects().length)
    const primary=el=>getComputedStyle(el).fontFamily.split(',')[0].trim().replace(/["']/g,'')
    return {
      loaded:[...document.fonts].some(face=>face.status==='loaded' && face.family.includes('Instrument Sans')),
      families:[...new Set(controls.map(primary))]
    }
  })
  assert.ok(fonts.loaded,name+' · no se cargó Instrument Sans')
  assert.deepEqual(fonts.families,['Instrument Sans'],name+' · familias tipográficas')
}

async function shot(page,name){
  await page.evaluate(async()=>{
    await document.fonts.ready
    await Promise.all([...document.images].filter(img=>img.getClientRects().length && img.loading!=='lazy').map(img=>img.decode()))
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  })
  const file=name+'-'+page.viewportSize().width+'.webp'
  await typography(page,file)
  await sharp(await page.screenshot()).webp({quality:92}).toFile(join(dir,file))
  const overflow=await page.evaluate(()=>{
    const issues=[]
    if(document.documentElement.scrollWidth>innerWidth+1)issues.push('documento')
    for(const el of document.querySelectorAll('.site-header,.property-title,.unit-design,.design-brief,#entry,.unit-box,dialog[open],aside.review,.order-scroll,.order-group,.order-group>summary,.order-item,.order-top,.order-actions')){
      if(el.clientWidth && el.scrollWidth>el.clientWidth+1)issues.push(el.className || el.tagName)
    }
    return issues
  })
  assert.deepEqual(overflow,[],file+' · desborde horizontal en '+overflow.join(', '))
}

async function reachable(locator){
  await locator.scrollIntoViewIfNeeded()
  const visible=await locator.evaluate(el=>{
    const {x,y,width,height}=el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(x+width/2,y+height/2))
  })
  assert.ok(visible,'Control oculto o cubierto por otro elemento · '+locator)
}

async function header(page){
  await page.locator('.site-header .start-plan').waitFor()
  assert.equal(await page.locator('a[href^="/ventas.html"]').count(),0)
  return page.locator('.site-header').evaluate(async bar=>{
    await document.fonts.ready
    const top=bar.getBoundingClientRect().top
    return [...bar.querySelectorAll('a,button')].map(control=>{
      const rect=control.getBoundingClientRect()
      const {fontSize,fontWeight,color}=getComputedStyle(control)
      return {label:control.textContent.trim(),href:control.getAttribute('href')?.replace(/^\/inicio\.html#/,'#'),
        fontSize,fontWeight,color,x:Math.round(rect.x),y:rect.height?Math.round(rect.y-top):0,
        width:Math.round(rect.width),height:Math.round(rect.height)}
    })
  })
}

async function form(page,role,expectedHeader){
  await page.goto(root+'/unidades.html?nuevo='+(role==='inmobiliaria'?'proyecto':'departamento'))
  const next=page.locator('#next')
  await next.waitFor()
  assert.deepEqual(await header(page),expectedHeader,role+' · cabecera')
  await shot(page,role)
  const initial=await next.boundingBox()
  const visible=initial.y>=0 && initial.y+initial.height<=page.viewportSize().height+1
  const entry={role,...page.viewportSize(),visible}
  report.forms.push(entry)
  assert.ok(visible,role+' · acción principal fuera de pantalla · '+entry.width)
  await page.locator('[name=project]').fill('Los Alerces')
  const district=page.locator('[name=district]')
  await district.fill('nunoa')
  await district.press('Enter')
  assert.equal(await district.inputValue(),'Ñuñoa')
  if(role==='inversionista')await page.locator('[name=unit]').fill('604')
  await page.locator('[name=area]').fill('62,5')

  // La selección confirmada debe sobrevivir a una edición cancelada.
  const opener=page.locator('[data-layout-open]')
  await opener.click()
  const preset=page.locator('[data-preset="2D2B"]')
  await preset.waitFor()
  await preset.click()
  const apply=page.locator('[data-layout-apply]')
  assert.equal(await preset.getAttribute('aria-pressed'),'true')
  await shot(page,role+'-tipologia')
  await apply.click()
  await preset.waitFor({state:'detached'})
  const selection=await opener.innerText()
  assert.match(selection,/2 dorm/)
  assert.match(selection,/2 baños/)
  assert.match(await page.locator('label[for=change-layout]').innerText(),/2D2B/)
  await opener.click()
  await page.locator('[data-preset="1D1B"]').click()
  await page.locator('dialog [name=layout]').fill('Cambio descartado')
  await page.keyboard.press('Escape')
  await preset.waitFor({state:'detached'})
  assert.equal(await opener.innerText(),selection)

  await reachable(next)
  const preview=page.waitForResponse(r=>r.url()===root+'/api/properties' && r.request().method()==='POST')
  await next.click()
  const result=await preview
  assert.equal(result.status(),200)
  const {units}=await result.json()
  assert.ok(units.length>0 && units.every(u=>u.bedrooms===2 && u.bathrooms===2 && u.area===62.5 && u.layout!=='Cambio descartado'))
  await page.locator('.review').waitFor()
  entry.units=units.length
}

async function panel(page){
  const regions=await page.locator('aside.review').evaluate(aside=>{
    const limits=selector=>{
      const box=aside.querySelector(selector).getBoundingClientRect()
      return [Math.round(box.top),Math.round(box.bottom)]
    }
    return {top:limits('.order-top'),body:limits('.order-scroll'),actions:limits('.order-actions')}
  })
  const {top,body,actions}=regions
  assert.ok(top[0]>=-1 && actions[1]<=page.viewportSize().height+1,'Botonera fuera de la pantalla')
  assert.ok(top[1]<=body[0]+1 && body[0]<body[1] && body[1]<=actions[0]+1,
    'Encabezado o acciones sobre la cotización · '+JSON.stringify(regions))
  await reachable(page.locator('[data-action=prepare]'))
  return regions
}

const hasPrice=(text,value)=>text.replace(/\s/g,'').includes('$'+value.toLocaleString('es-CL'))

async function quotation(page,state){
  await page.locator('[data-action=review]').first().click()
  const scroll=page.locator('.order-scroll')
  await scroll.waitFor()
  await shot(page,'cotizacion')
  const regions=await panel(page)
  const quote={...page.viewportSize(),...regions,stores:[]}
  report.quotes.push(quote)
  const groups=page.locator('.order-group')
  assert.equal(await groups.count(),state.quote.schedule.length)
  assert.equal(await page.locator('.order-group[open]').count(),0)
  assert.ok(hasPrice(await page.locator('.order-summary').innerText(),state.quote.total))
  for(const group of await groups.all()){
    const seller=await group.getAttribute('data-seller')
    const expected=state.quote.schedule.find(s=>s.seller===seller)
    assert.ok(expected,seller)
    const summary=group.locator(':scope > summary')
    const text=await summary.innerText()
    assert.ok(hasPrice(text,expected.subtotal),text)
    const box=await summary.boundingBox()
    quote.stores.push({seller,subtotal:expected.subtotal,visible:box.y>=regions.body[0]-1 && box.y+box.height<=regions.body[1]+1})
  }
  assert.ok(quote.stores.every(store=>store.visible),'Subtotales ocultos · '+quote.width)
  assert.ok(await groups.locator('summary .piece-thumb').evaluateAll(images=>images.length>0 && images.every(i=>i.naturalWidth>0)))
  assert.deepEqual(quote.stores.map(s=>s.seller).sort(),state.quote.schedule.map(s=>s.seller).sort())
  for(const [i,group] of (await groups.all()).entries()){
    const summary=group.locator(':scope > summary')
    const {seller}=quote.stores[i]
    const expected=state.quote.schedule.find(s=>s.seller===seller)
    await reachable(summary)
    await summary.click()
    const links=group.locator('.order-item a')
    await links.first().waitFor()
    await panel(page)
    const urls=await links.evaluateAll(nodes=>nodes.map(node=>node.href))
    assert.deepEqual(urls.sort(),expected.skus.map(sku=>state.catalog.find(item=>item.sku===sku).url).sort())
    await reachable(links.first())
    await shot(page,'detalle-'+(i+1))
    await reachable(links.last())
    await panel(page)
    await summary.click()
    await links.first().waitFor({state:'hidden'})
  }
  await page.locator('.order-top [data-action=home]').click()
  await scroll.waitFor({state:'hidden'})
}

async function createUnit(page,floor){
  const created=await page.request.post(root+'/api/properties',{
    headers:{Origin:root},
    data:{type:'create',role:'inversionista',project:'Arrayán',district:'Ñuñoa',
      units:[{floor,unit:floor+'03',area:65,bedrooms:2,bathrooms:1}]}
  })
  assert.ok(created.ok(),await created.text())
  return (await created.json()).units[0]
}

let browser,second
try{
  const response=await fetch(endpoint,{method:'POST',headers:{Origin:root,'Content-Type':'application/json'},
    body:JSON.stringify({version:1,type:'configure',patch:{district:'Ñuñoa',style:'natural'}})})
  assert.equal(response.status,200)
  const state=await response.json()
  assert.equal(state.quote.schedule.length,3)
  assert.equal(state.prepared,null)
  report.total=state.quote.total
  browser=await launchBrowser()
  const page=await browser.newPage({locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(12000)
  page.on('pageerror',error=>report.errors.push(error.message))
  await page.route('**/*',route=>{
    const request=route.request()
    if(request.url().startsWith(root+'/')){
      if(request.method()==='GET')return route.continue()
      const {type}=request.postDataJSON()
      // El visor solicita precios automáticamente cuando vence el catálogo.
      if(request.url()===endpoint && type==='refresh')return route.fulfill({json:state})
      if(request.url()===root+'/api/properties' && type==='preview')return route.continue()
      if(second && request.url()===root+'/api/'+second.id && ['interpret','preview'].includes(type)){
        report.brief.push(type)
        return route.continue()
      }
    }
    report.errors.push('Solicitud fuera del ensayo · '+request.url())
    return route.abort()
  })
  for(const [path,selector] of [
    ['/','h1'],['/unidades.html','#empezar'],['/unidades.html?rol=inversionista&ejemplo=1','.plan-frame canvas']
  ]){
    await page.goto(root+path)
    await page.locator(selector).first().waitFor()
    if(path==='/unidades.html'){
      assert.equal(page.url(),root+'/inicio.html#empezar')
      assert.equal(await page.locator('#empezar .resume').isVisible(),false)
      for(const name of ['proyecto','departamento'])
        await reachable(page.locator('#empezar a[href="/unidades.html?nuevo='+name+'"]'))
    }
    await typography(page,path)
  }
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height})
    await page.goto(root+'/')
    const expectedHeader=await header(page)
    for(const role of ['inmobiliaria','inversionista'])await form(page,role,expectedHeader)
  }
  assert.deepEqual((await (await fetch(root+'/api/properties')).json()).units,[])
  await page.goto(root+'/?s='+id+'&vista=planta')
  await page.locator('.quote').waitFor()
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height})
    await quotation(page,state)
  }
  await page.goto(root+'/?s='+id+'&vista=cotizacion')
  await page.locator('.order-scroll').waitFor()
  assert.equal(await page.locator('.route-box[open]').count(),0)
  await page.locator('.order-group summary').first().click()
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')))
  assert.equal(await page.locator('.order-group[open]').count(),3)
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')))
  assert.equal(await page.locator('.order-group[open]').count(),1)
  assert.equal((await (await fetch(endpoint)).json()).version,state.version)
  // Los enlaces antiguos permiten retomar el mismo proyecto sin elegir un perfil.
  const first=await createUnit(page,8)
  report.library=[]
  for (const [width,height] of [[1174,575],[390,844],[320,568]]) {
    await page.setViewportSize({width,height})
    await page.goto(root+'/')
    const expectedHeader=await header(page)
    for (const role of ['inmobiliaria','inversionista']) {
      await page.goto(root+'/unidades.html?perfil='+role)
      await page.locator('.property-card').waitFor()
      assert.equal(page.url(),root+'/unidades.html')
      assert.equal(await page.locator('#library-title').innerText(),'Arrayán 803')
      assert.equal(await page.locator('.property-title select').count(),0)
      assert.equal(await page.locator('[data-profile]').count(),0)
      assert.deepEqual(await header(page),expectedHeader,'Proyecto · cabecera')
      const button=page.locator('.site-header .start-plan')
      assert.equal(await button.innerText(),'Subir plano')
      const bottom=await page.locator('.site-header').evaluate(el=>el.getBoundingClientRect().bottom)
      assert.ok(bottom<=100)
      await shot(page,'biblioteca-'+role)
      await button.click()
      await page.waitForURL(root+'/inicio.html#empezar')
      assert.equal(await page.locator('#empezar .resume').count(),0)
      for (const name of ['proyecto','departamento'])
        await reachable(page.locator('#empezar a[href="/unidades.html?nuevo='+name+'"]'))
      await shot(page,'agregar')
      // Comparamos el estado normal del encabezado, sin dejar el puntero sobre «Subir plano».
      await page.mouse.move(0,0)
      await page.goto(root+'/unidades.html')
      await page.locator('.unit-design textarea').waitFor()
      assert.equal(await page.locator('#library-title').innerText(),first.label)
      report.library.push({role,width,height,bottom})
    }
  }
  second=await createUnit(page,9)
  report.brief=[]
  const switcher=page.getByLabel('Cambiar departamento')
  const field=page.locator('.unit-design textarea')
  const send=page.locator('.unit-design button[type=submit]')
  for(const [width,height] of [[320,568],[390,844],[1174,575]]){
    await page.setViewportSize({width,height})
    await page.goto(root+'/unidades.html?proyecto='+first.id)
    await switcher.waitFor()
    assert.deepEqual(await switcher.locator('option').allTextContents(),['Arrayán 803','Arrayán 903'])
    assert.equal(await switcher.inputValue(),first.id)
    await switcher.selectOption(second.id)
    await page.waitForURL(root+'/unidades.html?proyecto='+second.id)
    await field.waitFor()
    assert.equal(await switcher.inputValue(),second.id)
    assert.equal(await page.locator('#library-title').innerText(),second.label)
    assert.equal(await field.inputValue(),'')
    await field.fill('Trabajo desde casa, estilo Japandi, hasta 2,5 millones.')
    await reachable(send)
    await shot(page,'encargo')
  }
  await send.click()
  await page.locator('.chat-log .reply').first().waitFor()
  await page.locator('.chat-field textarea:enabled').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('s'),second.id)
  assert.deepEqual(report.brief,['interpret','preview'])
  for(const unit of [first,second])
    assert.equal((await (await fetch(root+'/api/'+unit.id)).json()).configured,false)
  assert.deepEqual(report.errors,[])
  console.log(report.forms.length,'formularios y',report.quotes.length,'cotizaciones verificadas sin conexiones externas.')
}catch(error){
  report.errors.push(error.message)
  throw error
}finally{
  writeFileSync(join(dir,'verificacion.json'),JSON.stringify(report,null,2)+'\n')
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
