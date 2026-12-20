import assert from 'node:assert/strict'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {Vector3} from 'three'
import {catalog,placements} from '../engine/catalog.js'
import {listings} from '../market/catalog.js'
import {layout,capacities} from '../market/layout.js'
import {frameRoom,roomViews} from '../public/host/rooms.js'
import {kitchenReserve} from '../public/room-space.js'
import {floorShape} from '../public/plan-architecture.js'
import {planTour} from '../public/plan-tour.js'
import {tracePlan} from '../public/plan-trace.js'
import {canVisit,rooms} from '../public/tour.js'
import {createWalk} from '../public/walk-path.js'

const point=(x,z)=>new Vector3(x,1.6,z)
const wall=(z1,z2)=>({x1:0,x2:0,z1,z2,thickness:.12})
const flat={width:8,depth:6,walls:[wall(-3,.4),wall(1.3,3)]}
const own={place:{x:0,z:0,angle:45},item:{kind:'photoModel',width:180,depth:50}}

test('tocar suelo libre da una línea directa, sin atravesar muros ni salir del plano',()=>{
  const walk=createWalk({...flat,walls:[wall(-3,3)]})
  const start=point(-2,-1)
  const rug={place:{x:-2,z:0,angle:90},item:{kind:'rug',width:160,depth:120}}
  const route=walk.path(start,point(-2,1),[rug])
  assert.equal(route.getLength(),2)
  assert.deepEqual(route.getPointAt(.5),point(-2,0))
  assert.equal(walk.path(start,point(2,-1)),null)
  assert.equal(walk.path(start,point(-4.5,-1)),null)
  assert.equal(walk.path(start,point(0,0)),null)
  const next=walk.slide(start,4,1)
  assert.ok(next.x<-.19 && next.x>-.25 && Math.abs(next.z)<1e-6)
  assert.deepEqual(start,point(-2,-1))
})

test('una ruta dobla por el vano y evita el mueble, también en el tramo curvo',()=>{
  const walk=createWalk(flat)
  const pieces=[{...own,place:{x:-1.15,z:-.5,angle:40}}]
  const path=walk.path(point(-2.8,-1.8),point(3,-1.8),pieces)
  assert.ok(path.curves.some(c=>c.isQuadraticBezierCurve3))
  let crossed=false
  for(let i=0;i<=500;i++) {
    const p=path.getPointAt(i/500)
    assert.ok(Math.abs(p.y-1.6)<1e-6)
    assert.ok(walk.canStand(p.x,p.z,pieces))
    if(Math.abs(p.x)<.1) {
      assert.ok(p.z>.4 && p.z<1.3)
      crossed=true
    }
  }
  assert.ok(crossed)
  assert.equal(walk.path(point(-2.8,-1.8),point(3,-1.8),[
    {place:{x:0,z:.85},item:{kind:'photoModel',width:50,depth:100}},
  ]),null)
})

test('el deslizamiento respeta el giro y las nuevas medidas de una pieza propia',()=>{
  const walk=createWalk({...flat,walls:[]})
  const pieces=[structuredClone(own)]
  assert.ok(!walk.canStand(.58,-.58,pieces))
  assert.ok(walk.canStand(.58,.58,pieces))
  const next=walk.slide(point(.8,.8),-1.5,0,pieces)
  assert.ok(next.z>.9 && walk.canStand(next.x,next.z,pieces))
  pieces[0].item.width=60
  assert.ok(walk.canStand(.58,-.58,pieces))
  pieces[0].place.angle=0
  const exit=walk.slide(point(0,.1),0,1,pieces)
  assert.ok(exit.z>1)
  assert.deepEqual(walk.slide(point(0,.1),0,-1,pieces),point(0,.1))
})

function eye([x,y,z,az,el,d]) {
  return new Vector3(x,y,z).add(new Vector3().setFromSphericalCoords(d,Math.PI/2-el,az))
}

function visitAll(walk,stops,pieces,allowed) {
  for(const [from,start] of Object.entries(stops))for(const [to,end] of Object.entries(stops)) {
    if(from===to)continue
    const route=walk.path(start,end,pieces)
    const label=from+' → '+to
    assert.ok(route && route.getLength()>0,label)
    assert.ok(route.getPointAt(0).distanceTo(start)<1e-6,label)
    assert.ok(route.getPointAt(1).distanceTo(end)<1e-6,label)
    for(let i=0;i<=100;i++) {
      const {x,y,z}=route.getPointAt(i/100)
      assert.ok(y>=Math.min(start.y,end.y)-1e-6 && y<=Math.max(start.y,end.y)+1e-6,label)
      assert.ok(allowed(x,z,pieces) && walk.canStand(x,z,pieces),label)
    }
  }
}

test('Arrayán 604 permite caminar entre todos los ambientes, con las reservas del catálogo',async()=>{
  const image=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
  const {data,info}=await sharp(image).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const plan={...tracePlan({...info,data},65),height:2.55}
  const state={unit:{geometry:plan,bedrooms:2},...layout(plan,true),catalog:listings,limits:capacities}
  const pieces=state.placements.flatMap(place=>listings.filter(i=>i.kind===place.kind).map(item=>({place,item})))
  if(state.kitchen)pieces.push(kitchenReserve(state.kitchen))
  const stops={}
  for(const id of ['inside','living','bedroom','kitchen',...roomViews(state).map(v=>v.id)])
    assert.ok(frameRoom({move(_,pose){stops[id]=eye(pose)}},state,id))
  const {contains}=floorShape(plan)
  const walk=createWalk(plan,contains)
  assert.ok(!walk.canStand(state.kitchen?.x ?? 1.2,state.kitchen?.z ?? -2.7,pieces),'encimera de cocina')
  visitAll(walk,stops,pieces,planTour(plan,contains).canVisit)
})

test('Olivo 604 permite recorrer la planta de referencia por los umbrales',()=>{
  const pieces=placements.flatMap(place=>[...catalog,...listings].filter(i=>i.kind===place.kind).map(item=>({place,item})))
  const stops=Object.fromEntries(Object.entries(rooms).map(([id,pose])=>[id,eye(pose)]))
  visitAll(createWalk(null,null),stops,pieces,canVisit)
})
