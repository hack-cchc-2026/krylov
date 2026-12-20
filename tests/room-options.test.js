import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import * as T from 'three'
import {createMarketStore} from '../market/store.js'
import {modelSite} from '../public/photo/placement.js'
import {builtInKitchen} from '../public/plan-architecture.js'
import {frameRoom,zoomLevels} from '../public/host/rooms.js'
import {spaces,kitchenReserves,inSpace} from '../public/room-space.js'
import {planTour} from '../public/plan-tour.js'
import {clearOfFurniture} from '../public/tour.js'
import {validateGeometry} from '../property/geometry.js'
import {assess,evaluate,selection} from '../market/quote.js'
import {planListings} from '../market/catalog.js'
const base=(left=-2.5,right=1.4)=>({width:12,depth:6,height:2.55,scale:'area',
  walls:[[-6,-3,6,-3],[6,-3,6,3],[6,3,.5,3],[-.5,3,-6,3],[-6,3,-6,-3],
    [left,-3,left,1.6],[left,2.5,left,3],[right,-3,right,1.6],[right,2.5,right,3]]
    .map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.12})),
  program:{bedrooms:1,bathrooms:1,labels:[
    {id:'r1',type:'bedroom',x:-4,z:0},{id:'r2',type:'living',x:0,z:0},{id:'r3',type:'kitchen',x:4.5,z:0}
  ],kitchen:{x:(right+6)/2,z:-3,angle:0},entrance:{x:0,z:3}}})
const date='2026-12-19'
const settings={budget:8000000,work:true,style:'natural',seats:4,priority:'style',locks:[],keys:date,deadline:'2026-12-26',district:'Ñuñoa'}
const catalog=assess(planListings,settings,date)
function scene(changes={},mirror='none'){
 const g=validateGeometry({...base(),mirror})
 const prefs={...settings,...changes}
 prefs.choices=selection(catalog,prefs)
 return {unit:{geometry:g},...evaluate(prefs,catalog,g)}
}

const near=(x,y)=>assert.ok(Math.abs(x-y)<.002,x+' ≠ '+y)
const session=(t,geometry=base())=>{
  const dir=mkdtempSync(join(tmpdir(),'habita-opciones-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const unit={id:'demo',geometry:validateGeometry(geometry),district:settings.district,bedrooms:1}
  return createMarketStore(dir,undefined,()=>date,()=>unit)
}

test('la isla y el retorno amplían la superficie sin cobrar carpintería, reservan su huella y se reflejan con la planta',()=>{
  const initial=scene()
  for(const kitchenShape of ['l','island']){
    const proposal=scene({kitchenShape})
    const module=proposal.kitchen.extension
    assert.equal(module.kind,kitchenShape==='l'?'return':'island')
    assert.ok(proposal.quote.feasible)
    assert.deepEqual(proposal.quote.lines,initial.quote.lines)
    assert.deepEqual(proposal.placements,initial.placements)
    assert.ok(module.width*module.depth>.9)
    for(const mirror of ['none','x','z']){
      const state=scene({kitchenShape},mirror)
      const {kitchen}=state,ext=kitchen.extension
      near(ext.x,mirror==='x'?-module.x:module.x)
      near(ext.z,mirror==='z'?-module.z:module.z)
      const model=builtInKitchen(T,state.placements,kitchen)
      model.updateMatrixWorld(true)
      const bounds=new T.Box3().setFromObject(model.getObjectByName(ext.kind),true)
      near(bounds.getCenter(new T.Vector3()).x,ext.x)
      near(bounds.getCenter(new T.Vector3()).z,ext.z)
      near(bounds.max.y,.906)
      const reserves=kitchenReserves(kitchen)
      assert.equal(reserves.length,2)
      assert.equal(clearOfFurniture(ext.x,ext.z,reserves,.1),false)
      assert.equal(modelSite(state).check({...ext,width:35,height:75,depth:35}).ok,false)
    }
  }
})

test('cuando falta ancho se conserva la propuesta vigente y se informa del paso insuficiente',t=>{
  const store=session(t,base(-3.65,3.5))
  const start=store.get('demo')
  assert.ok(start.placements.some(p=>p.kind==='bed') && start.kitchen)
  assert.throws(()=>store.preview('demo',{twins:['r1']}),/paso central/)
  assert.throws(()=>store.preview('demo',{kitchenShape:'island'}),/paso suficiente/)
  assert.deepEqual(store.get('demo').placements,start.placements)
})

test('las camas gemelas cotizan dos ejemplares individuales con identificadores distintos y un velador compartido',async t=>{
  const store=session(t)
  const start=store.get('demo')
  const act=(state,type,patch)=>store.act('demo',{type,version:state.version,patch})
  const pair=await act(start,'configure',{twins:['r1'],kitchenShape:'island',compact:true})
  const beds=pair.placements.filter(p=>p.kind==='bed')
  assert.deepEqual(beds.map(b=>b.id),['r1:bed:0','r1:bed:1'])
  const item=pair.catalog.find(m=>m.sku===beds[0].sku)
  assert.equal(item.sku,beds[1].sku)
  assert.equal(item.width,90)
  const line=pair.quote.lines.find(p=>p.kind==='bed')
  assert.equal(line.qty,2)
  assert.equal(line.subtotal,2*item.price)
  assert.equal(pair.quote.lines.find(p=>p.kind==='night').qty,1)
  assert.deepEqual(store.thumbnail('demo').kitchen,pair.kitchen)
  const sofa=s=>s.catalog.find(p=>p.sku===s.settings.choices.sofa)
  assert.ok(sofa(pair).width<sofa(start).width)
  const restored=await act(pair,'undo')
  assert.deepEqual(restored.placements,start.placements)
  assert.deepEqual(restored.kitchen,start.kitchen)
  for(const patch of [{twins:['r1','r1']},{twins:['r2']},{twins:['r1'],bedChoices:{'r1:bed:0':item.sku}},
    {kitchenShape:'curva'},{compact:1}])assert.throws(()=>store.preview('demo',patch))
})

function eye([x,,z,a,e,d]){
  return {x:x+Math.sin(a)*Math.cos(e)*d,z:z+Math.cos(a)*Math.cos(e)*d}
}
test('en una cocina angosta el refrigerador no queda sobre la visual al mesón en ninguno de los cuatro acercamientos',()=>{
  const plan=validateGeometry({width:7,depth:1.9,height:2.55,scale:'area',
    walls:[[-3.5,-.95,3.5,-.95],[3.5,-.95,3.5,.95],[3.5,.95,-3.5,.95],[-3.5,.95,-3.5,-.95]]
      .map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.12}))})
  for(const side of [1,-1]){
    const kitchen={x:0,z:-.49,angle:0,width:2.165,depth:.69}
    const fridge={kind:'fridge',x:1.43*side,z:-.49,angle:0}
    const item={kind:'fridge',width:56,depth:66,height:185}
    const state={unit:{geometry:plan},kitchen,placements:[fridge],catalog:[item]}
    for(const zoom of zoomLevels){
      let pose
      frameRoom({move:(_,p)=>pose=p},state,'kitchen',zoom)
      const camera=eye(pose)
      assert.ok(camera.z>kitchen.z)
      for(let i=1;i<=40;i++){
        const f=i/40
        assert.ok(clearOfFurniture(camera.x*f,kitchen.z+(camera.z-kitchen.z)*f,[{place:fridge,item}],.15))
      }
    }
  }
})

