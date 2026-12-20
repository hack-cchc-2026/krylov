import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHostServer } from '../features/host/server.js'
import { createPortfolio } from '../property/index.js'
import { createSales } from '../property/sales.js'
import { createMarketStore } from '../market/store.js'

const temporary = t => {
  const path = mkdtempSync(join(tmpdir(), 'habita-access-'))
  t.after(() => rmSync(path, {recursive:true, force:true}))
  return path
}
const project = {type:'create', role:'inmobiliaria', project:'Arrayán', district:'Ñuñoa',
  units:['604','603','602','601'].map(unit => ({unit, floor:6, bedrooms:2, bathrooms:1, area:65}))}
async function start(t, {pin, demo, voiceSecret,transcribe,storeFactory}={}) {
  delete process.env.HABITA_ENSAYO
  delete process.env.HABITA_STAFF_PIN
  delete process.env.OPENAI_API_KEY
  process.env.HABITA_ORG_ID = 'local'
  process.env.PORT = '0'
  if (pin) process.env.HABITA_STAFF_PIN = pin
  if (demo) process.env.HABITA_ENSAYO = '1'
  const dataDir = temporary(t)
  const portfolio = createPortfolio(dataDir)
  const {units} = portfolio.act(project)
  const sales = createSales(dataDir, portfolio)
  const [sale, other, hidden, individual] = units.map(({id}, index) => sales.act({
    type:'create', unitId:id, alias:'Visita ' + index, requestId:crypto.randomUUID(),
  }).sale)
  // Datos importados antes del cierre del acceso particular.
  units[2].orgId = 'otra'
  units[3].role = 'inversionista'
  writeFileSync(join(dataDir,'portfolio.json'), JSON.stringify(units))

  const server = await createHostServer({dataDir, moduleRoot:dataDir, voiceSecret,transcribe,storeFactory})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async () => {
    const closed = once(server,'close')
    server.close()
    server.closeAllConnections()
    await closed
  })
  const root = 'http://127.0.0.1:' + server.address().port
  const entry = headers => fetch(root + '/ventas.html', {headers, redirect:'manual'})
  const response = await entry(pin ? {Authorization:'Basic ' + Buffer.from('staff:'+pin).toString('base64')} : {})
  const session = response.headers.get('Set-Cookie')
  const Cookie = session?.split(';')[0] ?? ''
  const get = (path, headers={}) => fetch(root + path, {headers:{Cookie, ...headers}, redirect:'manual'})
  const post = (path, body, headers={}) => fetch(root + '/api/' + path, {
    method:'POST', body:JSON.stringify(body), headers:{Cookie, Origin:root, 'Content-Type':'application/json', ...headers},
  })
  return {root, session, entry, get, post, dataDir, sale, other, hidden, individual}
}

async function readEvent(reader) {
  let payload = ''
  while (!payload.includes('\n\n')) {
    const {done,value} = await reader.read()
    assert.ok(!done,'La conexión se cerró antes de recibir el estado.')
    payload += value
  }
  return JSON.parse(payload.slice(6))
}

test('la sesión del equipo es independiente del ID, rol y organización sugeridos por el visitante', async t => {
  const {root, entry, session, sale, get, post} = await start(t, {pin:'ensayo-local'})
  assert.match(session, /HttpOnly; SameSite=Strict/)
  assert.equal((await entry()).status, 401)
  for(const path of ['/','/inicio.html'])assert.equal((await get(path,{Cookie:''})).status,401)
  assert.equal((await entry({Authorization:'Basic YTpi'})).status, 401)
  for (const url of ['properties','properties/index','sales',sale.id,sale.id+'/events',
    'visits/'+sale.id+'/items/file','visits/'+sale.id+'/offers/private','visits/'+sale.id+'/voice']) {
    const response = await get('/api/'+url+'?role=staff&orgId=local', {Cookie:'role=staff', 'X-Org-Id':'local'})
    assert.equal(response.status, 401, url)
  }
  const second = await start(t)
  assert.equal((await get('/api/sales',{Cookie:second.session.split(';')[0]})).status, 401)
  assert.equal((await get('/api/'+sale.id+'/events',{Origin:'http://localhost:9999'})).status, 403)
  assert.equal((await post('sales', {}, {Origin:'null'})).status, 403)
  assert.equal((await post('visits/'+sale.id+'/items/upload', {}, {Origin:'https://otro.example'})).status, 403)
  const foreignHost = request(root + '/ventas.html', {headers:{Host:'otro.example'}})
  foreignHost.end()
  const [response] = await once(foreignHost,'response')
  assert.equal(response.statusCode, 403)
  response.resume()
})

