import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createCheckout, reconcile, baskets } from '../checkout/index.js'
import { calendarDate, rosenSlots, amount, regionName } from '../checkout/delivery.js'
import { locationOf, extractDelivery, fillDestination } from '../checkout/address.js'
import { listings } from '../market/catalog.js'
import { districts } from '../market/locality.js'

const now='2026-12-15'
const address={street:'Calle de prueba',number:'101'}
const place={...address,district:'Ñuñoa'}
const summary='Calle de Prueba 101, Ñuñoa\nEntrega el 26 de diciembre\nCosto de envío\n$ 7.990\nSubtotal $250.000'
const read=blocks=>extractDelivery(blocks,place,now)

test('lee solo una tarifa de domicilio para la calle, número y comuna correctos',()=>{
  assert.deepEqual(read([summary,summary]),{date:'2026-12-26',cost:7990})
  assert.deepEqual(read([summary.replace('26 de diciembre','26/12/2026').replace('$ 7.990','Gratis')]),{date:'2026-12-26',cost:0})
  for(const change of ['1010','101B','102']) assert.equal(read([summary.replace('101',change)]),null)
  for(const value of ['Santiago','Providencia']) assert.equal(read([summary.replace('Ñuñoa',value)]),null)
  assert.equal(read([summary,summary.replace('7.990','6.990')]),null)
  assert.equal(read([summary.replace('26 de diciembre','26 al 27 de diciembre')]),null)
  assert.equal(read([summary.replace('26 de diciembre','entre el 26 y el 27 de diciembre')]),null)
  for(const label of ['Retiro','Precio desde $500','No disponible','Envío gratis','Llega el 25 dic.','Sin stock'])
    assert.equal(read([summary+'\n'+label]),null,label)
  assert.equal(read([summary.replace('$ 7.990','')]),null)
  assert.equal(read([summary.replace('$ 7.990','$ 7,99')]),null)
})
test('dirección mínima y origen del comercio antes de mirar campos',async()=>{
  assert.deepEqual(locationOf({...address,district:'Otra',email:'x'},'Ñuñoa'),place)
  for(const data of [undefined,{street:'test@email.cl',number:'9'}, {...address,number:'-20'}])
    assert.throws(()=>locationOf(data,'Ñuñoa'),/calle/)
  for(const url of ['https://www.ikea.com.ejemplo.invalid/checkout','https://www.ikea.com/cl/es/','https://www.rosen.cl/checkout/cart/','http://www.ikea.com/checkout/'])
    await assert.rejects(fillDestination({url:()=>url},'IKEA Chile',place),/dirección/)
})
test('vigencia de tarifas y fechas en el calendario de Santiago',()=>{
  assert.equal(districts.length,346)
  assert.ok(districts.every(regionName))
  assert.equal(regionName('Ñuñoa'),'Metropolitana')
  assert.equal(calendarDate('2 de ene.',now),'2027-01-02')
  assert.equal(calendarDate('Llega mañana','2026-12-31'),'2027-01-01')
  for(const value of ['30 de febrero','13 de diciembre','12/11/2026','2 de julio de 2027','pasado mañana','por la mañana','hoy y mañana'])
    assert.equal(calendarDate(value,now),null,value)
  assert.equal(amount('$9.990 $2.990'),null)
  const body='Días y franjas horarias disponibles\nRecibirás en ÑUÑOA\n26 de Diciembre\n$19.990\n27 de Diciembre\nNo disponible\n28 de Diciembre\n$21.000\n*Esta tabla'
  assert.deepEqual(rosenSlots(body,'Ñuñoa',now),[{date:'2026-12-26',cost:19990},{date:'2026-12-28',cost:21000}])
  assert.deepEqual(rosenSlots(body,'Macul',now),[])
})
test('el carro exige códigos y cantidades exactos y avisa si varía el subtotal',()=>{
  const lines=[{sku:'A',qty:2,subtotal:8000},{sku:'B',qty:1,subtotal:1000}]
  const result=(quantities,subtotal=9000)=>reconcile(lines,{quantities,subtotal})
  for(const quantities of [{A:1,B:1},{A:2},{A:2,C:1},{A:2,B:1,C:1}]) {
    assert.equal(result(quantities).exact,false)
    assert.equal(result(quantities).subtotal,null)
  }
  assert.equal(result({A:2,B:1}).phase,'ready')
  assert.equal(result({A:2,B:1},0).phase,'review')
  assert.equal(result({A:2,B:1},8990).phase,'changed')
})

