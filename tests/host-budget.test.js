import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {assess,selection,evaluate} from '../market/quote.js'
import {listings} from '../market/catalog.js'
import {tracePlan} from '../public/plan-trace.js'
import {budgetPlans} from '../public/host/budget.js'

test('el 604 con escritorio alcanza dos millones aun con precios por verificar',async()=>{
  const file=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
  const {data,info}=await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const geometry={...tracePlan({...info,data},65),height:2.55}
  const budget=2_000_000
  const settings={work:true,district:'Ñuñoa',locks:[],priority:'style',style:'natural',
    budget,keys:'2099-01-01',deadline:'2099-01-15'}
  const catalog=assess(listings,settings,settings.keys)
  settings.choices=selection(catalog,settings)
  const state={...evaluate(settings,catalog,geometry),unit:{geometry}}
  assert.ok(state.quote.total>budget)
  assert.equal(state.savings,null)
  const plans=budgetPlans(state,budget)
  assert.ok(plans.length>0 && plans.length<=4)
  assert.equal(Object.keys(plans[0]).length,2)
  for(const patch of plans){
    const quote=evaluate({...settings,choices:{...settings.choices,...patch}},catalog,geometry,true)
    assert.ok(quote.feasible && quote.total<=budget)
    assert.ok(quote.unverified>0)
    assert.equal(quote.units,state.quote.units)
    assert.ok(quote.lines.some(line=>line.kind==='desk'))
  }
})

function candidate(kind,sku,price,extra={}) {
  return {kind,sku,price,status:'listed',width:80,depth:40,height:60,...extra}
}
const line=(kind,sku,qty=1)=>({kind,sku,qty})

test('respeta cantidades, piezas protegidas y posiciones propias sin volver a cobrarlas',()=>{
  const state={
    settings:{locks:['bed'],customItems:[{slot:'office:0'},{slot:'chair:1'}]},
    catalog:[candidate('bed','a',80),candidate('bed','b',10),candidate('office','c',50),
      candidate('chair','d',30),candidate('chair','e',10),candidate('night','f',50),
      candidate('night','g',15,{maxUnits:1}),candidate('night','h',35),candidate('night','i',30)],
    quote:{lines:[line('bed','a'),line('chair','d'),line('night','f',2)]},
    alternatives:{night:[{sku:'h'},{sku:'i'}]},savings:{choices:{bed:'b',chair:'e',office:'c'}},
  }
  const original=structuredClone(state)
  assert.deepEqual(budgetPlans(state,175),[{night:'i'}])
  assert.deepEqual(budgetPlans(state,180)[0],{night:'h'})
  assert.deepEqual(state,original)
})

test('prioriza una recomendación vigente, descarta fichas incompatibles y conserva lo que ya cabe',()=>{
  const state={
    settings:{locks:[]},limits:{sofa:[150,90]},quote:{feasible:true,lines:[line('sofa','a')]},
    catalog:[candidate('sofa','a',100),candidate('sofa','b',70),candidate('sofa','c',80),
      candidate('sofa','d',50,{status:'unknown'}),candidate('sofa','e',20,{status:'excluded'}),
      candidate('sofa','f',10,{status:'sold'}),candidate('sofa','g',5,{width:170})],
    savings:{choices:{sofa:'c'}},
  }
  assert.deepEqual(budgetPlans(state,100),[{}])
  assert.deepEqual(budgetPlans(state,80)[0],{sofa:'c'})
  assert.deepEqual(budgetPlans(state,75)[0],{sofa:'b'})
  assert.deepEqual(budgetPlans(state,55),[{sofa:'d'}])
  assert.deepEqual(budgetPlans(state,1),[{sofa:'d'}])
  for(const invalid of [0,1.2,-1,NaN,1e10,'2MM'])assert.deepEqual(budgetPlans(state,invalid),[])
  state.missing=['escritorio']
  assert.deepEqual(budgetPlans(state,80),[])
})

test('TV y rack se evalúan juntos por ancho, fondo y carga',()=>{
  const state={
    settings:{locks:[]},quote:{lines:[line('tv','a'),line('console','b')]},
    catalog:[candidate('tv','a',80,{width:110,weight:12}),candidate('console','b',80,{width:120}),
      candidate('tv','c',30,{weight:8}),candidate('console','d',15,{maxWeight:6}),
      candidate('console','e',10,{depth:20}),candidate('console','f',40,{maxWeight:10})],
    savings:{choices:{tv:'c',console:'d'}},
  }
  assert.deepEqual(budgetPlans(state,75),[{tv:'c',console:'f'}])
})
