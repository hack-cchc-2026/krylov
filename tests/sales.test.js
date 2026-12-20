import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {dayAfter,today} from '../engine/calendar.js'
import {createPortfolio} from '../property/index.js'
import {createSales} from '../property/sales.js'
import {createOffersStore} from '../features/offers/store.js'
import {createMarketStore} from '../market/store.js'

const day=()=>'2026-12-16'
const project={type:'create',role:'inmobiliaria',project:'El Arrayán',district:'Ñuñoa',
  units:['801','802'].map(unit=>({floor:8,unit,area:42.6,bedrooms:1,bathrooms:1}))}
const create=(unitId,alias='Visita A',requestId='registro-1')=>({type:'create',unitId,alias,requestId})
const change=({id,version},status,next='')=>({type:'update',id,version,status,next})
const remove=({id,version})=>({type:'delete',id,version})
function setup(reader,dir=mkdtempSync(join(tmpdir(),'habita-sales-'))){
  const portfolio=createPortfolio(dir)
  if(!portfolio.index().length)portfolio.act(project)
  const [a,b]=portfolio.index()
  const sales=createSales(dir,portfolio,day)
  const market=createMarketStore(dir,reader || (()=>assert.fail('No se consultan tiendas')),day,portfolio.get,sales)
  const find=id=>sales.list().sales.find(s=>s.id===id)
  const apply=(id,patch)=>market.act(id,{type:'configure',version:market.get(id).version,patch})
  return {dir,portfolio,sales,market,apply,find,a,b}
}

test('las visitas son idempotentes, usan alias por unidad y se listan sin abrir cotizaciones',()=>{
  const {dir,sales,a,b}=setup()
  const action=create(a.id,'  Visita   Á  ')
  const {sale}=sales.act(action)
  assert.match(sale.id,/^[A-Z0-9]{8}$/)
  assert.notEqual(sale.id,a.id)
  assert.equal(sale.alias,'Visita Á')
  assert.equal(sale.saved,null)
  assert.deepEqual(sale.history,[{status:'draft',next:'',at:sale.createdAt}])
  assert.deepEqual(sales.act(action).sale,sale)
  assert.deepEqual(setup(undefined,dir).sales.act(action).sale,sale)
  assert.throws(()=>sales.act(create(a.id,'visita-a','registro-2')),{status:409})
  assert.throws(()=>sales.act(create(b.id,'Visita B')),{status:409})
  assert.throws(()=>sales.act(create('AUSENTE1','Visita B','registro-2')),{status:404})
  assert.equal(sales.act(create(b.id,'Visita Á','registro-3')).sale.unitId,b.id)
  const results=sales.list().sales
  assert.equal(results.length,2)
  assert.doesNotMatch(JSON.stringify(results),/request|catalog|settings|geometry|lat|solar/)
  assert.deepEqual(readdirSync(dir).sort(),['portfolio.json','sales'])
})

test('eliminar una visita borra su diseño y oferta, libera el alias y conserva las demás visitas',async t=>{
  const {dir,sales,market,apply,find,a}=setup()
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const {sale}=sales.act(create(a.id))
  const {sale:other}=sales.act(create(a.id,'Visita B','registro-2'))
  const second=setup(undefined,dir)
  await apply(sale.id,{style:'clay'})
  const offers=createOffersStore({dir,sales,market})
  offers.putTerms(sale.id,{version:0,commissionUf:1})
  offers.putTerms(other.id,{version:0,commissionUf:2})
  assert.throws(()=>second.sales.act(remove(sale)),{status:409})
  const saved=find(sale.id)
  assert.throws(()=>sales.act({...remove(saved),unitId:a.id}),{status:400})
  const reserved=sales.act(change(saved,'reserved')).sale
  assert.throws(()=>sales.act(remove(reserved)),{status:409})
  const released=sales.act(change(reserved,'open')).sale
  assert.deepEqual(sales.act(remove(released)),{deleted:sale.id})
  assert.throws(()=>sales.act(remove(released)),{status:404})
  second.sales.refresh()
  assert.deepEqual(second.sales.list().sales,[other])
  for(const folder of ['sales','offers'])assert.deepEqual(readdirSync(join(dir,folder)),[other.id+'.json'])
  const again=setup(undefined,dir)
  assert.deepEqual(again.sales.list().sales,[other])
  assert.throws(()=>again.market.get(sale.id),{status:404})
  const draft=again.sales.act(create(a.id,'Visita A','registro-3')).sale
  assert.notEqual(draft.id,sale.id)
  again.sales.act(remove(draft))
  assert.deepEqual(again.sales.list().sales,[other])
})

