import test from 'node:test'
import assert from 'node:assert/strict'
import { listings } from '../market/catalog.js'
import { assess, selection, evaluate } from '../market/quote.js'
import { classify, investigate, priority, createDistrictCache } from '../checkout/logistics.js'
import { createDeliveryService } from '../checkout/service.js'
import { interpret } from '../agent/index.js'
import { requestsShipping } from '../agent/shipping.js'

// Fechas de prueba independientes del reloj y de las tiendas. Los precios,
// dimensiones, restricciones y selección salen del cotizador de HABITA.
const day='2026-12-15'
const window={keys:'2026-12-17',deadline:'2026-12-21'}
const late={date:'2026-12-26',cost:19990}
const early={date:'2026-12-16',cost:4950}
const timely={date:'2026-12-19',cost:19990}
const bed='16015895', alternate='16023401', fridge='856904418'
const address={street:'Av. Irarrázaval',number:'3550',district:'Ñuñoa',lat:-33.45423000799997,
  lon:-70.59367000799995,source:'public',confirmed:true}

test.beforeEach(t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse(day+'T15:00:00Z')})
})

test('el calendario comparte lecturas idénticas sin prolongar sus cinco minutos ni mezclar comunas',async t=>{
  const calendar=createDistrictCache()
  let reads=0
  const line={supplier:'Rosen Chile',sku:bed,qty:1,subtotal:449990}
  const read=async()=>{reads++;return {options:[late]}}
  const [a,b]=await Promise.all([calendar(line,'Ñuñoa',read),calendar(line,'Ñuñoa',read)])
  assert.equal(reads,1)
  assert.deepEqual(a,b)
  assert.equal(Date.parse(a.checkedAt),Date.now())
  assert.equal(Date.parse(a.expiresAt),Date.now()+300000)
  t.mock.timers.tick(299999)
  assert.deepEqual(await calendar(line,'Ñuñoa',read),a)
  assert.equal(reads,1)
  await calendar(line,'Macul',read)
  await calendar({...line,qty:2},'Ñuñoa',read)
  await calendar({...line,sku:alternate},'Ñuñoa',read)
  await calendar({...line,subtotal:1},'Ñuñoa',read)
  assert.equal(reads,5)
  t.mock.timers.tick(1)
  await assert.rejects(calendar(line,'Ñuñoa',async()=>{throw Error('sin respuesta')}))
  assert.equal(await calendar(line,'Ñuñoa',async()=>null),null)
  assert.equal(await calendar(line,'Ñuñoa',async()=>({...late,expiresAt:a.expiresAt})),null)
  const next=await calendar(line,'Ñuñoa',read)
  assert.equal(reads,6)
  assert.notEqual(a.checkedAt,next.checkedAt)
})

function proposal(patch={}) {
  const settings={style:'natural',priority:'style',district:'Ñuñoa',work:false,locks:[],budget:3000000,
    ...window,...patch}
  const catalog=assess(listings,settings,day)
  settings.choices={...selection(catalog,{...settings,locks:[]}),bed,fridge,...patch.choices}
  return {version:4,today:day,configured:true,...evaluate(settings,catalog)}
}

function readers(overrides={}) {
  return {
    reader:async items=>new Map(items.map(item=>[item.sku,{availability:'listed',price:item.price,...overrides[item.sku]}])),
    checks:{lookup:async line=>line.sku===alternate?timely:late,close:async()=>{}},
    configured:()=>false,
  }
}

test('elige una fecha válida entre las llaves y el plazo, y desempata por costo',()=>{
  const item=proposal().catalog.find(i=>i.sku===bed)
  const offer=zone=>classify(item,1,window,{zone})
  const result=offer({options:[late,early,timely,{...timely,cost:0},{date:window.keys,cost:-1}]})
  assert.equal(result.date,timely.date)
  assert.equal(result.cost,0)
  const express=offer({options:[timely,{date:window.deadline,cost:5900}]})
  assert.deepEqual(express.economy,{date:window.deadline,cost:5900})
  assert.equal(result.scope,'district')
  assert.equal(result.status,'onTime')
  for(const date of [window.keys,window.deadline]) assert.equal(offer({date,cost:1}).status,'onTime')
  assert.equal(offer(early).status,'early')
  assert.equal(offer(late).status,'late')
  assert.equal(offer({...timely,expiresAt:day+'T14:59:59Z'}).status,'unknown')
  assert.equal(offer({date:'2026-12-14',cost:0}).status,'unknown')
  assert.equal(offer({date:timely.date}).status,'unknown')
})

