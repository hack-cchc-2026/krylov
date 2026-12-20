import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Scene,Box3,Vector3} from 'three'
import sharp from 'sharp'
import {createMarketStore} from '../market/store.js'
import {tracePlan} from '../public/plan-trace.js'
import {photoLayer} from '../public/photo/layer.js'
import {buildModel,disposeModel,exportGLB} from '../public/photo/model.js'
import {unpackModel} from '../public/photo/spec.js'
import {modelSite} from '../public/photo/placement.js'

const photoModel={name:'Silla',target:'Silla',parts:[
  ['Asiento','box','#bad235','matte',47,5,47,0,43,0,0,0,0,0,0],
  ['Pata','leg','#bad235','matte',5,41,5,0,20.5,0,0,0,0,0,0],
  ['Respaldo','rounded','#bad235','matte',47,42,5,0,66,20,0,0,0,0,0],
]}
const dimensions={width:55,depth:43,height:92}
const transform={x:-3.3,z:-1.45,angle:90,...dimensions}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' ≠ '+b)
const room={x:0,z:0,width:4,depth:4}
const simple={unit:{geometry:{rooms:[room],height:2.5}},placements:[],settings:{photoModel}}

test('el giro continuo cruza cero, mantiene el pivote y conserva los decimales',()=>{
  const layer=photoLayer(new Scene())
  layer.display(simple,[])
  const center={x:.1,z:-.2,width:120,depth:40}
  assert.equal(layer.preview(center).ok,true)
  for(const [input,angle] of [[-15.25,344.75],[724.125,4.125],[-720,0],[359.999,359.999]]) {
    const result=layer.preview({angle:input},{snap:true})
    assert.deepEqual(result.transform,{...center,height:87,angle})
    near(layer.mesh().rotation.y,angle*Math.PI/180)
    near(layer.mesh().position.x,center.x)
    near(layer.mesh().position.z,center.z)
  }
  for(const angle of [Infinity,NaN,'15',null])assert.equal(layer.preview({angle}).ok,false)
  assert.equal(layer.transform().angle,359.999)
  layer.display({...simple,settings:{}},[])
})

test('la huella diagonal libera esquinas y se ajusta perpendicular al borde oblicuo',()=>{
  const reserve={place:{x:.4,z:.4,angle:0},item:{width:20,depth:20}}
  const site=modelSite(simple,reserve)
  const t={x:0,z:0,angle:45,width:150,depth:25,height:75}
  assert.equal(site.check(t).ok,true)
  assert.equal(site.check({...t,angle:315}).ok,false)
  const blocked={...t,x:.21,z:.21}
  assert.equal(site.check(blocked).ok,false)
  const adjusted=site.check(blocked,.2)
  assert.ok(adjusted.ok)
  const corner=.4-.1-(.125+.04)/Math.SQRT2
  near(adjusted.transform.x,corner)
  near(adjusted.transform.z,corner)
  assert.equal(site.check(adjusted.transform).ok,true)
  const diagonal=modelSite(simple,{place:{x:.4,z:.4,angle:45},item:t})
  assert.equal(diagonal.check(t).ok,true)
  assert.equal(diagonal.check({...t,x:.25,z:.25}).ok,false)
})

test('el giro conserva el pivote incluso al atravesar dos paredes y bloquea la confirmación',()=>{
  const layer=photoLayer(new Scene())
  layer.display(simple,[])
  assert.ok(layer.preview({x:1.735,z:1.735,angle:0,width:50,depth:50}).ok)
  const result=layer.preview({angle:45})
  assert.equal(result.ok,false)
  assert.equal(layer.check().ok,false)
  near(layer.transform().x,1.735)
  near(layer.transform().z,1.735)
  near(layer.mesh().rotation.y,Math.PI/4)
  assert.ok(layer.preview({x:0,z:1.7,angle:0,width:140,depth:30}).ok)
  assert.equal(layer.preview({angle:90}).ok,false)
  assert.equal(layer.transform().angle,90)
  assert.ok(layer.preview({z:1.2}).ok)
  assert.equal(layer.check().ok,true)
  layer.display({...simple,settings:{}},[])
})

