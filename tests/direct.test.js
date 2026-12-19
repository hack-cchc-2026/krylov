import test from 'node:test'
import assert from 'node:assert/strict'
import { today,dayAfter } from '../engine/calendar.js'
import { directQuote,directCartQuote,districtQuote,mademsa } from '../checkout/direct.js'
import { districtCodes } from '../checkout/direct-districts.js'
import { listings } from '../market/catalog.js'
import { assess,evaluate,selection } from '../market/quote.js'
import { parseListing,validSource } from '../market/feeds.js'
import { nearby } from '../market/locality.js'

const supplier='Mademsa'
const item=listings.find(p=>p.sku==='856904418')
const lines=[{...item,qty:1,subtotal:item.price}]
const district='Ñuñoa'
const place={street:'Av. Irarrázaval',number:'3550',district,geoCoordinates:[-70.59367000799995,-33.45423000799997]}
const host='https://www.tiendamademsa.cl'
const service=host+'/api/checkout/pub/orderForms/simulation?sc=5'
const date=dayAfter(today(),2)
const price=item.price*100

function sample() {
  const seller={sellerName:'mademsacl',sellerId:'1',commertialOffer:{Price:item.price,AvailableQuantity:1},
    addToCartLink:host+'/checkout/cart/add?sku='+item.sku+'&qty=1&seller=1&sc=5&price='+price+'&cv=_&sc=5'}
  const catalogue=[{linkText:new URL(item.url).pathname.split('/')[1],items:[{itemId:item.sku,
    referenceId:[{Key:'RefId',Value:item.reference}],sellers:[seller]}]}]
  const main={quantity:1,seller:'1',availability:'available',id:item.sku,sellingPrice:price,priceDefinition:{total:price}}
  const gift={...main,id:'856904432',sellingPrice:0,priceDefinition:{total:0}}
  const option={id:'Convencional',deliveryChannel:'delivery',shippingEstimateDate:date+'T15:00:00-03:00',price:695500,tax:0}
  const offer={items:[main,gift],country:'CHL',postalCode:'7750000',selectableGifts:[{availableGifts:[{id:gift.id,isSelected:true}]}],
    messages:[],totals:[{id:'Items',value:price}],logisticsInfo:[main,gift].map((_,i)=>({
      itemIndex:i,quantity:1,shipsTo:['CHL'],slas:[
        {...option,id:'Retiro',deliveryChannel:'pickup-in-point',price:0},
        {...option,id:'Programado',availableDeliveryWindows:[{}],price:0},
        {...option,price:i?0:option.price},
      ],
    }))}
  const calls=[]
  const request=async (url,init)=>{
    calls.push([url,init])
    return Response.json(url===service?offer:catalogue)
  }
  return {offer,catalogue,main,gift,seller,calls,request}
}

test('Mademsa comprueba la referencia exacta, el vendedor y precio CLP del producto con SKU rellenado',()=>{
  assert.equal(validSource(item),true)
  assert.equal(validSource({...item,url:host+'/checkout/cart/add?sku=xxx'}),false)
  const sku=item.sku.padStart(12,'0')
  const line={sku,price:item.price,priceCurrency:'CLP',seller:{name:'mademsacl'},availability:'http://schema.org/InStock'}
  const product={'@type':'Product',sku,offers:{offerCount:1,lowPrice:item.price,highPrice:item.price,priceCurrency:'CLP',offers:[line]}}
  const read=()=>parseListing(item,'<script type="application/ld+json">'+JSON.stringify(product)+'</script>')
  assert.equal(read().price,item.price)
  for(const patch of [{sku:'otro'},{priceCurrency:'USD'},{seller:{name:'otro'}},{price:1},{priceValidUntil:'2025-01-01T01:00:00Z'}]){
    product.offers.offers=[{...line,...patch}]
    assert.throws(read)
  }
  product.offers.offers=[{...line,availability:'http://schema.org/OutOfStock'}]
  assert.equal(read().availability,'sold')
})