test('la dirección pesa más que la comuna y la venta web no confirma stock local',()=>{
  const item=proposal().catalog.find(i=>i.sku===fridge)
  const offer=address=>classify(item,1,window,{address,zone:timely})
  const denied=offer({unavailable:true,reason:'delivery'})
  assert.equal(denied.status,'coverage')
  assert.equal(denied.scope,'address')
  assert.equal(denied.stock,'online')
  assert.equal(denied.date,undefined)
  assert.deepEqual(denied.districtReference,timely)
  assert.equal(offer({conflict:true,...timely}).status,'conflict')
  assert.equal(offer({...timely,subtotal:item.price+1}).status,'price')
  const local=offer({...timely,stockVerified:true})
  assert.equal(local.stock,'destination')
  assert.ok(priority(local)<priority(offer(timely)))
  assert.ok(priority(offer(timely))<priority(offer(undefined)))
  assert.equal(offer({...timely,stockVerified:true,expiresAt:day}).scope,'district')
  assert.equal(classify({...item,maxUnits:1},2,window,{address:timely}).status,'stock')
  assert.equal(classify({...item,status:'unknown'},1,window,{address:timely}).stock,'unknown')
})

test('una cama atrasada dispara una segunda lectura y compara todas las alternativas sin cambiar la propuesta',async()=>{
  const state=proposal()
  const before=structuredClone(state)
  const calls=[],steps=[]
  const deps=readers()
  const read=deps.reader
  deps.reader=items=>{calls.push(items.map(i=>i.sku));return read(items)}
  const report=await investigate(state,{kind:'bed',progress:step=>steps.push(step)},deps)
  assert.equal(calls.length,2)
  assert.deepEqual(calls[0],[bed])
  assert.deepEqual(calls[1].sort(),state.alternatives.bed.map(i=>i.sku).sort())
  assert.ok(steps.includes('options'))
  const [row]=report.rows
  assert.equal(row.status,'late')
  assert.equal(row.tried,2)
  assert.equal(row.options[0].sku,alternate)
  assert.equal(row.options[0].status,'onTime')
  assert.equal(row.options[0].scope,'district')
  assert.equal(row.options[0].total,state.quote.total-row.subtotal+row.options[0].subtotal)
  assert.deepEqual(report.changes,{bed:alternate})
  assert.deepEqual(state,before)
})

test('stock insuficiente, precios nuevos o calendarios no disponibles nunca cuentan como reemplazos a tiempo',async()=>{
  const state=proposal()
  for(const [status,change] of [['stock',{availability:'sold'}],['price',{price:1234}],['stock',{maxUnits:0}]]){
    const result=await investigate(state,{kind:'bed'},readers({[alternate]:change}))
    assert.equal(result.rows[0].options.find(i=>i.sku===alternate).status,status)
    assert.deepEqual(result.changes,{})
  }
  const deps=readers()
  deps.checks.lookup=async()=>{throw new Error('Servicio interrumpido')}
  const result=await investigate(state,{kind:'bed'},deps)
  assert.equal(result.rows[0].status,'unknown')
  assert.deepEqual(result.changes,{})
})

test('respeta piezas protegidas, presupuestos y compras registradas',async()=>{
  const affordable=proposal({choices:{bed:alternate}})
  const states=[proposal({locks:['bed']}),proposal({choices:{bed:alternate},budget:affordable.quote.total}),
    {...proposal(),prepared:{orders:[{reference:'registrada'}]}}]
  for(const state of states) {
    const deps=readers()
    deps.checks.lookup=async()=>late
    const result=await investigate(state,{kind:'bed'},deps)
    assert.equal(result.rows[0].status,'late')
    assert.equal(result.rows[0].tried,0)
    assert.deepEqual(result.changes,{})
  }
})

