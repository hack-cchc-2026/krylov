import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { listings } from '../market/catalog.js'
import { layout, capacities } from '../market/layout.js'
import { inSpace, spaces } from '../public/room-space.js'
import { tracePlan, mirrorPlan } from '../public/plan-trace.js'
import { planTour } from '../public/plan-tour.js'
import { frameRoom, roomViews, roomAt } from '../public/host/rooms.js'
import { roomsFor } from '../public/showroom.js'
import { bathrooms, bathroomReserves } from '../public/bath-fixtures.js'
import { clearOfFurniture } from '../public/tour.js'

// Baño del plano de ejemplo de 65 m²: equipamiento fijo, nombre y recorrido.
const image=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
const {data,info}=await sharp(image).ensureAlpha().raw().toBuffer({resolveWithObject:true})
const plan={...tracePlan({...info,data},65),height:2.55}
const versions={
  original:plan,
  espejo:{...mirrorPlan(plan,'x'),height:2.55},
  vertical:{...mirrorPlan(plan,'z'),height:2.55},
}
const apartment=(geometry,work=false)=>({unit:{geometry,bedrooms:2},...layout(geometry,work),catalog:listings,limits:capacities})

// Huella en planta de una pieza girada en múltiplos de 90°.
function footprint({x,z,angle,width,depth}) {
  const swap=Boolean(Math.round(angle/90)%2)
  const w=swap?depth:width,d=swap?width:depth
  return [x-w/2,z-d/2,x+w/2,z+d/2]
}
const overlap=(a,b)=>Math.min(a[2],b[2])-Math.max(a[0],b[0])>.001 && Math.min(a[3],b[3])-Math.max(a[1],b[1])>.001

for (const [name,geometry] of Object.entries(versions)) {
  test(`el baño del ejemplo (${name}) tiene WC, lavamanos y ducha dentro del recinto`,()=>{
    const [bath,...rest]=bathrooms(geometry)
    assert.equal(rest.length,0)
    assert.equal(bath.room.type,'bathroom')
    assert.deepEqual(bath.fixtures.map(f=>f.kind).sort(),['basin','shower','toilet'])
    const boxes=bath.fixtures.map(footprint)
    const {x0,x1,z0,z1}=bath.box
    for (const [a,b,c,d] of boxes) assert.ok(a>=x0-1e-6 && c<=x1+1e-6 && b>=z0-1e-6 && d<=z1+1e-6,name)
    for (let i=0;i<boxes.length;i++) for (let j=i+1;j<boxes.length;j++) assert.ok(!overlap(boxes[i],boxes[j]),name)
    // El paso de la puerta queda libre: 60 cm hacia el interior en todo su ancho.
    const {side,a,b}=bath.door
    const pass=side==='z1'?[a,z1-.6,b,z1]:side==='z0'?[a,z0,b,z0+.6]:side==='x1'?[x1-.6,a,x1,b]:[x0,a,x0+.6,b]
    assert.ok(boxes.every(box=>!overlap(box,pass)),name)
    // Cada artefacto apoya su espalda en un muro.
    for (const f of bath.fixtures) {
      if (f.kind==='shower') continue
      const back=[f.x-Math.sin(f.angle*Math.PI/180)*f.depth/2,f.z-Math.cos(f.angle*Math.PI/180)*f.depth/2]
      assert.ok(Math.min(back[0]-x0,x1-back[0],back[1]-z0,z1-back[1])<.01,`${name} ${f.kind}`)
    }
  })
}

test('el reflejo conserva la distribución del baño',()=>{
  const key=geometry=>bathrooms(geometry)[0].fixtures.map(({kind,x,z})=>[kind,x,z])
  assert.deepEqual(key(versions.espejo),key(plan).map(([kind,x,z])=>[kind,-x,z]))
  assert.deepEqual(key(versions.vertical),key(plan).map(([kind,x,z])=>[kind,x,-z]))
})

test('el equipamiento fijo no entra en la propuesta ni en la cotización',()=>{
  const state=apartment(plan)
  const kinds=new Set(['toilet','basin','shower'])
  assert.ok(state.placements.every(p=>!kinds.has(p.kind)))
  assert.ok(listings.every(item=>!kinds.has(item.kind)))
  assert.ok(bathroomReserves(plan).every(({place,item})=>kinds.has(place.kind) && !item.sku && item.width>0))
})

test('el selector muestra un solo Baño y la cámara llega dentro de él sin pisar los artefactos',()=>{
  for (const [name,geometry] of Object.entries(versions)) {
    const state=apartment(geometry)
    const views=roomViews(state)
    const rooms=roomsFor({...state,market:true},views)
    assert.deepEqual(rooms.filter(([,label])=>label.startsWith('Baño')),[['room4','Baño']],name)
    let pose
    assert.equal(frameRoom({move(_,target){pose=target}},state,'room4'),'Baño')
    const [x,,z,az,el,d]=pose
    const eye=[x+Math.sin(az)*Math.cos(el)*d,z+Math.cos(az)*Math.cos(el)*d]
    const bath=spaces(geometry).rooms.find(r=>r.type==='bathroom')
    assert.ok(inSpace(bath,...eye),name)
    assert.equal(roomAt(state,...eye),'room4',name)
    const fixtures=bathroomReserves(geometry)
    assert.ok(clearOfFurniture(...eye,fixtures,.1),name)
    const {canVisit}=planTour(geometry,(a,b)=>inSpace(bath,a,b))
    assert.ok(canVisit(...eye,fixtures),name)
  }
})

test('un plano sin baño reconocible no recibe artefactos',()=>{
  assert.deepEqual(bathrooms({width:4,depth:3,walls:[]}),[])
  assert.deepEqual(bathrooms(null),[])
})