test('solo se conservan accesos con proyecto y visitas existentes de la inmobiliaria', async t => {
  const {dataDir, sale, other, hidden, individual, get, post} = await start(t)
  const initial = readdirSync(dataDir)
  for (const place of ['/inicio.html?rol=staff','/inicio.html?s='+sale.id,'/duo.html','/index.html','/?vista=3d','/?proveedor','/?s=INVENTED',
    '/unidades.html?nuevo=departamento','/unidades.html?rol=inversionista','/unidades.html?unidad='+hidden.unitId,
    '/?s='+individual.id,'/ventas.html?propuesta=INVENTED','/ventas.html?propuesta='+sale.id+'&unidad='+other.unitId,
    '/?s='+sale.id+'&propuesta='+other.id,'/ventas.html?unidad='+sale.unitId+'&unidad='+other.unitId]) {
    const response = await get(place)
    assert.equal(response.status, 302, place)
    assert.equal(response.headers.get('location'), '/ventas.html')
  }
  for (const place of ['/','/inicio.html','/ventas.html','/ventas.html?propuesta='+sale.id,'/unidades.html?nuevo=proyecto',
    '/unidades.html?proyecto='+other.unitId,'/?s='+sale.unitId,'/?s='+sale.id+'&vista=planta'])
    assert.equal((await get(place)).status, 200, place)
  for (const id of ['INVENTED', hidden.id, hidden.unitId, individual.id, individual.unitId]) {
    assert.equal((await get('/api/'+id)).status, 404)
    assert.equal((await get('/api/'+id+'/events')).status, 404)
    assert.equal((await post(id, {type:'configure', version:1, patch:{}})).status, 404)
    assert.equal((await post('sales',{type:'create',unitId:id,alias:'Visita X',requestId:crypto.randomUUID()})).status, 404)
    assert.equal((await post('sales',{type:'update',id,version:1,status:'lost'})).status, 404)
    assert.equal((await post('sales',{type:'delete',id,version:1})).status, 404)
    assert.equal((await post('properties',{type:'update',id,unit:'701'})).status, 403)
  }
  for (const type of ['create','preview'])
    assert.equal((await post('properties', {...project, type, role:'inversionista'})).status, 403)
  const projects = await (await get('/api/properties/index')).json()
  const {units} = await (await get('/api/properties')).json()
  const {sales} = await (await get('/api/sales')).json()
  for (const list of [projects, units]) assert.deepEqual(list.map(row=>row.id), [sale.unitId, other.unitId])
  assert.deepEqual(sales.map(row=>row.id).sort(), [sale.id, other.id].sort())
  assert.deepEqual(readdirSync(dataDir), initial)
  const events = await get('/api/'+sale.id+'/events')
  assert.equal(events.headers.get('content-type'), 'text/event-stream')
  const reader = events.body.pipeThrough(new TextDecoderStream()).getReader()
  assert.equal((await readEvent(reader)).unit.id, sale.unitId)
  await reader.cancel()
  process.env.HABITA_ORG_ID = 'otra'
  await assert.rejects(createHostServer({dataDir, moduleRoot:dataDir}), /otra inmobiliaria/)
})

const geometry = {
  width:10, depth:6.5, height:2.55, scale:'width',
  walls:[[-5,-3.25,5,-3.25],[5,-3.25,5,3.25],[-5,3.25,5,3.25],[-5,3.25,-5,-3.25]]
    .map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.1})),
}
const extend = (projectOf, unit) => ({type:'extend', projectOf, units:[{...project.units[0],unit}]})

