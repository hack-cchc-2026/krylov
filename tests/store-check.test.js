// Respuestas en memoria para el contrato propuesto. El ensayo con carritos
// públicos reales está en store-check-live.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import {listings} from '../market/catalog.js'
import {assess,evaluate,selection} from '../market/quote.js'
import {storeRequest,storeOptions,checkStores} from '../checkout/store-check.js'
import {createDeliveryService} from '../checkout/service.js'
import {partnerQuote,partnerConfigured} from '../checkout/partner.js'

const day='2026-12-16'
const district='Ñuñoa'
const person={street:'Calle de ensayo',number:'3421',district,email:'dato@privado.invalid',lat:-33,lon:-70}
const names=['IKEA Chile','Rosen Chile','Sodimac']
const full={stores:names,address:person,shareAddress:true,temporaryCarts:false}
const expiresAt=new Date(day+'T15:02:00Z').toISOString()
const enabled=()=>true
function initial(patch={}){
  const settings={style:'natural',district,budget:3000000,locks:[],work:false,priority:'style',
    keys:'2026-12-17',deadline:'2026-12-21',...patch}
  const catalog=assess(listings,settings,'2026-12-15')
  settings.choices={...selection(catalog,settings),...patch.choices}
  return {configured:true,version:3,...evaluate(settings,catalog)}
}
const response=(lines,date='2026-12-19',cost=5000)=>({
  source:'partner',checkedAt:new Date().toISOString(),expiresAt,date,cost,
  subtotal:lines.reduce((total,l)=>total+l.subtotal,0)
})
const receipt=lines=>({localized:true,quantities:Object.fromEntries(lines.map(l=>[l.sku,l.qty])),
  subtotal:lines.reduce((total,l)=>total+l.subtotal,0)})
const anonymous={
  launch:async()=>({close:async()=>{}}),
  regional:async()=>({scope:'regional',baseFrom:7000,expiresAt}),
  visit:async(_,supplier,lines,district,observations)=>{
    if(supplier===names[1])observations.set(lines[0].sku,{delivery:{options:[{date:'2026-12-27',cost:19990}]}})
    if(supplier===names[2])observations.set(lines[0].sku,{delivery:{conflict:true}})
    return receipt(lines)
  }
}

test.beforeEach(t=>t.mock.timers.enable({apis:['Date'],now:Date.parse(day+'T15:00:00Z')}))

test('sin credencial no se solicita domicilio ni se atribuye stock al acceso de la unidad',async()=>{
  const state=initial(),before=structuredClone(state)
  const available=storeOptions(state,()=>false)
  assert.equal(available.length,3)
  assert.equal(available.reduce((n,g)=>n+g.units,0),13)
  assert.ok(available.every(g=>!g.exact))
  const request=storeRequest(state,{temporaryCarts:true},()=>false)
  const seen=[]
  const report=await checkStores(state,request,{...anonymous,progress:p=>seen.push(p)})
  assert.deepEqual(seen.map(p=>p.done),[0,1,2,3])
  assert.equal(report.stores[0].regional.baseFrom,7000)
  assert.equal(report.stores[1].district.cost,19990)
  assert.equal(report.stores[2].conflicts,1)
  assert.equal(report.total,null)
  assert.ok(report.stores.every(r=>r.scope==='cart' && r.subtotal===r.expected && r.status==='pending' && !r.date && !r.attempted))
  assert.deepEqual(state,before)
})

test('rechaza domicilio sin permiso, canal, comuna o selección coherente antes de contactar comercios',()=>{
  const state=initial()
  assert.throws(()=>storeRequest(state,full,()=>false))
  for(const patch of [{address:null},{shareAddress:false},{stores:[]},{stores:['Otra']},
    {stores:[names[0],names[0]]},{stores:[names[0]]},{address:{...person,district:'Providencia'}}])
    assert.throws(()=>storeRequest(state,{...full,...patch},enabled))
  assert.throws(()=>storeRequest({...state,prepared:{orders:[{reference:'P123'}]}},full,enabled))
})

