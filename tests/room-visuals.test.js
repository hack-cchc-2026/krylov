import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {builtInKitchen} from '../public/plan-architecture.js'
import {inSpace,kitchenReserve} from '../public/room-space.js'
import {createWalk} from '../public/walk-path.js'
import {frameRoom} from '../public/host/rooms.js'
import {modelSite,itemAt} from '../public/photo/placement.js'
import {positionFurniture,furnitureKey} from '../public/photo/furniture.js'
import {planListings} from '../market/catalog.js'

const near=(x,y)=>assert.ok(Math.abs(x-y)<.0011,`${x} ≠ ${y}`)
const plan={width:6,depth:6,height:2.55,rooms:[{x:0,z:0,width:6,depth:6}],
  walls:[[-3,-3,3,-3],[3,-3,3,3],[3,3,-3,3],[-3,3,-3,-3]].map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.12}))}

test('el mesón sin artefactos conserva su centro, perfil y huella en todos los giros y tallas',()=>{
  for(const width of [1.2,1.48,2.165])for(const angle of [0,90,180,270]){
    const site={x:1.2,z:-.73,angle,width,depth:.69}
    const kitchen=builtInKitchen(T,[],site,2.2)
    kitchen.userData.cut({position:{x:0,y:1.6,z:0}},true)
    const bounds=new T.Box3().setFromObject(kitchen,true)
    const size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3())
    near(center.x,site.x)
    near(center.z,site.z)
    near(size.x,angle%180?site.depth:width)
    near(size.z,angle%180?width:site.depth)
    assert.ok(size.y>2 && size.y<2.2)
    assert.ok(kitchen.getObjectByProperty('isRectAreaLight',true)?.intensity>0)
  }
})

test('recorrido, editor y encuadre comparten la cocina aunque la lavadora esté en otro muro',()=>{
  const kitchen={x:0,z:-2.52,angle:0,width:1.48,depth:.69}
  const state={unit:{geometry:plan},kitchen,placements:[]}
  const walk=createWalk(plan)
  const pieces=[kitchenReserve(kitchen)]
  assert.equal(walk.canStand(0,-2.5,pieces),false)
  assert.equal(walk.canStand(1.4,-2.5,pieces),true)
  const site=modelSite(state)
  const size={width:42,height:80,depth:42,angle:0,z:-2.5}
  assert.equal(site.check({...size,x:0}).ok,false)
  assert.equal(site.check({...size,x:1.4}).ok,true)
  const moved={...state,placements:[{x:1.8,z:1.8,kind:'washer',angle:180}],catalog:planListings}
  for(const proposal of [state,moved]){
    let camera
    assert.equal(frameRoom({move:(_,pose)=>camera=pose},proposal,'kitchen'),'Cocina')
    near(camera[0],kitchen.x)
    near(camera[2],kitchen.z)
  }
})

test('el mismo ID conserva la cama elegida en otra posición de la lista',()=>{
  const [standard,small]=[150,105].map(width=>planListings.find(i=>i.kind==='bed' && i.width===width))
  const primary={id:'r1:bed:0',roomId:'r1',kind:'bed',x:0,z:1,angle:0}
  const secondary={id:'r2:bed:0',roomId:'r2',kind:'bed',x:1,z:-1,angle:90,sku:small.sku}
  const key=furnitureKey([primary,secondary],1)
  const move={x:2,z:1,angle:15}
  const {placements}=positionFurniture([secondary,primary],{[key]:move})
  assert.deepEqual(placements,[{...secondary,...move},primary])
  const state={settings:{choices:{bed:standard.sku}},catalog:planListings}
  assert.equal(itemAt(state,placements[0]).width,105)
  assert.equal(itemAt(state,placements[1]).width,150)
})

test('el encuadre evita una maceta aunque esté justo en el punto ideal para la cámara',()=>{
  const state={unit:{geometry:plan},placements:[]}
  function eye(plantReserve){
    let pose
    assert.equal(frameRoom({move:(_,p)=>pose=p,plantReserve},state,'inside'),'Living')
    const [x,,z,a,e,d]=pose
    return {x:x+Math.sin(a)*Math.cos(e)*d,z:z+Math.cos(a)*Math.cos(e)*d}
  }
  const place=eye()
  const moved=eye(()=>({place,item:{kind:'olive',width:59,depth:80,height:182}}))
  assert.ok(Math.abs(moved.x-place.x)>.4 || Math.abs(moved.z-place.z)>.5)
})

test('un mueble puede cruzar celdas de la misma habitación en L y nunca su entrante',()=>{
  const room={tiles:[[0,0,2,2],[0,2,2,4],[2,2,4,4]]}
  assert.ok(inSpace(room,2,3,2,1))
  assert.ok(inSpace(room,1,2,1,1))
  assert.equal(inSpace(room,2,2,1,1),false)
})
