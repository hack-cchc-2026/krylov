import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {cartFor,directQuote,districtQuote} from '../checkout/direct.js'
import {baskets,createCheckout,reconcile} from '../checkout/index.js'
import {products,guestUnits,stores} from '../market/shops.js'

const supplier='Dimarsa'
const {origin,seller}=stores[supplier]
const district='Ñuñoa'
const lines=['49628','2899'].map(sku=>{
  const item=products.find(p=>p.supplier===supplier && p.sku===sku)
  const qty=guestUnits(item)
  return {...item,qty,seller:supplier,subtotal:item.price*qty,status:'listed'}
})
const subtotal=lines.reduce((sum,l)=>sum+l.subtotal,0)
const quantities=Object.fromEntries(lines.map(l=>[l.sku,l.qty]))
const state={id:'DOBLECAR',market:true,version:3,settings:{district},catalog:lines,
  prepared:{version:3,orders:[{supplier,skus:lines.map(l=>l.sku)}]},quote:{lines}}
const id='a'.repeat(32)
const base={orderFormId:id,loggedIn:false,salesChannel:'1',shippingData:{selectedAddresses:[]},items:[]}

function fixture(t) {
  const cart={...structuredClone(base),messages:[],value:subtotal*100,totalizers:[{id:'Items',value:subtotal*100}],
    sellers:[{id:'1',name:seller}],items:lines.map(l=>({id:l.sku,refId:l.reference,seller:'1',
      availability:'available',quantity:l.qty,isGift:false,sellingPrice:l.price*100,
      priceDefinition:{total:l.subtotal*100}})).reverse()}
  const rows=lines.map(l=>({sku:l.sku,qty:String(l.qty),text:l.name})).reverse()
  const inventory=lines.map(l=>({AvailableQuantity:l.qty,Price:l.price}))
  const calls=[],reports=[]
  let url='about:blank',displayed=subtotal
  t.mock.method(globalThis,'fetch',async href=>{
    const i=lines.findIndex(l=>origin+'/api/catalog_system/pub/products/search'+new URL(l.url).pathname===href)
    assert.ok(i>=0)
    const l=lines[i]
    return Response.json([{linkText:new URL(l.url).pathname.split('/')[1],items:[{itemId:l.sku,
      referenceId:[{Key:'RefId',Value:l.reference}],sellers:[{sellerName:seller,sellerId:'1',
        addToCartLink:origin+'/checkout/cart/add?sku='+l.sku+'&qty=1&seller=1&sc=1',commertialOffer:inventory[i]}]}]}])
  })
  const page={url:()=>url,goto:async path=>{url=path},
    request:{fetch:async(path,{data})=>{
      calls.push({path,data})
      const payload=calls.length===1?base:cart
      return {ok:()=>true,headers:()=>({'content-type':'application/json'}),json:async()=>structuredClone(payload)}
    }},
    locator:()=>({waitFor:async()=>{},first:()=>({waitFor:async()=>{}}),count:async()=>1,
      evaluateAll:async()=>rows,innerText:async()=>'Subtotal $'+displayed.toLocaleString('es-CL')}),
  }
  const build=(order=lines)=>cartFor(supplier,page,order,district,(sku,info)=>reports.push({sku,...info}))
  return {cart,rows,inventory,calls,reports,build,changeTotal:n=>{displayed=n}}
}

test('una mesa y dos veladores generan un carro, sin destino ni costos deducidos',async t=>{
  const f=fixture(t)
  assert.equal(baskets(state).size,1)
  const result=await f.build()
  assert.deepEqual(result,{quantities,subtotal,localized:false})
  assert.equal(reconcile(lines,result).phase,'ready')
  assert.equal(f.calls.length,3)
  assert.deepEqual(f.calls.filter(c=>c.data).map(c=>c.data),[
    {orderItems:lines.map(l=>({id:l.sku,seller:'1',quantity:l.qty}))},
  ])
  assert.deepEqual(f.reports,lines.map(l=>({sku:l.sku,status:'added'})))
  assert.doesNotMatch(JSON.stringify(f.calls),/shippingData|Ñuñoa|selectedAddresses/)
  assert.equal(await directQuote(supplier,lines,{district}),null)
  assert.equal(await districtQuote(supplier,lines,district),null)
})

test('no agrega productos parciales si una referencia es de otro vendedor, se repite o no hay cantidad',async t=>{
  const f=fixture(t)
  for(const invalid of [[lines[0],lines[0]], [lines[0],{...lines[1],seller:'otro'}],
    [lines[0],{...lines[1],qty:1}], [lines[0],{...lines[1],url:lines[0].url}]])
    await assert.rejects(f.build(invalid),{status:409})
  f.inventory[1].AvailableQuantity=1
  const partial=await f.build()
  assert.equal(f.calls.length,0)
  assert.deepEqual(f.reports,[{sku:lines[1].sku,status:'missing'}])
  assert.equal(reconcile(lines,partial).phase,'review')
})

test('se rechazan cantidades, vendedor, referencia, cargos, subtotales y filas visibles inconsistentes',async t=>{
  for(const change of [
    f=>f.cart.items[0].quantity--,f=>f.cart.items[0].seller='2',f=>f.cart.items[0].refId='otro',
    f=>f.cart.items.push(f.cart.items[0]),f=>f.cart.items.pop(),f=>f.cart.value+=100,
    f=>f.cart.totalizers.push({id:'Shipping',value:1000}),f=>f.cart.loggedIn=true,
    f=>f.cart.shippingData.selectedAddresses.push({}),f=>f.rows.pop(),f=>f.rows[0].qty='1',
    f=>f.changeTotal(subtotal+1),
  ]){
    const f=fixture(t)
    change(f)
    await assert.rejects(f.build(),{status:409})
    assert.deepEqual(f.reports,[])
  }
})

test('dos cambios de precio que se compensan requieren revisión',async t=>{
  const f=fixture(t)
  const prior=lines.map((l,i)=>({...l,subtotal:l.subtotal+(i?200:-200)}))
  await assert.rejects(f.build(prior),/Cambiaron los precios/)
  assert.equal(f.reports.length,0)
})

test('no se permite adjuntar ni compartir un domicilio para carritos agrupados',async()=>{
  const page=Object.assign(new EventEmitter(),{isClosed:()=>false,setDefaultTimeout(){},setDefaultNavigationTimeout(){}})
  const launch=async()=>Object.assign(new EventEmitter(),{
    async newContext(){return {newPage:async()=>page}},async close(){},
  })
  const owner=crypto.randomUUID()
  let calls=0
  const checkout=createCheckout({launch,configured:()=>true,connectors:new Map([[supplier,async()=>({quantities,subtotal})]]),
    cartQuote:async()=>calls++,quote:async()=>calls++})
  const act=op=>checkout.request(state,{owner,version:3,supplier,op,keepAddress:true,shareAddress:true})
  const [entry]=(await act('start')).entries
  assert.ok(entry.grouped && entry.exact && !entry.direct && !entry.canQuote)
  for(const op of ['attach','quote','fill','guide','read'])
    await assert.rejects(act(op),/despacho conjunto/)
  assert.equal(calls,0)
  await checkout.close()
})