test('la miniatura muestra el plano y solo el diseño guardado de la unidad, sin iniciar cotizaciones', async t => {
  const {sale,other,hidden,individual,post,get,dataDir}=await start(t)
  const path=id=>'/api/'+id+'/thumbnail'
  assert.equal((await get(path(sale.unitId),{Cookie:''})).status,401)
  for(const id of [sale.id,hidden.unitId,individual.unitId,'INVENTED'])
    assert.equal((await get(path(id))).status,404)
  const {units:[unit]}=await (await post('properties',{...extend(sale.unitId,'605'),geometry})).json()
  const before=readdirSync(dataDir)
  const blank=await (await get(path(unit.id))).json()
  assert.deepEqual(blank.geometry,unit.geometry)
  assert.deepEqual(blank.items,[])
  assert.deepEqual(readdirSync(dataDir),before)
  const session=await (await get('/api/'+unit.id)).json()
  assert.deepEqual((await (await get(path(unit.id))).json()).items,[])
  const saved=await (await post(unit.id,{type:'configure',version:session.version,patch:{style:'olive'}})).json()
  const thumbnail=await (await get(path(unit.id))).json()
  assert.equal(thumbnail.style,saved.settings.style)
  assert.deepEqual(thumbnail.placements,saved.placements)
  assert.ok(thumbnail.items.some(item=>item.kind==='sofa'))
  for(const item of thumbnail.items) {
    assert.equal(item.sku,saved.settings.choices[item.kind])
    assert.equal(item.price,undefined)
  }
  assert.equal(thumbnail.quote,undefined)
  assert.deepEqual((await (await get(path(other.unitId))).json()).items,[])
  assert.deepEqual(await (await get('/api/'+unit.id)).json(),saved)
})

test('ampliar y replicar exige acceso al proyecto, a la planta de origen y a todos los destinos', async t => {
  const {sale,other,hidden,individual,post,dataDir} = await start(t)
  const file = join(dataDir,'portfolio.json')
  const before = readFileSync(file,'utf8')
  const batch = {type:'applyTypical',typicalId:sale.unitId,unitIds:[other.unitId]}
  for (const id of [hidden.unitId,individual.unitId,'INVENTED']) {
    const plan = {source:'typical',typicalId:id}
    for (const action of [
      extend(id,'605'), {...extend(id,'605'),preview:true},
      {...batch,typicalId:id}, {...batch,unitIds:[other.unitId,id]},
      {...extend(sale.unitId,'605'),geometry,plan},
      {type:'update',id:sale.unitId,geometry,plan},
    ]) assert.equal((await post('properties',action)).status,403)
  }
  assert.equal((await post('properties',{...extend(sale.unitId,'605'),preview:true})).status,200)
  assert.equal(readFileSync(file,'utf8'),before)
})

test('orientar un proyecto exige acceso a cada unidad y avisa a las visitas sin cambiar sus diseños', {timeout:10000}, async t => {
  const {sale,other,hidden,individual,post,get,dataDir}=await start(t)
  const map={type:'solarMap',district:project.district}
  assert.equal((await post('properties',map,{Cookie:''})).status,401)
  const {point}=await (await post('properties',map)).json()
  const solar={...point,north:150,zone:'America/Santiago'}
  const action={type:'applySolar',projectOf:other.unitId,ids:[sale.unitId,other.unitId],solar}
  const file=join(dataDir,'portfolio.json')
  const before=readFileSync(file,'utf8')
  for (const id of [hidden.unitId,individual.unitId,'INVENTED']) {
    assert.equal((await post('properties',{...action,projectOf:id})).status,403)
    assert.equal((await post('properties',{...action,ids:[sale.unitId,id]})).status,403)
  }
  assert.equal((await post('properties',action,{Cookie:''})).status,401)
  assert.equal((await post('properties',action,{Origin:'https://otro.example'})).status,403)
  assert.equal(readFileSync(file,'utf8'),before)

  const updated=await post('properties',{type:'update',id:sale.unitId,geometry})
  const {units:[unit]}=await updated.json()
  const stream=await get('/api/'+sale.id+'/events')
  const reader=stream.body.pipeThrough(new TextDecoderStream()).getReader()
  t.after(()=>reader.cancel())
  const initial=await readEvent(reader)
  const files=readdirSync(dataDir)
  const result=await post('properties',action)
  assert.equal(result.status,200)
  const {units}=await result.json()
  assert.deepEqual(units[0],{...unit,solar})
  assert.deepEqual(units[1].solar,solar)
  const event=await readEvent(reader)
  assert.deepEqual(event.unit,{...initial.unit,solar})
  assert.equal(event.version,initial.version+1)
  assert.deepEqual(event.settings,initial.settings)
  assert.deepEqual(event.placements,initial.placements)
  assert.deepEqual(readdirSync(dataDir),files)
})

