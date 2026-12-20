import test from 'node:test'
import assert from 'node:assert/strict'
import {listings} from '../market/catalog.js'
import {furnitureCache} from '../public/furniture-cache.js'

const state={market:true,catalog:listings}
const sofas=listings.filter(item=>item.kind==='sofa')
const beds=['16015895','16012317'].map(sku=>listings.find(item=>item.sku===sku))

function workers(t) {
  const tasks=[]
  const original=globalThis.Worker
  globalThis.Worker=class {
    constructor() {tasks.push(this)}
    postMessage(data) {this.sent=data}
    terminate() {this.stopped=true}
  }
  t.after(()=>{
    if(original===undefined)delete globalThis.Worker
    else globalThis.Worker=original
  })
  return tasks
}

test('el taller prepara solo las opciones solicitadas y cancela al cambiar de ficha',t=>{
  const tasks=workers(t)
  const {prepareAlternatives,instance}=furnitureCache()
  prepareAlternatives(state,[])
  assert.equal(tasks.length,0)
  const skus=sofas.map(item=>item.sku)
  prepareAlternatives(state,skus)
  prepareAlternatives(state,skus)
  assert.equal(tasks.length,1)
  const [first]=tasks
  assert.equal(first.sent,undefined)
  // Si se pulsa una opción antes de estar listo, se genera enseguida en la ventana.
  const model=instance(sofas[0])
  first.onmessage({data:{ready:true}})
  assert.deepEqual(first.sent.map(item=>item.sku),skus.slice(1,3))
  prepareAlternatives(state,beds.map(item=>item.sku))
  assert.equal(first.stopped,true)
  first.onmessage({data:null})
  assert.ok(!tasks[1].stopped)
  prepareAlternatives()
  assert.equal(tasks[1].stopped,true)
  assert.equal(instance(sofas[0]).children[0].geometry,model.children[0].geometry)
})

test('transferir dos camas de igual tamaño conserva el tinte, las mallas y los acabados',async t=>{
  const tasks=workers(t)
  const {prepareAlternatives,instance}=furnitureCache()
  prepareAlternatives(state,beds.map(item=>item.sku))
  const [task]=tasks
  const parts=new Map()
  // Simular la transferencia real, incluida la separación de los buffers de origen.
  globalThis.self={
    postMessage(message,transfer) {
      const data=structuredClone(message,{transfer})
      if(data?.sku)parts.set(data.sku,data.model)
      task.onmessage({data})
    },
    close() {},
  }
  t.after(()=>{delete globalThis.self})
  await import('../public/furniture-worker.js')
  assert.deepEqual(task.sent.map(item=>item.sku),beds.map(item=>item.sku))
  self.onmessage({data:task.sent})
  assert.equal(task.stopped,true)
  const direct=furnitureCache()
  for(const item of beds.toReversed()) {
    const model=instance(item,null,'japandi')
    assert.equal(model.children[0].geometry.index.array,parts.get(item.sku).children[0].index)
    const meshes=group=>{
      const list=[]
      group.traverse(node=>{
        if(node.isMesh)list.push([node.material.name,node.position.y,node.rotation.x,node.geometry.index.array,
          ...Object.values(node.geometry.attributes).map(attr=>attr.array)])
      })
      return list
    }
    assert.deepEqual(meshes(model),meshes(direct.instance(item,null,'japandi')))
  }
})