test('el Altus cabe como alternativa sin desplazar la combinación inicial ni suponer una tienda cercana',()=>{
  const todayLocal=item.checkedAt.slice(0,10)
  const settings={style:'natural',priority:'style',district,locks:[],work:false,budget:3000000,keys:todayLocal,deadline:todayLocal}
  const catalog=assess(listings,settings,todayLocal)
  settings.choices=selection(catalog,settings)
  assert.notEqual(settings.choices.fridge,item.sku)
  settings.choices.fridge=item.sku
  assert.deepEqual(evaluate(settings,catalog).quote.reasons,[])
  assert.equal(nearby(item,district).level,2)
  assert.equal(item.width,54)
  assert.equal(item.depth,59.2)
  assert.equal(item.height,164.3)
})

function cartSample() {
  const {catalogue,seller,main,gift,offer}=sample()
  Object.assign(main,{isGift:false,refId:item.reference})
  gift.isGift=true
  const address={street:place.street,number:place.number,geoCoordinates:[...place.geoCoordinates],state:'Región Metropolitana',
    neighborhood:district,city:district,postalCode:'7750000',country:'CHL',addressType:'residential',isDisposable:true}
  const guest={orderFormId:'a'.repeat(32),items:[],salesChannel:'5',loggedIn:false,shippingData:{selectedAddresses:[]}}
  const basket={...guest,sellers:[{id:'1',name:'mademsacl'}],items:structuredClone(offer.items),messages:[]}
  const logisticsInfo=offer.logisticsInfo.map((l,i)=>({...l,itemId:offer.items[i].id,addressId:'destino',
    selectedSla:'Convencional',selectedDeliveryChannel:'delivery',
    slas:l.slas.map(s=>({...s,deliveryIds:[{quantity:1}]})),
  }))
  const cart={...basket,messages:[],items:offer.items,shippingData:{selectedAddresses:[{...address,addressId:'destino'}],logisticsInfo},
    value:price+695500,totalizers:[{id:'Items',value:price},{id:'Shipping',value:695500}]}
  const calls=[]
  const request=async(url,init)=>{
    calls.push([url,init])
    return Response.json([catalogue,guest,basket,cart,guest][calls.length-1])
  }
  return {seller,guest,basket,cart,main,gift,logisticsInfo,calls,request,address}
}

test('comprueba el domicilio completo y cada línea en un carro anónimo de la tienda',async()=>{
  const {request,calls,address,cart,logisticsInfo}=cartSample()
  logisticsInfo[1].slas.at(-1).price=10000
  cart.totalizers[1].value+=10000
  cart.value+=10000
  const result=await directQuote(supplier,lines,{...place,receiverName:'Omitir',extra:'Omitir'},request)
  assert.equal(result.source,'store')
  assert.equal(result.cost,7055)
  assert.equal(result.subtotal,item.price)
  assert.equal(result.stockVerified,true)
  assert.equal(result.addressMatched,true)
  assert.equal(result.tariffBasis,'district')
  assert.equal(result.date,date)
  assert.deepEqual(result.selected,{date,cost:7055})
  assert.equal(Date.parse(result.expiresAt)-Date.parse(result.checkedAt),900000)
  assert.doesNotMatch(JSON.stringify(result),/3550|Irarrázaval|destino|aaaaaaa|70\.59367/)
  const base=host+'/api/checkout/pub/orderForm'
  const path=base+'/'+cart.orderFormId
  assert.deepEqual(calls.slice(1).map(([u])=>u),[base,path+'/items',path+'/attachments/shippingData',
    path+'/attachments/shippingData'].map(u=>u+'?sc=5'))
  assert.ok(calls.every(([,init])=>init.redirect==='error' && init.credentials==='omit' && init.cache==='no-store'))
  assert.deepEqual(JSON.parse(calls[2][1].body),{orderItems:[{id:item.sku,quantity:1,seller:'1'}]})
  assert.deepEqual(JSON.parse(calls[3][1].body),{selectedAddresses:[address]})
  assert.deepEqual(JSON.parse(calls[4][1].body),{selectedAddresses:[]})
  const {geoCoordinates:[lon,lat],...location}=place
  const second=await directQuote(supplier,lines,{...location,lat,lon},cartSample().request)
  assert.equal(second.cost,6955)
  assert.equal(await directQuote(supplier,lines,{...location,district:'Vitacura',lat,lon},request),null)
  assert.equal(calls.length,5)
})

