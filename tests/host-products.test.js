import test from 'node:test'
import assert from 'node:assert/strict'
import {listings} from '../market/catalog.js'
import {assess,evaluate,selection} from '../market/quote.js'
import {searchProducts,resolveProducts} from '../public/host/products.js'
import {marketDetail,marketIssue} from '../public/shop.js'

function sample(current='a') {
  const catalog=[
    ['a',100,60,52,180],['b',130,40,59,200],['c',90,56,48,188],['d',80,68,70,140,'unknown'],
    ['e',120,63,75,160],['f',30,30,20,40,'sold'],['g',10,20,20,20,'excluded'],['h',20,15,20,10],
  ].map(([sku,price,width,depth,height,status='listed'])=>({kind:'fridge',sku,price,width,depth,height,status}))
  return {version:9,settings:{locks:[],choices:{fridge:current}},catalog,
    quote:{feasible:true,lines:[{kind:'fridge',sku:current,qty:1}]},
    alternatives:{fridge:catalog.filter(p=>p.sku!==current).map(({sku})=>({sku,feasible:sku!=='h'}))}}
}

test('sin filtros conserva la recomendación anterior y reserva una posición para volver',()=>{
  const state=sample()
  const list=searchProducts(state,'fridge')
  assert.deepEqual(list,{kind:'fridge',original:'a',version:9,skus:['b','c','a']})
  const models=resolveProducts(state,list)
  assert.deepEqual(models[0],{...state.catalog[1],selected:false,initial:false})
  assert.deepEqual(models.at(-1),{...state.catalog[0],selected:true,initial:true})
  state.quote.feasible=false
  assert.deepEqual(searchProducts(state,'fridge').skus,['b','c','d'])
  state.alternatives.fridge=[]
  assert.match(searchProducts(state,'fridge').reason,/Sin otras opciones/)
})

test('ordena todos los compatibles y mantiene la opción actual si gana o empata',()=>{
  const state=sample()
  const original=structuredClone(state)
  for (const [sort,expected] of Object.entries({
    cheapest:'dca',expensive:'bea',narrowest:'bca',widest:'dea',shortest:'dea',tallest:'bca',recommended:'bca',
  })) {
    const list=searchProducts(state,'fridge',{sort})
    assert.deepEqual(list.skus,[...expected],sort)
  }
  assert.deepEqual(state,original)
  for (const price of [79,80]) {
    state.catalog[0].price=price
    const list=searchProducts(state,'fridge',{sort:'cheapest'})
    assert.equal(list.skus[0],'a')
    assert.ok(resolveProducts(state,list)[0].selected)
    assert.match(searchProducts(state,'fridge',{cheaperOnly:true}).reason,/económica/)
  }
})

test('combina límites inclusivos sin presentar el original como coincidencia si no los cumple',()=>{
  const state=sample()
  const criteria={maxUnitClp:90,maxWidthCm:56,maxDepthCm:48,maxHeightCm:188}
  const list=searchProducts(state,'fridge',criteria)
  assert.deepEqual(list.skus,['c','a'])
  criteria.maxUnitClp=1
  assert.equal(list.criteria.maxUnitClp,90)
  const options=resolveProducts(state,list)
  assert.equal(options.at(-1).returnOnly,true)
  assert.equal(options[0].returnOnly,undefined)
  for (const key of Object.keys(list.criteria))
    assert.ok(searchProducts(state,'fridge',{...list.criteria,[key]:list.criteria[key]-1}).reason)
  assert.deepEqual(searchProducts(state,'fridge',{maxWidthCm:40}).skus,['b','a'])
  assert.deepEqual(searchProducts(state,'fridge',{maxHeightCm:180,maxWidthCm:60}).skus,['a'])
})

test('una referencia pendiente se puede probar, una agotada y una búsqueda vacía se distinguen',()=>{
  const state=sample()
  state.catalog.forEach((model,i)=>model.name='Mademsa '+i)
  const find=criteria=>searchProducts(state,'fridge',criteria)
  assert.match(find({maxWidthCm:1}).reason,/No encontré modelos con esos filtros/)
  assert.match(find({query:'Mademsa 5'}).reason,/agotados/)
  const pending=find({query:'Mademsa 3'})
  assert.equal(pending.count,1)
  assert.equal(resolveProducts(state,pending)[0].status,'unknown')
})

