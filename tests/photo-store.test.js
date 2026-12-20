import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createMarketStore} from '../market/store.js'
import {guessTarget,packModel,unpackModel} from '../public/photo/spec.js'
import {finish} from '../features/photo/generate.js'

test('el modelo de la foto solo se guarda al confirmar y no modifica los productos ni el precio',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'habita-photo-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const store=createMarketStore(dir)
  const part={name:'Mesa',material:'wood',shape:'box',mirror:'none',color:'#ab8762',
    size:[65,55,65],position:[0,27.5,0],rotation:[0,0,0],bend:0,arch:0}
  const spec=finish({name:'Mesa de centro',inferred:'Estimación',parts:[part]})
  const photoModel=packModel(spec,'Mesa de centro')
  const id='HABITA01'
  const initial=store.get(id)
  const draft=store.preview(id,{photoModel})
  assert.deepEqual(draft.quote,initial.quote)
  assert.deepEqual(draft.placements,initial.placements)
  assert.deepEqual(unpackModel(draft.settings.photoModel).parts,spec.parts)
  assert.equal(store.get(id).settings.photoModel,undefined)
  for(const value of [{...photoModel,image:'data:'},{...photoModel,parts:[]},
    {...photoModel,parts:Array(97).fill(photoModel.parts[0])},{...photoModel,name:'<script>'},
    {...photoModel,parts:[photoModel.parts[0].with(4,-1)]}])
    assert.throws(()=>store.preview(id,{photoModel:value}),/modelo/)
  await store.act(id,{type:'configure',patch:{photoModel},version:initial.version})
  const saved=createMarketStore(dir).get(id)
  assert.deepEqual(saved.settings.photoModel,photoModel)
  assert.equal(store.get('HABITA02').settings.photoModel,undefined)
  assert.equal(store.preview(id,{photoModel:null}).settings.photoModel,null)
  await store.act(id,{type:'undo',version:saved.version})
  assert.equal(store.get(id).settings.photoModel,undefined)
})

test('el origen por enlace se guarda como referencia y solo con tiendas de la lista',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'habita-photo-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const store=createMarketStore(dir)
  const part={name:'Tablero',material:'wood',shape:'box',mirror:'none',color:'#ab8762',
    size:[140,4,78],position:[0,72,0],rotation:[0,0,0],bend:0,arch:0}
  const spec=finish({name:'Mesa LISABO',inferred:'Estimación',parts:[part]})
  const source={store:'IKEA Chile',url:'https://www.ikea.com/cl/es/p/lisabo-mesa-70442648/',
    dimensions:{width:140,depth:78,height:74}}
  const photoModel=packModel(spec,'Mesa',source)
  const id='HABITA01'
  const initial=store.get(id)
  const draft=store.preview(id,{photoModel})
  assert.deepEqual(draft.settings.photoModel.source,source)
  assert.deepEqual(draft.quote,initial.quote)
  assert.deepEqual(draft.placements,initial.placements)
  assert.deepEqual(unpackModel(photoModel).source,source)
  assert.ok(store.preview(id,{photoModel:packModel(spec,'Mesa',{...source,dimensions:null})}))
  for(const bad of [{...source,store:'Otra tienda'},{...source,store:'Sodimac'},{...source,url:'https://evil.test/p/1'},
    {...source,url:'javascript:alert(1)'},{...source,url:'https://www.ikea.com/'+'x'.repeat(700)},
    {...source,dimensions:{width:9000,depth:null,height:null}},{...source,price:1},{store:source.store,url:source.url},null,'IKEA'])
    assert.throws(()=>store.preview(id,{photoModel:{...photoModel,source:bad}}),/modelo/,JSON.stringify(bad))
  const transform={x:0,z:0,angle:0,width:140,depth:78,height:74}
  assert.throws(()=>store.preview(id,{photoModel:{...photoModel,transform,extra:1}}),/modelo/)
})

test('el nombre del producto sugiere la pieza y gana la palabra que aparece primero',()=>{
  const cases={'Silla de escritorio Ergo':'Silla','Sofá cama 3 cuerpos':'Sofá','Mesa de comedor con 4 sillas':'Mesa',
    'Mesa de centro Almendra':'Mesa de centro','SILLÓN RECLINABLE':'Sillón','Cama Europea 2 plazas':'Cama',
    'Lavadora carga frontal 9 kg':'Lavadora','Escritorio nórdico':'Mesa','Lámpara de pie':'Auto','':'Auto'}
  for(const [title,kind] of Object.entries(cases))assert.equal(guessTarget(title),kind,title)
  assert.equal(guessTarget(undefined),'Auto')
})