test('solo el canal elegido recibe el domicilio, incluso al buscar alternativas de otros proveedores',async()=>{
  const received=[]
  const deps=readers()
  deps.configured=supplier=>supplier!=='Mademsa'
  deps.partner=async supplier=>{received.push(supplier);return timely}
  deps.direct=async(supplier,lines,place)=>{
    received.push([supplier,lines[0].sku,place])
    return {unavailable:true,reason:'delivery'}
  }
  deps.regional=async()=>timely
  const result=await investigate(proposal(),{kind:'fridge',place:address,stores:['Mademsa']},deps)
  assert.deepEqual(received,[['Mademsa',fridge,address],['Mademsa','856904420',address]])
  assert.equal(result.rows[0].status,'coverage')
  assert.equal(result.rows[0].districtReference.date,timely.date)
  assert.ok(result.rows[0].tried>0)
  assert.ok(result.rows[0].options.every(o=>o.supplier==='Mademsa'?o.status==='coverage':o.scope==='district'))
  assert.deepEqual(result.changes,{})
  assert.doesNotMatch(JSON.stringify(result),/Irarrázaval|3550|-33\.45423/)
})

test('el servicio requiere confirmación y tienda, y el resultado solo se consume una vez en su sesión y versión',async()=>{
  const state=proposal()
  const seen=[]
  const deliver=createDeliveryService({get:()=>state},{receipts:()=>[]},async(_state,args)=>{
    seen.push(args.place)
    return {rows:[]}
  })
  const start={op:'start',version:state.version,kind:'fridge',address,stores:['Mademsa'],shareAddress:true}
  for(const patch of [{shareAddress:false},{stores:[]},{stores:['Otra']},{address:null},{address:{...address,confirmed:false}},
    {address:{...address,source:'manual',lat:-30}},{version:3}]){
    await assert.rejects(deliver('A',{...start,...patch}),e=>[400,409].includes(e.status))
  }
  assert.equal(seen.length,0)
  const response=await deliver('A',start)
  assert.equal(seen[0].street,address.street)
  assert.doesNotMatch(JSON.stringify(response),/Irarrázaval|-33\.45423/)
  const status={op:'status',version:state.version,token:response.token}
  await assert.rejects(deliver('B',status),{status:410})
  await assert.rejects(deliver('A',{...status,version:8}),{status:410})
  assert.deepEqual(await deliver('A',status),{result:{rows:[]}})
  await assert.rejects(deliver('A',status),{status:410})
  const {token}=await deliver('A',start)
  state.version++
  await assert.rejects(deliver('A',{...status,token}),{status:409})
})

test('el chat informa sin cambiar la cama y solo propone el cambio solicitado dentro del borrador',async()=>{
  const state=proposal()
  const before=structuredClone(state)
  const preview=patch=>proposal({...patch,choices:{...state.settings.choices,...patch.choices}})
  const inspect=(draft,kind)=>investigate(draft,{kind},readers())
  const ask=text=>interpret(text,state,'local',preview,[],inspect)
  assert.ok(!requestsShipping('No busques otra cama aunque llegue tarde'))
  for(const text of ['¿Cuándo llega la cama?','¿Hay otra cama que llegue a tiempo?','Solo quiero saber si la cama llega a tiempo, sin cambiar nada']){
    const answer=await ask(text)
    assert.ok(answer.logistics)
    assert.equal(answer.focus,'bed')
    assert.equal(answer.patch.choices,undefined)
    assert.match(answer.message,/fuera del plazo/)
    assert.match(answer.message,/Pratta/)
    assert.match(answer.message,/comuna/)
  }
  const result=await ask('Si la cama no llega para el 21 de diciembre, busca otra que llegue a tiempo')
  assert.equal(result.patch.deadline,window.deadline)
  assert.deepEqual(result.patch.choices,{bed:alternate})
  assert.match(result.message,/150 × 190 cm/)
  assert.match(result.message,/10 cm más corta/)
  assert.equal(result.comparison.from.date,late.date)
  assert.equal(result.comparison.to.date,timely.date)
  assert.equal(result.comparison.to.cost,timely.cost)
  assert.equal(result.comparison.deadline,window.deadline)
  assert.equal(result.comparison.district,'Ñuñoa')
  assert.equal((await ask('¿Llega a tiempo el estilo Nórdico?')).patch.style,'nordic')
  assert.equal((await ask('Si la cama no llega antes del 19 de diciembre, busca otra')).patch.choices,undefined)
  assert.deepEqual(state,before)
})

