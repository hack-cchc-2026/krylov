import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createMarketStore} from '../market/store.js'
import {maxPhotoModels,photoModels,photoPatch} from '../public/photo/collection.js'
import {furnitureSite,modelSite,photoPositions} from '../public/photo/placement.js'

const model={name:'Silla',target:'Silla',parts:[
  ['Base','box','#9b8034','wood',28,54,20,0,27,0,0,0,0,0,0]
]}
const product={...model,name:'Silla de tienda',source:{store:'IKEA Chile',
  url:'https://www.ikea.com/cl/es/p/silla-123/',dimensions:{width:32,depth:28,height:60}}}

test('las posiciones automáticas respetan cada referencia fija y el catálogo comprueba todas',()=>{
  const state={unit:{geometry:{rooms:[{x:0,z:0,width:5,depth:5}],height:2.5}},
    catalog:[{kind:'chair',width:18,depth:18,height:70}],placements:[{kind:'chair',x:0,z:0,angle:0}],
    settings:photoPatch([model])}
  const [first]=photoPositions(state)
  state.settings=photoPatch([model,product,{...model,transform:first}])
  const positions=photoPositions(state)
  assert.deepEqual(positions[2],first)
  assert.notDeepEqual(positions[0],first)
  assert.equal(positions[1].width,32)
  const site=furnitureSite(state,0)
  for(const [i,t] of positions.entries()) {
    const own=modelSite(state,undefined,i)
    assert.ok(own.check(t).ok)
    assert.equal(own.check(positions[(i+1)%positions.length]).ok,false)
    assert.equal(site.check({...t,width:18,depth:18,height:70}).ok,false)
  }
})

test('una referencia anterior se conserva al añadir, editar, quitar y deshacer, sin cambiar el pedido',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'habita-collection-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const store=createMarketStore(dir),id='HABITA01'
  const save=patch=>store.act(id,{type:'configure',version:store.get(id).version,patch})
  const initial=await save({photoModel:model})
  const [first]=photoPositions(initial)
  const kept={...model,transform:first}
  const draft=store.preview(id,photoPatch([kept,product]))
  const [,second]=photoPositions(draft)
  assert.ok(second)
  const linked={...product,transform:second}
  const pair=photoPatch([kept,linked])
  const saved=await save(pair)
  assert.deepEqual(saved.quote,initial.quote)
  assert.deepEqual(photoPositions(createMarketStore(dir).get(id)),[first,second])
  const large={...model,parts:[model.parts[0].with(4,580)]}
  const pending=photoPatch([kept,linked,large])
  assert.deepEqual(photoPositions(store.preview(id,pending)),[first,second,null])
  await assert.rejects(save(pending),{status:400})
  for(const patch of [
    photoPatch([kept,{...linked,transform:{...second,x:first.x,z:first.z}}]),
    photoPatch([kept,{...linked,transform:{...second,height:30}}]),
    photoPatch([kept,{...linked,transform:{...second,x:15}}]),
    photoPatch([kept,null]),photoPatch([kept,{...model,image:'data:image/'}]),
    {...pair,photoModel:model},{photoModels:[model]}, {photoModels:{}},
  ])assert.throws(()=>store.preview(id,patch),{status:400})
  assert.throws(()=>store.preview(id,photoPatch(Array(maxPhotoModels+1).fill(model))),/hasta 24/)
  assert.equal(store.get(id).version,saved.version)
  const removed=await save(photoPatch([kept]))
  assert.deepEqual(photoModels(removed.settings),[kept])
  const undone=await store.act(id,{type:'undo',version:removed.version})
  assert.deepEqual(photoModels(undone.settings),[kept,linked])
})
