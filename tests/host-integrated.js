// Sin --all solo se prueban el servidor, el visor y la conversación de esta rama.
// En --all, los dos módulos, sus pantallas y el cálculo de la tienda deben ser reales.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {launchBrowser} from './browser.js'
import {setup} from './host/harness.js'
import {historicalProgram} from './offers/fixtures.js'
import {installVoice,say} from './host/voice.js'

function requireRealModules(){
  const files=['items','offers'].flatMap(key=>['features/'+key+'/http.js','public/'+key+'/index.js','tests/'+key+'/journey.js'])
  const missing=files.filter(file=>!existsSync(new URL('../'+file,import.meta.url)))
  if(missing.length)throw new Error('--all requiere los módulos reales items y offers. Faltan '+missing.join(', '))
}

async function helpers(all){
  if(!all){
    const mock=await import('./host/steps.js')
    return {items:mock,offers:mock}
  }
  const [items,offers]=await Promise.all([import('./items/journey.js'),import('./offers/journey.js')])
  for(const module of [items,offers])assert.equal(typeof module.step,'function','Falta step(name, ctx)')
  return {items,offers}
}

async function api({page,baseUrl},path,action){
  const endpoint=baseUrl+'/api/'+path
  const response=action?await page.request.post(endpoint,{data:action,headers:{Origin:baseUrl}}):await page.request.get(endpoint)
  assert.ok(response.ok(),path+' · '+response.status())
  return response.json()
}

async function control(ctx){
  const {units}=await api(ctx,'properties')
  const project=units.find(row=>row.id===ctx.unitId)?.project
  const unit=units.find(row=>row.unit==='603' && row.project===project)
  assert.ok(unit && unit.id!==ctx.unitId,'Falta el 603 de control')
  const {sales}=await api(ctx,'sales')
  const visits=sales.filter(row=>row.unitId===unit.id)
  return {unit,state:await api(ctx,unit.id),visits,designs:await Promise.all(visits.map(row=>api(ctx,row.id)))}
}

async function fixedPrices(ctx){
  const saved=await api(ctx,ctx.saleId)
  const preview=await api(ctx,ctx.saleId,{type:'preview',version:saved.version,patch:{work:true}})
  if(preview.quote.total===2140000 && !preview.quote.unverified)return
  // Si el ayudante deja el catálogo original, la misma lectura de tiendas de
  // la aplicación toma los precios controlados. Nunca se modifica el catálogo.
  await api(ctx,ctx.saleId,{type:'refresh',version:saved.version})
  await ctx.page.reload()
}

async function readDouble(page,units,knownClp,pending=false){
  const quote=JSON.parse(await page.locator('[data-test-offers] output').textContent())
  assert.deepEqual(Object.keys(quote).sort(),['knownClp','pending','totalClp','ufClp','ufDate','units'])
  assert.equal(quote.units,units)
  assert.equal(quote.knownClp,knownClp)
  assert.equal(quote.totalClp,pending?null:knownClp)
  assert.equal(!!quote.pending.length,pending)
  assert.equal(quote.ufClp,40000)
  assert.match(quote.ufDate,/^\d{4}-\d{2}-\d{2}$/)
  const description=await page.locator('#stage canvas').getAttribute('aria-description')
  assert.equal(description.match(/\([0-9.]+\)/g)?.length,15,'Se perdieron piezas visibles en 3D')
  if(units===14)assert.match(description,/Silla de la visita/)
  if(pending)assert.match(description,/Escritorio del enlace/)
}

