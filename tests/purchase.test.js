import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMarketStore } from '../market/store.js'
import { interpret } from '../agent/index.js'
import { copyRequest, ordersPanel } from '../public/procurement.js'

const code='CLIENT01'
const clock=()=> '2026-12-15'
const checkedAt = '2026-12-15T16:00:00Z'
function setup(change=()=>({}),day=clock) {
  const dir=mkdtempSync(join(tmpdir(),'habita-purchase-'))
  const reader=async items=>new Map(await Promise.all(items.map(async item=>[item.sku,{
    price:item.price, availability:'listed', checkedAt, validUntil:clock(), ...await change(item),
  }])))
  const store=createMarketStore(dir,reader,day)
  const act=(type,values={})=>store.act(code,{type,version:store.get(code).version,...values})
  const create=(patch={})=>act('configure',{patch})
  return {store,reader,dir,act,create}
}

test('el flujo comercial rechaza cambios de inventario ficticios y autorizaciones antiguas',async()=>{
  const {act,create,store}=setup()
  await assert.rejects(act('prepare'),/presupuesto/)
  const state=await create()
  for(const type of ['stock','delay','approve']) await assert.rejects(act(type),/desconocida/)
  await assert.rejects(create({choices:{sofa:'SOFA-1'}}),/modelo/)
  await assert.rejects(create({district:'<desconocido>'}),/requisitos/)
  await assert.rejects(create({url:'https://example.com'}),/desconocido/)
  assert.deepEqual(store.get(code),state)
})

test('cambiar el sofá con precio de referencia guarda el subtotal sin consultar tiendas ni habilitar un pedido',async()=>{
  let reads=0
  const {act,create,store}=setup(()=>{
    reads++
    return {availability:'unknown',error:'Sin conexión con la tienda'}
  },()=> '2099-01-01')
  const initial=await create()
  const next=initial.alternatives.sofa.find(a=>a.feasible)
  const saved=await create({choices:{sofa:next.sku}})
  assert.equal(reads,0)
  assert.equal(store.get(code).settings.choices.sofa,next.sku)
  assert.equal(saved.quote.total,next.total)
  assert.ok(saved.quote.unverified)
  assert.match(ordersPanel(saved),/Precios de referencia/)
  assert.doesNotMatch(ordersPanel(saved),/Precio vencido/)
  const attempt=await act('prepare')
  assert.ok(reads>0)
  assert.equal(attempt.prepared,null)
  assert.match(ordersPanel(attempt),/Sin conexión con la tienda/)
})

test('un cambio de precio incluso favorable impide preparar la versión anterior',async()=>{
  const {act,create,store}=setup(p=>p.kind==='chair'?{price:p.price-1000}:{})
  const initial=await create()
  const revised=await act('prepare')
  assert.equal(revised.prepared,null)
  assert.match(revised.notice,/precio/)
  assert.equal(revised.quote.total,initial.quote.total-2000)
  await assert.rejects(store.act(code,{type:'prepare',version:initial.version}),/Cambió/)
  const ready=await act('prepare')
  assert.ok(ready.prepared)
  assert.equal(ready.prepared.version,ready.version)
  assert.equal(ready.quote.total,revised.quote.total)
  assert.ok(ready.prepared.orders.every(o=>o.reference===''))
  await assert.rejects(act('prepare'),/preparado/)
  assert.equal((await act('reopen')).prepared,null)
})

test('una ficha no disponible o ilegible evita la preparación y conserva el último subtotal',async()=>{
  for (const availability of ['sold','unknown']) {
    const {create,act}=setup(p=>p.kind==='sofa'?{availability}:{})
    const initial=await create()
    const reviewed=await act('prepare')
    assert.ok(!reviewed.prepared)
    assert.equal(reviewed.quote.total,initial.quote.total)
    if (availability==='sold') {
      assert.ok(!reviewed.quote.feasible && reviewed.savings.choices.sofa)
      const accepted=await create({choices:reviewed.savings.choices})
      assert.ok(accepted.quote.feasible)
    } else assert.equal(reviewed.quote.unverified,1)
  }
})

test('otra sesión usa la última lectura pública sin heredar decisiones y verifica sus propios productos al preparar',async()=>{
  let calls=0
  const {act,create,store}=setup(p=>{
    calls++
    return {checkedAt:new Date(Date.parse(p.checkedAt)+60000).toISOString(),price:p.price+500}
  })
  await create({district:'Concepción',work:true})
  const updated=await act('refresh')
  assert.equal(calls,updated.catalog.length)
  const other=store.get('NEWCOMER')
  assert.equal(other.settings.district,'Ñuñoa')
  assert.equal(other.configured,false)
  assert.equal(other.settings.work,false)
  assert.deepEqual(other.catalog.map(i=>i.price),updated.catalog.map(i=>i.price))
  const chosen=await store.act('NEWCOMER',{type:'configure',patch:{},version:other.version})
  const prepared=await store.act('NEWCOMER',{type:'prepare',version:chosen.version})
  assert.ok(prepared.prepared)
  assert.equal(calls,updated.catalog.length+chosen.quote.lines.length)
  assert.equal(store.get(code).prepared,null)
})

