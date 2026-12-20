import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { validateGeometry } from '../property/geometry.js'
import { createPortfolio } from '../property/index.js'
import { tracePlan, mirrorPlan, enclosedArea } from '../public/plan-trace.js'
import { marketStyles } from '../public/styles.js'
import { planListings as listings } from '../market/catalog.js'
import { assess, evaluate, selection, distribution } from '../market/quote.js'
import { createMarketStore } from '../market/store.js'

const day='2026-12-15'
const fixture=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
const {data,info}=await sharp(fixture).ensureAlpha().raw().toBuffer({resolveWithObject:true})
const {width,depth,walls,rooms}=tracePlan({...info,data},65)
const input={width,depth,walls,height:2.55,scale:'area'}
const plan=validateGeometry(input)
const tiny={
  width:2,depth:3,height:2.2,scale:'area',
  walls:[[-1,-1.5,1,-1.5],[1,-1.5,1,1.5],[-1,1.5,1,1.5],[-1,1.5,-1,-1.5]]
    .map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.1}))
}

function proposal(style='natural',work=true) {
  const settings={style,work,keys:day,deadline:'2026-12-21',district:'Ñuñoa',priority:'style',budget:3_000_000,locks:[]}
  const catalog=assess(listings,settings,day)
  settings.choices=selection(catalog,settings)
  return {settings,catalog}
}

test('el servidor reconstruye los recintos en metros y descarta entradas manipuladas',()=>{
  assert.deepEqual(plan.rooms,rooms)
  assert.equal(plan.rooms.length,4)
  assert.deepEqual(validateGeometry({...input,scale:'width'}).rooms,rooms)
  for(const primary of [0,3,-1,9,null,1.5])assert.throws(()=>validateGeometry({...input,primary}),{status:400})
  for(const patch of [
    {rooms},{frame:{}},{image:'data:image/png;base64,'},{placements:[]},{height:null},{width:Infinity},
    {height:1},{depth:NaN},{scale:'guess'},{width:'10'},{walls:[]},{walls:Array(181).fill(walls[0])},
    {walls:walls.filter(w=>w.x1!==5 || w.x2!==5)}
  ]) assert.throws(()=>validateGeometry({...input,...patch}),{status:400})
  for(const patch of [{x1:-20},{x2:NaN},{x2:walls[0].x1},{z1:0},{thickness:-1},{thickness:1},{text:'extra'}]){
    const edited=[{...walls[0],...patch},...walls.slice(1)]
    assert.throws(()=>validateGeometry({...input,walls:edited}),{status:400})
  }
})

// Las cuatro puertas del dibujo se comprueban contra sus coordenadas originales.
// Las dimensiones vienen del SKU cotizado, sin usar el cálculo interno de layout.
const obstacles=[
  {x:-.87,z:-3.25,w:.9,d:1.5},{x:3.345,z:-1.1,w:.99,d:1.5},
  {x:-1.55,z:-.75,w:1.5,d:.86},{x:-1.55,z:.67,w:1.5,d:.86},
  ...walls.map(({x1,z1,x2,z2,thickness:t})=>({
    x:(x1+x2)/2,z:(z1+z2)/2,w:Math.abs(x2-x1)+t,d:Math.abs(z2-z1)+t
  }))
]
function checkSpace(placements,items) {
  const occupied=[]
  for(const {kind,x,z,angle,sku} of placements) {
    const item=items.get(sku ?? kind)
    assert.ok([0,90,180,270].includes(angle))
    const w=(angle%180?item.depth:item.width)/100
    const d=(angle%180?item.width:item.depth)/100
    assert.ok(Math.abs(x)+w/2<=plan.width/2 && Math.abs(z)+d/2<=plan.depth/2,kind)
    for(const box of [...obstacles,...(kind==='rug'?[]:occupied)]) {
      assert.ok(Math.abs(x-box.x)>=(w+box.w)/2-.001 || Math.abs(z-box.z)>=(d+box.d)/2-.001,
        kind+' se superpone con '+(box.kind||'un muro o puerta'))
    }
    if(kind!=='rug') occupied.push({kind,x,z,w,d})
  }
}