test('no envía el domicilio a un carro ajeno, no vacío, con otra referencia o con un cobro inesperado',async()=>{
  for(const change of [
    o=>o.guest.orderFormId='otra ruta',o=>o.guest.loggedIn=true,o=>o.guest.items=[o.main],o=>o.guest.salesChannel='6',
    o=>o.basket.items[0].refId='otra',o=>o.basket.items[1].sellingPrice=5000,
    o=>o.basket.clientProfileData={},o=>o.basket.sellers=[{id:'1',name:'otro'}],
    o=>o.basket.items[0].quantity=2,o=>o.basket.items[0].availability='withoutStock',
  ]) {
    const data=cartSample()
    change(data)
    assert.equal(await directQuote(supplier,lines,place,data.request),null)
    assert.ok(data.calls.length<=3)
    assert.doesNotMatch(JSON.stringify(data.calls),/Irarrázaval/)
  }
})

test('rechaza otro domicilio, envíos sin vínculo, cantidades insuficientes y totales inconsistentes',async()=>{
  for(const change of [
    ...['street','number','city','neighborhood','state','postalCode','country','addressType'].map(k=>o=>o.cart.shippingData.selectedAddresses[0][k]='otro'),
    o=>o.cart.shippingData.selectedAddresses[0].geoCoordinates[0]+=.00001,
    o=>o.cart.shippingData.selectedAddresses.push(o.address),
    o=>o.cart.totalizers[1].value-=100,o=>o.cart.value+=100,o=>o.cart.messages.push({status:'warning'}),
    o=>o.gift.isGift=false,o=>o.gift.availability='withoutStock',o=>o.main.id='otro',o=>o.main.quantity=2,
    o=>o.logisticsInfo[0].itemId='otro',o=>o.logisticsInfo[0].addressId=null,o=>o.logisticsInfo[1].addressId='otro',
    o=>o.logisticsInfo[0].slas[2].deliveryIds[0].quantity=0,o=>o.logisticsInfo[1].slas=[],
    o=>o.logisticsInfo[1].slas[2].shippingEstimateDate=null,o=>o.logisticsInfo[1].selectedDeliveryChannel='pickup-in-point',
  ]) {
    const data=cartSample()
    change(data)
    assert.equal(await directQuote(supplier,lines,place,data.request),null)
    assert.equal(data.calls.length,5)
    assert.deepEqual(JSON.parse(data.calls.at(-1)[1].body),{selectedAddresses:[]})
  }
})

test('distingue entre el despacho preseleccionado, el más rápido y el más económico',async()=>{
  const {request,cart,logisticsInfo}=cartSample()
  const express=dayAfter(today(),1)
  for(const [i,leg] of logisticsInfo.entries()) {
    leg.slas.push({...leg.slas[2],id:'Mañana',shippingEstimateDate:express+'T12:00:00-03:00',price:i?0:795000})
    leg.selectedSla='Mañana'
  }
  cart.totalizers[1].value=795000
  cart.value=price+795000
  const result=await directQuote(supplier,lines,place,request)
  assert.deepEqual(result.selected,{date:express,cost:7950})
  assert.equal(result.date,date)
  assert.deepEqual(result.options,[{date:express,cost:7950},{date,cost:6955}])
})

test('una oferta de solo retiro no es despacho gratuito ni falta de stock',async()=>{
  const {request,logisticsInfo}=cartSample()
  logisticsInfo[0].slas=logisticsInfo[0].slas.slice(0,1)
  assert.deepEqual(await directQuote(supplier,lines,place,request),{source:'store',unavailable:true,skus:[item.sku],reason:'delivery'})
})