test('eliminar una propuesta cierra su visor en vivo y revoca los enlaces anteriores', {timeout:10000}, async t=>{
  const {sale,get,post}=await start(t)
  const path='/api/'+sale.id
  const stream=await get(path+'/events')
  const reader=stream.body.pipeThrough(new TextDecoderStream()).getReader()
  await readEvent(reader)
  const action={type:'delete',id:sale.id,version:sale.version}
  assert.equal((await post('sales',action,{Cookie:''})).status,401)
  assert.equal((await post('sales',action)).status,200)
  assert.equal((await reader.read()).done,true)
  assert.equal((await post('sales',action)).status,404)
  assert.equal((await get(path)).status,404)
  assert.equal((await get('/ventas.html?propuesta='+sale.id)).status,302)
  assert.equal((await get('/api/'+sale.unitId)).status,200)
})

test('un pedido de visita o de unidad bloquea todo el lote sin abrir cotizaciones', async t => {
  const reader = async items => new Map(items.map(item=>[item.sku,{
    price:item.price,availability:'listed',checkedAt:'2026-12-15T16:00:00Z',
  }]))
  const storeFactory = (dir,_,day,get,sales) => createMarketStore(dir,reader,()=> '2026-12-15',get,sales)
  const {sale,other,post,dataDir,get} = await start(t,{storeFactory,voiceSecret:assert.fail})
  const add = async action => (await (await post('properties',action)).json()).units[0]
  const typical = await add({...extend(sale.unitId,'605'),geometry})
  const untouched = await add(extend(sale.unitId,'606'))
  for (const id of [sale.id,other.unitId]) {
    const initial = await (await get('/api/'+id)).json()
    const chosen = await (await post(id,{type:'configure',version:initial.version,patch:{}})).json()
    const ready = await (await post(id,{type:'prepare',version:chosen.version})).json()
    assert.ok(ready.prepared)
    if(id===sale.id){
      const {sales}=await (await get('/api/sales')).json()
      const response=await post('sales',{type:'delete',id,version:sales.find(s=>s.id===id).version})
      assert.equal(response.status,409)
      assert.match((await response.json()).error,/pedido preparado/)
    }
    const scope = id===sale.id?'visits':'units'
    assert.equal((await post(scope+'/'+id+'/voice',{version:ready.version})).status,409)
  }
  const files = readdirSync(dataDir)
  const before = readFileSync(join(dataDir,'portfolio.json'),'utf8')
  for (const id of [sale.unitId,other.unitId]) {
    for (const action of [
      {type:'update',id,geometry},
      {type:'applyTypical',typicalId:typical.id,unitIds:[untouched.id,id],overwrite:[id]},
    ]) {
      const response = await post('properties',action)
      assert.equal(response.status,409)
      assert.match((await response.json()).error,/Vuelve a editar/)
    }
  }
  assert.equal(readFileSync(join(dataDir,'portfolio.json'),'utf8'),before)
  assert.deepEqual(readdirSync(dataDir),files)
})

test('replicar un plano actualiza en vivo las unidades y visitas afectadas sin crear otras sesiones', {timeout:10000}, async t => {
  const {sale,other,post,get,dataDir} = await start(t)
  const streams = []
  for (const id of [sale.id,other.unitId]) {
    const response = await get('/api/'+id+'/events')
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    t.after(()=>reader.cancel())
    streams.push({reader,initial:await readEvent(reader)})
  }
  const files = readdirSync(dataDir)
  const source = await post('properties',extend(sale.unitId,'605'))
  const typicalId = (await source.json()).units[0].id
  assert.equal((await post('properties',{type:'update',id:typicalId,geometry})).status,200)
  const response = await post('properties',{type:'applyTypical',typicalId,unitIds:[sale.unitId,other.unitId],mirror:'x'})
  assert.equal(response.status,200)
  for (const {reader,initial} of streams) {
    const update = await readEvent(reader)
    assert.equal(update.id,initial.id)
    assert.equal(update.unit.plan.typicalId,typicalId)
    assert.equal(update.unit.plan.mirror,'x')
    assert.equal(update.version,initial.version+1)
    assert.deepEqual(update.settings,initial.settings)
  }
  assert.deepEqual(readdirSync(dataDir),files)
})

