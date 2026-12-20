import assert from 'node:assert/strict'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {listings,planSizes} from '../market/catalog.js'
import {layout,fitsPlacement} from '../market/layout.js'
import {assess,selection} from '../market/quote.js'
import {validateGeometry} from '../property/geometry.js'
import {mirrorNorth,mirrorPlan,tracePlan} from '../public/plan-trace.js'
import {roomAt,roomProgram} from '../public/room-program.js'
import {marketStyles} from '../public/styles.js'
import {separateKitchen,tracedKitchen} from './separate-kitchen.js'
import {trialSet} from './layout-catalog.js'

const file=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
const {info,data}=await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true})
const arrayan=area=>({...tracePlan({...info,data},area),height:2.55})

function selectionFor(style='natural',seats=2) {
  const settings={style,priority:'style',district:'Ñuñoa',locks:[],seats}
  const catalog=assess([...listings,...planSizes],settings,'2026-12-19')
  const choices=selection(catalog,settings)
  const items=Object.fromEntries(catalog.map(item=>[item.sku,item]))
  for(const [kind,sku] of Object.entries(choices))items[kind]=items[sku]
  return {items,seats,compactBeds:planSizes.filter(p=>p.kind==='bed')}
}

function verifyMirrors(plan,options) {
  const result=layout(plan,true,options)
  assert.deepEqual(result.missing,[])
  const {placements,kitchen}=result
  assert.equal(new Set(placements.map(p=>p.id)).size,placements.length)
  assert.ok(fitsPlacement(plan,placements,options.items,kitchen))
  for(const axis of ['x','z']) {
    const reflected=mirrorPlan(plan,axis)
    const next=layout(reflected,true,options)
    const reverse=p=>({...p,[axis]:-p[axis] || 0,angle:mirrorNorth(p.angle,axis)})
    assert.deepEqual(next.placements,placements.map(reverse))
    assert.deepEqual(next.kitchen,reverse(kitchen))
    assert.deepEqual(next.missing,[])
    assert.deepEqual(next.omitted,result.omitted)
    assert.ok(fitsPlacement(reflected,next.placements,options.items,next.kitchen))
  }
  return result
}

test('cada estilo conserva dos camas, comedor y estar completo en 65 y 62 m² y en ambos espejos',()=>{
  for(const plan of [arrayan(65),arrayan(62)])for(const style of Object.keys(marketStyles)) {
    const {placements:p,omitted}=verifyMirrors(plan,selectionFor(style))
    assert.deepEqual(omitted,[])
    assert.deepEqual(p.map(part=>part.kind).sort(),
      ['bed','night','night','bed','night','night','sofa','rug','coffee','console','fridge',
       'dining','chair','chair','desk','office'].sort())
    const [first,second]=p.filter(part=>part.kind==='bed')
    assert.notEqual(first.roomId,second.roomId)
    assert.ok(second.sku)
  }
})

test('el mismo programa sobre el PNG espejado antes de trazar conserva el comedor',async()=>{
  for(const axis of ['flip','flop']) {
    const {info,data}=await sharp(file)[axis]().ensureAlpha().raw().toBuffer({resolveWithObject:true})
    const plan={...tracePlan({...info,data},62),height:2.55}
    const {placements,missing}=layout(plan,true,selectionFor())
    assert.deepEqual(missing,[])
    assert.equal(placements.filter(p=>p.kind==='chair').length,2)
  }
})

test('el comedor de 2, 4 o 6 cambia la distribución y aprovecha el ala en L',()=>{
  const plan=arrayan(65)
  for(const n of [2,4,6]) {
    const {placements}=verifyMirrors(plan,selectionFor('natural',n))
    assert.equal(placements.filter(p=>p.kind==='chair').length,n)
    if(n===4)assert.ok(placements.some(p=>p.x>2.85 && p.z> -1.1))
  }
  const options=selectionFor('natural',4)
  options.seats=6
  const smaller=layout(plan,true,options)
  assert.equal(smaller.placements.filter(p=>p.kind==='chair').length,4)
  assert.ok(smaller.omitted.includes('2 sillas de comedor'))
})