test('la referencia del precio y los números sobreviven a cambiar de modelo, la viabilidad se revalida',()=>{
  const list=searchProducts(sample(),'fridge',{cheaperOnly:true,sort:'cheapest'})
  assert.deepEqual(list.skus,['d','c','a'])
  const changed=sample('d')
  const options=resolveProducts(changed,list)
  assert.equal(options[0].selected,true)
  assert.equal(options[0].status,'unknown')
  assert.equal(options[2].initial,true)
  assert.equal(options[2].returnOnly,true)
  assert.deepEqual(resolveProducts(sample('e'),list),[])
  assert.deepEqual(resolveProducts({...changed,version:10},list),[])
  for (const alter of [
    state=>{state.quote.feasible=false},
    state=>{state.alternatives.fridge.find(p=>p.sku==='a').feasible=false},
    state=>{state.catalog[2].status='sold'},
    state=>{state.catalog[2].price=100},
    state=>{state.settings.locks=['fridge']},
    state=>{state.settings.customItems=[{slot:'fridge:0',mode:'owned'}]},
  ]) {
    const copy=structuredClone(changed)
    alter(copy)
    assert.deepEqual(resolveProducts(copy,list),[])
  }
})

test('la ficha permite aceptar los mismos modelos de referencia que el chat y mantiene las restricciones',()=>{
  const settings={work:true,district:'Ñuñoa',locks:[],priority:'style',style:'natural',
    budget:5_000_000,keys:'2099-01-01',deadline:'2099-01-15'}
  const catalog=assess(listings,settings,settings.keys)
  settings.choices=selection(catalog,settings)
  const state=evaluate(settings,catalog)
  const button=(kind,sku)=>marketDetail(state,kind,sku,true).match(/<button [^>]*data-action="accept"[^>]*>/)[0]
  for(const kind of ['sofa','chair','coffee','bed','fridge']){
    const options=resolveProducts(state,searchProducts(state,kind)).filter(p=>!p.selected)
    assert.ok(options.length,kind)
    for(const item of options){
      assert.equal(item.status,'unknown')
      assert.doesNotMatch(button(kind,item.sku),/disabled/)
      assert.match(marketDetail(state,kind,item.sku,true),/Precio de referencia/)
    }
  }
  const excluded=assess(listings,settings,settings.keys,[settings.choices.sofa])
  const issue=evaluate(settings,excluded)
  assert.equal(issue.savings,null)
  assert.match(marketIssue(issue),/data-action="pick:sofa"/)
  const alternative=state.alternatives.sofa.find(a=>a.feasible)
  const item=state.catalog.find(p=>p.sku===alternative.sku)
  for(const status of ['sold','excluded']){
    item.status=status
    assert.match(button('sofa',item.sku),/disabled/)
  }
  item.status='unknown'
  settings.locks=['sofa']
  assert.match(button('sofa',item.sku),/disabled/)
  settings.locks=[]
  alternative.feasible=false
  alternative.reasons=['Excede el tope.']
  assert.match(button('sofa',item.sku),/disabled/)
})

test('filtra por todas las palabras del nombre y por capacidad en el catálogo real',()=>{
  const settings={work:true,district:'Ñuñoa',locks:[],priority:'style',style:'natural',
    budget:5_000_000,keys:'2099-01-01',deadline:'2099-01-15'}
  const catalog=assess(listings,settings,settings.keys)
  settings.choices=selection(catalog,settings)
  const state=evaluate(settings,catalog)
  const list=searchProducts(state,'fridge',{query:'248l MÁDEMSA'})
  const models=resolveProducts(state,list)
  assert.match(models[0].name,/Mademsa.*248 L/i)
  assert.equal(models.filter(p=>!p.returnOnly).length,1)
  assert.ok(searchProducts(state,'fridge',{query:'Mademsa 48L'}).reason)
  for (const invalid of [{query:'.*'},{query:2},{sort:'__proto__'},{maxUnitClp:80.5},{maxHeightCm:-1},{cheaperOnly:1}])
    assert.ok(searchProducts(state,'fridge',invalid).reason)
})