test('solo las colecciones de muebles pueden ampliar el límite del borrador y del guardado',async t=>{
  const {get,post,sale}=await start(t)
  const {version}=await (await get('/api/'+sale.id)).json()
  const model={name:'Silla',target:'Silla',parts:Array(96).fill([
    'Pieza del asiento de madera natural','box','#9b8034','wood',28,54,20,0,27,0,0,0,0,0,0
  ])}
  const patch={photoModel:null,photoModels:[model,model,model,model]}
  const action={type:'preview',version,patch}
  assert.ok(Buffer.byteLength(JSON.stringify(action))>24576)
  assert.equal((await post(sale.id,action)).status,200)
  assert.equal((await post(sale.id,{...action,type:'interpret'})).status,413)
  assert.equal((await post(sale.id,{...action,text:'á'.repeat(13000)})).status,413)
  assert.equal((await post(sale.id,{...action,patch:{photoModels:Array(2).fill('x'.repeat(262144))}})).status,413)
  const saved=await post(sale.id,{...action,type:'configure'})
  assert.equal(saved.status,200)
  assert.deepEqual((await saved.json()).settings.photoModels,patch.photoModels)
})

test('la credencial de voz solo se emite sobre la versión editable que se solicitó', async t => {
  const gate = Promise.withResolvers(), requested = Promise.withResolvers()
  let calls = 0
  const secret = {value:'efímera', expires_at:Math.ceil(Date.now()/1000)+60}
  const {get, post, sale, hidden} = await start(t, {voiceSecret:async () => {
    ++calls
    requested.resolve()
    await gate.promise
    return {...secret, private:'no mostrar'}
  }})
  const path = id => 'visits/'+id+'/voice'
  const action = {version:(await (await get('/api/'+sale.id)).json()).version}
  assert.equal((await get('/api/'+path(sale.id))).status, 405)
  assert.equal((await post('units/'+sale.unitId+'/voice/local',action)).status,404)
  for (const id of [sale.unitId,hidden.id,'INVENTED']) assert.equal((await post(path(id),action)).status,404)
  assert.equal((await post(path(sale.id),action,{Cookie:''})).status,401)
  assert.equal((await post(path(sale.id),action,{Origin:'https://otro.example'})).status,403)
  assert.equal((await post(path(sale.id),{...action,role:'staff'})).status,400)
  assert.equal((await post(path(sale.id),{version:0})).status,409)
  assert.equal((await post(path(sale.id),{text:'á'.repeat(24576)})).status,413)
  assert.equal((await post(sale.id,{type:'preview',text:'á'.repeat(24576)})).status,413)
  assert.equal(calls,0)
  const waiting = post(path(sale.id),action)
  await requested.promise
  const updated = await (await post(sale.id,{...action,type:'configure',patch:{work:true}})).json()
  gate.resolve()
  assert.equal((await waiting).status,409)
  const result = await post(path(sale.id),{version:updated.version})
  assert.equal(result.headers.get('cache-control'),'no-store')
  assert.deepEqual(await result.json(),secret)
  assert.equal(calls,2)
})

test('voz local separa acción y dictado y descarta audio sin permiso o con versión vencida',async t=>{
  let attempts=0
  const calls=[{name:'setLighting',args:{lighting:'night'}}]
  const {get,sale,hidden,root,session}=await start(t,{transcribe:async audio=>{
    attempts++
    assert.equal(audio.length,4)
    return {text:'De noche',calls}
  }})
  const path=id=>root+'/api/visits/'+id+'/voice/local'
  const state=async()=>(await get('/api/'+sale.id)).json()
  const before=await state()
  const request=(headers={},id=sale.id,length=4)=>fetch(path(id),{
    method:'POST',body:Buffer.alloc(length),headers:{Origin:root,Cookie:session.split(';')[0],
      'Content-Type':'application/octet-stream','X-Habita-Version':String(before.version),...headers},
  })
  assert.equal((await request({Cookie:''})).status,401)
  assert.equal((await request({Origin:'https://otro.example'})).status,403)
  assert.equal((await request({},hidden.id)).status,404)
  assert.equal((await request({'X-Habita-Version':'-1'})).status,409)
  assert.equal((await request({},sale.id,3)).status,400)
  assert.equal(attempts,0)
  assert.deepEqual(await (await request()).json(),{calls})
  assert.deepEqual(await (await request({'X-Habita-Mode':'dictation'})).json(),{text:'De noche'})
  assert.deepEqual(await state(),before)
})

