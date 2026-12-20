import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {createMarketStore} from '../market/store.js'
import {createPortfolio} from '../property/index.js'
import {createSales} from '../property/sales.js'
import {mirrorPlan,tracePlan} from '../public/plan-trace.js'
import {bathroomReserves} from '../public/bath-fixtures.js'
import {furnitureKey,furnitureSite,itemAt,modelSite} from '../public/photo/placement.js'

const file=fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url))
const {info,data}=await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true})
const {width,depth,walls}=tracePlan({...info,data},65)
const geometry={width,depth,walls,scale:'area',height:2.55}
const day=()=>'2026-12-16'
const free={x:-3.3,z:-.53,angle:37.625}
const size={width:48,depth:40,height:84}
const photoModel={name:'Silla',target:'Silla',parts:[
  ['Base','box','#9b8034','wood',48,84,40,0,42,0,0,0,0,0,0]
]}

function setup(t,plan=geometry) {
  const dir=mkdtempSync(join(tmpdir(),'habita-muebles-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const portfolio=createPortfolio(dir)
  const {units:[unit]}=portfolio.act({type:'create',role:'inmobiliaria',project:'Arrayán',district:'Ñuñoa',
    units:[{unit:'604',floor:6,area:65,bedrooms:2,bathrooms:1}],geometry:plan})
  const sales=createSales(dir,portfolio,day)
  const {sale:{id}}=sales.act({type:'create',unitId:unit.id,alias:'Visita A',requestId:'visita-001'})
  const reopen=()=>createMarketStore(dir,undefined,day,portfolio.get,createSales(dir,portfolio,day))
  const store=reopen()
  const save=(patch,session=id)=>store.act(session,{type:'configure',version:store.get(session).version,patch})
  return {unit,id,store,reopen,save}
}

test('mover una sola silla persiste por propuesta o unidad, sin cambiar precios ni la otra silla',async t=>{
  const {unit,id,store,reopen,save}=setup(t)
  const original=store.get(id)
  const index=original.placements.findLastIndex(p=>p.kind==='chair')
  const patch={furnitureMoves:{'chair:1':free}}
  const key=furnitureKey(original.placements,index)
  assert.equal(key,original.placements[index].roomId+':chair:1')
  const expected=original.placements.with(index,{...original.placements[index],...free})
  const preview=store.preview(id,patch)
  assert.deepEqual(preview.placements,expected)
  assert.deepEqual(preview.basePlacements,original.placements)
  assert.deepEqual(store.get(id),original)
  const saved=await save({furnitureMoves:{[key]:free}})
  assert.deepEqual(saved.quote,original.quote)
  assert.deepEqual(reopen().get(id).placements,expected)
  assert.deepEqual(store.get(unit.id).placements,original.placements)
  const base=await save(patch,unit.id)
  assert.equal(base.sale,undefined)
  assert.deepEqual(reopen().thumbnail(unit.id).placements,expected)
  await store.act(id,{type:'undo',version:saved.version})
  assert.deepEqual(store.get(id).placements,original.placements)
  assert.deepEqual(store.get(unit.id).placements,expected)
})

test('la API rechaza escala, posiciones falsas, puertas, muros, objetos y solapamiento entre dos cambios',async t=>{
  const {id,store,save}=setup(t)
  const before=store.get(id)
  const second=before.placements.findLastIndex(p=>p.kind==='chair')
  const site=furnitureSite(before,second)
  const {width,depth,height}=itemAt(before,before.placements[second])
  for(const change of [
    {x:NaN},{z:'1'},{x:25},{angle:360},{angle:-1},{angle:null},{width:42},{name:'Otra'},
    {x:-1.55,z:-.75},{x:-1.55,z:-1.65},{x:before.kitchen.x,z:before.kitchen.z},...before.placements.filter(p=>p.kind==='bed').map(({x,z})=>({x,z})),
  ]) {
    const move={...free,...change}
    const patch={furnitureMoves:{'chair:1':move}}
    assert.throws(()=>store.preview(id,patch),{status:400})
    await assert.rejects(save(patch),{status:400})
    assert.equal(site.check({width,depth,height,...move}).ok,false)
  }
  for(const furnitureMoves of [null,[],{'chair:2':free},{'tv:0':free},{'chair:1':null},
    {'chair:0':free,'chair:1':free}])assert.throws(()=>store.preview(id,{furnitureMoves}),{status:400})
  assert.deepEqual(store.get(id),before)
})

test('los sanitarios impiden mover muebles y colocar fotos incluso al reflejar el plano',async t=>{
  for(const axis of [null,'x','z']) {
    const plan=axis?{...geometry,walls:mirrorPlan(geometry,axis).walls}:geometry
    const {id,store,save}=setup(t,plan)
    const before=store.get(id)
    const fixtures=bathroomReserves(before.unit.geometry)
    assert.deepEqual(fixtures.map(f=>f.place.kind).sort(),['basin','shower','toilet'])
    const index=before.placements.findIndex(p=>p.kind==='chair')
    const key=furnitureKey(before.placements,index)
    const {width,depth,height}=itemAt(before,before.placements[index])
    const site=furnitureSite(before,index),photo=modelSite(before)
    for(const {place:{x,z,kind}} of fixtures) {
      const move={x,z,angle:37}
      assert.equal(site.check({...move,width,depth,height}).ok,false,kind)
      assert.equal(photo.check({...move,...size}).ok,false,kind)
      for(const patch of [{furnitureMoves:{[key]:move}},{photoModel:{...photoModel,transform:{...move,...size}}}]) {
        assert.throws(()=>store.preview(id,patch),{status:400})
        await assert.rejects(save(patch),{status:400})
      }
    }
    assert.deepEqual(store.get(id),before)
  }
})

test('la revisión de un destino excluye solo la instancia activa y conserva las reservas fijas',t=>{
  const {id,store}=setup(t)
  const state=store.get(id)
  for(const [index,p] of state.placements.entries()) {
    const {width,depth,height}=itemAt(state,p)
    const site=furnitureSite(state,index)
    const initial={x:p.x,z:p.z,angle:p.angle,width,depth,height}
    assert.equal(site.check(initial).ok,true,p.kind)
    const transform=site.placeInRoom(1,initial).transform ?? site.placeInRoom(0,initial).transform
    const {x,z,angle}=transform
    const key=furnitureKey(state.placements,index)
    const moved=store.preview(id,{furnitureMoves:{[key]:{x,z,angle}}})
    assert.deepEqual(moved.placements[index],{...p,x,z,angle})
    const photo=modelSite(moved)
    assert.equal(photo.check({...size,x:state.kitchen.x,z:state.kitchen.z,angle:0}).ok,false)
    assert.equal(photo.check({...size,x:-1.55,z:.67,angle:0}).ok,false)
  }
})

test('las reservas de una foto y un mueble comercial funcionan en ambos sentidos',async t=>{
  const {id,store,save}=setup(t)
  const model={...photoModel,transform:{...free,...size}}
  const moved={furnitureMoves:{'chair:1':free}}
  const photo=await save({photoModel:model})
  const index=photo.placements.findLastIndex(p=>p.kind==='chair')
  const {width,depth,height}=itemAt(photo,photo.placements[index])
  assert.equal(furnitureSite(photo,index).check({...free,width,depth,height}).ok,false)
  await assert.rejects(save(moved),{status:400})
  await save({...moved,photoModel:null})
  await assert.rejects(save({photoModel:model}),{status:400})
  const huge={...photoModel,parts:[photoModel.parts[0].with(4,590)]}
  assert.ok(store.preview(id,{photoModel:huge}))
  await assert.rejects(save({photoModel:huge}),{status:400})
})

test('retirar la silla libera su ubicación para una foto propia que nunca se cobra',async t=>{
  const {id,unit,store,save,reopen}=setup(t)
  const base=store.thumbnail(unit.id,true)
  const before=await save({furnitureMoves:{'chair:1':free}})
  const [first,second]=before.placements.filter(p=>p.kind==='chair')
  const removedFurniture=[first.id]
  const one=await save({removedFurniture})
  assert.deepEqual(one.placements.filter(p=>p.kind==='chair'),[second])
  assert.deepEqual(one.settings.furnitureMoves,{[second.id]:free})
  assert.deepEqual(reopen().thumbnail(id).placements,one.placements)
  assert.deepEqual(store.thumbnail(unit.id,true),base)
  const photo={...photoModel,transform:{...free,...size}}
  await assert.rejects(save({photoModel:photo}),/espacio/)
  const without=await save({removedFurniture:[...removedFurniture,second.id]})
  assert.deepEqual(without.settings.furnitureMoves,{})
  const own=await save({photoModel:photo})
  assert.deepEqual(own.quote,without.quote)
  await assert.rejects(save({removedFurniture:[],furnitureMoves:{[second.id]:free}}),/espacio/)
  assert.deepEqual(reopen().get(id),own)
  const cleared=await save({photoModel:null})
  assert.deepEqual(cleared.quote,without.quote)
  assert.deepEqual(cleared.settings.removedFurniture,[first.id,second.id])
})

test('retirar el escritorio retira su posición y deshacer recupera la instancia desplazada',async t=>{
  const {id,store,save}=setup(t)
  const move={x:0,z:-1.5,angle:19}
  const moved=await save({work:true,furnitureMoves:{'desk:0':move}})
  const without=await save({work:false})
  assert.equal(without.placements.some(p=>p.kind==='desk'),false)
  assert.deepEqual(without.settings.furnitureMoves,{})
  const restored=await store.act(id,{type:'undo',version:without.version})
  assert.deepEqual(restored.placements,moved.placements)
  assert.deepEqual(restored.settings.furnitureMoves,{'desk:0':move})
})

test('cambiar el estilo no reincorpora el escritorio aunque cambie de recinto',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'habita-estilo-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const {width,depth,walls}=tracePlan({...info,data},55)
  const unit={geometry:{width,depth,walls,scale:'area',height:2.55}}
  const store=createMarketStore(dir,undefined,()=>'2026-12-19',()=>unit)
  const save=patch=>store.act('estilo',{type:'configure',patch,version:store.get('estilo').version})
  const natural=await save({work:true,style:'natural'})
  const desk=s=>s.placements.find(p=>p.kind==='desk')
  const original=desk(natural).id
  const target=desk(store.preview('estilo',{style:'clay'})).id
  assert.notEqual(original,target)
  await save({removedFurniture:[original]})
  for(const [style,key] of [['clay',target],['natural',original]]) {
    const s=await save({style})
    assert.deepEqual(s.settings.removedFurniture,[key])
    assert.ok(!desk(s) && !s.quote.lines.some(l=>l.kind==='desk'))
    assert.equal(s.quote.lines.find(l=>l.kind==='office').qty,1)
  }
})

test('un enlace conserva las medidas declaradas y las estimadas, incluso al girar o si falta un eje',async t=>{
  const {id,store,save}=setup(t)
  const transform={...free,...size}
  const product={store:'IKEA Chile',url:'https://www.ikea.com/cl/es/p/silla-123/'}
  for(const dimensions of [size,{...size,height:null},null]) {
    const model={...photoModel,source:{...product,dimensions},transform}
    const saved=await save({photoModel:model})
    assert.deepEqual(saved.settings.photoModel.transform,transform)
    for(const key of Object.keys(size)) {
      const resized={...transform,[key]:size[key]-1}
      assert.throws(()=>store.preview(id,{photoModel:{...model,transform:resized}}),/modelo/)
    }
  }
  const thin={...size,height:1}
  const linked={...photoModel,source:{...product,dimensions:thin},transform:{...free,...thin}}
  assert.ok(store.preview(id,{photoModel:linked}))
  assert.throws(()=>store.preview(id,{photoModel:{...photoModel,transform:linked.transform}}),/modelo/)
})