export async function journey({page,baseUrl,dataDir},{installed=false,modules}={}){
  const {items,offers}=modules??await helpers(false)
  const ctx={page,baseUrl,dataDir,saleId:null,unitId:null,program:historicalProgram}
  if(!installed)await installVoice(page,{session:!modules})
  if(modules)await page.goto(baseUrl+'/ventas.html')
  const {saleId,unitId}=await offers.step('open604',ctx)
  assert.ok(saleId && unitId && saleId!==unitId)
  Object.assign(ctx,{saleId,unitId})
  assert.deepEqual(await api(ctx,'habita/modules'),{items:true,offers:true})
  if(modules)await fixedPrices(ctx)
  const original=await api(ctx,saleId)
  assert.equal(original.unit.id,unitId)
  assert.equal(original.unit.unit,'604')
  assert.equal(original.unit.area,65)
  assert.equal(original.unit.bedrooms,2)
  const before=await control(ctx)
  const answers=[],writes=[]
  let preview
  const record=request=>{
    if(request.method()!=='POST')return
    const path=new URL(request.url()).pathname
    if(path==='/api/'+saleId){
      const {type}=request.postDataJSON()
      if(type==='preview')preview=request
      else if(type!=='interpret')writes.push(type)
    }
    if(!modules && path==='/api/visits/'+saleId+'/offers/order')writes.push('order')
  }
  page.on('request',record)
  async function catalog(units,total){
    assert.ok(preview,'El visor no solicitó la previsualización')
    const {quote}=await (await preview.response()).json()
    preview=null
    assert.equal(quote.units,units)
    assert.equal(quote.total,total)
    assert.equal(quote.schedule.reduce((n,row)=>n+row.subtotal,0),total)
    return quote
  }
  async function ask(name,args,pattern){
    const answer=await say(page,name,args)
    assert.match(answer,pattern)
    assert.doesNotMatch(answer,/contribuci[oó]n|comisi[oó]n|margen|https?:|@|data:image/i)
    answers.push(answer)
    return answer
  }
  await ask('previewDesign',{work:true,totalUf:55},/15 piezas.*55,5 UF.*[Ss]upera/)
  await catalog(15,2140000)
  if(!modules)await readDouble(page,15,2220000)
  const chair=await items.step('stageChair',ctx)
  assert.ok(chair.itemId)
  await ask('placeOwnedItem',{itemId:chair.itemId},/14 piezas.*54 UF/)
  await catalog(14,2080000)
  if(!modules)await readDouble(page,14,2160000)
  const desk=await items.step('stageDesk',ctx)
  assert.ok(desk.itemId && desk.itemId!==chair.itemId)
  const pending=await ask('previewExternalItem',{itemId:desk.itemId},/2\.220\.000 conocidos.*[Ff]alta/)
  assert.doesNotMatch(pending,/total de|precio final/i)
  const {externalLines}=await catalog(13,2000000)
  assert.equal(externalLines.length,1)
  const [line]=externalLines
  assert.deepEqual([line.id,line.mode,line.qty,line.unitClp,line.deliveryClp],[desk.itemId,'external',1,140000,null])
  if(!modules)await readDouble(page,14,2220000,true)
  await ask('restoreItem',{slot:'desk:0',lighting:'night'},/Noche.*14 piezas.*54 UF/)
  assert.equal(await page.locator('#daylight').getAttribute('data-lighting'),'night')
  if(original.unit.solar)assert.equal(await page.locator('#daylight .sun-time').inputValue(),'23:00')
  await catalog(14,2080000)
  if(!modules)await readDouble(page,14,2160000)
  await ask('readQuote',{},/14 piezas.*54 UF/)
  await ask('simulateCredit',{},/0,30? UF.*mes.*90,04 UF/)
  assert.deepEqual(writes,[],'La voz intentó guardar o emitir')
  assert.deepEqual(await api(ctx,saleId),original,'La conversación guardó cambios sin confirmación')
  const submission=page.waitForResponse(r=>r.url()===baseUrl+'/api/'+saleId &&
    r.request().method()==='POST' && r.request().postDataJSON()?.type==='configure')
  await page.locator('form#request button[type=submit]').click()
  assert.ok((await submission).ok(),'No se guardó el borrador')
  const saved=await api(ctx,saleId)
  assert.equal(saved.version,original.version+1)
  assert.equal(saved.settings.work,true)
  assert.equal(saved.settings.budget,original.settings.budget)
  assert.deepEqual(saved.settings.customItems.map(({id,slot,mode})=>({id,slot,mode})),[
    {id:chair.itemId,slot:'office:0',mode:'owned'}])
  assert.equal(saved.quote.units,14)
  assert.equal(saved.quote.total,2080000)
  assert.equal(saved.quote.externalLines.length,0)
  assert.deepEqual(writes,['configure'])
  // En el visor la cotización se abre desde el menú, una vez guardado el diseño.
  await page.getByRole('button',{name:'Más opciones'}).click()
  await page.getByRole('button',{name:'Cotización',exact:true}).click()
  await page.getByRole('dialog',{name:'Cotización'}).waitFor()
  const order=await offers.step('checkOrder',ctx)
  page.off('request',record)
  assert.deepEqual(order,{units:14,totalClp:2160000})
  if(!modules){
    assert.deepEqual(writes,['configure','order'])
    await page.reload()
    await page.locator('#stage canvas[aria-description*="Silla de la visita"]').waitFor()
    assert.deepEqual(await api(ctx,saleId),saved,'Se perdió la silla al volver a abrir la propuesta')
  }
  assert.deepEqual(await control(ctx),before,'El 604 cambió datos del 603')
  return {saleId,unitId,answers,order,isolated603:true}
}

async function main(all){
  if(all)requireRealModules()
  const voiceSecret=async()=>({value:'ek_prueba',expires_at:Math.floor(Date.now()/1000)+60})
  const env=await setup(all?null:['items','offers'],{voiceSecret})
  let browser
  try{
    const modules=all?await helpers(true):undefined
    browser=await launchBrowser()
    const page=await browser.newPage({viewport:{width:1440,height:900},locale:'es-CL',
      timezoneId:'America/Santiago',reducedMotion:'reduce',serviceWorkers:'block'})
    page.setDefaultTimeout(25000)
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.context().route('**/*',route=>{
      const request=route.request()
      const url=new URL(request.url())
      if(url.origin!==env.baseUrl)return route.abort()
      if(/^\/api\/[A-Z0-9]{8}$/.test(url.pathname) && request.method()==='POST' &&
        ['carts','dispatch','reference'].includes(request.postDataJSON().type)){
        errors.push('Acción inesperada de tienda')
        return route.abort()
      }
      return route.continue()
    })
    const result=await journey({...env,page},{modules})
    assert.deepEqual(errors,[])
    console.log(JSON.stringify({modules:all?'reales':'dobles v1',voice:'controlada',...result},null,2))
  }finally{
    await browser?.close()
    await env.close()
  }
}
if(fileURLToPath(import.meta.url)===resolve(process.argv[1]??''))await main(process.argv.includes('--all'))
