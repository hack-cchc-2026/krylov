import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createMarketStore} from '../market/store.js'
import {baskets} from '../checkout/index.js'
import {ordersPanel,ordersSidebar} from '../public/procurement.js'
import {marketDetail} from '../public/shop.js'
import {furnitureKey} from '../public/photo/furniture.js'
import {buildQuote} from '../features/offers/quote.js'
import {inspectSpace} from '../engine/space.js'

const id='Olivo'
const day=()=>'2026-12-15'
const chairs=['chair:0','chair:1']
const moves=[{x:1.01,z:-.88,angle:90},{x:2.55,z:-.88,angle:270}]
const line=(s,kind)=>s.quote.lines.find(l=>l.kind===kind)
function session(t) {
  const dir=mkdtempSync(join(tmpdir(),'habita-retirada-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const queries=[]
  const reader=async items=>{
    queries.push(items.map(i=>i.sku))
    return new Map(items.map(i=>[i.sku,{availability:'listed',price:i.price,checkedAt:day()+'T14:00:00Z',maxUnits:1+(i.kind==='night')}]))
  }
  const reopen=()=>createMarketStore(dir,reader,day)
  const store=reopen()
  const act=(s,type,patch)=>store.act(id,{type,version:s.version,patch})
  const save=(s,patch)=>act(s,'configure',patch)
  return {dir,store,reopen,queries,act,save}
}

test('excluir para la comuna no retira ejemplares ni altera la posición de una silla',async t=>{
  const {store,save}=session(t)
  const initial=await save(store.get(id),{furnitureMoves:{'chair:1':moves[1]}})
  const {sku}=line(initial,'chair')
  const blocked=await store.act(id,{type:'exclude',sku,version:initial.version})
  assert.deepEqual(blocked.placements,initial.placements)
  assert.equal(blocked.quote.total,initial.quote.total)
  assert.equal(line(blocked,'chair').qty,2)
  assert.equal(line(blocked,'chair').status,'excluded')
  assert.deepEqual(blocked.settings.removedFurniture,[])
})

test('Olivo conserva la clave, el giro y el stock de la silla que queda en ambos sentidos',async t=>{
  for(const keep of [0,1]) {
    const {store,save,reopen,act,queries}=session(t)
    const furnitureMoves=Object.fromEntries(chairs.map((key,i)=>[key,moves[i]]))
    const s=await save(store.get(id),{furnitureMoves})
    const {sku,subtotal}=line(s,'chair')
    const patch={removedFurniture:[chairs[1-keep]]}
    const preview=store.preview(id,patch)
    assert.deepEqual(store.get(id),s)
    const next=await save(s,patch)
    assert.deepEqual(preview.placements,next.placements)
    assert.deepEqual(preview.quote,next.quote)
    assert.deepEqual(next.settings.furnitureMoves,{[chairs[keep]]:moves[keep]})
    assert.deepEqual(next.placements.filter(p=>p.kind==='chair'),[{kind:'chair',id:chairs[keep],...moves[keep]}])
    assert.deepEqual(next.basePlacements.filter(p=>p.kind==='chair').map(p=>p.id),[chairs[keep]])
    assert.equal(line(next,'chair').qty,1)
    assert.equal(next.quote.total,s.quote.total-subtotal/2)
    assert.equal(next.quote.units,s.quote.units-1)
    const alternative=next.alternatives.chair[0]
    const price=next.catalog.find(i=>i.sku===alternative.sku).price
    assert.equal(alternative.total,next.quote.total-subtotal/2+price)
    assert.deepEqual(reopen().get(id),next)
    assert.deepEqual(buildQuote(next).lines.find(l=>l.sku===sku).instances,[{id:chairs[keep],number:1}])
    const ready=await act(next,'prepare')
    assert.ok(ready.prepared)
    assert.equal(queries[0].filter(code=>code===sku).length,1)
    assert.equal([...baskets(ready).values()].flat().find(i=>i.sku===sku).qty,1)
    const undo=await act(await act(ready,'reopen'),'undo')
    assert.deepEqual(undo.placements,s.placements)
    assert.equal(undo.quote.total,s.quote.total)
    // Deshacer recupera ambas plazas, sin olvidar el stock de una unidad.
    assert.equal(line(undo,'chair').qty,2)
    assert.equal(line(undo,'chair').status,'sold')
  }
})

test('una retirada grupal es atómica, no consulta la línea eliminada y se deshace de una vez',async t=>{
  const {store,save,act,reopen,queries}=session(t)
  const start=await save(store.get(id),{})
  const {sku,subtotal}=line(start,'chair')
  const patch={removedFurniture:chairs}
  await assert.rejects(save({version:start.version-1},patch),{status:409})
  assert.deepEqual(store.get(id),start)
  const removed=await save(start,patch)
  assert.equal(removed.quote.total,start.quote.total-subtotal)
  assert.equal(removed.quote.units,start.quote.units-2)
  assert.equal(line(removed,'chair'),undefined)
  assert.equal(removed.alternatives.chair,undefined)
  assert.doesNotMatch(marketDetail(removed,'chair'),/exclude:/)
  assert.deepEqual(reopen().get(id),removed)
  const ready=await act(removed,'prepare')
  assert.ok(ready.prepared)
  assert.ok(!queries[0].includes(sku))
  assert.ok(!ready.prepared.orders.some(o=>o.skus.includes(sku)))
  const undo=await act(await act(ready,'reopen'),'undo')
  assert.deepEqual(undo.placements,start.placements)
  assert.equal(undo.quote.total,start.quote.total)
  const one=await save(undo,{removedFurniture:[chairs[0]]})
  const clay=await save(one,{style:'clay'})
  assert.equal(line(clay,'chair').qty,1)
  assert.equal(clay.placements.find(p=>p.kind==='chair').id,chairs[1])
  assert.equal(line(await save(clay,{removedFurniture:[]}),'chair').qty,2)
})

test('datos anteriores, lectura sin escritura y rechazos no cambian la propuesta',async t=>{
  const {dir,store,save}=session(t)
  const before=store.preview(id,{removedFurniture:['chair:0']})
  assert.equal(line(before,'chair').qty,1)
  assert.deepEqual(readdirSync(dir),[])
  const locked=await save(store.get(id),{locks:['chair','tv']})
  const path=join(dir,readdirSync(dir)[0])
  const old=JSON.parse(readFileSync(path))
  delete old.settings.removedFurniture
  writeFileSync(path,JSON.stringify(old))
  const source=readFileSync(path,'utf8')
  for(const removedFurniture of [null,{},'chair:0',[false],['chair:2'],['chair:1','chair:1'],['tv:0'],['console:0'],['chair:0']]) {
    const patch={removedFurniture,style:'clay'}
    assert.throws(()=>store.preview(id,patch),{status:400})
    await assert.rejects(save(locked,patch),{status:400})
    assert.deepEqual(store.get(id),locked)
    assert.equal(readFileSync(path,'utf8'),source)
  }
})

test('rack y TV salen juntos, la mesa admite el suelo y sigue detectando colisiones',async t=>{
  const {store,save}=session(t)
  const start=store.get(id)
  const removed=await save(start,{removedFurniture:['console:0','rug:0']})
  assert.equal(removed.quote.feasible,true)
  for(const kind of ['console','tv','rug'])assert.equal(line(removed,kind),undefined)
  assert.deepEqual(line(removed,'coffee'),line(start,'coffee'))
  const coffee=removed.placements.find(p=>p.kind==='coffee')
  const item=removed.catalog.find(i=>i.sku===line(removed,'coffee').sku)
  assert.deepEqual(inspectSpace([{place:coffee,item}]),[])
  assert.match(inspectSpace([{place:coffee,item},{place:coffee,item}]).join(),/cruza/)
})

test('una propuesta sin productos puede abrir Pedidos pero no prepararse',async t=>{
  const {store,save,act,queries}=session(t)
  const start=store.get(id)
  const removedFurniture=start.placements.map((_,i)=>furnitureKey(start.placements,i))
  const empty=await save(start,{removedFurniture})
  assert.deepEqual(empty.placements,[])
  assert.deepEqual(empty.quote.lines,[])
  assert.deepEqual(empty.quote.schedule,[])
  assert.equal(empty.quote.total,0)
  assert.equal(empty.quote.units,0)
  assert.equal(empty.quote.feasible,false)
  for(const html of [ordersPanel(empty),ordersSidebar(empty)]) {
    assert.match(html,/0 productos/)
    assert.doesNotMatch(html,/Invalid Date/)
  }
  assert.match(ordersPanel(empty),/data-action="prepare"[^>]*disabled/)
  await assert.rejects(act(empty,'prepare'),{status:409})
  assert.equal(queries.length,0)
})