test('la cocina de 70 m² usa el recinto independiente, con o sin lavadora conectada',async()=>{
  for(const input of [separateKitchen,await tracedKitchen()]) {
    const plan=validateGeometry(input)
    const {rooms}=roomProgram(plan)
    const {placements,kitchen}=verifyMirrors(plan,selectionFor())
    const fridge=placements.find(p=>p.kind==='fridge')
    for(const pos of [kitchen,fridge])assert.equal(roomAt(rooms,pos.x,pos.z).type,'kitchen')
    assert.ok(!placements.some(p=>p.kind==='washer'))
    const marked=validateGeometry({...input,program:{...input.program,kitchen:{x:3.5,z:-3.5,angle:0},
      washer:{x:5,z:-1.5,angle:270},entrance:{x:-.55,z:-3.5}}})
    const next=verifyMirrors(marked,selectionFor())
    const washer=next.placements.find(p=>p.kind==='washer')
    assert.equal(washer.z,-1.5)
    assert.equal(washer.angle,270)
    assert.equal(next.kitchen.angle,0)
    assert.ok(Math.abs(next.kitchen.x-3.5)<next.kitchen.width/2 && next.kitchen.z< -2.95)
  }
})

test('la cocina integrada reduce el mesón para dejar la conexión en el punto indicado',()=>{
  const plan={...arrayan(65),program:{washer:{x:.2,z:-3.25,angle:0},kitchen:{x:1,z:-3.25,angle:0}}}
  const {placements,kitchen}=verifyMirrors(plan,selectionFor())
  assert.equal(placements.find(p=>p.kind==='washer').x,.2)
  assert.ok(placements.some(p=>p.kind==='fridge'))
  assert.ok(kitchen.width<2.165 && Math.abs(kitchen.x-1)<kitchen.width/2)
})

function bedroom(width,type='bedroom') {
  const a=width/2,b=1.5
  return validateGeometry({width,depth:3,height:2.55,scale:'width',
    walls:[[-a,-b,a,-b],[a,-b,a,b],[a,b,-a,b],[-a,b,-a,-b]]
      .map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.12})),
    program:{labels:[{id:'r1',type,x:0,z:0}]}})
}

// Estas fichas solo ejercitan la geometría, no se registran en las tiendas.
test('tallas sintéticas, veladores y elección por ejemplar sin deformar las camas',()=>{
  const options=trialSet(1,2)
  const {compactBeds}=options
  for(const [width,n,sku] of [[3.8,2,undefined],[2.45,1,undefined],[2.1,1,compactBeds[0].sku],[1.84,0,compactBeds[0].sku],[1.73,0,compactBeds[1].sku]]) {
    const plan=bedroom(width)
    const {placements,missing}=layout(plan,false,options)
    assert.deepEqual(missing,[])
    assert.equal(placements.filter(p=>p.kind==='night').length,n)
    assert.equal(placements.find(p=>p.kind==='bed').sku,sku)
  }
  const fixed={...options,bedChoices:{'r1:bed:0':compactBeds[0]}}
  assert.ok(layout(bedroom(1.73),false,fixed).missing.includes('dormitorio'))
  const studio=layout(bedroom(1.84,'studio'),true,options)
  assert.deepEqual(studio.placements.map(p=>p.kind),['bed'])
  assert.ok(studio.missing.includes('estar') && studio.omitted.includes('escritorio'))
})

test('una pieza que no toca muros puede cortar toda la ruta desde la puerta',()=>{
  const plan=validateGeometry({width:8,depth:6,height:2.55,scale:'width',
    walls:[[-4,-3,4,-3],[4,-3,4,3],[4,3,-4,3],[-4,3,-4,.45],[-4,-.45,-4,-3],
      [0,-3,0,-.45],[0,.45,0,3]].map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.12}))})
  const p={x:-2,z:0,kind:'desk',angle:90}
  const fits=width=>fitsPlacement(plan,[p],{desk:{width,depth:50}})
  assert.equal(fits(360),true)
  assert.equal(fits(550),false)
})