test('una solicitud por portal coteja todos los vendedores, sin nombre, coordenadas, ni datos privados',async t=>{
  const state=initial({choices:{sofa:'132851667'}})
  const calls=[]
  for(const channel of ['IKEA','ROSEN','SODIMAC']){
    const url='HABITA_'+channel+'_QUOTE_URL',token='HABITA_'+channel+'_QUOTE_TOKEN'
    const saved=[process.env[url],process.env[token]]
    process.env[url]='https://example.invalid/'+channel
    process.env[token]='prueba-'+channel
    t.after(()=>[url,token].forEach((k,i)=>saved[i]===undefined?delete process.env[k]:process.env[k]=saved[i]))
  }
  const invoke=async(supplier,lines,place,_,options)=>partnerQuote(supplier,lines,place,async (url,init)=>{
    const body=JSON.parse(init.body)
    calls.push({url,body,supplier,token:init.headers.Authorization})
    const prices=new Map(lines.map(l=>[l.sku,l.subtotal]))
    return Response.json({...response(lines,supplier==='Sodimac'?'2026-12-21':'2026-12-18',supplier==='Rosen Chile'?0:8000),
      currency:'CLP',scope:'address',destinationMatched:true,reference:body.reference,status:'quoted',
      lines:body.lines.map(l=>({...l,subtotal:prices.get(l.sku),available:l.qty})).reverse()})
  },options)
  assert.ok(storeOptions(state).every(s=>s.exact))
  const report=await checkStores(state,storeRequest(state,full),{quote:invoke})
  assert.deepEqual(report.total,{shipping:16000,delivered:state.quote.total+16000,lastDate:'2026-12-21'})
  assert.equal(calls.length,3)
  assert.equal(new Set(calls.map(c=>c.body.reference)).size,3)
  assert.equal(new Set(calls.map(c=>c.token)).size,3)
  assert.ok(new Set(calls.find(c=>c.supplier==='Sodimac').body.lines.map(l=>l.seller)).size>=2)
  for(const {body} of calls){
    assert.deepEqual(body.destination,{street:person.street,number:person.number,district})
    for(const l of body.lines)assert.deepEqual(Object.keys(l).sort(),['qty','seller','sku'])
  }
  assert.doesNotMatch(JSON.stringify(report),/Calle de ensayo|3421|privado|prueba-|example.invalid/)
  assert.equal(report.expiresAt,expiresAt)
})

test('una sola autorización no se extiende al resto ni a la vía de invitado',async()=>{
  const state=initial()
  const chosen={...full,stores:['Rosen Chile'],temporaryCarts:true}
  const partners=[],guests=[]
  const transport={...anonymous,quote:async(supplier,lines,place)=>{
    partners.push(supplier)
    assert.deepEqual(Object.keys(place).sort(),['district','number','street'])
    return response(lines)
  },visit:async (...args)=>{
    guests.push(args[1])
    assert.equal(args[3],district)
    assert.doesNotMatch(JSON.stringify(args),/Calle de ensayo|privado.invalid/)
    return anonymous.visit(...args)
  }}
  const report=await checkStores(state,storeRequest(state,chosen,enabled),transport)
  assert.deepEqual(partners,['Rosen Chile'])
  assert.deepEqual(guests.sort(),['IKEA Chile','Sodimac'])
  assert.equal(report.total,null)
  assert.equal(report.stores.filter(r=>r.scope==='address').length,1)
})

test('una falta de stock, demora, cobro dudoso o error excluye el total sin borrar las otras respuestas',async()=>{
  const state=initial()
  for(const [status,patch] of [
    ['stock',{unavailable:true,shortfall:1,skus:['16015895']}],['late',{date:'2026-12-24'}],
    ['early',{date:day}],['price',{subtotal:1}],['price',{changed:true}],['error',{expiresAt:day}],
    ['error',{cost:-1}],['error',null]
  ]){
    const quote=async(supplier,lines)=>{
      if(supplier!=='Rosen Chile')return response(lines)
      if(!patch)throw Error('dato privado')
      return {...response(lines),...patch}
    }
    const {stores,total}=await checkStores(state,storeRequest(state,full,enabled),{quote})
    assert.equal(total,null)
    assert.deepEqual(stores.map(r=>r.status),['onTime',status,'onTime'])
    assert.doesNotMatch(JSON.stringify(stores),/dato privado/)
  }
})