test('si se acaba el cupo temprano, solo el comprador puede mover el plazo y cambiar el modelo',async()=>{
  const state=proposal()
  const preview=patch=>proposal({...patch,choices:{...state.settings.choices,...patch.choices}})
  const clients=readers()
  clients.checks.lookup=async()=>late
  const inspect=(draft,kind)=>investigate(draft,{kind},clients)
  const result=await interpret('Si la cama no llega para el 21 de diciembre, busca otra',state,'local',preview,[],inspect)
  assert.equal(result.comparison,undefined)
  assert.equal(result.patch.choices,undefined)
  assert.equal(result.patch.deadline,window.deadline)
  assert.equal(result.delay.days,5)
  assert.equal(result.delay.to.date,late.date)
  assert.equal(result.delay.sku,alternate)
  assert.equal(result.delay.original,bed)
  assert.equal(result.delay.version,state.version)
  assert.match(result.message,/Se mantiene tu plazo/)
  assert.equal((await interpret('¿Cuándo llega la cama?',state,'local',preview,[],inspect)).delay,undefined)
})

test('la tarifa del carrito completo no se atribuye a cada pieza y el recibo no se usa para otra cama',async()=>{
  const state=proposal()
  const supplier=state.catalog.find(i=>i.sku===bed).supplier
  const expiresAt=new Date(Date.now()+60000).toISOString()
  const addressQuote={...late,source:'partner',expiresAt}
  const receipt={supplier,lines:[{sku:bed,qty:1},{sku:'otra línea',qty:1}],addressQuote}
  const seen=[]
  const deps=readers()
  const lookup=deps.checks.lookup
  deps.checks.lookup=async line=>{seen.push(line.sku);return lookup(line)}
  const report=await investigate(state,{kind:'bed',receipts:[receipt]},deps)
  const [row]=report.rows
  assert.equal(row.groupOnly,true)
  assert.equal(report.expiresAt,expiresAt)
  assert.equal(row.cost,undefined)
  assert.equal(row.date,late.date)
  assert.ok(!seen.includes(bed))
  assert.ok(seen.includes(alternate))
  assert.equal(report.changes.bed,alternate)
  receipt.lines.pop()
  const single=await investigate(state,{kind:'bed',receipts:[receipt]},deps)
  assert.equal(single.rows[0].cost,late.cost)
  assert.equal(single.expiresAt,expiresAt)
})

test('no se puede leer una consulta cancelada aunque la tienda ya haya respondido',async()=>{
  const state=proposal()
  const deliver=createDeliveryService({get:()=>state},{receipts:()=>[]},async()=>({rows:[]}))
  const {token}=await deliver('A',{op:'start',version:state.version})
  await deliver('A',{op:'stop',version:state.version,token})
  await assert.rejects(deliver('A',{op:'status',version:state.version,token}),{status:410})
})

test('el servicio impide consultas duplicadas y no propaga al cliente datos de un error de tienda',async()=>{
  const state=proposal()
  let fail
  const pending=new Promise((resolve,reject)=>{fail=reject})
  const deliver=createDeliveryService({get:()=>state},{receipts:()=>[]},(_state,{progress})=>{
    progress('products',1,2)
    return pending
  })
  const start={op:'start',version:state.version,kind:'fridge',address,stores:['Mademsa'],shareAddress:true}
  const {token}=await deliver('A',start)
  const status={op:'status',version:state.version,token}
  assert.deepEqual((await deliver('A',status)).progress,{step:'products',done:1,total:2})
  await assert.rejects(deliver('A',start),{status:429})
  fail(new Error(JSON.stringify(address)))
  await new Promise(resolve=>setImmediate(resolve))
  await assert.rejects(deliver('A',status),e=>e.status===422 && !e.message.includes(address.street))
  await assert.rejects(deliver('A',status),{status:410})
})

test('una respuesta de comercio autorizado puede confirmar stock y fecha del reemplazo para el mismo domicilio',async()=>{
  const state=proposal()
  const calls=[]
  const deps=readers()
  deps.configured=supplier=>supplier==='Rosen Chile'
  deps.partner=async(supplier,[line],place)=>{
    calls.push([supplier,line.sku,place])
    if(line.sku===bed)return {source:'partner',unavailable:true,skus:[bed]}
    return {source:'partner',...(line.sku===alternate?timely:late),subtotal:line.subtotal}
  }
  const result=await investigate(state,{kind:'bed',stores:['Rosen Chile'],place:address},deps)
  assert.equal(calls.length,3)
  assert.ok(calls.every(([supplier,,place])=>supplier==='Rosen Chile' && place===address))
  const [row]=result.rows
  assert.equal(row.stock,'missing')
  assert.equal(row.options[0].scope,'address')
  assert.equal(row.options[0].stock,'destination')
  assert.equal(row.options[0].sku,alternate)
  assert.equal(result.changes.bed,alternate)
  assert.doesNotMatch(JSON.stringify(result),/Irarrázaval|-33\.45423/)
})