test('un sofá despega el respaldo del ventanal y la caché no comparte ajustes manuales',()=>{
  const plan=arrayan(65),options=selectionFor()
  const sofa={kind:'sofa',x:1,z:2.6,angle:180}
  assert.equal(fitsPlacement(plan,[sofa],options.items),false)
  assert.equal(fitsPlacement(plan,[{...sofa,z:2}],options.items),true)
  const first=layout(plan,true,options)
  first.placements[0].x=99
  assert.notEqual(layout(plan,true,options).placements[0].x,99)
})

test('la logia admite lavadora solo cuando se marca su conexión y conserva el recinto al reflejar',()=>{
  const program={bedrooms:1,bathrooms:1,labels:[
    {id:'r5',x:-3.2,z:-1.5,type:'laundry'},{id:'r4',x:3.5,z:-1.5,type:'kitchen'}]}
  const without=verifyMirrors(validateGeometry({...separateKitchen,program}),selectionFor())
  assert.ok(!without.placements.some(p=>p.kind==='washer'))
  assert.ok(without.omitted.includes('lavadora sin conexión confirmada'))
  const washer={x:-3.5,z:-3.5,angle:0}
  const plan=validateGeometry({...separateKitchen,program:{...program,washer}})
  const {placements}=verifyMirrors(plan,selectionFor())
  assert.deepEqual(placements.filter(p=>p.roomId==='r5').map(p=>p.kind),['washer'])
  assert.equal(placements.find(p=>p.kind==='washer').x,washer.x)
  assert.equal(placements.find(p=>p.kind==='fridge').roomId,'r4')
})

test('cada dormitorio tiene una cama y cambiar la del segundo respeta los otros dos',()=>{
  const plan=validateGeometry({...separateKitchen,program:{bedrooms:3,bathrooms:1,
    labels:[{id:'r4',type:'bedroom',x:3.5,z:-1.5}]}})
  const options=selectionFor()
  const beds=layout(plan,false,options).placements.filter(p=>p.kind==='bed')
  assert.equal(new Set(beds.map(p=>p.roomId)).size,3)
  const bedChoices={[beds[1].id]:options.compactBeds.at(-1)}
  const next=layout(plan,false,{...options,bedChoices}).placements.filter(p=>p.kind==='bed')
  assert.equal(next[1].sku,bedChoices[beds[1].id].sku)
  assert.deepEqual([next[0],next[2]],[beds[0],beds[2]])
})

test('el puesto se añade solo a pedido y usa la oficina si existe, sin quitar camas ni sillas del comedor',()=>{
  const office={bedrooms:1,bathrooms:1,labels:[{id:'r5',type:'office',x:-3,z:-1.5}]}
  for(const program of [office,separateKitchen.program]) {
    const plan=validateGeometry({...separateKitchen,program})
    const options=selectionFor()
    for(const work of [false,true]) {
      const {placements,omitted}=layout(plan,work,options)
      const pieces=placements.filter(p=>p.kind==='desk' || p.kind==='office')
      assert.deepEqual(pieces.map(p=>p.kind),work?['desk','office']:[])
      if(program===office)assert.deepEqual(placements.filter(p=>p.roomId==='r5'),pieces)
      assert.equal(placements.filter(p=>p.kind==='bed').length,program.bedrooms)
      assert.equal(placements.filter(p=>p.kind==='chair').length,2)
      assert.ok(!omitted.includes('escritorio'))
    }
  }
})

test('una comparación respeta los bordes reales de dos muebles ya girados a mano',()=>{
  const plan=bedroom(4)
  const items={desk:{width:150,depth:35},office:{width:40,depth:40}}
  const desk={kind:'desk',x:0,z:0,angle:45}
  const office={kind:'office',x:.6,z:.6,angle:45}
  assert.ok(fitsPlacement(plan,[desk,office],items))
  assert.ok(!fitsPlacement(plan,[desk,{...office,z:-.6}],items))
})

test('108 combinaciones de prueba con tallas, sillas, tipologías y espejos sin consultar tiendas',()=>{
  for(const plan of [arrayan(50),arrayan(62),arrayan(65),validateGeometry(separateKitchen)]) {
    for(const size of [0,1,2])for(const seats of [2,4,6]) {
      const {placements}=verifyMirrors(plan,trialSet(size,seats))
      assert.equal(placements.filter(p=>p.kind==='bed').length,2)
      assert.ok(!placements.some(p=>p.kind==='washer'))
    }
  }
})
