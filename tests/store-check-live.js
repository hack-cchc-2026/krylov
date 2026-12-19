// Prueba explícita de los carritos anónimos. Sin domicilio, identidad ni actos de compra.
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {launchBrowser} from './browser.js'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-public-'))
process.env.PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const id='TIENDAS1',endpoint=root+'/api/'+id
const dir=process.env.EVIDENCE || 'evidence/sin-cuenta/comercios'
mkdirSync(dir,{recursive:true})
let browser
try{
  let state=await fetch(endpoint).then(r=>r.json())
  for(const type of ['refresh','configure']){
    const params={version:state.version,type,patch:type==='configure'?{district:'Ñuñoa',style:'natural'}:undefined}
    const res=await fetch(endpoint,{method:'POST',headers:{Origin:root,'Content-Type':'application/json'},body:JSON.stringify(params)})
    assert.ok(res.ok)
    state=await res.json()
  }
  const errors=[],calls=[]
  browser=await launchBrowser()
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(20000)
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',req=>{
    if(req.method()!=='POST')return
    const data=req.postDataJSON()
    if(data.type!=='dispatch' || data.address || data.stores?.length || data.shareAddress)errors.push('Envío no esperado')
    calls.push(data.op)
  })
  const shot=async name=>sharp(await page.screenshot()).webp({quality:93}).toFile(join(dir,name+'.webp'))
  await page.goto(root+'/?s='+id+'&vista=logistica')
  const start=page.locator('[data-store-check=start]')
  await start.waitFor()
  await page.waitForTimeout(1250)
  await shot('inicio')
  const result=page.waitForResponse(async r=>{
    if(r.url()!==endpoint || r.request().method()!=='POST' || r.request().postDataJSON().op!=='status')return false
    return Boolean((await r.json()).result?.stores)
  },{timeout:205000})
  await start.click()
  await page.locator('[data-store-check=stop]').waitFor()
  await shot('progreso')
  const report=(await (await result).json()).result
  writeFileSync(join(dir,'verificacion.json'),JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify(report))
  assert.equal(report.stores.length,3)
  assert.equal(report.total,null)
  assert.doesNotMatch(JSON.stringify(report),/Irarrázaval|3550|"street"|"number"|"token"|"lat"|"lon"/)
  await start.waitFor()
  for(const [width,height] of [[1440,900],[1159,555],[390,844],[320,568]]){
    await page.setViewportSize({width,height})
    const rows=page.locator('[data-store-check=result]')
    await rows.evaluate(el=>el.scrollIntoView({block:'start'}))
    await page.waitForTimeout(220)
    await shot('resultado-'+width)
    assert.ok(await page.locator('.order-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Ancho '+width)
    assert.equal(await page.locator('[data-merchant]').count(),3)
  }
  assert.deepEqual(errors,[])
  assert.equal(calls.filter(op=>op==='checkStores').length,1)
  assert.equal((await (await fetch(endpoint)).json()).version,state.version)
  assert.ok(report.stores.every(r=>r.scope==='cart' && !r.attempted && r.status==='pending' && r.units===r.matched &&
    r.subtotal===r.expected && !r.cost && !r.date),'Una tienda no corroboró el carrito completo')
  assert.equal(report.stores.reduce((n,r)=>n+r.subtotal,0),state.quote.total)
  const alternatives=page.locator('[data-check-alternative="Rosen Chile"]')
  if(await alternatives.count()){
    await page.setViewportSize({width:1440,height:900})
    const ready=page.waitForResponse(async r=>{
      if(r.url()!==endpoint || r.request().method()!=='POST' || r.request().postDataJSON().op!=='status')return false
      return Boolean((await r.json()).result?.rows)
    },{timeout:180000})
    await alternatives.click()
    const outcome=(await (await ready).json()).result
    writeFileSync(join(dir,'alternativas.json'),JSON.stringify(outcome,null,2)+'\n')
    assert.equal(outcome.rows.length,1)
    assert.equal(outcome.rows[0].kind,'bed')
    assert.notEqual(outcome.rows[0].scope,'address')
    await page.locator('.route-head').scrollIntoViewIfNeeded()
    await page.waitForTimeout(400)
    await shot('alternativas')
    assert.deepEqual(errors,[])
    assert.equal((await (await fetch(endpoint)).json()).version,state.version)
  }
}finally{
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