test('excluir cada categoría mantiene las demás piezas, incluidas las cantidades duplicadas',async()=>{
  const {act,create}=setup()
  const start=await create({work:true})
  for(const line of start.quote.lines) {
    const blocked=await act('exclude',{sku:line.sku})
    assert.deepEqual(Object.keys(blocked.savings.choices),[line.kind])
    const accepted=await create({choices:blocked.savings.choices})
    assert.equal(accepted.quote.units,start.quote.units)
    assert.equal(accepted.quote.total,blocked.savings.total)
    assert.equal(accepted.quote.feasible,true)
    assert.equal((await act('undo')).quote.feasible,false)
    const restored=await act('restore',{sku:line.sku})
    assert.deepEqual(restored.quote,start.quote)
  }
})

test('un ajuste desde otra vista invalida una consulta en curso',async()=>{
  const gate=Promise.withResolvers()
  const {create,act,store}=setup(async()=>{await gate.promise;return {}})
  await create()
  const pending=act('prepare')
  const updated=await create({work:true})
  gate.resolve()
  await assert.rejects(pending,/Cambió/)
  assert.deepEqual(store.get(code),updated)
})

test('la referencia de compra proviene del comercio y queda registrada localmente sin enviarla',async()=>{
  const {create,act,store,dir,reader}=setup()
  await create()
  const state=await act('prepare')
  const group=state.prepared.orders[0]
  const message=copyRequest(state,0)
  assert.ok(message.includes(group.seller))
  for (const item of state.quote.lines) assert.equal(message.includes(item.sku),group.skus.includes(item.sku))
  assert.ok(!message.includes(state.id) && !message.includes('3.000.000'))
  await assert.rejects(act('reference',{index:0,reference:'<html>'}),/número/)
  const result=await act('reference',{index:0,reference:'ABC-7890'})
  assert.equal(result.prepared.orders[0].reference,'ABC-7890')
  assert.ok(ordersPanel(result).includes('ABC-7890'))
  assert.ok(!result.approved)
  assert.deepEqual(createMarketStore(dir,reader,clock).get(code),store.get(code))
  await assert.rejects(act('reopen'),/asociado/)
  await assert.rejects(create({work:true}),/preparado/)
})

test('descartar una pieza tiene alcance local y no altera la oferta ni el stock publicado',async()=>{
  const {create,act,store}=setup()
  const base=await create()
  const sku=base.settings.choices.sofa
  const result=await act('exclude',{sku})
  assert.equal(result.catalog.find(p=>p.sku===sku).availability,'listed')
  assert.equal(result.quote.feasible,false)
  assert.equal(store.get('ANOTHER1').settings.choices.sofa,sku)
  await assert.rejects(act('prepare'),/Revisa/)
  assert.deepEqual((await act('refresh')).excluded,[sku])
  assert.deepEqual(Object.keys(result.savings.choices),['sofa'])
  const updated=await create({choices:result.savings.choices})
  assert.ok(updated.quote.feasible)
  assert.notEqual(updated.settings.choices.sofa,sku)
  assert.deepEqual((await create({district:'Viña del Mar'})).excluded,[])
  const back=await create({district:base.settings.district})
  assert.notEqual(back.settings.choices.sofa,sku)
  assert.deepEqual((await act('restore',{sku})).excluded,[])
  assert.equal((await create({style:'natural'})).settings.choices.sofa,sku)
})

test('el total con despacho y armado requiere los importes explícitos de todos los vendedores',async()=>{
  const {create,act,store}=setup()
  await create()
  await assert.rejects(act('costs',{index:0,delivery:0,assembly:0}),/prepara/)
  const ready=await act('prepare')
  assert.doesNotMatch(ordersPanel(ready),/Total con servicios/)
  for (const delivery of [null,-1,0.01,'1000',undefined]) {
    await assert.rejects(act('costs',{index:0,delivery,assembly:0}),/dos costos/)
  }
  let total=ready.quote.total
  for (const index of ready.prepared.orders.keys()) {
    assert.doesNotMatch(ordersPanel(store.get(code)),/Total con servicios/)
    await act('costs',{index,delivery:index*10000,assembly:0})
    total+=index*10000
  }
  const final=store.get(code)
  assert.ok(ordersPanel(final).includes('Total con servicios</span><strong>$'+total.toLocaleString('es-CL')))
  assert.equal(final.quote.total,ready.quote.total)
  assert.equal((await act('reopen')).prepared,null)
})

