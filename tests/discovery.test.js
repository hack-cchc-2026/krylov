import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createMarketStore} from '../market/store.js'
import {listings} from '../market/catalog.js'
import {products,stores,expanded} from '../market/shops.js'
import {marketStyles} from '../public/styles.js'
import {ownFurniture} from '../public/catalog-finder.js'
import {discover,rankDelivery,discoveryRecord} from '../market/discovery.js'
import {catalogIntent,catalogAdvice,catalogFollowUp} from '../agent/catalog.js'
import {parse} from '../agent/local.js'
import {guestOptions,guestRequest,quoteGuests} from '../checkout/guest-quotes.js'
import {dayAfter,today} from '../engine/calendar.js'

const address={street:'Av. Irarrázaval',number:'3550',district:'Ñuñoa',confirmed:true,source:'public',lat:-33.45423000799997,lon:-70.59367000799995}
const state=()=>{
  const store=createMarketStore(mkdtempSync(join(tmpdir(),'habita-expand-')))
  const s=store.get('NUEVO')
  s.settings.deadline=dayAfter(today(),6)
  return s
}
const all=(s,q)=>{
  const {pages}=discover(s,q)
  return Array.from({length:pages},(_,page)=>discover(s,{...q,page}).items).flat()
}
const intent=(text,s)=>catalogIntent(text,parse(text,s),s)
const date=dayAfter(today(),1)
function shipping(p,cost=2500){
  return {source:'store',date,options:[{date,cost}],cost,subtotal:p.price*p.qty,
    tariffBasis:'district',stockVerified:true,addressMatched:true,checkedAt:new Date().toISOString(),
    expiresAt:new Date(Date.now()+30000).toISOString()}
}

test('la ficha propia usa el nombre y las medidas de la propuesta sin ofrecerla a las tiendas',()=>{
  const s=state(),commercial=guestOptions(s)
  const original={width:47,depth:47,height:87}
  const model=s.settings.photoModel={name:'Silla de madera',target:'Silla'}
  assert.match(ownFurniture(model,original),/47 × 47 × 87 cm/)
  model.name='Silla de José & Lucía'
  model.transform={...original,width:53.5}
  const card=ownFurniture(model,original)
  assert.match(card,/data-action="focusPhoto"/)
  assert.match(card,/Silla de José &amp; Lucía/)
  assert.match(card,/53,5 × 47 × 87 cm/)
  assert.doesNotMatch(card,/guestSku|\$|<input/)
  assert.match(ownFurniture(model),/Ajustar/)
  assert.deepEqual(guestOptions(s),commercial)
  assert.throws(()=>guestRequest(s,{skus:['photoModel'],address,shareAddress:true}),{status:400})
})

