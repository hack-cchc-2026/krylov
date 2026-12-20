// Propuestas → Conversar → borrador 3D. Datos efímeros y sin modelo ni tiendas.
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import sharp from 'sharp'
import {tracePlan} from '../public/plan-trace.js'
import {launchBrowser} from './browser.js'

process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-brief-'))
if(process.platform==='darwin')process.env.CFFIXED_USER_HOME??=process.env.HABITA_DATA
process.env.PORT='0'
process.env.HABITA_LM_PORT='0'
delete process.env.HABITA_ENSAYO
delete process.env.HABITA_VENTAS
delete process.env.HABITA_STAFF_PIN
delete process.env.OPENAI_API_KEY
const {server}=await import('../server.js')
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
const root='http://127.0.0.1:'+server.address().port
const dir=process.env.EVIDENCE
const text='Estilo Japandi, con escritorio y un presupuesto de 2,5 millones'
let browser
try {
  if(dir)mkdirSync(dir,{recursive:true})
  browser=await launchBrowser()
  const page=await browser.newPage({viewport:{width:1174,height:575},locale:'es-CL',timezoneId:'America/Santiago',reducedMotion:'reduce'})
  page.setDefaultTimeout(25000)
  const errors=[],actions=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/*',route=>{
    const req=route.request()
    const url=new URL(req.url())
    if(url.origin!==root)return route.abort()
    if(req.isNavigationRequest() && /Japandi|escritorio|presupuesto|bambú|millones/i.test(decodeURIComponent(url.href)))errors.push('Encargo en la URL')
    if(req.method()==='GET')return route.continue()
    const action=req.postDataJSON()
    if(url.pathname==='/api/sales' && action.type==='create')return route.continue()
    actions.push(action)
    if(['interpret','preview'].includes(action.type))return route.continue()
    errors.push('Acción inesperada: '+action.type)
    return route.abort()
  })
  const get=async path=>(await page.request.get(root+'/api/'+path)).json()
  const act=async(path,action)=>{
    const response=await page.request.post(root+'/api/'+path,{headers:{Origin:root},data:action})
    assert.ok(response.ok(),action.type)
    return response.json()
  }
  const shot=async name=>{
    if(dir)await page.screenshot({path:join(dir,name+'.png')})
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth+1),'Ancho de '+name)
  }
  const consumed=async()=>{
    const query=new URL(page.url()).searchParams
    assert.equal(query.has('encargo'),false)
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('habita.brief')),null)
    return query.get('s')
  }
  const submit=async(name,unit,savedId)=>{
    actions.length=0
    assert.deepEqual(errors,[])
    await page.goto(root+'/ventas.html')
    if(savedId){
      await page.evaluate(async({savedId,text})=>(await import('/design-brief.js')).storeBrief(savedId,text),{savedId,text})
      await page.goto(root+'/?s='+savedId+'&vista=planta&encargo=1')
    }else{
      await page.locator('[data-new-sale]').click()
      const form=page.locator('#new-sale form')
      await form.locator('[name=alias]').fill('Visita '+unit.unit)
      await form.locator('textarea').fill(text)
      await form.locator('select').selectOption(unit.id)
      await shot(name+'-propuestas')
      await form.locator('button[type=submit]').click()
    }
    await page.locator('.chat-log .reply').first().waitFor()
    await page.locator('.chat-field textarea:enabled').waitFor()
    const id=await consumed()
    assert.match(id,/^[A-Z0-9]{8}$/)
    assert.notEqual(id,unit.id)
    if(savedId)assert.equal(id,savedId)
    assert.equal(actions[0].type,'interpret')
    assert.ok(actions.slice(1).every(a=>a.type==='preview'))
    assert.equal(actions[0].mode,'device')
    assert.equal(actions[0].text,text)
    assert.equal(actions[1].patch.style,'japandi')
    assert.equal(actions[1].patch.budget,2500000)
    assert.equal(actions[1].patch.work,true)
    assert.equal(await page.locator('input[name=work]').count(),0)
    assert.match(await page.locator('canvas[aria-description]').first().getAttribute('aria-description'),/Escritorio/)
    await shot(name+'-borrador')
    const state=await get(id)
    assert.equal(state.unit.id,unit.id)
    return state
  }
  await page.goto(root+'/ventas.html')
  assert.deepEqual(await get('properties/index'),[])
  await page.locator('main a[href="/unidades.html?nuevo=proyecto"]').waitFor()
  assert.equal(await page.locator('[data-new-sale]').count(),0)
  await shot('sin-unidades-propuestas')
  const fixture=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
  const {data,info}=await sharp(fixture).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,depth,walls}=tracePlan({...info,data},65)
  const units=[]
  for(const unit of ['803','804']){
    const result=await act('properties',{type:'create',role:'inmobiliaria',project:'Araucaria',district:'Ñuñoa',
      geometry:{width,depth,walls,height:2.55,scale:'area'},
      units:[{floor:8,unit,area:65,bedrooms:2,bathrooms:1}]})
    units.push(result.units[0])
  }
  assert.deepEqual(await get('properties/index'),units.map(({id,label,district,role})=>({id,label,district,role})))
  const [other,unit]=units
  assert.equal((await submit('segunda-unidad',other)).unit.id,other.id)
  await page.setViewportSize({width:390,height:844})
  const initial=await submit('unidad',unit)
  assert.equal(initial.configured,false)
  assert.equal(initial.unit.geometry.width,width)
  const before=await act(initial.id,{type:'configure',version:initial.version,patch:{style:'coastal'}})
  await page.setViewportSize({width:1440,height:900})
  assert.ok(isDeepStrictEqual(await submit('configurada',unit,initial.id),before),'Cambió la propuesta guardada')

  // Ni un enlace copiado ni un encargo inválido pueden iniciar otro turno.
  const targetURL=root+'/?s='+initial.id+'&vista=planta&encargo=1'
  const rejected=async override=>{
    actions.length=0
    if(override)await page.evaluate(payload=>sessionStorage.setItem('habita.brief',JSON.stringify(payload)),
      {time:Date.now(),target:initial.id,text,...override})
    await page.goto(targetURL)
    await page.locator('#notice.on').waitFor()
    await consumed()
    assert.equal(actions.length,0)
    assert.equal(await page.locator('.chat-field textarea').count(),0)
  }
  await rejected()
  await rejected({target:other.id})
  await rejected({target:'demo'})
  await rejected({time:Date.now()-300000})
  await rejected({text:'x'.repeat(1201)})
  await rejected({target:unit.id})
  const excluded=await act(initial.id,{type:'exclude',version:before.version,sku:before.settings.choices.sofa})
  await rejected({})
  assert.ok(isDeepStrictEqual(await get(initial.id),excluded),'Cambió la propuesta con problemas de stock')
  assert.deepEqual(errors,[])
  console.log('Encargos verificados sin unidades, propuesta nueva y propuesta guardada.')
}finally{
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
