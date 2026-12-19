import test from 'node:test'
import assert from 'node:assert/strict'
import {listings} from '../market/catalog.js'
import {products,stores,guestUnits,listing} from '../market/shops.js'
import {assess,selection,evaluate} from '../market/quote.js'
import {today,dayAfter} from '../engine/calendar.js'
import {directQuote} from '../checkout/direct.js'
import {guestOptions,guestRequest,quoteGuests} from '../checkout/guest-quotes.js'
import {createDeliveryService} from '../checkout/service.js'

const address={street:'Av. Irarrázaval',number:'3550',district:'Ñuñoa',confirmed:true,source:'public',
  lat:-33.45423000799997,lon:-70.59367000799995,email:'no-enviar@example.invalid'}
const action={address,shareAddress:true,skus:['65','856900045']}
const date=dayAfter(today(),2)
function proposal(){
  const settings={district:'Ñuñoa',style:'natural',locks:[],priority:'style',work:false,budget:3000000,keys:today(),deadline:date}
  const catalog=assess(listings,settings,'2026-12-15')
  settings.choices={...selection(catalog,settings),fridge:'65',washer:'856900045',tv:'658082',night:'1248665524'}
  return {market:true,configured:true,version:4,...evaluate(settings,catalog)}
}
const offer=(unit,fee=3200)=>({date,source:'store',options:[{date,cost:fee}],cost:fee,subtotal:unit.price*unit.qty,
  tariffBasis:'district',stockVerified:true,addressMatched:true,checkedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+45000).toISOString()})

test('seis modelos nuevos caben en Olivo y los complementos se mantienen fuera de la planta',()=>{
  const s=proposal(),items=guestOptions(s)
  assert.ok(s.quote.feasible)
  assert.equal(items.length,12)
  assert.equal(new Set(items.map(i=>i.supplier)).size,12)
  assert.equal(items.filter(i=>i.inProposal).length,4)
  assert.equal(items.find(i=>i.supplier==='Construplaza').qty,2)
  assert.ok(items.filter(i=>i.kind==='extra').every(i=>!i.canCompare && !s.catalog.some(p=>p.sku===i.sku)))
  assert.ok(['2009302','2994'].every(sku=>items.find(i=>i.sku===sku).canCompare))
  s.settings.locks.push('sofa')
  assert.ok(!guestOptions(s).some(i=>i.sku==='2994'))
})

test('exige consentimiento por tienda y ubicación válida, elimina contactos y rechaza códigos ocultos',()=>{
  const s=proposal()
  const {place,items}=guestRequest(s,action)
  assert.deepEqual(items.map(i=>i.supplier),['Midea','Fensa'])
  assert.equal(place.email,undefined)
  for(const override of [{shareAddress:false},{address:{...address,confirmed:false}},{address:{...address,number:'999'}},
    {address:{...address,district:'Macul'}},{skus:[]},{skus:['65','65']},{skus:['65','inexistente']},{skus:['856904420']}]){
    assert.throws(()=>guestRequest(s,{...action,...override}),{status:400})
  }
})

test('el día en común suma únicamente la línea blanca elegida y no contiene el domicilio',async()=>{
  const s=proposal(),initial=structuredClone(s),calls=[]
  const report=await quoteGuests(s,guestRequest(s,{...action,skus:[...action.skus,'15548','658082','856904418']}),{
    direct:async(supplier,[item])=>{calls.push(supplier);return offer(item,item.kind==='tv'?0:3000)}
  })
  assert.equal(calls.length,5)
  assert.deepEqual(report.joint,{date,shipping:6000,total:565980})
  assert.equal(report.rows.find(r=>r.sku==='658082').delivered,159990)
  assert.doesNotMatch(JSON.stringify(report),/3550|Irarrázaval|example.invalid|geoCoordinates|orderFormId/)
  assert.deepEqual(s,initial)
  const only=await quoteGuests(s,guestRequest(s,{...action,skus:['65','856904276']}),{direct:async(_,[i])=>offer(i)})
  assert.equal(only.joint,null)
})

test('distingue una falla, falta de stock web, cambio de precio y entrega vencida',async()=>{
  const s=proposal()
  for(const [expected,patch] of [['unknown',null],['stock',{unavailable:true,source:'web',reason:'stock'}],
    ['price',{subtotal:1000}],['unknown',{expiresAt:new Date(0).toISOString()}]]){
    const direct=async(name,[p])=>{
      if(name!=='Midea')return offer(p)
      if(!patch)throw Error('datos reservados')
      return {...offer(p),...patch}
    }
    const {rows,joint}=await quoteGuests(s,guestRequest(s,action),{direct})
    assert.equal(joint,null)
    assert.equal(rows[0].status,expected)
    assert.notEqual(rows[0].stock,'destination')
    if(expected==='stock')assert.equal(rows[0].scope,'web')
    assert.equal(rows[1].addressMatched,true)
  }
})

test('un plazo técnico agotado conserva las demás respuestas, cancelar corta el trabajo',async()=>{
  const s=proposal(),deadline=new AbortController()
  const request=guestRequest(s,{...action,skus:guestOptions(s).map(i=>i.sku)})
  const direct=async(_,[item])=>{deadline.abort();return offer(item)}
  const {rows}=await quoteGuests(s,request,{direct,deadline:deadline.signal})
  assert.equal(rows.length,request.items.length)
  assert.equal(rows.filter(r=>r.addressMatched).length,1)
  await assert.rejects(quoteGuests(s,request,{direct,signal:AbortSignal.abort()}),{name:'AbortError'})
})