test('al elegir el dormitorio principal se intercambian las tallas de cama y el escritorio sin cambiar el subtotal',()=>{
  const {settings,catalog}=proposal()
  const initial=evaluate(settings,catalog,plan)
  const other=evaluate(settings,catalog,validateGeometry({...input,primary:1}))
  assert.ok(initial.placements.find(p=>p.kind==='bed').z>0)
  assert.ok(other.placements.find(p=>p.kind==='bed').z<0)
  assert.ok(other.placements.find(p=>p.kind==='desk').z>0)
  assert.deepEqual(initial.quote,other.quote)
  assert.equal(other.quote.feasible,true)
})

test('cada estilo cobra los SKU colocados, conserva acceso y respeta muros y giros',()=>{
  for(const style of Object.keys(marketStyles)) for(const work of [true,false]) {
    const {settings,catalog}=proposal(style,work)
    const {quote,placements,missing}=evaluate(settings,catalog,plan)
    assert.deepEqual(missing,[])
    assert.equal(quote.feasible,true,style+' '+quote.reasons.join(' '))
    assert.equal(quote.units,work?17:15)
    assert.equal(placements.filter(p=>p.kind==='bed').length,2)
    assert.equal(placements.some(p=>p.kind==='washer'),false)
    const skus=placements.map(p=>p.sku ?? settings.choices[p.kind]).concat(settings.choices.tv)
    assert.deepEqual(quote.lines.flatMap(l=>Array(l.qty).fill(l.sku)).sort(),skus.sort())
    assert.equal(placements.some(p=>p.kind==='desk'),work)
    // La TV se monta sobre el rack, por lo que no ocupa otra posición en el piso.
    const kinds=[...placements.map(p=>p.kind),'tv']
    assert.deepEqual(quote.lines.flatMap(l=>Array(l.qty).fill(l.kind)).sort(),kinds.sort())
    const items=new Map()
    for(const line of quote.lines) {
      const item=catalog.find(p=>p.sku===line.sku)
      assert.equal(item.kind,line.kind)
      assert.equal(item.price*line.qty,line.subtotal)
      items.set(item.sku,item)
      if(settings.choices[item.kind]===item.sku)items.set(item.kind,item)
    }
    checkSpace(placements,items)
    assert.equal(quote.lines.reduce((sum,l)=>sum+l.subtotal,0),quote.total)
    assert.equal(quote.schedule.reduce((sum,g)=>sum+g.subtotal,0),quote.total)
    assert.deepEqual(quote.schedule.flatMap(g=>g.skus).sort(),quote.lines.map(l=>l.sku).sort())
  }
})

test('cambiar el sofá mantiene el trazado, recalcula el total y descarta un sofá sobredimensionado',()=>{
  const {settings,catalog}=proposal()
  const original=evaluate(settings,catalog,plan)
  const option=original.alternatives.sofa.find(o=>o.feasible && o.total!==original.quote.total)
  assert.ok(option)
  const choices={...settings.choices,sofa:option.sku}
  const alternative=evaluate({...settings,choices},catalog,plan,false,original)
  assert.deepEqual(alternative.placements,original.placements)
  assert.equal(alternative.quote.total,option.total)
  // En el brazo de la L incluso un sofá de cuatro metros cabe en este
  // sentido. Se rechaza cuando la huella real alcanza el ventanal lateral.
  const wider=catalog.map(p=>p.sku===option.sku?{...p,width:400}:p)
  assert.equal(evaluate({...settings,choices},wider,plan,true,original).feasible,true)
  const tooLarge=catalog.map(p=>p.sku===option.sku?{...p,width:600}:p)
  const locks=Object.keys(choices).filter(kind=>kind!=='chair')
  const rejected=evaluate({...settings,choices,locks},tooLarge,plan,false,original)
  assert.equal(rejected.quote.feasible,false)
  assert.match(rejected.quote.reasons.join(' '),/excede el espacio/i)
  assert.equal(rejected.savings,null)
  const overBudget=evaluate({...settings,budget:original.quote.total-1,locks:Object.keys(settings.choices)},catalog,plan)
  assert.equal(overBudget.quote.feasible,false)
  assert.match(overBudget.quote.reasons.join(' '),/tope/i)
  assert.equal(overBudget.savings,null)
})

