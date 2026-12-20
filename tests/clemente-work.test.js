import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {createHostServer} from '../features/host/server.js'
import {createMarketStore} from '../market/store.js'
import {separateKitchen} from './separate-kitchen.js'

const workPiece=p=>p.kind==='desk' || p.kind==='office'
function checkWork(state,enabled) {
  assert.equal(state.settings.work,enabled)
  const expected=enabled?['desk','office']:[]
  assert.deepEqual(state.placements.filter(workPiece).map(p=>p.kind).sort(),expected)
  assert.deepEqual(state.quote.lines.filter(workPiece).flatMap(l=>Array(l.qty).fill(l.kind)).sort(),expected)
  assert.equal(state.quote.lines.find(l=>l.kind==='chair').qty,2)
}

test('la API solo incorpora el puesto solicitado y conserva la decisión al recargar y cambiar de estilo',async t=>{
  delete process.env.HABITA_ENSAYO
  delete process.env.HABITA_STAFF_PIN
  const dataDir=mkdtempSync(join(tmpdir(),'habita-escritorio-'))
  const reader=()=>assert.fail('Configurar el puesto no debe consultar tiendas')
  const storeFactory=(dir,feed,clock,get,sales)=>createMarketStore(dir,reader,()=>'2026-12-19',get,sales)
  const server=await createHostServer({dataDir,storeFactory})
  t.after(()=>{
    server.close()
    server.closeAllConnections()
    rmSync(dataDir,{recursive:true,force:true})
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const entry=await fetch(origin+'/ventas.html')
  const cookie=entry.headers.get('set-cookie').split(';')[0]
  async function api(path,action) {
    const response=await fetch(origin+'/api/'+path,{
      headers:{cookie,origin,'Content-Type':'application/json'},
      method:action?'POST':'GET',body:JSON.stringify(action)
    })
    const data=await response.json()
    assert.equal(response.status,200,data.error)
    return data
  }
  const office={bedrooms:1,bathrooms:1,labels:[{id:'r5',type:'office',x:-3,z:-1.5}]}
  for(const program of [separateKitchen.program,office]) {
    const unit='10'+program.bedrooms
    const {units:[row]}=await api('properties',{type:'create',role:'inmobiliaria',project:'Pepe',district:'Ñuñoa',
      units:[{unit,floor:1,area:70,bedrooms:program.bedrooms,bathrooms:1}],geometry:{...separateKitchen,program}})
    const {sale:{id}}=await api('sales',{type:'create',unitId:row.id,alias:'Visita',requestId:crypto.randomUUID()})
    const configure=({version},patch)=>api(id,{type:'configure',version,patch})
    const start=await api(id)
    checkWork(start,false)
    const clay=await configure(start,{style:'clay'})
    checkWork(clay,false)
    const added=await configure(clay,{work:true})
    checkWork(added,true)
    const cost=added.quote.lines.filter(workPiece).reduce((sum,line)=>sum+line.subtotal,0)
    assert.equal(added.quote.units,clay.quote.units+2)
    assert.equal(added.quote.total,clay.quote.total+cost)
    const saved=await api(id)
    checkWork(saved,true)
    assert.deepEqual(saved.quote,added.quote)
    const removed=await configure(saved,{work:false})
    checkWork(removed,false)
    assert.deepEqual(removed.quote,clay.quote)
    const natural=await configure(removed,{style:'natural'})
    checkWork(natural,false)
    assert.deepEqual(natural.quote,start.quote)
    checkWork(await api(id),false)
  }
})

test('el despacho conocido se suma al catálogo activo del 604 con o sin puesto de trabajo',async t=>{
  const {startHost,call}=await import('./offers/host.js')
  const {seed604}=await import('./offers/journey.js')
  const {CATALOG_TOTAL,PRICES,termsOf}=await import('./offers/fixtures.js')
  const host=await startHost()
  t.after(async()=>{
    await host.close()
    rmSync(host.dataDir,{recursive:true,force:true})
  })
  const terms=termsOf({sellers:{'IKEA Chile':{deliveryClp:30000}}})
  const {saleId}=await seed604(host.baseUrl,{terms})
  for(const patch of [{},{work:true}]) {
    const result=await call(host.baseUrl,'/api/visits/'+saleId+'/offers/read-quote',{method:'POST',body:{patch,revision:0}})
    assert.equal(result.status,200)
    const {quote}=result.body
    assert.equal(quote.catalogClp,patch.work?CATALOG_TOTAL:CATALOG_TOTAL-PRICES.desk-PRICES.office)
    assert.equal(quote.knownClp,quote.catalogClp+30000)
    assert.equal(quote.totalClp,null)
    assert.ok(quote.pending.length>=3)
  }
})