test('la referencia comunal está separada del domicilio y no reemplaza una dirección incompleta',async()=>{
  const {offer,request,calls}=sample()
  assert.equal(districtCodes[district],'7750000')
  for(const destination of [{district},{...place,geoCoordinates:null},{...place,geoCoordinates:place.geoCoordinates.toReversed()},
    {...place,postalCode:'7790863'},{...place,geoCoordinates:null,postalCode:'7750000'},{...place,geoCoordinates:null,postalCode:'7690002'}]){
    assert.equal(await directQuote(supplier,lines,destination,request),null)
  }
  assert.equal(await districtQuote(supplier,lines,'Comuna inexistente',request),null)
  assert.equal(await directQuote('Otra',lines,place,request),null)
  assert.equal(await directQuote(supplier,[{...lines[0],qty:2}],place,request),null)
  assert.equal(calls.length,0)
  offer.postalCode='7750000'
  const zone=await districtQuote(supplier,lines,district,request)
  assert.equal(zone.source,'district')
  assert.equal(zone.cost,6955)
  assert.equal(JSON.parse(calls.at(-1)[1].body).postalCode,'7750000')
  const byCode={...place,geoCoordinates:null,postalCode:'7790863'}
  assert.equal(await directQuote(supplier,lines,byCode,request),null)
  assert.equal(zone.stockVerified,false)
  assert.equal(calls.length,2)
})

test('las opciones conservan la fecha con su tarifa y solo las franjas comunes sin recargos',async()=>{
  const {logisticsInfo,request}=cartSample()
  const express=dayAfter(today(),1),scheduled=dayAfter(today(),7)
  const window={startDateUtc:scheduled+'T09:00:00+00:00',endDateUtc:scheduled+'T21:00:00+00:00',price:0,tax:0}
  for(const [i,line] of logisticsInfo.entries()){
    line.slas[1].availableDeliveryWindows=[window]
    line.slas[1].price=i?0:695500
    line.slas.push({...line.slas.at(-1),id:'Express',price:i?0:795000,shippingEstimateDate:express+'T15:30:00-03:00'})
  }
  const result=await directQuote(supplier,lines,place,request)
  assert.equal(result.date,date)
  assert.deepEqual(result.options,[{date:express,cost:7950},{date,cost:6955},{date:scheduled,cost:6955}])
  logisticsInfo[1].slas[1].availableDeliveryWindows=[{...window,price:100}]
  const other=cartSample()
  other.logisticsInfo[0].slas=logisticsInfo[0].slas
  other.logisticsInfo[1].slas=logisticsInfo[1].slas
  assert.equal((await directQuote(supplier,lines,place,other.request)).options.length,2)
})

test('cannotBeDelivered no equivale a falta de inventario y requiere evidencia ligada al SKU',async()=>{
  for(const [code,reason] of [['cannotBeDelivered','delivery'],['withoutStock','stock']]) {
    const {cart,main,logisticsInfo,request}=cartSample()
    main.availability=code
    logisticsInfo[0].slas=[]
    cart.messages=[{code,status:'error',fields:{itemIndex:'0'}}]
    assert.deepEqual(await directQuote(supplier,lines,place,request),{source:'store',unavailable:true,skus:[item.sku],reason})
    const other=cartSample()
    other.main.availability=code
    other.cart.messages=[{code,status:'error',fields:{itemIndex:'1'}}]
    assert.equal(await directQuote(supplier,lines,place,other.request),null)
  }
  const {seller,request}=sample()
  seller.commertialOffer.AvailableQuantity=0
  assert.equal((await directQuote(supplier,lines,place,request)).reason,'stock')
})

