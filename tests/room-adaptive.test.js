import assert from 'node:assert/strict'
import test from 'node:test'
import {layout,fitsPlacement} from '../market/layout.js'
import {siteFor,footprint} from '../market/layout-space.js'
import {validateGeometry} from '../property/geometry.js'
import {mirrorPlan} from '../public/plan-trace.js'
import {trialSet} from './layout-catalog.js'

const line=(x1,z1,x2,z2)=>({x1,z1,x2,z2,thickness:.12})

// Dos dormitorios a la izquierda. El estar tiene acceso superior y
// ventanal inferior, y la cocina puede tener un frente confirmado.
function apartment(depth,anchor=false,width=6.35) {
  const x=width/2,z=depth/2,partition=3.1-x,door=partition+.72
  const walls=[
    line(-x,-z,-x,z),line(-x,-z,door-.45,-z),line(door+.45,-z,x,-z),line(x,-z,x,z),
    line(-x,z,partition+.52,z),line(x-.42,z,x,z),line(-x,0,partition,0),
    line(partition,-z,partition,-1.73),line(partition,-.88,partition,.88),line(partition,1.73,partition,z)
  ]
  const program=anchor?{kitchen:{x:x-1.65,z:-z,angle:0}}:{}
  return validateGeometry({width,depth,height:2.55,scale:'area',walls,program})
}

test('el presupuesto se adapta al tamaño de la planta y recupera un escritorio',()=>{
  const plan=apartment(5.45,true),options=trialSet(0,2)
  const small=siteFor(plan).checkLimit,large=siteFor(apartment(17,false,20)).checkLimit
  assert.ok(small>large && large>=180 && small<=720)
  // Con 180 comprobaciones se agotaba el presupuesto antes de probar
  // un velador menos en el dormitorio donde sí cabe el escritorio.
  for(const p of [plan,mirrorPlan(plan,'x'),mirrorPlan(plan,'z')]) {
    const {placements,kitchen,missing,omitted}=layout(p,true,options)
    assert.deepEqual(missing,[])
    assert.deepEqual(omitted,[])
    assert.ok(fitsPlacement(p,placements,options.items,kitchen))
    const count=kind=>placements.filter(part=>part.kind===kind).length
    assert.equal(count('desk'),1)
    assert.equal(count('chair'),2)
    assert.equal(count('bed'),2)
  }
})

test('prefiere dejar 60 cm entre estar y comedor conservando el conjunto completo',()=>{
  const plan=apartment(5.96),options=trialSet(0,2)
  const {placements,kitchen,missing,omitted}=layout(plan,true,options)
  assert.deepEqual(missing,[])
  assert.deepEqual(omitted,[])
  assert.ok(fitsPlacement(plan,placements,options.items,kitchen))
  const boxes=placements.map(p=>{
    const item=options.items[p.sku??p.kind]
    return footprint(p,item.width/100,item.depth/100)
  })
  const living=boxes.filter(b=>['sofa','console','coffee'].includes(b.kind))
  const dining=boxes.filter(b=>['chair','dining'].includes(b.kind))
  assert.equal(living.length,3)
  assert.equal(dining.length,3)
  for(const a of living)for(const b of dining){
    const dx=Math.max(0,Math.abs(a.x-b.x)-(a.w+b.w)/2)
    const dz=Math.max(0,Math.abs(a.z-b.z)-(a.d+b.d)/2)
    assert.ok(Math.hypot(dx,dz)>=.60)
  }
})

test('llegar solo al respaldo del sofá no da acceso al asiento',()=>{
  const x=1.5,z=2.25
  const plan=validateGeometry({width:2*x,depth:2*z,height:2.55,scale:'width',walls:[
    line(-x,-z,-.45,-z),line(.45,-z,x,-z),line(x,-z,x,z),line(x,z,-x,z),line(-x,z,-x,-z)
  ]})
  const fits=angle=>fitsPlacement(plan,[{kind:'sofa',x:0,z:1.48,angle}],{sofa:{width:236,depth:86}})
  assert.equal(fits(0),false)
  assert.equal(fits(180),true)
})
