import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { planDecor } from '../public/plan-decor.js'
import { roundedPanel } from '../public/studio.js'
import { mergeStatic } from '../public/mesh-runtime.js'

function expanded(geometry) {
  const source=geometry.index ? geometry.toNonIndexed() : geometry
  return Object.fromEntries(Object.entries(source.attributes).map(([name,attr])=>[name,attr.array]))
}

test('la carpintería indexada conserva cada triángulo, su orientación, normales y UV',()=>{
  // Listón de la cabecera, marco del cuadro, mesón y cubierta de un libro.
  for(const shape of [[.025,1.27,.041,2,.003],[1.75,1.008,.043,2,.0025],
                      [1.041,.055,.501,2,.011],[.224,.003,.158,1,.0014]]) {
    const panel=roundedPanel(...shape)
    const reference=new RoundedBoxGeometry(...shape)
    assert.ok(panel.attributes.position.count < reference.attributes.position.count)
    assert.deepEqual(expanded(panel),expanded(reference))
  }
})

test('reunir mallas indexadas y libres mantiene la secuencia de caras y los colores',()=>{
  const parts=[new T.BoxGeometry(),new T.IcosahedronGeometry(.8),new T.CylinderGeometry()]
  parts.forEach((part,i)=>{
    const count=part.attributes.position.count
    part.setAttribute('color',new T.BufferAttribute(new Float32Array(count*4).fill(.25*i),4))
    part.translate(i,1,-i)
  })
  const single=mergeStatic([parts[0]])
  assert.equal(single,parts[0])
  const result=expanded(mergeStatic(parts))
  const sources=parts.map(expanded)
  for(const key of Object.keys(sources[0])){
    const expected=sources.flatMap(attributes=>Array.from(attributes[key]))
    assert.deepEqual(result[key],new Float32Array(expected))
  }
})

test('los índices de un grupo grande llegan hasta su último vértice',()=>{
  const sheet=new T.PlaneGeometry(1,1,255,255)
  const last=new T.PlaneGeometry()
  const {index}=mergeStatic([sheet,last])
  assert.ok(index.array instanceof Uint32Array)
  assert.equal(index.array.at(-1),sheet.attributes.position.count+last.index.array.at(-1))
})

test('el olivo del plano conserva la sombra bajo el macetero al combinar las ramas',()=>{
  const walls=[[-4,-3,4,-3],[4,-3,4,3],[4,3,-4,3],[-4,3,-4,-3]]
    .map(([x1,z1,x2,z2])=>({x1,z1,x2,z2}))
  const decor=planDecor(T,{width:8,depth:6,walls},[{kind:'sofa',x:0,z:0}])
  const tree=decor.getObjectByName('olive')
  const shadow=tree.children.find(node=>node.material.name==='contact')
  const {data,width,height}=shadow.material.map.image
  const center=Math.floor(height/2)*width+Math.floor(width/2)
  assert.ok(data[4*center+3]>0)
  assert.equal(data[3],0)
})