test('la voz de una unidad verifica acceso y versión sin crear una visita ni abrir módulos comerciales', {timeout:10000}, async t => {
  const secret = {value:'efímera',expires_at:12345}
  const calls = [{name:'setLighting',args:{lighting:'night'}}]
  const gate = Promise.withResolvers(), online = Promise.withResolvers(), local = Promise.withResolvers()
  const {sale,hidden,individual,get,post,root,session} = await start(t,{
    voiceSecret:async()=>{online.resolve();await gate.promise;return {...secret,private:'no mostrar'}},
    transcribe:async()=>{local.resolve();await gate.promise;return {text:'De noche',calls}},
  })
  const {units:[{id}]} = await (await post('properties',extend(sale.unitId,'605'))).json()
  const sales = async()=> (await get('/api/sales')).json()
  const before = await sales()
  const {version} = await (await get('/api/'+id)).json()
  const path = id=>'units/'+id+'/voice'
  const audio = (unitId,headers={},length=4)=>fetch(root+'/api/'+path(unitId)+'/local',{
    method:'POST',body:Buffer.alloc(length),headers:{Origin:root,Cookie:session.split(';')[0],
      'Content-Type':'application/octet-stream','X-Habita-Version':String(version),...headers},
  })
  for (const invalid of [sale.id,hidden.unitId,individual.unitId,'INVENTED','invalido','123']) {
    assert.equal((await post(path(invalid),{version})).status,404)
    assert.equal((await audio(invalid)).status,404)
  }
  for (const route of ['items','offers','voice/extra'])
    assert.equal((await post('units/'+id+'/'+route,{version})).status,404)
  for (const [headers,status] of [[{Cookie:''},401],[{Origin:'https://otro.example'},403]]) {
    assert.equal((await post(path(id),{version},headers)).status,status)
    assert.equal((await audio(id,headers)).status,status)
  }
  assert.equal((await get('/api/'+path(id))).status,405)
  assert.equal((await post(path(id),{version,role:'staff'})).status,400)
  assert.equal((await post(path(id),{version:0})).status,409)
  assert.equal((await audio(id,{'X-Habita-Version':'0'})).status,409)
  assert.equal((await audio(id,{},3)).status,400)

  const pending = [post(path(id),{version}),audio(id)]
  await Promise.all([online.promise,local.promise])
  const updated = await (await post(id,{type:'configure',version,patch:{work:true}})).json()
  gate.resolve()
  for (const result of await Promise.all(pending)) assert.equal(result.status,409)
  const result = await post(path(id),{version:updated.version})
  assert.equal(result.headers.get('cache-control'),'no-store')
  assert.deepEqual(await result.json(),secret)
  const headers = {'X-Habita-Version':String(updated.version)}
  assert.deepEqual(await (await audio(id,headers)).json(),{calls})
  assert.deepEqual(await (await audio(id,{...headers,'X-Habita-Mode':'dictation'})).json(),{text:'De noche'})
  assert.deepEqual(await (await get('/api/'+id)).json(),updated)
  assert.deepEqual(await sales(),before)
})

test('el catálogo de ensayo no abre las ventas ni sus datos, aunque coincidan los identificadores', async t => {
  const {entry, session, sale, get, dataDir} = await start(t,{demo:true})
  const file = join(dataDir,'sales',sale.id+'.json')
  const before = readFileSync(file,'utf8')
  assert.equal(session,null)
  assert.equal((await entry()).status,302)
  for (const path of ['properties','properties/index','sales','visits/'+sale.id+'/voice','units/'+sale.unitId+'/voice'])
    assert.equal((await get('/api/'+path)).status,404)
  assert.deepEqual(await (await get('/api/habita/modules')).json(),{items:false,offers:false})
  assert.ok((await (await get('/api/'+sale.id)).json()).stock)
  assert.equal(readFileSync(file,'utf8'),before)
})