test('la cámara inicial y el selector mantienen la vista frontal del sofá dentro del estar',()=>{
  const state=scene()
  const plan=state.unit.geometry
  const sofa=state.placements.find(p=>p.kind==='sofa')
  const room=spaces(plan).rooms.find(r=>r.id===sofa.roomId)
  const pieces=state.placements.map(place=>({place,item:state.catalog.find(m=>m.sku===(place.sku??state.settings.choices[place.kind]))}))
  pieces.push(...kitchenReserves(state.kitchen))
  const poses=[planTour(plan,()=>true).cameras(state.placements,pieces,state.kitchen).inside]
  frameRoom({move:(_,pose)=>poses.push(pose)},state,'inside')
  assert.equal(poses.length,2)
  for(const pose of poses){
    const camera=eye(pose)
    assert.ok(inSpace(room,camera.x,camera.z,.4,.4))
    const a=sofa.angle*Math.PI/180
    assert.ok((camera.x-sofa.x)*Math.sin(a)+(camera.z-sofa.z)*Math.cos(a)>0)
  }
})

test('el sofá compacto recupera cuatro puestos sin reemplazar una selección explícita',async t=>{
  const store=session(t,base(-2,1.3))
  const preferred=selection(catalog,settings).sofa
  const manual=store.preview('demo',{...settings,choices:{sofa:preferred}})
  const seats=s=>s.placements.filter(p=>p.kind==='chair').length
  assert.equal(manual.settings.choices.sofa,preferred)
  assert.equal(seats(manual),2)
  const initial=store.get('demo')
  const proposal=await store.act('demo',{type:'configure',version:initial.version,patch:settings})
  assert.notEqual(proposal.settings.choices.sofa,preferred)
  assert.equal(seats(proposal),4)
  assert.ok(proposal.quote.feasible)
  const repeat=store.preview('demo',{style:'natural',work:true,seats:4})
  assert.deepEqual(repeat.placements,proposal.placements)
  assert.equal(repeat.settings.choices.sofa,proposal.settings.choices.sofa)
  assert.ok(repeat.quote.feasible)
})
