// Prueba voluntaria de los carritos de invitado. Solo se consulta la dirección
// municipal de Ñuñoa, sin identificar al comprador ni elegir un despacho.
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {launchBrowser} from './browser.js'
import {products} from '../market/shops.js'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-retail-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const id='ENVIOSCL',endpoint=root+'/api/'+id
const dir=process.env.EVIDENCE || 'evidence/tiendas-chile'
mkdirSync(dir,{recursive:true})
let browser
try {
  let state=await fetch(endpoint).then(r=>r.json())
  const choices={washer:'856900045',fridge:'65',night:'1248665524',tv:'658082'}
  for(const type of ['refresh','configure']){
    const patch=type==='configure'?{district:'Ñuñoa',style:'natural',choices}:undefined
    const res=await fetch(endpoint,{method:'POST',headers:{Origin:root,'Content-Type':'application/json'},
      body:JSON.stringify({version:state.version,type,patch})})
    state=await res.json()
    assert.ok(res.ok,state.error)
  }
  assert.ok(state.quote.feasible)
  const errors=[],calls=[],locations=[],updates=[]
  browser=await launchBrowser()
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(45000)
  page.on('pageerror',e=>errors.push(e.message))
  // Comparar en 3D carga la fotografía pública del SKU sin referer.
  const photos=new Set(state.catalog.map(p=>p.image))
  page.on('request',req=>{
    if(new URL(req.url()).origin!==root && req.url().startsWith('http') &&
       !(req.method()==='GET' && req.resourceType()==='image' && photos.has(req.url()) && !req.headers().referer))
      errors.push('Solicitud externa inesperada · '+new URL(req.url()).hostname+' · '+req.resourceType())
    if(req.method()!=='POST')return
    const data=req.postDataJSON()
    if(req.url()===endpoint && data.type==='refresh')updates.push(data.version)
    if(data.type==='dispatch' && data.op==='locate' && req.url()===endpoint &&
       !data.shareAddress && !data.stores && !data.skus && Object.keys(data.address).sort().join() === 'number,street')
      locations.push(data.op)
    else if(data.type==='dispatch' && data.op==='guestQuote' && req.url()===endpoint && data.shareAddress===true &&
      data.address?.confirmed && data.address.source==='public')calls.push(data.skus)
    else if(data.address || data.shareAddress)errors.push('Domicilio fuera de la acción autorizada')
  })
  const shot=async name=>{
    await page.waitForTimeout(350)
    await sharp(await page.screenshot()).webp({quality:93}).toFile(join(dir,name+'.webp'))
  }
  await page.goto(root+'/?s='+id+'&vista=domicilio')
  const host=page.locator('.guest-shops')
  const start=host.locator('[data-guest=start]')
  await start.waitFor()
  // La apertura puede actualizar precios caducados. La cotización del
  // domicilio se compara con la versión visible antes de compartirlo.
  const opened=await (await fetch(endpoint)).json()
  assert.deepEqual(opened.settings,state.settings)
  assert.deepEqual(updates,opened.version===state.version?[]:[state.version])
  assert.equal(opened.version,state.version+updates.length)
  await page.waitForTimeout(1200)
  await shot('domicilio')
  assert.equal(await host.locator('[name=guestSku]:checked').count(),0)
  await host.locator('[data-destination=public]').click()
  await host.locator('[name=confirmed]').check()
  for(const group of ['proposal','alternatives','extras'])await host.locator('[data-guest-group='+group+']').click()
  const total=new Set(products.map(p=>p.supplier)).size
  assert.equal(await host.locator('[name=guestSku]:checked').count(),total)
  assert.equal(calls.length,0)
  await start.scrollIntoViewIfNeeded()
  await shot('tiendas')
  const result=page.waitForResponse(async r=>{
    if(r.url()!==endpoint || r.request().method()!=='POST' || r.request().postDataJSON().op!=='status')return false
    return Boolean((await r.json()).result?.rows)
  },{timeout:142000})
  await start.click()
  const report=(await (await result).json()).result
  writeFileSync(join(dir,'resultados.json'),JSON.stringify(report,null,2)+'\n')
  console.table(report.rows.map(({supplier,sku,qty,subtotal,cost,date,stock,status})=>({supplier,sku,qty,subtotal,cost,date,stock,status})))
  await start.waitFor()
  assert.doesNotMatch(JSON.stringify(report),/Irarrázaval|"street"|"number"|"token"|"lat"|"lon"|orderForm|addressId/)
  assert.deepEqual(locations,['locate'])
  assert.equal(calls.length,1)
  assert.equal(report.rows.length,total)
  assert.deepEqual(new Set(report.rows.map(r=>r.sku)),new Set(calls[0]))
  assert.equal(await host.locator('[data-guest-row]').count(),total)
  for(const [width,height] of [[1440,900],[1159,555],[390,844],[320,568]]){
    await page.setViewportSize({width,height})
    await host.locator('[data-guest=result]').evaluate(el=>el.scrollIntoView({block:'start'}))
    await shot('despachos-'+width)
    assert.ok(await page.locator('.order-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Ancho '+width)
  }
  await page.setViewportSize({width:1440,height:900})
  for(const sku of ['1248665524','2009302','6197']){
    await host.locator('[data-guest-row="'+sku+'"]').evaluate(el=>el.scrollIntoView({block:'start'}))
    await shot('tienda-'+sku)
  }
  const alt=report.rows.find(r=>r.canCompare && r.addressMatched)
  if(alt){
    await host.locator('[data-action="deliveryCompare:'+alt.sku+'"]').click()
    await page.locator('[data-action=accept]').first().waitFor()
    const shown=page.locator('.product-delivery')
    assert.ok((await shown.innerText()).includes(alt.delivered.toLocaleString('es-CL')))
    await shot('comparacion')
  }
  const after=await (await fetch(endpoint)).json()
  assert.equal(after.version,opened.version)
  assert.equal(report.version,opened.version)
  assert.deepEqual(after.settings,opened.settings)
  assert.equal(Boolean(after.prepared),false)
  assert.doesNotMatch(JSON.stringify(after),/Irarrázaval 3550|33\.454230007/)
  assert.deepEqual(errors,[])
  const failed=report.rows.filter(r=>r.scope!=='address' || r.stock!=='destination' || !r.addressMatched ||
    !r.date || !Number.isSafeInteger(r.cost) || r.subtotal+r.cost!==r.delivered)
  assert.deepEqual(failed.map(r=>r.supplier),[],'Verificar tiendas pendientes')
  console.log('Carritos verificados',total,'· Fecha común de línea blanca',report.joint)
}finally{
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