test('los doce comercios ofrecen varias referencias con ficha, precio y medidas trazables',()=>{
  assert.equal(new Set(products.map(p=>p.sku)).size,products.length)
  for(const name of Object.keys(stores))assert.ok(expanded.filter(p=>p.supplier===name).length>=10,name)
  for(const i of expanded){
    assert.equal(new URL(i.url).origin,stores[i.supplier].origin)
    assert.ok(i.price>0 && i.width>0 && i.height>0 && i.evidence)
    assert.ok(i.styles.every(s=>Object.hasOwn(marketStyles,s)))
    if(i.kind==='extra')assert.ok(i.category)
    else{
      assert.ok(i.depth>0 && Number.isInteger(i.variant))
      assert.ok(existsSync('public/atelier/piezas/'+i.sku+'.webp'))
    }
  }
})
test('se hidratan solo las piezas elegidas, se comprueba su encaje individual en Olivo y se puede deshacer',async()=>{
  const store=createMarketStore(mkdtempSync(join(tmpdir(),'habita-proposal-')))
  const base=store.get('UNIDAD')
  assert.equal(base.catalog.length,listings.length)
  const patch={work:true,budget:15000000}
  const trial=store.preview('UNIDAD',patch)
  for(const kind of trial.discoveryKinds.filter(k=>k!=='extra')){
    const models=all(trial,{group:kind})
    for(const p of expanded.filter(p=>p.kind===kind))assert.ok(models.some(m=>m.sku===p.sku),p.name)
  }
  const settings={...patch,choices:{fridge:'856900882'}}
  const draft=store.preview('UNIDAD',settings)
  assert.equal(draft.catalog.length,base.catalog.length+1)
  assert.equal(store.get('UNIDAD').version,base.version)
  const after=await store.act('UNIDAD',{version:base.version,type:'configure',patch:settings})
  assert.equal(after.settings.choices.fridge,'856900882')
  const restored=await store.act('UNIDAD',{version:after.version,type:'undo'})
  assert.equal(restored.settings.choices.fridge,base.settings.choices.fridge)
  assert.throws(()=>store.preview('UNIDAD',{choices:{fridge:'15548'}}))
  assert.throws(()=>store.preview('UNIDAD',{choices:{fridge:'2009256'}}))
})
test('ancho, fondo, altura, estilo, vendedor, presupuesto global y cantidad se aplican juntos',()=>{
  const s=state()
  const q={group:'fridge',width:60,depth:65,height:180,supplier:'Mademsa',style:'olive',cap:310000}
  const matches=all(s,q)
  assert.ok(matches.length)
  assert.ok(matches.every(p=>p.width<=q.width && p.depth<=q.depth && p.height<=q.height && p.compatible && p.price<=q.cap && p.supplier===q.supplier))
  s.settings.budget=s.quote.total-s.quote.lines.find(l=>l.kind==='fridge').subtotal+1
  assert.equal(discover(s,q).itemCount,0)
  s.settings.budget=9000000
  const twin=all(s,{group:'night'})
  assert.ok(twin.length && twin.every(p=>p.qty===2))
  const limit=Math.min(...twin.map(p=>p.price))*2-1
  assert.equal(discover(s,{group:'night',cap:limit}).itemCount,0)
  s.settings.locks=['fridge']
  assert.equal(discover(s,q).itemCount,0)
})
test('un complemento sin fondo publicado no prueba encaje ni sustituye un mueble',()=>{
  const s=state(),q={group:'extra-espejo'}
  const options=all(s,q)
  assert.ok(options.every(p=>!p.canCompare && !p.inProposal && p.total===null))
  assert.ok(options.some(p=>!p.depth))
  assert.ok(all(s,{...q,depth:40}).every(p=>p.depth>0 && p.depth<=40))
})
test('el agente interpreta CLP, dimensiones y filtros posteriores sin conceder permiso de despacho',async()=>{
  const s=state()
  const query=intent('Busca un refrigerador negro de hasta 60 cm de ancho, 65 cm de fondo y 180 cm de alto por $350.000',s)
  assert.deepEqual(query,{group:'fridge',width:60,depth:65,height:180,text:'negr',cap:350000})
  const second=catalogFollowUp('Ahora más barato',{search:query},s,parse('Ahora más barato',s))
  assert.deepEqual(second,{...query,sort:'price'})
  const store=catalogFollowUp('Solo en Mademsa',{search:second},s,parse('Solo en Mademsa',s))
  assert.deepEqual(store,{...second,supplier:'Mademsa'})
  const reply=await catalogAdvice(s,store,async i=>({price:i.price,maxUnits:1}))
  assert.deepEqual(reply.patch,{})
  assert.match(reply.message,/stock web/)
  assert.match(reply.message,/Falta verificar/)
  const sold=await catalogAdvice(s,store,async()=>({sold:true}))
  assert.doesNotMatch(sold.message,/con stock web/)
  assert.equal(intent('Busca un refrigerador Japandi por menos de 320 mil',s).style,'japandi')
  assert.equal(intent('Busca sillas de escritorio en Punto Maestro',s).group,'extra-silla-de-escritorio')
})
test('los permisos y el filtro acotan el envío a referencias visibles, incluso de una misma tienda',async()=>{
  const s=state(),search={group:'fridge',supplier:'Midea'}
  const options=discover(s,search)
  const skus=options.items.slice(0,2).map(p=>p.sku)
  const action={skus,address,search,shareAddress:true}
  const other=expanded.find(i=>i.supplier==='Fensa')
  assert.equal(skus.length,2)
  for(const patch of [{shareAddress:false},{skus:[...skus,other.sku]},{skus:[skus[0],skus[0]]},
    {search:{...search,cap:-1}},{search:{...search,style:'inventado'}},{search:{...search,width:'60'}},
    {search:{...search,deadline:dayAfter(s.settings.deadline,1)}}])
    assert.throws(()=>guestRequest(s,{...action,...patch}),{status:400})
  const calls=[]
  const result=await quoteGuests(s,guestRequest(s,action),{direct:async(name,[p])=>{
    calls.push([name,p.sku])
    if(p.sku===skus[0])return null
    return shipping(p)
  }})
  assert.deepEqual(calls,skus.map(sku=>['Midea',sku]))
  assert.equal(result.recommended,skus[1])
  assert.doesNotMatch(JSON.stringify(result),/Irarrázaval|3550|geoCoordinates/)
  assert.equal(discoveryRecord(skus[1]).availability,'listed')
})
test('un monto con envío excluye la franja cara y puede elegir una posterior dentro del plazo',async()=>{
  const s=state(),search={group:'fridge',supplier:'Mademsa',text:'MED165B',cap:220000}
  const request=guestRequest(s,{skus:['856900882'],address,search,shareAddress:true})
  const result=await quoteGuests(s,request,{direct:async(_,[p])=>({...shipping(p),options:[
    {date,cost:25000},{date:dayAfter(date,1),cost:5000}]})})
  assert.equal(result.rows[0].cost,5000)
  assert.equal(result.recommended,'856900882')
})
test('la recomendación exige precio, fecha, cantidad, stock, domicilio y plazo verificables',()=>{
  const s=state()
  const {items,query}=discover(s,{group:'fridge'})
  const p=items[0]
  const cost=12000,subtotal=p.price
  const ok={...shipping(p,cost),sku:p.sku,qty:1,status:'onTime',stock:'destination',scope:'address',delivered:subtotal+cost}
  for(const patch of [{qty:2},{stock:'online'},{addressMatched:false},{scope:'district'},{date:dayAfter(s.settings.deadline,1)},
    {status:'late'},{expiresAt:new Date(0).toISOString()},{delivered:subtotal},{cost:NaN}])
    assert.equal(rankDelivery([{...ok,...patch}],items,query),null)
  assert.equal(rankDelivery([{...ok}],items,{...query,cap:subtotal+1}),null)
  assert.equal(rankDelivery([{...ok}],items,query),p.sku)
})
test('una selección con dos referencias de Fensa no pierde una de ellas al agrupar tiendas',async()=>{
  const store=createMarketStore(mkdtempSync(join(tmpdir(),'habita-two-')))
  const s=store.get('DOBLE')
  const both=store.preview('DOBLE',{choices:{washer:'856900045',fridge:'856900684'}})
  assert.equal(guestOptions(both).filter(p=>p.supplier==='Fensa' && p.inProposal).length,2)
  assert.equal(s.catalog.length,listings.length)
})
