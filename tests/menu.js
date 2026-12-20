// Recorrido local. Las exclusiones se guardan solo en una sesión temporal.
// HABITA_MENU_PRICES=1 lee fichas públicas. No abre carritos ni modifica el portafolio.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openProposal, proposalRoom } from './host/proposal.js'
import sharp from 'sharp'
import { launchBrowser } from './browser.js'

const dir = process.env.EVIDENCE || 'evidence/menu'
mkdirSync(dir, {recursive:true})
const live = process.env.HABITA_MENU_PRICES==='1'
const report = {live, sizes:[], actions:[], errors:[]}
const host=await proposalRoom(live)
const root=host.baseUrl
let browser, page
async function shot(name) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(350)
  await sharp(await page.screenshot()).webp({quality:93}).toFile(join(dir,name+'.webp'))
}
try {
  browser = await launchBrowser()
  page = await browser.newPage({locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(11000)
  page.on('pageerror',e=>report.errors.push(e.message))
  const images=new Set()
  await page.route('**/*', async route=>{
    const request = route.request()
    if(request.url().startsWith(root+'/')) {
      if(request.method()==='GET')return route.continue()
      const {type}=request.postDataJSON()
      if(['create','refresh','configure','preview','exclude','restore','undo'].includes(type)){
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
  const {id,unit,other,api,read,draft}=await openProposal(page,root)
  const control=await api(other.id)
  if(live)for(const item of draft.catalog)images.add(item.image)
  const refreshed=page.waitForResponse(r=>r.url()===root+'/api/'+id &&
    r.request().method()==='POST' && r.request().postDataJSON().type==='refresh' && r.ok(),
    {timeout:live?180000:11000})
  await action('refresh').click()
  assert.equal((await (await refreshed).json()).version,draft.version+1)
  await page.locator('.check-price:enabled').waitFor()
  const options=menu.locator('.view-options summary')
  await trigger.focus()
  await keyboard('Enter')
  await menu.waitFor()
  assert.equal(await action('reset').count(),0)
  assert.equal(await menu.locator('.menu-unit b').innerText(),unit.label)
  assert.equal(await menu.locator('a[href="/unidades.html"]').innerText(),'Mis proyectos')
  assert.equal(await menu.locator('a.sales-list').getAttribute('href'),await page.locator('a.viewer-back').getAttribute('href'))
  await options.focus()
  await keyboard('ArrowRight')
  assert.ok(await action('motion').isVisible())
  await keyboard('ArrowDown')
  assert.ok(await menu.evaluate(el=>el.querySelector('.view-options button:focus')!==null))
  await keyboard('Escape')
  assert.ok(await trigger.evaluate(el=>document.activeElement===el))
  assert.equal(await trigger.getAttribute('aria-expanded'),'false')
  await trigger.click()
  await options.click()
  await action('motion').click()
  assert.equal(await action('motion').getAttribute('aria-checked'),'false')
  await action('motion').click()
  await trigger.click()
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
    await options.click()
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
  await order.locator(':scope > summary').click()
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
  // Una restricción de entrega llega desde el servidor con la ficha abierta.
  const restrict=state=>api(id,{type:'exclude',sku,version:state.version})
  await restrict(original)
  await restore.waitFor()
  await shot('resultado')
  const blocked=await read()
  assert.deepEqual(blocked.excluded,[sku])
  assert.deepEqual(await api(other.id),control)
  assert.equal(blocked.settings.choices.sofa,sku)
  assert.equal(blocked.quote.total,original.quote.total)
  await restore.click()
  await page.locator('.quote').waitFor()
  const restored=await read()
  assert.deepEqual(restored.excluded,[])
  assert.equal(restored.settings.choices.sofa,sku)
  assert.deepEqual(Object.keys(blocked.savings?.choices??{}),['sofa'])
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
  // El diseño de la unidad tiene su propio menú y vuelve al edificio.
  await page.goto(root+'/?s='+unit.id+'&vista=planta&desde=proyectos')
  await page.locator('#voice-start').waitFor()
  await trigger.click()
  assert.equal(await menu.locator('.menu-unit b').innerText(),unit.label)
  assert.equal(await menu.locator('a[href="/inicio.html#empezar"]').count(),0)
  assert.equal(await menu.locator('a[href="/unidades.html?unidad='+unit.id+'"]').innerText(),'Editar unidad')
  const project=page.locator('a[href="/unidades.html?proyecto='+unit.id+'"]')
  assert.equal(await project.getAttribute('aria-label'),'Volver al proyecto')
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
  await host.close()
}
