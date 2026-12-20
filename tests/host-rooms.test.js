import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { listings } from '../market/catalog.js'
import { layout, capacities } from '../market/layout.js'
import { inSpace,spaces,kitchenReserve } from '../public/room-space.js'
import { tracePlan } from '../public/plan-trace.js'
import { planTour } from '../public/plan-tour.js'
import { frameRoom, roomViews, zoomLevels } from '../public/host/rooms.js'
import { roomsFor } from '../public/showroom.js'
import { bathroomReserves } from '../public/bath-fixtures.js'

const image=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
const {data,info}=await sharp(image).ensureAlpha().raw().toBuffer({resolveWithObject:true})
const plan={...tracePlan({...info,data},65),height:2.55}

function apartment(work=true,geometry=plan,bedrooms=2) {
  return {unit:{geometry,bedrooms},...layout(geometry,work),catalog:listings,limits:capacities}
}

function frame(state,id,zoom=1) {
  let pose
  const label=frameRoom({move(name,target){
    assert.ok(['inside','living','bedroom','kitchen'].includes(name))
    assert.equal(pose,undefined)
    pose=target
  }},state,id,zoom)
  assert.ok(label && pose?.length===6 && pose.every(Number.isFinite),id)
  return pose
}

const contains=(room,x,z)=>Math.abs(room.x-x)<room.width/2 && Math.abs(room.z-z)<room.depth/2

test('los selectores agrupan los dormitorios por número y conservan los demás recintos',()=>{
  const state=apartment()
  assert.deepEqual(roomsFor(state,roomViews(state)).slice(3),[
    ['bedroom','Dormitorio 1'],['bedroom2','Dormitorio 2'],['workspace','Escritorio'],
    ['room1','Recinto 1'],['room4','Baño'],
  ])
  const extra={x:3.925,z:1.3,width:2.15,depth:3.2}
  const other=apartment(false,{...plan,rooms:[...plan.rooms,extra]},3)
  assert.deepEqual(roomsFor(other,roomViews(other)).slice(3,6),[
    ['bedroom','Dormitorio 1'],['bedroom2','Dormitorio 2'],['bedroom3','Dormitorio 3'],
  ])
  assert.deepEqual(roomsFor({market:true}).slice(3),[['bedroom','Dormitorio'],['bathroom','Baño']])
})

test('el plano 604 permite acercarse y alejarse en todos los recintos sin salir ni atravesar un muro',()=>{
  const state=apartment()
  const views=roomViews(state)
  assert.deepEqual(views.map(v=>v.id),['workspace','room1','bedroom2','room4'])
  assert.deepEqual(views.filter(v=>v.label.includes('Baño')),[{id:'room4',label:'Baño'}])
  const pieces=state.placements.flatMap(place=>listings.filter(i=>i.kind===place.kind).map(item=>({place,item})))
  if(state.kitchen)pieces.push(kitchenReserve(state.kitchen))
  pieces.push(...bathroomReserves(plan))
  for (const id of ['inside','living','bedroom','kitchen',...views.map(v=>v.id)]) {
    const shots=zoomLevels.map(zoom=>frame(state,id,zoom))
    assert.ok(shots.every((pose,i)=>!i || pose[5]<shots[i-1][5]),id)
    for (const [x,,z,az,el,d] of shots) {
      assert.ok(Math.abs(shots[0][3]-az)<1e-6,'No girar al acercarse en '+id)
      const room=spaces(plan).rooms.find(room=>inSpace(room,x,z))
      const {canVisit}=planTour(plan,(a,b)=>inSpace(room,a,b))
      const dx=Math.sin(az)*Math.cos(el)*d,dz=Math.cos(az)*Math.cos(el)*d
      assert.ok(canVisit(x+dx,z+dz,pieces),id)
      for (let i=1;i<100;i++) assert.ok(canVisit(x+dx*i/100,z+dz*i/100,[]),id)
    }
  }
})

test('la vista de trabajo sigue al escritorio y la silla al invertir el dormitorio principal',()=>{
  for (const primary of [1,2]) {
    const state=apartment(true,{...plan,primary})
    const desk=state.placements.find(p=>p.kind==='desk'),chair=state.placements.find(p=>p.kind==='office')
    const [x,,z,,,d]=frame(state,'workspace')
    assert.equal(x,(desk.x+chair.x)/2)
    assert.equal(z,(desk.z+chair.z)/2)
    assert.ok(!contains(plan.rooms[primary],x,z))
    const bedroom=frame(state,'bedroom2')
    const bed=state.placements.find(p=>p.kind==='bed' && !contains(plan.rooms[primary],p.x,p.z))
    assert.ok(bed && d>0)
    assert.deepEqual([bedroom[0],bedroom[2]],[bed.x,bed.z])
    const main=frame(state,'bedroom')
    assert.ok(contains(plan.rooms[primary],main[0],main[2]))
  }
})

test('la pieza vacía y un tercer dormitorio tienen toma propia aunque el puesto esté en otra parte',()=>{
  const extra={x:3.925,z:1.3,width:2.15,depth:3.2}
  const state=apartment(false,{...plan,rooms:[...plan.rooms,extra]},3)
  const ids=roomViews(state).map(v=>v.id)
  assert.ok(!ids.includes('workspace'))
  assert.ok(ids.includes('bedroom2') && ids.includes('bedroom3'))
  const [x,,z]=frame(state,'bedroom3')
  assert.ok(contains(extra,x,z))
  state.placements.push({kind:'desk',x:1,z:-1.6,angle:180},{kind:'office',x:1,z:-1,angle:180})
  const desk=frame(state,'workspace')
  assert.ok(contains(plan.rooms[0],desk[0],desk[2]))
  const empty=frame(state,'bedroom2')
  assert.ok(contains(plan.rooms[1],empty[0],empty[2]))
  state.placements=[]
  const main=frame(state,'bedroom')
  assert.ok(contains(plan.rooms[2],main[0],main[2]))
})

test('el segundo dormitorio sigue accesible si el escritorio está contra un muro',()=>{
  const state=apartment(false)
  const room=plan.rooms[1]
  state.placements.push({kind:'desk',x:room.x-room.width/2+.1,z:room.z,angle:0})
  const [x,,z]=frame(state,'bedroom2')
  const bed=state.placements.find(p=>p.kind==='bed' && contains(room,p.x,p.z))
  assert.deepEqual([x,z],[bed.x,bed.z])
})

test('omite destinos sin encuadre válido y conserva la cámara de referencia cuando no hay plano',()=>{
  const scene={move:assert.fail,focus:assert.fail}
  const state=apartment(false)
  for (const id of ['workspace','bedroom3','bathroom','room99','constructor'])
    assert.equal(frameRoom(scene,state,id),undefined)
  for (const zoom of [-1,NaN,Infinity,0])
    assert.equal(frameRoom(scene,state,'room1',zoom),undefined)
  const blocked={...plan,rooms:[{x:0,z:0,width:.3,depth:.3}]}
  assert.equal(frameRoom(scene,apartment(false,blocked),'room1'),undefined)
  const reference={placements:[{kind:'desk'}]}
  assert.equal(frameRoom({focus:kind=>assert.equal(kind,'desk')},reference,'workspace'),'Escritorio')
  assert.equal(frameRoom(scene,reference,'room1'),undefined)
})
