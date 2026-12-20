// Solo los datos de esta carpeta temporal y los proveedores se controlan en --all.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {today} from '../../engine/calendar.js'
import {createMarketStore} from '../../market/store.js'
import {createPortfolio} from '../../property/index.js'
import {createSales} from '../../property/sales.js'
import {tracePlan} from '../../public/plan-trace.js'

// Precios por unidad. La tienda calcula las cantidades, incluidos pares de sillas y veladores.
const prices={sofa:400000,bed:400000,night:50000,dining:100000,chair:50000,console:60000,
  coffee:60000,rug:80000,fridge:200000,washer:300000,tv:200000,office:60000,desk:80000}
const listing=item=>({price:prices[item.kind]??item.price,availability:'listed',checkedAt:new Date().toISOString(),
  validUntil:today(),maxUnits:20})
const reader=async items=>new Map(items.map(item=>[item.sku,listing(item)]))
const testStore=(dir,_,...rest)=>createMarketStore(dir,reader,...rest)

// Se mantienen el análisis de ambas tablas del SII y la fecha local de Santiago.
function table(){
  const [year,month,day]=today().split('-').map(Number)
  const names='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ')
  return '<h2>UF '+year+'</h2><table><h2>'+names[month-1]+'</h2><tr><th><strong>'+day+
    '</strong></th><td>40.000,00</td></tr></table><table id="table_export"><tr>'+
    names.map(name=>'<th>'+name.slice(0,3)+'</th>').join('')+'</tr><tr><th>'+day+'</th>'+
    '<td>40.000,00</td>'.repeat(12)+'</tr></table>'
}

export async function setup(keys=['items','offers'],{voiceSecret,localModelPort,transcribe,storeFactory=testStore}={}){
  const dataDir=await mkdtemp(join(tmpdir(),'habita-voz-'))
  const fetchOriginal=globalThis.fetch
  const variables=['PORT','HABITA_DATA','HABITA_LM_PORT','HABITA_ENSAYO','HABITA_STAFF_PIN','HABITA_VENTAS',
    'OPENAI_API_KEY','MESHY_API_KEY','HABITA_IKEA_QUOTE_TOKEN','HABITA_ROSEN_QUOTE_TOKEN','HABITA_SODIMAC_QUOTE_TOKEN']
  if(process.platform==='darwin')variables.push('CFFIXED_USER_HOME')
  const previous=new Map(variables.map(key=>[key,process.env[key]]))
  for(const key of variables)delete process.env[key]
  Object.assign(process.env,{PORT:'0',HABITA_DATA:dataDir,HABITA_LM_PORT:localModelPort ?? '0'})
  // Chrome usa este directorio para su estado local de macOS, separado del perfil personal.
  if(process.platform==='darwin')process.env.CFFIXED_USER_HOME=dataDir
  let server,baseUrl
  globalThis.fetch=async(input,options)=>{
    const url=new URL(input.url??input)
    if(url.origin==='https://www.sii.cl' && /^\/valores_y_fechas\/uf\/uf\d{4}\.htm$/.test(url.pathname))
      return new Response(table())
    if(url.origin===baseUrl)return fetchOriginal(input,{redirect:'error',...options})
    if(localModelPort && url.href==='http://127.0.0.1:'+localModelPort+'/v1/chat/completions')
      return fetchOriginal(input,{...options,redirect:'error'})
    throw new Error('Conexión externa no permitida en el ensayo')
  }
  async function close(){
    if(server?.listening){
      const done=once(server,'close')
      server.close()
      server.closeAllConnections()
      await done
    }
    globalThis.fetch=fetchOriginal
    for(const [key,value] of previous){
      if(value===undefined)delete process.env[key]
      else process.env[key]=value
    }
    await rm(dataDir,{recursive:true,force:true})
  }
  try{
    const {createHostServer}=await import('../../features/host/server.js')
    const options=keys===null ? {storeFactory} :
      await (await import('./doubles.js')).doubles(dataDir,keys,storeFactory)
    server=await createHostServer({...options,dataDir,voiceSecret,transcribe})
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    baseUrl='http://127.0.0.1:'+server.address().port
    return {server,baseUrl,dataDir,close,open604:(page,options)=>open604({page,baseUrl,dataDir},options)}
  }catch(error){
    await close()
    throw error
  }
}

export async function seed604({baseUrl,dataDir},{expired=false,program}={}){
  const landing=await fetch(baseUrl+'/ventas.html')
  assert.ok(landing.ok)
  const cookie=landing.headers.getSetCookie().map(row=>row.split(';')[0]).join('; ')
  assert.ok(cookie,'Falta sesión local')
  async function api(path,action){
    const response=await fetch(baseUrl+'/api/'+path,{headers:{cookie,Origin:baseUrl,'Content-Type':'application/json'},
      method:action?'POST':'GET',body:JSON.stringify(action)})
    if(!response.ok)assert.fail(path+' · '+response.status+' · '+await response.text())
    return response.json()
  }
  const file=fileURLToPath(new URL('../../public/atelier/plano-ejemplo.png',import.meta.url))
  const {data,info}=await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,depth,walls}=tracePlan({...info,data},65)
  const solar={lat:-33.45423,lon:-70.59367,north:180,zone:'America/Santiago'}
  const {units:[unit,control]}=await api('properties',{type:'create',role:'inmobiliaria',project:'Arrayán',
    district:'Ñuñoa',geometry:{width,depth,walls,height:2.55,scale:'area',program},
    units:['604','603'].map(unit=>({unit,area:65,bedrooms:2,bathrooms:1,floor:6,solar}))})
  const {sale}=await api('sales',{type:'create',requestId:crypto.randomUUID(),alias:'Visita A',unitId:unit.id})
  await api(sale.id)
  // El plano activa el escritorio de oficio. Partimos sin él para medir un cambio real.
  const sales=createSales(dataDir,createPortfolio(dataDir))
  const state=sales.load(sale.id)
  state.settings.work=false
  if((await api('habita/modules')).items)state.settings.fixtureItems=[]
  if (!expired) for(const item of state.items)Object.assign(item,listing(item))
  if(expired){
    const yesterday=new Date(Date.parse(today())-86400000).toISOString().slice(0,10)
    state.configured=true
    state.settings.work=true
    state.settings.budget=2_500_000
    state.settings.keys=state.settings.deadline=yesterday
    for(const item of state.items)item.validUntil=yesterday
  }
  sales.save(state)
  return {saleId:sale.id,unitId:unit.id,controlId:control.id,cookie}
}

export async function open604({page,baseUrl,dataDir},options){
  const {saleId,unitId}=await seed604({baseUrl,dataDir},options)
  await page.goto(baseUrl+'/ventas.html')
  await page.goto(baseUrl+'/?s='+saleId+'&vista=planta')
  await page.locator('#stage canvas[aria-description]').waitFor()
  return {saleId,unitId}
}
