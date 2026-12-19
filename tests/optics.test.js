import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { captureLens, lensSamples } from '../public/optics.js'
import { footprint } from '../public/contact.js'
import { furnished } from '../public/objects.js'
import { listings } from '../market/catalog.js'

test('El diafragma mantiene el detalle enfocado y restaura la cámara descentrada', () => {
  const camera=new T.PerspectiveCamera(54,1.65,.033,90)
  const w=1650,h=1000
  camera.position.set(1.7,1.46,4.8)
  camera.lookAt(-.46,.91,-.7)
  camera.setViewOffset(w,h,-51,32,w,h)
  camera.updateMatrixWorld()
  camera.focus=2.74
  const before=camera.clone(), lens=captureLens(camera)
  const focus=new T.Vector3(.22,.61,-camera.focus).applyMatrix4(camera.matrixWorld)
  const near=new T.Vector3(0,0,-.4).applyMatrix4(camera.matrixWorld)
  const target=focus.clone().project(camera)
  const fg=near.clone().project(camera)
  const accumulated=new T.Vector3()
  for(let sample=1;sample<=lensSamples;sample++){
    lens.expose(sample,w,h)
    const dx=focus.clone().project(camera).sub(target)
    assert.ok(Math.abs(dx.x*w) <= .53 && Math.abs(dx.y*h) <= .53)
    const blur=near.clone().project(camera).sub(fg).sub(dx)
    assert.ok(blur.length()*h>1)
    accumulated.add(camera.position.clone().sub(before.position))
    lens.restore()
    assert.deepEqual(camera.position,before.position)
    assert.deepEqual(camera.matrixWorld,before.matrixWorld)
    assert.deepEqual(camera.projectionMatrix,before.projectionMatrix)
    assert.deepEqual(camera.projectionMatrixInverse,before.projectionMatrixInverse)
  }
  assert.ok(accumulated.length()<1e-10)
})

test('La sombra sigue el apoyo de cada pata y la penumbra cambia con la altura', () => {
  const parts = []
  for (const x of [-.36,.36]) for (const z of [-.32,.32]) {
    const lift=x<0 && z<0 ? .31 : 0
    parts.push({geometry:new T.BoxGeometry(.052,.72,.052).translate(x,.36+lift,z)})
  }
  parts.push({geometry:new T.BoxGeometry(.88,.03,.84).translate(0,.747,0)})
  const plane=footprint(.88,.84,'test-legs',parts)
  const {width,height,data}=plane.material.map.image
  function opacity(x,z){
    const j=Math.floor(width*(.5+x/plane.geometry.parameters.width))
    const k=Math.floor(height*(.5-z/plane.geometry.parameters.height))
    return data[(k*width+j)*4+3]
  }
  assert.ok(opacity(.36,.32)>160)
  assert.ok(opacity(-.36,.32)>160)
  assert.ok(opacity(-.36,-.32)<24)
  assert.ok(opacity(0,0)<24)
  assert.ok(opacity(.43,-.32)>opacity(.57,-.32))
  assert.equal(opacity(.7,.7),0)
  const clone=footprint(.88,.84,'test-legs',parts,.011)
  assert.equal(clone.material,plane.material)
  assert.equal(clone.position.y,.011)
  assert.notEqual(clone.position.y,plane.position.y)
})

test('La caída del cubrecama se reutiliza sin alterar el color ni la trama de otra propuesta', () => {
  const bed=listings.find(item=>item.kind==='bed')
  const create=style=>{
    const group=furnished(bed,null,style)
    let cloth
    group.traverse(mesh=>{if(mesh.material?.name==='cloth')cloth=mesh.geometry.attributes})
    assert.ok(cloth)
    return cloth
  }
  const first=create('coastal')
  const initial=first.color.array.slice()
  const second=create('japandi')
  assert.deepEqual(first.position.array,second.position.array)
  assert.deepEqual(first.uv.array,second.uv.array)
  assert.deepEqual(first.color.array,initial)
  assert.ok(second.color.array.some((c,i)=>c!==initial[i]))
})