test('una planta de 6 m² no puede completarse con productos más baratos ni con el plano de referencia',()=>{
  const small=validateGeometry(tiny)
  const {settings,catalog}=proposal()
  const result=evaluate(settings,catalog,small)
  assert.ok(result.missing.includes('cocina'))
  assert.ok(result.missing.includes('estar') || result.missing.includes('dormitorio'))
  assert.equal(result.quote.units,result.placements.length)
  assert.ok(!result.quote.lines.some(l=>l.kind==='tv' || l.kind==='chair' || l.kind==='washer'))
  assert.deepEqual(result.placements,distribution(settings,catalog,small).placements)
  assert.equal(result.quote.feasible,false)
  assert.match(result.quote.reasons.join(' '),/espacio/i)
  assert.equal(result.savings,null)
  assert.ok(Object.values(result.alternatives).flat().every(o=>!o.feasible))
})

test('recalibrar una unidad invalida la propuesta anterior y bloquea la preparación antes de consultar tiendas',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'habita-geometry-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const portfolio=createPortfolio(dir)
  const {units:[unit]}=portfolio.act({type:'create',role:'inmobiliaria',project:'Parque',district:'Ñuñoa',
    units:[{unit:'302',floor:3,area:65,bedrooms:2,bathrooms:1}],geometry:input})
  assert.equal(unit.reference,false)
  assert.deepEqual(createPortfolio(dir).get(unit.id).geometry,plan)
  const store=createMarketStore(dir,()=>assert.fail('No se debe consultar stock'),()=>day,portfolio.get)
  const id=unit.id
  const start=store.get(id)
  const before=await store.act(id,{version:start.version,type:'configure',patch:{work:true}})
  assert.equal(before.quote.feasible,true)
  assert.deepEqual(before.placements,distribution(before.settings,before.catalog,before.unit.geometry).placements)
  assert.throws(()=>portfolio.act({type:'update',id,area:6}),{status:400})
  assert.throws(()=>portfolio.act({type:'update',id,area:6,geometry:input}),{status:400})
  portfolio.act({type:'update',id,geometry:tiny,area:6,bedrooms:0})
  await assert.rejects(store.act(id,{version:before.version,type:'prepare'}),{status:409})
  const after=store.get(id)
  assert.ok(after.version>before.version)
  assert.equal(after.quote.feasible,false)
  assert.deepEqual(after.placements,distribution(after.settings,after.catalog,after.unit.geometry).placements)
  await assert.rejects(store.act(id,{version:after.version,type:'prepare'}),{status:409})
  assert.equal(store.get(id).prepared,null)
})

test('la geometría acepta un espejo que se aplica a los muros antes de reconstruir los recintos',()=>{
  assert.deepEqual(validateGeometry({...input,mirror:'none'}),plan)
  for(const axis of ['x','z']){
    const mirrored=validateGeometry({...input,mirror:axis})
    assert.deepEqual(mirrored.walls,mirrorPlan(plan,axis).walls)
    assert.deepEqual(mirrored.rooms,mirrorPlan(plan,axis).rooms)
    assert.equal(enclosedArea(mirrored),enclosedArea(plan))
    assert.equal('mirror' in mirrored,false)
  }
  assert.throws(()=>validateGeometry({...input,mirror:'y'}),{status:400})
  assert.throws(()=>validateGeometry({...input,mirror:true}),{status:400})
})