test('un módulo presente pero incompleto o roto falla al arrancar',async t => {
  delete process.env.HABITA_ENSAYO
  const dataDir = temporary(t)
  const start = () => createHostServer({dataDir, moduleRoot:dataDir})
  for (const [folder, file, body, message] of [
    ['public','index.js','export function mount(){}',/incompleto/],
    ['features','http.js','export const invalid = true',/handle\(ctx\)/],
  ]) {
    const dir = join(dataDir,folder,'items')
    mkdirSync(dir,{recursive:true})
    writeFileSync(join(dir,file),body)
    await assert.rejects(start(),message)
  }
  const dir = temporary(t)
  for (const [folder,file] of [['features','http.js'],['public','index.js']]) {
    mkdirSync(join(dir,folder,'items'),{recursive:true})
    writeFileSync(join(dir,folder,'items',file),"import './ausente.js'")
  }
  await assert.rejects(createHostServer({dataDir:dir,moduleRoot:dir}),/ausente\.js/)
})

test('solo el turno de voz autorizado informa una vez, sin devolver precios ni guardar datos',async t=>{
  const {sale,get,post,other}=await start(t,{voiceSecret:async()=>({value:'efímera',expires_at:Date.now()/1000+60})})
  const lines=[]
  t.mock.method(console,'log',line=>lines.push(line))
  for(const [scope,id] of [['units',sale.unitId],['visits',sale.id]]) {
    const {version}=await (await get('/api/'+id)).json()
    const path=scope+'/'+id+'/voice'
    const session=await post(path,{version})
    const ticket=session.headers.get('x-habita-turn')
    assert.ok(ticket)
    const headers={'X-Habita-Turn':ticket}
    const usage={input_tokens:300,output_tokens:20,input_token_details:{audio_tokens:50,cached_tokens:0}}
    const route=path+'/usage'
    assert.equal((await post(route,usage,{...headers,Cookie:''})).status,401)
    assert.equal((await post(route,usage,{...headers,Origin:'https://otro.example'})).status,403)
    assert.equal((await post('visits/'+other.id+'/voice/usage',usage,headers)).status,404)
    assert.equal((await post(route,{...usage,input_tokens:-1},headers)).status,400)
    const receipt=await post(route,usage,headers)
    assert.equal(receipt.status,204)
    assert.equal(await receipt.text(),'')
    assert.equal((await post(route,usage,headers)).status,404)
    assert.equal((await (await get('/api/'+id)).json()).version,version)
  }
  assert.equal(lines.length,2)
  assert.ok(lines.every(line=>line.includes('Voz · 320 tokens') && line.includes('USD 0.003080')))
})

test('archivos de proyectos exigen sesión, unidad visible y lote válido antes de guardar', async t=>{
  const {root,session,get,dataDir,sale,hidden,individual}=await start(t)
  const path=id=>'/api/units/'+id+'/plan'
  const headers={Cookie:session.split(';')[0],Origin:root}
  const original=new Blob([readFileSync(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))])
  const post=(url,body,extra={})=>fetch(root+url,{method:'POST',headers:{...headers,...extra},body})
  const file=new FormData()
  file.set('plan',original)
  assert.equal((await get(path(sale.unitId)+'/original',{Cookie:''})).status,401)
  assert.equal((await post(path(sale.unitId),file,{Origin:'https://otra.example'})).status,403)
  for(const id of [sale.id,hidden.unitId,individual.unitId,'INVENTED']){
    assert.equal((await get(path(id))).status,404)
    assert.equal((await post(path(id),file)).status,404)
  }
  const before=readFileSync(join(dataDir,'portfolio.json'))
  const form=new FormData()
  form.set('action',JSON.stringify({...project,project:'Otra torre'}))
  form.set('groups','[[0],[1]]')
  form.set('plan0',original)
  form.set('plan1',new Blob(['imagen dañada'],{type:'image/png'}))
  assert.equal((await post('/api/properties/files',form)).status,400)
  form.set('plan1',original)
  form.set('groups','[[0],[0]]')
  assert.equal((await post('/api/properties/files',form)).status,400)
  assert.deepEqual(readFileSync(join(dataDir,'portfolio.json')),before)
  assert.ok(!readdirSync(dataDir).includes('project-files'))
  assert.equal((await post(path(sale.unitId),file)).status,204)
  assert.equal((await get(path(sale.unitId)+'/original')).status,200)
  await fetch(root+path(sale.unitId),{method:'DELETE',headers})
  assert.equal((await post(path(sale.unitId),file,{'If-None-Match':'*'})).status,204)
  assert.equal((await get(path(sale.unitId))).status,204)
})