test('el traslado respeta giro y escala salvo cuando el nuevo recinto exige otro ángulo',()=>{
  const rooms=[room,{...room,x:5},{x:9,z:0,width:.52,depth:2},{x:12,z:0,width:.45,depth:.21}]
  const layer=photoLayer(new Scene())
  assert.equal(layer.roomIndex(),-1)
  layer.display({...simple,unit:{geometry:{rooms,height:2.5}}},[])
  const original=layer.transform()
  const size={width:120,depth:42,height:85}
  const start={x:.5,z:.8,angle:31.625,...size}
  assert.ok(layer.preview(start).ok)
  assert.equal(layer.roomIndex(),0)
  assert.deepEqual(layer.inRoom(0).transform,start)
  const second=layer.inRoom(1)
  assert.equal(second.transform.angle,start.angle)
  assert.equal(layer.roomIndex(),1)
  const third=layer.inRoom(2)
  assert.equal(third.transform.angle,90)
  assert.equal(layer.roomIndex(),2)
  assert.deepEqual(layer.dimensions(),size)
  for(const index of [3,4,-1,NaN,'1'])assert.equal(layer.inRoom(index).ok,false)
  assert.deepEqual(layer.transform(),third.transform)
  layer.restore()
  assert.deepEqual(layer.transform(),original)
  layer.display({...simple,unit:null},[])
  assert.equal(layer.inRoom(1).ok,true)
  assert.equal(layer.roomIndex(),1)
  assert.equal(layer.inRoom(0).ok,true)
  assert.equal(layer.roomIndex(),0)
  layer.display({...simple,settings:{}},[])
})

test('mover, girar y redimensionar respeta el apoyo y actualiza una sola reserva sin reconstruir la malla',()=>{
  const layer=photoLayer(new Scene()),obstacles=[]
  layer.display(simple,obstacles)
  const original=layer.transform(),mesh=layer.mesh()
  const updated={x:.43,z:-.21,angle:90,...dimensions}
  assert.deepEqual(layer.preview(updated),{ok:true,transform:updated})
  assert.equal(layer.current(),obstacles[0])
  assert.equal(layer.mesh(),mesh)
  assert.deepEqual(layer.dimensions(),dimensions)
  assert.equal(obstacles[0].place.x,updated.x)
  assert.equal(obstacles[0].place.angle,updated.angle)
  assert.equal(obstacles[0].item.depth,updated.depth)
  const bounds=new Box3().setFromObject(mesh,true)
  const size=bounds.getSize(new Vector3())
  near(size.x,updated.depth/100)
  near(size.z,updated.width/100)
  near(size.y,updated.height/100)
  near(bounds.min.y,0)
  near(bounds.getCenter(new Vector3()).x,updated.x)
  assert.deepEqual(layer.transform(),updated)
  assert.equal(layer.preview({x:2.1}).ok,false)
  assert.deepEqual(layer.transform(),{...updated,x:2.1})
  near(mesh.position.x,2.1)
  assert.equal(layer.check().ok,false)
  assert.equal(layer.preview({x:-.5}).ok,true)
  assert.equal(layer.check().ok,true)
  layer.restore()
  assert.deepEqual(layer.transform(),original)
  layer.display({...simple,settings:{photoModel:{...photoModel,transform:updated}}},obstacles)
  assert.equal(layer.mesh(),mesh)
  assert.deepEqual(layer.transform(),updated)
  assert.equal(obstacles.length,1)
  layer.display({...simple,settings:{}},obstacles)
  assert.equal(layer.current(),null)
  assert.equal(layer.mesh(),null)
  assert.deepEqual(obstacles,[])
})

test('el ajuste encuentra el borde más cercano, respeta otros muebles y rechaza saltos lejanos',()=>{
  const reserve={place:{x:0,z:0,angle:0},item:{width:40,depth:40}}
  const site=modelSite(simple,reserve)
  const t={...transform,x:.4,z:.45,angle:0}
  assert.equal(site.check(t).ok,false)
  const adjusted=site.check(t,.2)
  assert.equal(adjusted.ok,true)
  near(adjusted.transform.x,.4)
  near(adjusted.transform.z,.455)
  assert.equal(site.check(adjusted.transform).ok,true)
  const edge=site.check({...t,x:1.82},.2)
  near(edge.transform.x,2-t.width/200)
  assert.equal(site.check({...t,x:3},.2).ok,false)
  assert.equal(site.check({...t,height:251}).ok,false)
})