test('una actualización de precios pendiente no recrea una visita eliminada',async t=>{
  const pending=Promise.withResolvers()
  const {dir,sales,market,a}=setup(()=>pending.promise)
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const {sale}=sales.act(create(a.id))
  const reading=market.act(sale.id,{type:'refresh',version:market.get(sale.id).version})
  sales.act(remove(sale))
  pending.resolve(new Map())
  await assert.rejects(reading,{status:404})
  assert.deepEqual(readdirSync(dir).sort(),['portfolio.json','sales'])
  assert.deepEqual(readdirSync(join(dir,'sales')),[])
})

test('la sala rechaza contactos, direcciones y campos ajenos al seguimiento',()=>{
  const {sales,a}=setup()
  for(const alias of ['a','   ','A'.repeat(41),null,{},'12345678-9','RUT 1-K','Cliente de prueba +56 9 1111 2222',
    '9 1111 2222','cliente@example.com','Av. Irarrázaval 35','Irarrázaval 3550','Calle Norte 12','<img>'])
    assert.throws(()=>sales.act(create(a.id,alias)),{status:400})
  for(const extra of [{phone:'x'},{requestId:'x'},{requestId:null},{saved:{total:1}},{status:'reserved'}])
    assert.throws(()=>sales.act({...create(a.id),...extra}),{status:400})
  assert.deepEqual(sales.list(),{sales:[]})
})

test('el visor aísla las selecciones por comprador, conserva la propuesta base y recupera cada sesión',async()=>{
  const {dir,portfolio,sales,market,apply,find,a}=setup()
  const base=await apply(a.id,{style:'natural',budget:3500000})
  const {sale:first}=sales.act(create(a.id))
  const {sale:second}=sales.act(create(a.id,'Visita B','registro-2'))
  const preview=market.preview(first.id,{style:'coastal'})
  assert.equal(preview.sale,true)
  assert.equal(preview.unit.id,a.id)
  assert.equal(preview.id,first.id)
  assert.equal(find(first.id).status,'draft')
  const one=await apply(first.id,{style:'japandi',work:true,budget:2500000})
  const two=await apply(second.id,{style:'nordic',work:false,budget:3200000})
  assert.deepEqual(market.get(a.id),base)
  assert.deepEqual(market.get(first.id),one)
  assert.doesNotMatch(JSON.stringify(one),/Visita A|Visita B|alias|requestId|followup/)
  assert.notDeepEqual(one.settings.choices,two.settings.choices)
  const saved=find(first.id)
  assert.deepEqual(saved.history.map(e=>e.status),['draft','open'])
  assert.deepEqual(saved.saved,{version:one.version,at:saved.updatedAt,style:'japandi',work:true,budget:2500000,total:one.quote.total})
  const edited=await apply(first.id,{style:'clay'})
  const undone=await market.act(first.id,{type:'undo',version:edited.version})
  assert.equal(find(first.id).saved.version,undone.version)
  assert.equal(find(first.id).saved.style,'japandi')
  const again=setup(undefined,dir)
  assert.deepEqual(again.market.get(second.id),two)
  assert.deepEqual(again.market.get(first.id),undone)
  assert.deepEqual(again.sales.list(),sales.list())
  portfolio.act({type:'update',id:a.id,layout:'Terraza'})
  for(const id of [a.id,first.id,second.id])assert.equal(market.get(id).unit.layout,'Terraza')
  await assert.rejects(market.act(second.id,{type:'configure',version:two.version,patch:{}}),{status:409})
})

