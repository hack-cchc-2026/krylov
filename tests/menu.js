// Recorrido local. Las exclusiones se guardan solo en una sesión temporal.
// HABITA_MENU_PRICES=1 lee fichas públicas. No abre carritos ni modifica el portafolio.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { launchBrowser } from './browser.js'

process.env.HABITA_DATA = mkdtempSync(join(tmpdir(), 'habita-menu-'))
process.env.PORT = '0'
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const { server } = await import('../server.js')
if (!server.listening) await new Promise(resolve => server.once('listening', resolve))
const root = 'http://127.0.0.1:' + server.address().port
const dir = process.env.EVIDENCE || 'evidence/menu'
mkdirSync(dir, {recursive:true})
const live = process.env.HABITA_MENU_PRICES==='1'
const report = {live, sizes:[], actions:[], errors:[]}
const read = (id='MENU0001') => fetch(root+'/api/'+id).then(r => r.json())
let browser, page
async function shot(name) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(350)
  await sharp(await page.screenshot()).webp({quality:93}).toFile(join(dir,name+'.webp'))
}
try {
  let opening = await read()
  if(live){
    const response = await fetch(root+'/api/MENU0001',{method:'POST',headers:{Origin:root,'Content-Type':'application/json'},
      body:JSON.stringify({type:'refresh',version:opening.version})})
    assert.equal(response.status,200)
    opening=await response.json()
  }
  const images = new Set(opening.catalog.map(p=>p.image))
  browser = await launchBrowser()
  page = await browser.newPage({locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(11000)
  page.on('pageerror',e=>report.errors.push(e.message))
  await page.route('**/*', async route=>{
    const request = route.request()
    if(request.url().startsWith(root+'/')) {
      if(request.method()==='GET')return route.continue()
      const {type}=request.postDataJSON()
      if(type==='refresh')return route.fulfill({json:await read(new URL(request.url()).pathname.split('/').pop())})
      if(['configure','preview','exclude','restore','undo'].includes(type)){
        report.actions.push(type)
        return route.continue()
      }
    } else if(request.resourceType()==='image'){
      if(live && request.method()==='GET' && images.has(request.url()))return route.continue()
      return route.abort()
    }
    report.errors.push(request.url())
    return route.abort()
  })
  const action = name=>page.locator('[data-action="'+name+'"]')
  const menu = page.locator('#unit-menu')
  const trigger=action('menu')
  const keyboard=key=>page.keyboard.press(key)
  await page.goto(root+'/?s=MENU0001&vista=planta')
  await page.locator('.opening').waitFor()
  await trigger.focus()
  await keyboard('Enter')
  await menu.waitFor()
  assert.equal(await action('reset').count(),0)
  assert.equal(await menu.locator('a[href="/inicio.html"]').innerText(),'Inicio')
  assert.equal(await menu.locator('a[href="/inicio.html#empezar"]').count(),0)
  // Sin unidad, la salida lleva a la sala y nunca a subir un plano suelto.
  assert.equal(await page.locator('.property .kicker').getAttribute('href'),'/unidades.html')
  assert.equal(await page.locator('.property .kicker').innerText(),'Volver a la sala')
  assert.equal(await menu.locator('a[href^="/unidades.html"]').count(),0)
  await menu.locator('summary').focus()
  await keyboard('ArrowRight')
  assert.ok(await action('motion').isVisible())
  await keyboard('ArrowDown')
  assert.ok(await menu.evaluate(el=>el.querySelector('.view-options button:focus')!==null))
  await keyboard('Escape')
  assert.ok(await trigger.evaluate(el=>document.activeElement===el))
  assert.equal(await trigger.getAttribute('aria-expanded'),'false')
  await trigger.click()
  await menu.locator('summary').click()
  await action('motion').click()
  assert.equal(await action('motion').getAttribute('aria-checked'),'false')
  await action('motion').click()
  await action('start').click()
  await page.locator('.quote').waitFor()
  assert.equal(await page.locator('iframe,.provider-link,a[href*="duo.html"]').count(),0)
  assert.equal(await action('review').count(),1)
  for(const [width,height] of [[320,568],[390,844],[768,1024],[1159,555],[1440,900]]){
    await page.setViewportSize({width,height})
    await trigger.click()
    assert.equal(await trigger.getAttribute('aria-expanded'),'true')
    assert.equal(await menu.locator('a[href*="proveedor"]').count(),0)
    assert.equal(await action('motion').isVisible(),false)
    await shot('menu-'+width)
    await menu.locator('summary').click()
    assert.equal(await action('motion').getAttribute('aria-checked'),'true')
    await shot('vista-'+width)
    const check = await menu.evaluate(m=>{
      const b=m.getBoundingClientRect()
      const clipped=[...m.querySelectorAll('button,summary,a')].filter(el=>el.scrollWidth>el.clientWidth+1)
      return b.left>=0 && b.right<=innerWidth && b.bottom<=innerHeight && b.top>=0 &&
        clipped.length===0 && document.documentElement.scrollWidth<=innerWidth
    })
    assert.ok(check,'Desborde de menú a '+width)
    await trigger.click()
    await shot('departamento-'+width)
    report.sizes.push(width)
  }
  await action('review').click()
  const order = page.locator('details.order-group:has([data-action="pick:sofa"])')
  await order.locator('summary').click()
  const marker = await order.elementHandle()
  await trigger.click()
  await keyboard('Escape')
  assert.ok(await marker.evaluate(el=>el.isConnected && el.open),'La cotización permaneció abierta')
  await action('pick:sofa').click()
  const original = await read()
  const sku=original.settings.choices.sofa
  const exclude=page.locator('.exclude-piece [data-action="exclude:'+sku+'"]')
  const restore=action('restore:'+sku)
  await exclude.waitFor()
  await shot('excluir')
  // La restricción por comuna corresponde al proveedor. La retirada del
  // comprador se prueba en la sala con sesión real de clemente-ui.js.
  const restrict=async state=>{
    const response=await page.request.post(root+'/api/'+state.id,{headers:{Origin:root},
      data:{type:'exclude',sku,version:state.version}})
    assert.ok(response.ok(),await response.text())
  }
  await restrict(original)
  await restore.waitFor()
  await shot('resultado')
  if(!live && await page.locator('aside.issue').count() && original.quote.unverified)await action('refresh').waitFor()
  const blocked=await read()
  assert.deepEqual(blocked.excluded,[sku])
  assert.deepEqual((await read('MENU0002')).excluded,[])
  assert.equal(blocked.settings.choices.sofa,sku)
  assert.equal(blocked.quote.total,original.quote.total)
  await restore.click()
  await page.locator('.quote').waitFor()
  const restored=await read()
  assert.deepEqual(restored.excluded,[])
  assert.equal(restored.settings.choices.sofa,sku)
  if(blocked.savings && Object.keys(blocked.savings.choices).length===1){
    await action('review').click()
    await order.locator('summary').click()
    await action('pick:sofa').click()
    await restrict(restored)
    await action('accept').click()
    await page.locator('.quote').waitFor()
    const changed=await read()
    assert.notEqual(changed.settings.choices.sofa,sku)
    await action('review').click()
    await page.locator('.omitted summary').click()
    await restore.click()
    await page.locator('.omitted').waitFor({state:'hidden'})
    assert.deepEqual((await read()).excluded,[])
    const label=s=>s.catalog.find(p=>p.sku===s.settings.choices.sofa).name
    report.change={before:label(original),after:label(changed),subtotal:original.quote.total,revised:changed.quote.total}
  } else {
    report.change=null
    if(live)assert.fail('Las fichas públicas no permitieron validar una sustitución individual.')
  }
  // Una unidad guardada vuelve al proyecto correcto y ofrece editar su ficha.
  const created=await page.request.post(root+'/api/properties',{headers:{Origin:root},data:{
    type:'create',role:'inmobiliaria',project:'Arrayán',district:'Ñuñoa',
    units:[{floor:8,unit:'803',area:65,bedrooms:2,bathrooms:1}]
  }})
  assert.ok(created.ok(),await created.text())
  const {units:[unit]}=await created.json()
  await page.goto(root+'/?s='+unit.id+'&vista=planta')
  await trigger.click()
  assert.equal(await menu.locator('.menu-unit b').innerText(),unit.label)
  assert.equal(await menu.locator('a[href="/inicio.html#empezar"]').count(),0)
  assert.equal(await menu.locator('a[href="/unidades.html?unidad='+unit.id+'"]').innerText(),'Editar unidad')
  const project=page.locator('a[href="/unidades.html?proyecto='+unit.id+'"]')
  assert.equal(await project.innerText(),'Volver al proyecto')
  await shot('menu-proyecto')
  await keyboard('Escape')
  await project.click()
  await page.locator('#unit-'+unit.id).waitFor()
  assert.deepEqual(report.errors,[])
  console.log(JSON.stringify(report))
} catch(error) {
  report.errors.push(error.message)
  if(page)await shot('error')
  throw error
} finally {
  writeFileSync(join(dir,'menu.json'),JSON.stringify(report,null,2)+'\n')
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