test('si falla la revisión de productos, siempre se cierra el lector de calendarios',async()=>{
  let closed=false
  const deps=readers()
  deps.reader=async()=>{throw new Error('Consulta interrumpida')}
  deps.checks.close=async()=>{closed=true}
  await assert.rejects(investigate(proposal(),{kind:'bed'},deps),/interrumpida/)
  assert.equal(closed,true)
})

test('la comparación por domicilio distingue carritos actuales, cambios pendientes y horarios incompatibles',async()=>{
  const state=proposal({choices:{washer:'856904276'}})
  const deps=readers()
  const first={date:window.keys,cost:7950}, second={date:window.deadline,cost:6955}
  const seen=[]
  deps.direct=async(supplier,[item],place)=>{
    seen.push([supplier,item.sku])
    assert.deepEqual(place,address)
    const options=item.kind==='fridge'?[first,second]:[{...first,cost:6490},{...second,cost:6990}]
    return {source:'store',stockVerified:true,addressMatched:true,tariffBasis:'district',
      subtotal:item.subtotal,options,selected:options[1],checkedAt:new Date().toISOString()}
  }
  deps.checks.lookup=async()=>{throw new Error('No consultar otras tiendas en la revisión rápida')}
  const args={kind:'appliances',place:address,stores:['Mademsa','Electrolux']}
  const report=await investigate(state,args,deps)
  assert.equal(seen.length,4)
  assert.equal(report.rows.length,2)
  assert.deepEqual(report.changes,{})
  const subtotal=listings.find(p=>p.sku===fridge).price+listings.find(p=>p.sku==='856904276').price
  assert.deepEqual(report.joint,{date:first.date,shipping:14440,total:subtotal+14440,
    economy:{date:second.date,shipping:13945,total:subtotal+13945}})
  const {jointDelivery}=await import('../checkout/logistics.js')
  const [a,b]=report.rows
  assert.equal(a.delivered,a.subtotal+first.cost)
  assert.equal(jointDelivery([a,{...b,supplier:a.supplier}],window),null)
  assert.equal(jointDelivery([a,{...b,calendar:[timely]}],window),null)
  assert.equal(jointDelivery([a,{...b,stock:'online'}],window),null)
  assert.equal(jointDelivery([a,{...b,expiresAt:day}],window),null)
  seen.length=0
  const only=await investigate(state,{...args,stores:['Electrolux']},deps)
  assert.equal(only.rows.length,1)
  assert.equal(only.joint,null)
  assert.deepEqual(seen.map(([store])=>store),['Electrolux','Electrolux'])
  assert.doesNotMatch(JSON.stringify(report),/3550|Irarrázaval|33\.45423|70\.59367|orderFormId/)
})

test('al faltar el despacho original solo recomienda el reemplazo domiciliario confirmado',async()=>{
  const state=proposal()
  const deps=readers()
  deps.direct=async(supplier,[line])=>line.sku===fridge?{unavailable:true,reason:'delivery'}:{
    ...timely,source:'store',addressMatched:true,stockVerified:true,tariffBasis:'district',
    subtotal:line.subtotal,options:[timely],checkedAt:new Date().toISOString()}
  const report=await investigate(state,{kind:'appliances',place:address,stores:['Mademsa']},deps)
  assert.equal(report.rows[0].status,'coverage')
  assert.equal(report.rows[0].options[0].stock,'destination')
  assert.equal(report.changes.fridge,'856904420')
  assert.equal(state.settings.choices.fridge,fridge)
  state.settings.locks.push('fridge')
  const locked=await investigate(state,{kind:'appliances',place:address,stores:['Mademsa']},deps)
  assert.deepEqual(locked.changes,{})
  assert.equal(locked.rows[0].tried,0)
})