test('la etiqueta de escritorio sigue la pieza guardada al retirar, reabrir y deshacer',async t=>{
  const {dir,sales,market,apply,find,a}=setup()
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const {sale:{id}}=sales.act(create(a.id))
  await apply(id,{work:true})
  assert.equal(find(id).saved.work,true)
  market.preview(id,{removedFurniture:['desk:0']})
  assert.equal(find(id).saved.work,true)
  const removed=await apply(id,{removedFurniture:['desk:0']})
  assert.equal(removed.settings.work,true)
  assert.equal(removed.quote.lines.some(line=>line.kind==='desk'),false)
  assert.equal(find(id).saved.work,false)
  assert.equal(find(id).saved.total,removed.quote.total)

  // Las fichas antiguas copiaban la preferencia aunque el escritorio se hubiese retirado.
  const file=join(dir,'sales',id+'.json')
  const record=JSON.parse(readFileSync(file,'utf8'))
  record.sale.saved.work=true
  writeFileSync(file,JSON.stringify(record))
  const again=setup(undefined,dir)
  assert.equal(again.find(id).saved.work,false)
  assert.equal(readFileSync(file,'utf8'),JSON.stringify(record))
  await again.market.act(id,{type:'undo',version:removed.version})
  assert.equal(again.find(id).saved.work,true)
  await again.apply(id,{removedFurniture:['office:0']})
  assert.equal(again.find(id).saved.work,true)
})

test('la próxima fecha se valida en Chile y la reserva conserva lo elegido al registrarla',async()=>{
  const {dir,sales,apply,find,a}=setup()
  const {sale}=sales.act(create(a.id))
  assert.throws(()=>sales.act(change(sale,'reserved')),{status:409})
  for(const next of ['','2026-02-30','2026-12-15',null,'mañana'])
    assert.throws(()=>sales.act(change(sale,'followup',next)),{status:400})
  assert.throws(()=>sales.act(change(sale,'lost',day())),{status:400})
  assert.throws(()=>sales.act(change(sale,'sold')),{status:400})
  const follow=sales.act(change(sale,'followup',day())).sale
  assert.deepEqual(sales.act(change(follow,'followup',day())).sale,follow)
  const first=await apply(sale.id,{style:'coastal'})
  assert.equal(find(sale.id).status,'followup')
  assert.equal(find(sale.id).next,day())
  assert.throws(()=>sales.act(change(follow,'reserved')),{status:409})
  const reserved=sales.act(change(find(sale.id),'reserved')).sale
  assert.equal(reserved.next,'')
  assert.throws(()=>sales.act(create(a.id,'Visita C','registro-3')),{status:409})
  assert.equal(sales.act(create(a.id)).sale.status,'reserved')
  await apply(sale.id,{style:'nordic'})
  const updated=setup(undefined,dir).find(sale.id)
  assert.equal(updated.status,'reserved')
  assert.equal(updated.saved.style,'nordic')
  assert.deepEqual(updated.history.at(-1).saved,{...reserved.saved,choices:first.settings.choices})
  assert.equal(sales.act(change(updated,'open')).sale.status,'open')
  assert.ok(sales.act(create(a.id,'Visita C','registro-3')).sale)
})

test('una actualización de precios en curso no borra el seguimiento ni altera el monto guardado',async()=>{
  const pending=Promise.withResolvers()
  const {market,apply,sales,find,a}=setup(async items=>{
    await pending.promise
    return new Map(items.map(p=>[p.sku,{price:p.price+100,availability:'listed',validUntil:day(),checkedAt:day()+'T14:30:00Z'}]))
  })
  const {sale}=sales.act(create(a.id))
  const proposal=await apply(sale.id,{style:'olive'})
  const read=market.act(sale.id,{type:'refresh',version:proposal.version})
  const follow=sales.act(change(find(sale.id),'followup',day())).sale
  pending.resolve()
  const fresh=await read
  assert.notEqual(proposal.quote.total,fresh.quote.total)
  assert.deepEqual(find(sale.id),follow)
})