test('una respuesta ambigua, otro vendedor, costos extra o un error de red quedan sin confirmar',async()=>{
  for(const change of [
    o=>o.seller.sellerName='otro',o=>o.seller.addToCartLink=host+'/checkout/cart/add?sku=123',
    o=>o.offer.country='USA',o=>o.main.id='otro',o=>o.main.seller='2',o=>o.main.quantity=2,
    o=>o.gift.sellingPrice=100,o=>o.offer.selectableGifts=[],o=>o.offer.totals[0].value-=100,
    o=>o.offer.logisticsInfo[1].slas=[],o=>o.offer.logisticsInfo[0].slas.at(-1).price=-100,
    o=>o.offer.logisticsInfo[0].slas.at(-1).shippingEstimateDate='2026-02-31T08:00:00Z',
    o=>o.offer.logisticsInfo[0].slas.at(-1).shippingEstimateDate=null,
  ]){
    const data=sample()
    change(data)
    assert.equal(await districtQuote(supplier,lines,district,data.request),null)
  }
  assert.equal(await directQuote(supplier,lines,place,async()=>{throw new Error('Error de red')}),null)
})

// El comprador podría editar la pestaña una vez abierta. Se verifica el estado
// de la misma sesión antes de transmitir la calle y una vez más al releer.
test('carrito visible de invitado respeta la edición del comprador y valida el total de la tienda',async t=>{
  const {guest,basket,cart}=cartSample()
  const {request}=sample()
  t.mock.method(globalThis,'fetch',request)
  const area={addressId:'zona',neighborhood:district,postalCode:'7750000',country:'CHL',addressType:'residential',isDisposable:true}
  const regional={...cart,canEditData:true,shippingData:{...cart.shippingData,selectedAddresses:[area]}}
  let current=guest,url='about:blank',sent=0,unedited=true,amount='$'+(item.price+6955).toLocaleString('es-CL')
  const page={
    url:()=>url,
    goto:async target=>{url=target},
    reload:async()=>{},
    request:{fetch:async(path,{data})=>{
      if(data?.orderItems) current=basket
      else if(data?.selectedAddresses?.[0]?.street) {
        sent++
        current={...cart,canEditData:true}
      }else if(data?.selectedAddresses) current=regional
      return {ok:()=>true,headers:()=>({'content-type':'application/json'}),json:async()=>structuredClone(current)}
    }},
    locator:selector=>({
      waitFor:async()=>{},first:()=>({waitFor:async()=>{},innerText:async()=>'$6.955'}),
      evaluateAll:async()=>selector.startsWith('input')?unedited:[{sku:item.sku,text:item.name,qty:'1'}],
      innerText:async()=>selector.includes('Items')?('$'+item.price.toLocaleString('es-CL')):'$6.955',
      allInnerTexts:async()=>['Total\n'+amount],
      count:async()=>0,
    }),
  }
  const quote=()=>directCartQuote(page,supplier,lines,place)
  await assert.rejects(quote(),{status:409})
  await mademsa(page,lines,district,()=>{})
  for(const change of [
    x=>x.loggedIn=true,x=>x.clientProfileData={},x=>x.items[0].quantity=2,
    x=>x.orderFormId='c'.repeat(32),x=>x.shippingData.selectedAddresses[0].street='Otra calle',
    x=>x.shippingData.selectedAddresses[0].addressId='otra',x=>x.shippingData.logisticsInfo[0].deliveryWindow={},
    x=>x.shippingData.logisticsInfo[0].selectedSla='Retiro',
  ]) {
    current=structuredClone(regional)
    change(current)
    await assert.rejects(quote(),{status:409})
  }
  current=regional
  unedited=false
  await assert.rejects(quote(),{status:409})
  unedited=true
  assert.equal(sent,0)
  const result=await quote()
  assert.equal(result.inCart,true)
  assert.equal(result.cost,6955)
  assert.equal(sent,1)
  await assert.rejects(directCartQuote(page,supplier,lines,{...place,number:'3551'}),{status:409})
  amount='$265.000'
  assert.equal(await quote(),null)
  assert.equal(sent,1)
})