test('una primera medida excesiva se puede corregir y cancelar sin dejar una reserva invisible',()=>{
  const layer=photoLayer(new Scene()),obstacles=[]
  const large={...photoModel,parts:[photoModel.parts[0].with(4,500)]}
  layer.display({...simple,settings:{photoModel:large}},obstacles)
  assert.equal(layer.current(),null)
  assert.equal(layer.dimensions().width,500)
  assert.equal(layer.preview({width:60}).ok,true)
  assert.equal(obstacles.length,1)
  layer.restore()
  assert.equal(layer.current(),null)
  assert.equal(layer.dimensions().width,500)
  assert.equal(layer.mesh().visible,false)
  assert.equal(obstacles.length,0)
  layer.display({...simple,settings:{}},obstacles)
})

test('Arrayán 604 guarda un mueble en otro dormitorio y rechaza medidas o posiciones inválidas en servidor',async t=>{
  const file=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
  const {info,data}=await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const geometry={...tracePlan({...info,data},65),height:2.55}
  const dir=mkdtempSync(join(tmpdir(),'habita-transform-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const open=()=>createMarketStore(dir,undefined,undefined,()=>({geometry,bedrooms:2}))
  const id='HABITA01',store=open(),original=store.get(id)
  const placed={...transform,x:-3.3,z:-.53}
  const update=t=>({photoModel:{...photoModel,transform:t}})
  const apply=t=>store.act(id,{type:'configure',version:original.version,patch:update(t)})
  for(const changes of [
    {width:0},{depth:'90'},{height:260},{height:Infinity},{x:NaN},{x:300},{angle:360},{angle:'45'},{angle:NaN},
    {y:1},{angle:-90},{x:-1.55,z:-.75},{x:original.kitchen.x,z:original.kitchen.z},{x:original.placements[0].x,z:original.placements[0].z},
  ])assert.throws(()=>store.preview(id,update({...placed,...changes})),/modelo/)
  await assert.rejects(apply({...transform,x:-3.82,z:1.625}),/espacio libre/)
  assert.equal(store.get(id).version,original.version)
  const draft=store.preview(id,update(placed))
  assert.deepEqual(draft.quote,original.quote)
  assert.deepEqual(draft.placements,original.placements)
  const turned={...placed,angle:37.625}
  await apply(turned)
  const saved=open().get(id)
  assert.deepEqual(saved.settings.photoModel.transform,turned)
  const layer=photoLayer(new Scene())
  layer.display(saved,[])
  assert.deepEqual(layer.transform(),turned)
  for(const index of geometry.rooms.keys()) {
    const next=layer.inRoom(index)
    assert.ok(next.ok)
    assert.equal(layer.roomIndex(),index)
    assert.equal(next.transform.angle,turned.angle)
    assert.deepEqual(layer.dimensions(),dimensions)
    assert.doesNotThrow(()=>store.preview(id,update(next.transform)))
  }
  layer.display(original,[])
  await store.act(id,{type:'undo',version:saved.version})
  assert.equal(store.get(id).settings.photoModel,undefined)
})

test('la descarga conserva la escala ajustada sin transportar posición ni giro de la visita',async t=>{
  // Adaptador mínimo para la descarga binaria de GLTFExporter en Node.
  const reader=globalThis.FileReader
  globalThis.FileReader=class {
    async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
  }
  t.after(()=>{if(reader)globalThis.FileReader=reader;else delete globalThis.FileReader})
  const group=buildModel(unpackModel({...photoModel,transform}))
  group.position.set(transform.x,0,transform.z)
  group.rotation.y=Math.PI/2
  const blob=await exportGLB(group)
  const buffer=await blob.arrayBuffer()
  const length=new DataView(buffer).getUint32(12,true)
  const gltf=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,length)))
  const root=gltf.nodes[gltf.scenes[0].nodes[0]]
  const matrix=root.matrix
  near(matrix[0],transform.width/47)
  near(matrix[5],transform.height/87)
  near(matrix[10],transform.depth/47)
  assert.deepEqual(matrix.slice(12,15),[0,0,0])
  disposeModel(group)
})
