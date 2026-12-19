import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {apertures} from '../public/apertures.js'
import {buildArchitecture} from '../public/plan-architecture.js'

const wall=(x1,z1,x2,z2)=>({x1,z1,x2,z2,thickness:.12})
const unit={
  height:2.55,width:6,depth:4,
  walls:[wall(-3,2,-1,2),wall(1,2,3,2),wall(3,2,3,-2),wall(3,-2,-3,-2),wall(-3,-2,-3,2)],
}

function read(field,x,z){
  const {width,height,data}=field.texture.image
  const i=Math.floor(width*(.5+x/unit.width)),j=Math.floor(height*(.5+z/unit.depth))
  return data.slice(4*(i+j*width),4*(1+i+j*width))
}

test('el cielo visible responde a la orientación, a la distancia y a los tabiques',()=>{
  const open=apertures(unit)
  assert.ok(open.sun.z>Math.abs(open.sun.x))
  assert.ok(read(open,0,1.1)[1]>128)
  assert.ok(read(open,0,1.1)[2]>read(open,0,-1.1)[2])
  const blocked=apertures({...unit,walls:[...unit.walls,wall(-3,0,3,0)]})
  assert.equal(read(blocked,0,-1.1)[2],0)
  assert.deepEqual(read(blocked,0,1.1),read(open,0,1.1))
  const rotated=apertures({...unit,width:4,depth:6,walls:unit.walls.map(w=>wall(-w.z1,w.x1,-w.z2,w.x2))})
  assert.ok(rotated.sun.x< -Math.abs(rotated.sun.z))
  assert.equal(apertures({...unit,walls:[...unit.walls,wall(-1,2,1,2)]}),null)
})

test('la cortina y la sombra exterior conservan la exposición entre cuadros',()=>{
  const apartment=buildArchitecture(T,unit)
  const single=[]
  apartment.group.traverse(({material})=>{
    if(material?.transparent && material.side===T.DoubleSide)single.push(material)
  })
  assert.ok(single.length>=3)
  assert.ok(single.every(m=>m.forceSinglePass))
  apartment.dispose()
})