test('los carritos incompletos, montos distintos y el resto de la propuesta impiden un total falso',async()=>{
  const state=initial()
  const {stores}=await checkStores(state,storeRequest(state,{temporaryCarts:true}),{...anonymous,
    visit:async(_,supplier,lines)=>{
      if(supplier===names[0])throw Error('no disponible')
      const cart=receipt(lines)
      if(supplier===names[1])cart.subtotal++
      else delete cart.quantities[lines[0].sku]
      return cart
    }})
  assert.deepEqual(stores.map(r=>r.status),['error','price','error'])
  assert.equal(stores[2].subtotal,null)
  const mixed=initial({choices:{fridge:'856904418'}})
  const report=await checkStores(mixed,storeRequest(mixed,full,enabled),{quote:async(_,lines)=>response(lines)})
  assert.ok(report.stores.every(r=>r.status==='onTime'))
  assert.equal(report.total,null)
})

test('detener, vencer o modificar la versión impide recuperar una verificación privada',async t=>{
  const state=initial()
  const service=createDeliveryService({get:()=>state},null,undefined,{configured:enabled,quote:async(_,lines)=>response(lines)})
  const start=()=>service('A',{version:state.version,op:'checkStores',...full})
  const query=token=>({op:'status',token,version:3})
  const settle=()=>new Promise(resolve=>setImmediate(resolve))
  const a=await start()
  await service('A',{...query(a.token),op:'stop'})
  await assert.rejects(service('A',query(a.token)),{status:410})
  const b=await start()
  await settle()
  await assert.rejects(service('B',query(b.token)),{status:410})
  const result=await service('A',query(b.token))
  assert.ok(result.result.total)
  await assert.rejects(service('A',query(b.token)),{status:410})
  const c=await start()
  await settle()
  t.mock.timers.tick(120001)
  await assert.rejects(service('A',query(c.token)),{status:410})
  const d=await start()
  state.version++
  await assert.rejects(service('A',query(d.token)),{status:409})
})

test('mantiene la cantidad parcial y bloquea una selección excluida',async()=>{
  const state=initial()
  const quote=async(supplier,lines)=>{
    const pair=lines.find(l=>l.qty===2)
    if(!pair)return response(lines)
    return {source:'partner',unavailable:true,skus:[pair.sku],shortfall:1,expiresAt}
  }
  const {stores,total}=await checkStores(state,storeRequest(state,full,enabled),{quote})
  const partial=stores.find(r=>r.status==='stock')
  assert.equal(partial.matched,partial.units-1)
  assert.equal(total,null)
  state.catalog.find(p=>p.sku===partial.missing[0]).status='excluded'
  assert.throws(()=>storeRequest(state,full,enabled),/Actualiza/)
})

test('un tiempo de espera repite solo la tienda afectada, sin domicilio ni datos de la sesión anterior',async()=>{
  const state=initial(),count=new Map()
  const {stores}=await checkStores(state,storeRequest(state,{temporaryCarts:true}),{...anonymous,
    visit:async(...args)=>{
      const [,supplier,lines,,info]=args
      count.set(supplier,(count.get(supplier)||0)+1)
      assert.equal(info.size,0)
      if(supplier==='Rosen Chile' && count.get(supplier)===1){
        info.set(lines[0].sku,{delivery:{conflict:true}})
        throw Object.assign(new Error('calendario'),{name:'TimeoutError'})
      }
      return anonymous.visit(...args)
    }})
  assert.deepEqual(names.map(s=>count.get(s)),[1,2,1])
  assert.equal(stores[1].district.cost,19990)
})