test('un cambio de propuesta impide entregar un resultado antiguo y el permiso no se hereda',async()=>{
  const s=proposal()
  const service=createDeliveryService({get:()=>s},null,undefined,{direct:async(_,[i])=>offer(i)})
  const {token}=await service('A',{op:'guestQuote',version:s.version,...action})
  const status={op:'status',version:s.version,token}
  await assert.rejects(service('B',status),{status:410})
  s.version++
  await assert.rejects(service('A',status),{status:409})
  await assert.rejects(service('A',{op:'guestQuote',version:s.version,skus:action.skus,address}),{status:400})
})

function fixture(sku){
  const product=products.find(p=>p.sku===sku)
  const {origin,seller,id,channel}=stores[product.supplier]
  const price=product.price*100,qty=guestUnits(product)
  const catalogue=[{linkText:new URL(product.url).pathname.slice(1,-2),items:[{itemId:sku,
    referenceId:[{Key:'RefId',Value:product.reference}],sellers:[{sellerName:seller,sellerId:id,
      addToCartLink:origin+'/checkout/cart/add?sku='+sku+'&qty=1&seller='+id+'&sc='+channel,
      commertialOffer:{Price:product.price,AvailableQuantity:qty}}]}]}]
  const line={...product,qty,seller:product.seller||product.supplier}
  const guest={orderFormId:'b'.repeat(32),clientProfileData:null,loggedIn:false,salesChannel:channel,items:[],shippingData:{selectedAddresses:[]}}
  const basket={...guest,sellers:[{id,name:seller}],messages:[],items:[{id:sku,refId:product.reference,quantity:qty,
    seller:id,isGift:false,sellingPrice:price,availability:'available',priceDefinition:{total:price*qty}}]}
  const sla={id:'Estándar',price:0,tax:0,deliveryChannel:'delivery',shippingEstimateDate:date+'T16:00:00Z',deliveryIds:[{quantity:qty}]}
  const leg={itemIndex:0,itemId:sku,addressId:'alcance',shipsTo:['CHL'],selectedDeliveryChannel:'delivery',selectedSla:sla.id,slas:[sla]}
  const calls=[]
  async function request(url,params){
    const body=params.body && JSON.parse(params.body)
    calls.push({url,body})
    if(url.includes('/pub/products'))return Response.json(catalogue)
    if(body?.orderItems)return Response.json(basket)
    if(!body?.selectedAddresses?.length)return Response.json(guest)
    return Response.json({...basket,value:price*qty,totalizers:[{id:'Items',value:price*qty},{id:'Shipping',value:0}],
      shippingData:{selectedAddresses:[{...body.selectedAddresses[0],addressId:'alcance'}],logisticsInfo:[leg]}})
  }
  return {line,product,catalogue,leg,sla,calls,request,run:()=>directQuote(line.supplier,[line],address,request)}
}

test('dos veladores se consultan juntos y una tarifa cero requiere un envío explícito de todas las unidades',async()=>{
  const f=fixture('1248665524')
  const answer=await f.run()
  assert.equal(answer.cost,0)
  assert.equal(answer.subtotal,f.line.price*2)
  assert.equal(f.calls[2].body.orderItems[0].quantity,2)
  assert.deepEqual(f.calls.at(-1).body,{selectedAddresses:[]})
  assert.doesNotMatch(JSON.stringify(f.calls),/example.invalid/)
  f.sla.deliveryIds[0].quantity=1
  assert.equal(await f.run(),null)
  f.sla.deliveryIds[0].quantity=2
  f.leg.addressId='otro'
  assert.equal(await f.run(),null)
  assert.deepEqual(f.calls.at(-1).body,{selectedAddresses:[]})
})

test('se rechaza el cambio de vendedor externo o enlace sin divulgar el destino',async()=>{
  for(const sku of ['658082','38058']){
    const f=fixture(sku)
    assert.ok((await f.run()).addressMatched)
    assert.notEqual(f.calls[2].body.orderItems[0].seller,'1')
    const seller=f.catalogue[0].items[0].sellers[0]
    seller.sellerId='1'
    const before=f.calls.length
    assert.equal(await f.run(),null)
    assert.equal(f.calls.length,before+1)
    assert.equal(await listing({...f.product,url:'https://example.invalid/falso/p'},f.request),null)
    assert.equal(f.calls.length,before+1)
  }
})

test('no presenta un faltante del catálogo como una consulta al domicilio',async()=>{
  const f=fixture('1248665524')
  f.catalogue[0].items[0].sellers[0].commertialOffer.AvailableQuantity=1
  const s=proposal()
  const {rows}=await quoteGuests(s,guestRequest(s,{...action,skus:[f.line.sku]}),{direct:f.run})
  assert.equal(f.calls.length,1)
  assert.equal(rows[0].scope,'web')
  assert.equal(rows[0].status,'stock')
  assert.equal(rows[0].addressMatched,undefined)
})

test('una falla al retirar el destino se comunica y bloquea la cotización',async()=>{
  const f=fixture('65')
  let resets=0
  const request=async(url,params)=>{
    if(params.body && JSON.parse(params.body).selectedAddresses?.length===0){
      resets++
      throw Error('indisponible')
    }
    return f.request(url,params)
  }
  const s=proposal()
  const {rows}=await quoteGuests(s,guestRequest(s,{...action,skus:['65']}),{
    direct:(supplier,lines,place)=>directQuote(supplier,lines,place,request)})
  assert.equal(resets,2)
  assert.equal(rows[0].cleanupPending,true)
  assert.equal(rows[0].status,'unknown')
  assert.equal(rows[0].delivered,undefined)
})