test('el agente usa los mismos productos y distingue fecha objetivo de entrega confirmada',async()=>{
  const {store}=setup()
  const get=text=>interpret(text,store.get(code),'local',patch=>store.preview(code,patch))
  const style=await get('Estilo Arcilla y un escritorio en Las Condes')
  assert.deepEqual(style.patch,{style:'clay',work:true,district:'Las Condes'})
  assert.match(style.message,/por confirmar/)
  const sofa=await get('Quiero el sofá terracota')
  const selected=store.preview(code,sofa.patch)
  const target=selected.catalog.find(p=>p.sku===selected.settings.choices.sofa)
  assert.match(target.finish,/terracota/i)
  const local=await get('Prioriza cercanía en Ñuñoa')
  assert.equal(local.patch.priority,'near')
  assert.equal((await get('Entrega en San Pedro de la Paz, cerca de Concepción')).patch.district,'San Pedro de la Paz')
  assert.equal((await get('Prioriza la fabricación local')).patch.district,undefined)
  assert.equal((await get('Con retiro cercano y sofá canela para Navidad')).patch.district,undefined)
  assert.equal((await get('Retiro en Viña del Mar')).patch.district,'Viña del Mar')
  assert.equal(store.get(code).version,1)
})

test('la mesa solo presencial no oculta la rebaja de TV y se puede sustituir antes de preparar',async()=>{
  const {act,create,store}=setup(item=>{
    if(item.sku==='306.378.34')return {price:99990,availability:'unknown',error:'Solo en tienda física'}
    if(item.sku==='132106787')return {price:184990}
    return {}
  })
  const start=await create()
  const revised=await act('prepare')
  assert.equal(revised.prepared,null)
  assert.equal(revised.quote.total,start.quote.total-5000)
  assert.deepEqual(revised.settings,start.settings)
  const html=ordersPanel(revised)
  assert.match(html,/Cambió el precio.*189\.990.*184\.990.*Revisa el subtotal/)
  assert.equal(html.match(/Solo en tienda física/g).length,2)
  assert.match(html,/Mesa PINNTORP · Solo en tienda física/)
  assert.ok(html.includes('data-action="pick:dining"'))
  assert.equal((await act('prepare')).prepared,null)
  const choice=revised.alternatives.dining.find(a=>a.feasible)
  const other=await create({choices:{dining:choice.sku}})
  assert.equal(other.quote.total,choice.total)
  const ready=await act('prepare')
  assert.ok(ready.prepared)
  assert.equal(ready.quote.total,other.quote.total)
  assert.ok(!ready.prepared.orders.some(g=>g.skus.includes('306.378.34')))
  assert.deepEqual(store.get(code).prepared,ready.prepared)
})

test('una lectura incompleta, antigua o de otro vendedor nunca confirma el precio de referencia',async()=>{
  for(const [change,reason] of [
    [{price:undefined},'Precio no verificable'],
    [{price:0},'Precio no verificable'],
    [{price:100,checkedAt:undefined},'Precio vencido'],
    [{price:100,checkedAt:'2026-12-14T23:30:00Z'},'Precio vencido'],
    [{price:100,validUntil:'2026-12-14'},'Precio vencido'],
    [{price:100,seller:'Distinto'},'Revisar vendedor'],
    [{price:100,sku:'otra-variante'},'Código sin verificar'],
    [{price:100,maxUnits:'n/d'},'Disponibilidad sin confirmar'],
    [{availability:'unknown',error:'Sin conexión con la tienda'},'Sin conexión con la tienda'],
  ]) {
    let fail=true
    const {create,act}=setup(item=>item.kind==='sofa' && fail ? change : {})
    const initial=await create()
    const checked=await act('prepare')
    assert.equal(checked.prepared,null)
    assert.equal(checked.quote.total,initial.quote.total)
    assert.equal(checked.quote.unverified,1)
    assert.equal(checked.quote.lines.find(l=>l.kind==='sofa').error,reason)
    assert.ok(ordersPanel(checked).includes(reason))
    assert.ok(ordersPanel(checked).includes('data-action="refresh"'))
    fail=false
    const ready=await act('prepare')
    assert.ok(ready.prepared)
    assert.equal(ready.quote.unverified,0)
    assert.equal(ready.catalog.find(p=>p.sku===initial.settings.choices.sofa).seller,
      initial.catalog.find(p=>p.sku===initial.settings.choices.sofa).seller)
  }
})

test('un aumento por sobre el presupuesto exige revisión y mantiene los productos elegidos',async()=>{
  const {create,act}=setup(item=>item.kind==='tv'?{price:item.price+1000}:{})
  const base=await create()
  await create({budget:base.quote.total})
  const changed=await act('prepare')
  assert.match(changed.notice,/Revisa el subtotal/)
  assert.equal(changed.prepared,null)
  assert.equal(changed.quote.feasible,false)
  assert.deepEqual(changed.settings.choices,base.settings.choices)
  await assert.rejects(act('prepare'),/presupuesto/)
  await create({budget:changed.quote.total})
  const ready=await act('prepare')
  assert.ok(ready.prepared)
  assert.equal(ready.quote.total,base.quote.total+1000)
})