async function signIn(root) {
  const entry=await fetch(root+'/ventas.html')
  assert.equal(entry.status,200)
  return entry.headers.get('set-cookie').split(';')[0]
}

test('la sala comercial por defecto conserva el diseño y el seguimiento de visitas anteriores',async t=>{
  const {dir,sales,apply,a}=setup()
  const {sale}=sales.act(create(a.id))
  const design=await apply(sale.id,{style:'clay'})
  const records=sales.list()
  process.env.PORT='0'
  process.env.HABITA_DATA=dir
  delete process.env.HABITA_ENSAYO
  delete process.env.HABITA_VENTAS
  delete process.env.HABITA_STAFF_PIN
  const {server}=await import('../server.js?commercial-default')
  t.after(()=>{server.closeAllConnections();server.close()})
  if(!server.listening)await once(server,'listening')
  const root='http://127.0.0.1:'+server.address().port
  const headers={Cookie:await signIn(root)}
  const old=await fetch(root+'/ventas.html?unidad='+a.id,{headers,redirect:'manual'})
  assert.equal(old.status,200)
  assert.match(await old.text(),/<html data-sales /)
  assert.deepEqual(await (await fetch(root+'/api/sales',{headers})).json(),records)
  const saved=await (await fetch(root+'/api/'+sale.id,{headers})).json()
  assert.equal(saved.id,design.id)
  assert.equal(saved.unit.id,a.id)
  assert.equal(saved.settings.style,'clay')
  assert.deepEqual(setup(undefined,dir).sales.list(),records)
})

test('dos ejecutivos pueden registrar una sola reserva activa para la misma unidad',async t=>{
  process.env.PORT='0'
  process.env.HABITA_DATA=mkdtempSync(join(tmpdir(),'habita-sales-http-'))
  delete process.env.HABITA_ENSAYO
  process.env.HABITA_VENTAS='1'
  delete process.env.HABITA_STAFF_PIN
  const {server}=await import('../server.js')
  t.after(()=>{server.closeAllConnections();server.close()})
  if(!server.listening)await once(server,'listening')
  const root='http://127.0.0.1:'+server.address().port
  const Cookie=await signIn(root)
  const get=async id=>(await fetch(root+'/api/'+id,{headers:{Cookie}})).json()
  const post=(id,action,origin=root)=>fetch(root+'/api/'+id,{method:'POST',body:JSON.stringify(action),
    headers:{Cookie,Origin:origin,'Content-Type':'application/json'}})
  const {units:[unit]}=await (await post('properties',project)).json()
  const sales=async()=>(await get('sales')).sales
  assert.equal((await post('sales',create(unit.id),'http://other.local')).status,403)
  assert.deepEqual(await sales(),[])
  for (const key of ['A','B']) {
    const {sale}=await (await post('sales',create(unit.id,'Alias '+key,'http-sales-'+key))).json()
    const response=await post(sale.id,{type:'configure',version:(await get(sale.id)).version,patch:{}})
    const design=await response.json()
    assert.equal(design.unit.id,unit.id)
    assert.equal(design.sale,true)
    assert.doesNotMatch(JSON.stringify(design),/Alias|http-sales|followup/)
  }
  const responses=await Promise.all((await sales()).map(s=>post('sales',change(s,'reserved'))))
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409])
  const list=await sales()
  assert.equal(list.filter(s=>s.status==='reserved').length,1)
  const won=list.find(s=>s.status==='reserved'),other=list.find(s=>s.status==='open')
  assert.equal((await post('sales',change(won,'lost'))).status,200)
  assert.equal((await post('sales',change(other,'followup',dayAfter(today(),1)))).status,200)
  const next=(await sales()).find(s=>s.id===other.id)
  assert.equal((await post('sales',change(next,'reserved'))).status,200)
  const final=await sales()
  assert.equal(final.find(s=>s.id===won.id).history.at(-2).status,'reserved')
  assert.equal(final.find(s=>s.id===other.id).status,'reserved')
})
