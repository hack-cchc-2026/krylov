import {launchBrowser} from './browser.js'
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import sharp from 'sharp'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-buscar-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const folder=process.env.EVIDENCE || 'evidence/catalogo/agente'
mkdirSync(folder,{recursive:true})
const browser=await launchBrowser()
const page=await browser.newPage({viewport:{width:1440,height:900},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
const errors=[],sent=[]
page.on('pageerror',error=>{console.log('Error',error.message);errors.push(error.message)})
page.on('request',req=>{
  if(req.url().startsWith(root+'/api/') && req.method()==='POST'){
    const body=req.postDataJSON()
    if(body?.address)sent.push(body.op)
    if(body?.op!=='status')console.log(body.type,body.op || '',body.version)
  }
})
page.setDefaultTimeout(45000)
const shot=async key=>{
  await page.waitForTimeout(450)
  await sharp(await page.screenshot()).webp({quality:94}).toFile(join(folder,key+'.webp'))
}
const $=s=>page.locator(s).first()
const host=page.locator('.guest-shops')
try{
  // El catálogo se prueba desde el enlace del agente, fuera del piloto.
  await page.goto(root+'/?vista=catalogo')
  const field=$('[name=brief]')
  await field.waitFor()
  assert.match(await field.inputValue(),/refrigerador/)
  await $('[data-action=read]').click()
  await $('[data-action=chatCatalog]').waitFor()
  await shot('01-busqueda')
  const message=await $('.chat-log').innerText()
  console.log(message.slice(0,380))
  assert.match(message,/stock web/)
  await $('[data-action=chatCatalog]').click()
  await $('.catalog-option').waitFor()
  const session=new URL(page.url()).searchParams.get('s')
  const read=()=>fetch(root+'/api/'+session).then(r=>r.json())
  const original=await read()
  assert.ok(original.configured)
  assert.equal(await $('.catalog-form [name=width]').inputValue(),'60')
  assert.match(await $('.catalog-form [name=cap]').inputValue(),/350.000/)
  await $('.catalog-form summary').click()
  await shot('02-filtros')
  const width=async (w,h)=>{
    await page.setViewportSize({width:w,height:h})
    await page.waitForTimeout(250)
    assert.ok(await $('.order-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Ancho '+w)
  }
  for(const [w,h] of [[390,844],[320,568],[1159,555]]){
    await width(w,h)
    await shot('filtros-'+w)
  }
  await width(1440,900)
  if(await $('.catalog-form details').evaluate(el=>el.open))await $('.catalog-form summary').click()
  await $('[data-find=all]').click()
  await shot('03-opciones')
  assert.ok(await host.locator('[name=guestSku]:checked').count()>=2)
  assert.deepEqual(sent,[])
  await host.locator('[data-destination=public]').click()
  await host.locator('[name=confirmed]').check()
  await shot('04-permisos')
  const reply=page.waitForResponse(async r=>{
    if(!r.url().startsWith(root+'/api/') || r.request().method()!=='POST' || r.request().postDataJSON().op!=='status')return false
    return !!(await r.json()).result
  },{timeout:130000})
  await $('[data-guest=start]').click()
  const result=(await (await reply).json()).result
  console.log('Resultado',result.recommended,result.rows.map(r=>[r.sku,r.status,r.date,r.delivered]))
  // El mapa resuelve la calle en el servidor local. Solo guestQuote consulta portales.
  assert.deepEqual(sent,['locate','guestQuote'])
  writeFileSync(join(folder,'consulta.json'),JSON.stringify(result,null,2))
  assert.ok(result.recommended)
  assert.ok(result.rows.some(row=>row.status==='onTime' && row.stock==='destination'))
  const chosen=await $('.choice-first').getAttribute('data-guest-row')
  assert.equal(chosen,result.recommended)
  await $('.choice-first').evaluate(el=>el.scrollIntoView({block:'start'}))
  await shot('05-decision')
  await width(390,844)
  await $('.choice-first').evaluate(el=>el.scrollIntoView({block:'start'}))
  await shot('decision-390')
  await width(1440,900)
  const pick=result.rows.find(r=>r.position && r.canCompare && !original.catalog.some(p=>p.sku===r.sku))
  assert.ok(pick,'Se necesita una referencia nueva disponible para la prueba del visor')
  await $('[data-action="deliveryCompare:'+pick.sku+'"]').click()
  await $('.product-delivery').waitFor()
  assert.ok((await $('.product-delivery').innerText()).includes(pick.delivered.toLocaleString('es-CL')))
  await shot('06-comparacion')
  assert.equal((await read()).version,original.version)
  await $('[data-action=accept]').click()
  await $('.quote').waitFor()
  const after=await read()
  assert.equal(after.settings.choices.fridge,pick.sku)
  assert.ok(after.quote.feasible)
  assert.equal(after.quote.total,original.quote.total-original.quote.lines.find(l=>l.kind==='fridge').subtotal+pick.subtotal)
  await $('[data-action=review]').click()
  await $('.order-group').waitFor()
  await shot('07-cotizacion')
  await $('.open-catalog').click()
  await $('.catalog-form').waitFor()
  await $('.catalog-form [name=group]').selectOption('extra-espejo')
  await $('.catalog-option').waitFor()
  await shot('08-espejos')
  assert.doesNotMatch(JSON.stringify(after),/Irarrázaval 3550|33\.454230007/)
  assert.deepEqual(errors,[])
  console.log('Propuesta modificada con aprobación',pick.sku,original.quote.total,after.quote.total)
}catch(e){
  console.error((await $('#app').innerText().catch(()=>'' )).slice(0,550))
  await shot('error')
  throw e
}finally{
  await browser.close()
  server.closeAllConnections()
  server.close()
}
