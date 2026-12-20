import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createMarketStore} from '../market/store.js'
import {validateGeometry} from '../property/geometry.js'
import {discover} from '../market/discovery.js'
import {baskets} from '../checkout/index.js'
import {readRosenCart} from '../checkout/stores.js'
import {separateKitchen} from './separate-kitchen.js'
import {marketDetail} from '../public/shop.js'
import {ordersPanel} from '../public/procurement.js'

const id='prueba'
const beds=s=>s.placements.filter(p=>p.kind==='bed')

test('una primera vista rechazada no añade un producto descubierto al catálogo de otra propuesta',t=>{
  const dir=mkdtempSync(join(tmpdir(),'habita-catalogo-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const unit={geometry:validateGeometry(separateKitchen)}
  const store=createMarketStore(dir,undefined,()=>'2026-12-19',()=>unit)
  const before=store.preview('otra',{}).catalog
  assert.throws(()=>store.preview(id,{choices:{fridge:'15273'},removedFurniture:['invalido']}),/distribución/)
  assert.deepEqual(store.preview('otra',{}).catalog,before)
})

function session(t,stock=10) {
  const dir=mkdtempSync(join(tmpdir(),'habita-propuesta-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const unit={id,geometry:validateGeometry(separateKitchen),district:'Ñuñoa',bedrooms:2}
  // Las consultas para preparar se simulan por código, sin abrir tiendas.
  const reader=async items=>new Map(items.map(i=>[i.sku,{
    availability:'listed',maxUnits:i.kind==='bed'?stock:10,price:i.price,
    checkedAt:'2026-12-19T19:00:00Z',validUntil:'2026-12-22'
  }]))
  const store=createMarketStore(dir,reader,()=>'2026-12-19',()=>unit)
  const start=store.get(id)
  const second=beds(start)[1].id
  const patch={budget:5_000_000,seats:6,bedChoices:{[second]:start.settings.choices.bed}}
  const act=(s,type,patch)=>store.act(id,{version:s.version,type,patch})
  return {store,start,patch,act,second,unit,dir}
}

test('dos dormitorios y seis puestos mantienen códigos y cantidades en miniatura, cotización, alternativas y pedido', async t=>{
  const {store,start,patch,act}=session(t)
  assert.equal(start.quote.lines.filter(l=>l.kind==='bed').length,2)
  const s=await act(start,'configure',patch)
  const line=kind=>s.quote.lines.find(l=>l.kind===kind)
  assert.equal(line('bed').qty,2)
  assert.equal(line('chair').qty,6)
  assert.equal(line('night').qty,4)
  assert.equal(line('washer'),undefined)
  assert.equal(line('dining').sku,'404.343.22')
  const thumb=store.thumbnail(id)
  assert.deepEqual(thumb.placements,s.placements)
  assert.deepEqual(thumb.kitchen,s.kitchen)
  assert.deepEqual(thumb.items.map(i=>i.sku).sort(),s.quote.lines.map(l=>l.sku).sort())
  const results=discover(s,{group:'night'})
  assert.ok(results.items.length)
  for(const item of results.items) {
    assert.equal(item.qty,4)
    assert.equal(item.total,s.quote.total-line('night').subtotal+item.price*4)
  }
  const ready=await act(s,'prepare')
  assert.ok(ready.prepared,ready.notice)
  assert.deepEqual(ready.placements,s.placements)
  const lines=[...baskets(store.get(id)).values()].flat()
  assert.equal(lines.reduce((n,l)=>n+l.subtotal,0),s.quote.total)
  assert.deepEqual(lines.flatMap(l=>Array(l.qty).fill(l.sku)).sort(),
    s.placements.map(p=>p.sku??s.settings.choices[p.kind]).concat(s.settings.choices.tv).sort())
  assert.throws(()=>store.preview(id,{seats:2}),/Vuelve a editar/)
  const reopened=await act(ready,'reopen')
  const original=await act(reopened,'undo')
  assert.deepEqual(original.placements,start.placements)
  assert.equal(original.quote.total,start.quote.total)
})

test('probar una cama con el escritorio en borrador conserva los veladores y permite volver al modelo original',t=>{
  const {store,start}=session(t)
  assert.equal(start.settings.work,false)
  const patch={work:true,budget:5_000_000}
  const draft=store.preview(id,patch)
  const original=draft.settings.choices.bed
  const smaller=beds(draft)[1].sku
  assert.ok(smaller && smaller!==original)
  const trial=store.preview(id,{...patch,choices:{bed:smaller}})
  assert.ok(trial.quote.feasible)
  assert.equal(trial.quote.lines.find(line=>line.sku===smaller).qty,2)
  assert.deepEqual(trial.placements,draft.placements)
  const restore=trial.alternatives.bed.find(item=>item.sku===original)
  assert.ok(restore?.feasible)
  assert.equal(restore.total,draft.quote.total)
  assert.deepEqual(store.get(id).settings,start.settings)
})

test('una cama en stock impide preparar dos unidades de la misma referencia',async t=>{
  const {start,patch,act}=session(t,1)
  const s=await act(start,'configure',patch)
  const blocked=await act(s,'prepare')
  assert.equal(blocked.prepared,null)
  assert.equal(blocked.quote.lines.find(l=>l.kind==='bed').status,'sold')
  assert.match(marketDetail(blocked,'bed'),/Stock insuficiente para 2 unidades/)
  assert.match(blocked.notice,/disponibilidad/)
  const one=await act(blocked,'configure',{removedFurniture:[beds(s)[1].id]})
  assert.match(marketDetail(one,'bed'),/Disponible en línea/)
  assert.ok((await act(one,'prepare')).prepared)
})

test('la retirada de un modelo respeta las camas de otro SKU y congela solo posiciones activas',async t=>{
  const {store,start,act}=session(t)
  const [primary,secondary]=beds(start)
  const sku=secondary.sku
  assert.ok(sku && sku!==start.settings.choices.bed)
  const chair=start.placements.find(p=>p.kind==='chair')
  const one=await act(start,'configure',{removedFurniture:[chair.id]})
  const group=one.placements.filter(p=>(p.sku ?? one.settings.choices[p.kind])===sku).map(p=>p.id)
  const patch={removedFurniture:[...one.settings.removedFurniture,...group]}
  const next=await act(one,'configure',patch)
  assert.deepEqual(beds(next),[primary])
  assert.equal(next.quote.lines.find(l=>l.kind==='chair').qty,1)
  assert.ok(!next.quote.lines.some(l=>l.sku===sku))
  assert.deepEqual(store.thumbnail(id).placements,next.placements)
  const ready=await act(next,'prepare')
  assert.ok(ready.prepared)
  assert.deepEqual(store.get(id).placements,next.placements)
  assert.deepEqual(store.thumbnail(id).placements,next.placements)
  assert.deepEqual([...baskets(ready).values()].flat().map(i=>i.sku).sort(),next.quote.lines.map(l=>l.sku).sort())
  const restored=await act(await act(ready,'reopen'),'undo')
  assert.deepEqual(restored.placements,one.placements)
  assert.deepEqual(restored.settings.removedFurniture,[chair.id])
})

test('quitar las dos sillas de un modelo conserva otra silla y las retiradas anteriores',async t=>{
  const {dir,start,store,act}=session(t)
  await act(start,'configure',{seats:4})
  // Simular dos referencias por posición sobre el comedor real. El visor
  // actual solo permite elegir un modelo de silla para todo el conjunto.
  const file=join(dir,'cl-'+Buffer.from(id).toString('hex')+'.json')
  const fixture=JSON.parse(readFileSync(file))
  const chairs=fixture.design.placements.filter(p=>p.kind==='chair')
  assert.equal(chairs.length,4)
  const other='306.054.23'
  chairs[0].sku=chairs[1].sku=other
  writeFileSync(file,JSON.stringify(fixture))
  const state=await act(store.get(id),'configure',{removedFurniture:[chairs[0].id]})
  const sku=state.settings.choices.chair
  const selected=state.quote.lines.find(l=>l.sku===sku)
  assert.equal(selected.qty,2)
  assert.match(marketDetail(state,'chair','',false,null,true,other),/1 unidad</)
  const html=marketDetail(state,'chair')
  assert.match(html,/2 unidades/)
  assert.ok(html.includes('data-action="exclude:'+sku+'"'))
  assert.ok(ordersPanel(state).includes('data-sku="'+other+'"'))
  const group=state.placements.filter(p=>(p.sku ?? state.settings.choices[p.kind])===sku)
  const removedFurniture=[...state.settings.removedFurniture,...group.map(p=>p.id)]
  const saved=await act(state,'configure',{removedFurniture})
  assert.deepEqual(saved.placements.filter(p=>p.kind==='chair'),[chairs[1]])
  assert.equal(saved.quote.total,state.quote.total-selected.subtotal)
  assert.equal(saved.quote.lines.find(l=>l.sku===other).qty,1)
  assert.ok(!saved.quote.lines.some(l=>l.sku===sku))
  assert.deepEqual(store.get(id).settings.removedFurniture,removedFurniture)
  assert.deepEqual((await act(saved,'undo')).placements,state.placements)
})

test('tallas por recinto y puestos rechazan códigos, recintos o cantidades ajenas y respetan bloqueos',async t=>{
  const {store,start,act,second,patch}=session(t)
  assert.throws(()=>store.preview(id,{bedChoices:{[second]:start.settings.choices.sofa}}),/dormitorio/)
  assert.throws(()=>store.preview(id,{bedChoices:{'r999:bed:0':'16023442'}}),/dormitorio/)
  assert.throws(()=>store.preview(id,{seats:7}),/puestos/)
  const locked=await act(start,'configure',{locks:['bed','dining']})
  for(const key of ['seats','bedChoices'])assert.throws(()=>store.preview(id,{[key]:patch[key]}),/protegida/)
  assert.equal(store.get(id).version,locked.version)
})

test('la lectura de dos camas Rosen relaciona cada contador con la fila de su modelo',async()=>{
  const lines=[{sku:'a',url:'https://www.rosen.cl/a'},{sku:'b',url:'https://www.rosen.cl/b'}]
  const fields=lines.map(({url},i)=>({value:String(i+1),closest:()=>({querySelector:()=>({href:url})})})).reverse()
  const page={locator:()=>({first:()=>({waitFor:async()=>{}}),evaluateAll:fn=>fn(fields),
    innerText:async()=>'Resumen\nSubtotal $559.970'}),waitForFunction:async()=>{}}
  const result=await readRosenCart(page,lines)
  assert.deepEqual(result.quantities,{a:1,b:2})
  assert.equal(result.subtotal,559970)
  fields.push(fields[0])
  assert.deepEqual((await readRosenCart(page,lines)).quantities,{})
})

test('el espejo de la unidad conserva movimientos y una oficina nueva deja libre la selección de cama',async t=>{
  const {store,start,act,second,unit}=session(t)
  const bed=beds(start)[1]
  const move={x:bed.x-.03,z:bed.z,angle:bed.angle}
  const saved=await act(start,'configure',{bedChoices:{[second]:bed.sku},furnitureMoves:{[second]:move}})
  unit.geometry=validateGeometry({...separateKitchen,mirror:'x'})
  const thumbnail=store.thumbnail(id)
  const reflected=store.get(id)
  assert.equal(beds(reflected)[1].x,-move.x)
  assert.deepEqual(thumbnail.placements,reflected.placements)
  assert.deepEqual(reflected.settings.bedChoices,saved.settings.bedChoices)
  unit.geometry=validateGeometry({...separateKitchen,program:{bedrooms:1,bathrooms:1,labels:[
    {id:bed.roomId,type:'office',x:bed.x,z:bed.z},{id:'r3',type:'kitchen',x:4,z:-2}
  ]}})
  const office=store.get(id)
  assert.deepEqual(office.settings.furnitureMoves,{})
  assert.deepEqual(office.settings.bedChoices,{})
  assert.equal(beds(office).length,1)
  assert.doesNotThrow(()=>store.preview(id,{budget:4_000_000}))
})

test('un comedor estrecho reduce la mesa y los puestos juntos y avisa de las sillas omitidas',t=>{
  const {store,unit}=session(t)
  const width=2.65,depth=2.7
  const x=width/2,z=depth/2
  unit.geometry=validateGeometry({width,depth,height:2.55,scale:'width',
    walls:[[-x,-z,x,-z],[x,-z,x,z],[x,z,-x,z],[-x,z,-x,-z]]
      .map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.12})),
    program:{labels:[{id:'r1',type:'dining',x:0,z:0}]}})
  const s=store.preview(id,{seats:6,work:false})
  assert.ok(s.omitted.includes('2 sillas de comedor'))
  assert.equal(s.quote.lines.find(l=>l.kind==='chair').qty,4)
  assert.notEqual(s.settings.choices.dining,'404.343.22')
})

test('un pedido antiguo conserva productos y subtotal hasta volver a editarlo',async t=>{
  const {store,dir,act,unit}=session(t)
  // Pedido de la versión que aún no guardaba la distribución. Ya estaba
  // preparado con una cama, dos veladores y una lavadora para el inmueble.
  const width=10,depth=8
  unit.geometry=validateGeometry({width,depth,height:2.55,scale:'width',
    walls:[[-5,-4,5,-4],[5,-4,5,4],[5,4,-5,4],[-5,4,-5,-4]]
      .map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.12}))})
  const s=store.get(id)
  const file=join(dir,'cl-'+Buffer.from(id).toString('hex')+'.json')
  const old=JSON.parse(readFileSync(file))
  old.configured=true
  old.settings.work=true
  old.items=old.items.filter(p=>!p.planSize)
  const expected=Object.entries(s.settings.choices).map(([kind,sku])=>({
    sku,subtotal:old.items.find(p=>p.sku===sku).price*(['chair','night'].includes(kind)?2:1)
  }))
  const total=expected.reduce((sum,item)=>sum+item.subtotal,0)
  old.prepared={orders:[{skus:expected.map(p=>p.sku),subtotal:total,reference:''}],version:s.version}
  delete old.planRevision
  writeFileSync(file,JSON.stringify(old))
  const frozen=store.get(id)
  assert.deepEqual(frozen.placements,store.thumbnail(id).placements)
  assert.equal(frozen.quote.total,total)
  assert.equal(frozen.quote.units,15)
  assert.ok(frozen.placements.some(p=>p.kind==='washer'))
  const editable=await act(frozen,'reopen')
  assert.ok(editable.kitchen)
  assert.ok(!editable.placements.some(p=>p.kind==='washer'))
  assert.ok(editable.catalog.some(p=>p.sku==='16023442'))
})
