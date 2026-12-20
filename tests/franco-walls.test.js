import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import * as T from 'three'
import { layout } from '../market/layout.js'
import { tracePlan } from '../public/plan-trace.js'
import { floorShape } from '../public/floor-shape.js'
import { buildArchitecture, builtInKitchen, wallRise } from '../public/plan-architecture.js'
import { planDecor } from '../public/plan-decor.js'
import { maps } from '../public/envelope.js'

// Crecimiento de los muros del plano generado: avance gradual según el tiempo,
// llegada exacta, inversión desde la altura actual y Reducir movimiento.
const image=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
const {data,info}=await sharp(image).ensureAlpha().raw().toBuffer({resolveWithObject:true})
const plan={...tracePlan({...info,data},65),height:2.55}
const {edges}=floorShape(plan)
// La fachada sur (z=3,25) se corta al mirarla desde el sur y queda entera desde el norte.
const facade=edges.find(e=>!e.alongZ && e.out===1)
const camera=(x,y,z)=>{
  const c=new T.PerspectiveCamera()
  c.position.set(x,y,z)
  return c
}
const south=camera(0,13,11),north=camera(0,13,-11)
const goal=(c,edge=facade)=>wallRise(T,edge,c,false,plan.height)

test('al salir a la planta el muro baja de a poco y se detiene en su altura',()=>{
  const model=buildArchitecture(T,plan)
  const {update}=model
  assert.equal(update(south,true,16),false)
  assert.equal(update.level(facade),1)
  const target=goal(south)
  assert.ok(target<.5)
  const heights=[]
  let changing=true,frames=0
  while(changing && frames<200){
    changing=update(south,false,16)
    heights.push(update.level(facade))
    frames++
  }
  // Varios cuadros intermedios, siempre en descenso, y llegada exacta.
  assert.ok(heights[0]<1 && heights[0]>target+.5*(1-target),'el primer cuadro avanza menos de la mitad')
  assert.ok(heights.filter(h=>h>target+.01).length>=8)
  assert.ok(heights.every((h,i)=>!i || h<=heights[i-1]))
  assert.equal(heights.at(-1),target)
  assert.ok(frames<60,'debe asentarse en menos de un segundo')
  // En reposo no pide más cuadros.
  assert.equal(update(south,false,16),false)
  model.dispose()
})

test('al invertir el sentido el muro parte desde su altura actual',()=>{
  const model=buildArchitecture(T,plan)
  const {update}=model
  update(north,false,1000)
  assert.equal(update.level(facade),goal(north))
  update(south,false,16)
  update(south,false,16)
  const middle=update.level(facade)
  assert.ok(middle<goal(north) && middle>goal(south))
  update(north,false,16)
  const back=update.level(facade)
  assert.ok(back>middle && back<goal(north),'vuelve a subir sin saltar')
  model.dispose()
})

test('Reducir movimiento llega de inmediato y la entrada levanta los muros',()=>{
  const model=buildArchitecture(T,plan)
  const {update}=model
  update(north,false,1000)
  assert.equal(update(south,false,1000),false)
  assert.equal(update.level(facade),goal(south))
  // «opening» completo deja los muros enteros antes de entrar.
  assert.equal(update(south,false,1000,1),false)
  assert.equal(update.level(facade),1)
  model.dispose()
})

test('los paños del baño, la cocina y los cuadros siguen la altura animada',()=>{
  const model=buildArchitecture(T,plan)
  const {update}=model
  update(south,true,16)
  update(south,false,16)
  const bath=model.group.getObjectByName('bathroom')
  const followers=bath.children.filter(c=>c.isGroup && !c.name)
  const levels=new Set(edges.map(e=>update.level(e)).filter(v=>v!==undefined))
  assert.ok(followers.length>=4)
  assert.ok(followers.every(f=>levels.has(f.scale.y)))
  assert.ok(followers.some(f=>f.scale.y>0 && f.scale.y<1))

  const {placements,kitchen}=layout(plan,false)
  const counter=builtInKitchen(T,placements,kitchen,plan.height)
  // Los muebles altos se recortan al mirarlos por la espalda, desde el norte.
  assert.equal(counter.userData.cut(north,true,16),false)
  const steps=[]
  for(let i=0;i<80;i++)steps.push(counter.userData.cut(north,false,16))
  assert.equal(steps[0],true)
  assert.equal(steps.at(-1),false)
  assert.equal(counter.userData.cut(north,true,1000),false)

  // Sin navegador la lámina no carga; basta con sus proporciones para colgarla.
  const image=maps.natural.image
  maps.natural.image={width:1200,height:800}
  const decor=planDecor(T,plan,placements,[],kitchen)
  maps.natural.image=image
  const art=[]
  decor.traverse(node=>{if(node.name==='art')art.push(node)})
  assert.ok(art.length>0)
  decor.userData.cut(south,false,()=>1)
  assert.ok(art.every(a=>a.visible))
  decor.userData.cut(south,false,()=>.4)
  assert.ok(art.every(a=>!a.visible))
  model.dispose()
})