const item=listings.find(i=>i.sku==='004.572.35')
const sku=item.sku, supplier=item.supplier, subtotal=item.price*2
function prepared() {
  return {id:'CARRO123',version:3,market:true,settings:{district:'Ñuñoa'},
    prepared:{version:3,orders:[{skus:[sku],supplier}]},catalog:[{...item,status:'listed'}],
    quote:{lines:[{sku,qty:2,subtotal}]}}
}
test('requiere preparación vigente y excluye compras registradas o referencias incompletas',()=>{
  assert.throws(()=>baskets({}),/prepara/)
  const s=prepared()
  assert.equal(baskets(s).get(supplier)[0].seller,item.seller)
  s.quote.lines[0].qty=1
  assert.throws(()=>baskets(s),/ficha/)
  s.prepared.orders[0].reference='test'
  assert.equal(baskets(s).size,0)
})
test('doble clic, recuperación privada, expiración del despacho y aislamiento por versión',async()=>{
  let opened=0,calls=0,params
  const page=Object.assign(new EventEmitter(),{isClosed:()=>false,setDefaultTimeout(){},setDefaultNavigationTimeout(){}})
  const launch=async()=>Object.assign(new EventEmitter(),{
    async newContext(){return {newPage:async()=>page}},async close(){},
  })
  const connector=createCheckout({launch,configured:()=>true,connectors:new Map([[supplier,async()=>{
    opened++
    return {quantities:{[sku]:2},subtotal}
  }]]),quote:async (...args)=>{
    calls++
    params=args
    return {subtotal,cost:8000,date:'2026-12-28',expiresAt:new Date(Date.now()+(calls===1?50000:-1)).toISOString()}
  }})
  const state=prepared(),owner=crypto.randomUUID()
  const act=(op,values={})=>connector.request(state,{op,supplier,owner,version:3,...values})
  await assert.rejects(act('start',{version:2}),/cambió/)
  await Promise.all([act('start'),act('start')])
  assert.equal(opened,1)
  assert.equal(calls,0)
  await assert.rejects(act('status',{owner:crypto.randomUUID()}),/otra pestaña/)
  await assert.rejects(act('quote',{address}),/Autoriza/)
  assert.equal(calls,0)
  const response=await act('quote',{shareAddress:true,address:{...address,district:'otra',tel:'x'}})
  assert.equal(response.entries[0].addressQuote.cost,8000)
  assert.equal(params[0],supplier)
  assert.equal(params[1][0].qty,2)
  assert.deepEqual(params[2],place)
  assert.doesNotMatch(JSON.stringify([state,response,await act('status')]),/Calle de prueba/)
  assert.equal((await act('quote',{address,shareAddress:true})).entries[0].addressQuote,null)
  state.prepared.orders[0].reference='test'
  await assert.rejects(act('quote',{address}),/registrada/)
  await connector.close()
})

test('dejar el domicilio en el carrito requiere un permiso distinto y cotejar la dirección con la tienda',async()=>{
  const item=listings.find(p=>p.sku==='856904418')
  const {sku,supplier,price}=item
  const page=Object.assign(new EventEmitter(),{isClosed:()=>false,setDefaultTimeout(){},setDefaultNavigationTimeout(){}})
  const launch=async()=>Object.assign(new EventEmitter(),{
    async newContext(){return {newPage:async()=>page}},async close(){},
  })
  const owner=crypto.randomUUID()
  const state={...prepared(),catalog:[{...item,status:'listed'}],prepared:{version:3,orders:[{skus:[sku],supplier}]},
    quote:{lines:[{sku,qty:1,subtotal:price}]}}
  let sends=0
  const connection=createCheckout({launch,connectors:new Map([[supplier,async()=>({quantities:{[sku]:1},subtotal:price})]]),
    cartQuote:async(tab,name,lines,point)=>{
      sends++
      assert.equal(tab,page)
      assert.equal(name,supplier)
      assert.equal(point.number,'3550')
      assert.equal(lines[0].sku,sku)
      return {source:'store',inCart:true,stockVerified:true,subtotal:price,addressMatched:sends>1,
        selected:{date:'2026-12-17',cost:6955},cost:7950,date:'2026-12-16'}
    }})
  const act=(op,patch={})=>connection.request(state,{op,owner,version:3,supplier,...patch})
  const address={street:'Av. Irarrázaval',number:'3550',lat:-33.45423000799997,lon:-70.59367000799995,source:'public',confirmed:true}
  await act('start')
  await assert.rejects(act('attach',{address,shareAddress:true}),/dejar la dirección/)
  await assert.rejects(act('attach',{address:{...address,confirmed:false},keepAddress:true}),/Confirma/)
  await assert.rejects(act('attach',{address:{...address,lon:-70.9},keepAddress:true}),/municipio/)
  assert.equal(sends,0)
  await assert.rejects(act('attach',{address,keepAddress:true}),/tarifa/)
  const result=await act('attach',{address,keepAddress:true})
  assert.equal(result.entries[0].addressQuote.cost,6955)
  assert.doesNotMatch(JSON.stringify(result),/3550|Irarrázaval|33\.45423/)
  await connection.close()
})
