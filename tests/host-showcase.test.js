import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { library, showcase } from '../features/host/showcase.js'
import { createHostServer } from '../features/host/server.js'
import { createPortfolio } from '../property/index.js'
import { createSales } from '../property/sales.js'
import { createMarketStore } from '../market/store.js'

test('la biblioteca retoma las fichas y sus diseños sin depender del puerto ni mezclarlos con otra biblioteca', async t => {
  const root=await mkdtemp(join(tmpdir(),'habita-biblioteca-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const first=await library(root)
  function open({dataDir}) {
    const portfolio=createPortfolio(dataDir)
    const sales=createSales(dataDir,portfolio)
    return {portfolio,store:createMarketStore(dataDir,undefined,undefined,portfolio.get,sales)}
  }
  const {portfolio,store}=open(first)
  const {width,depth,walls,height,scale}=portfolio.list().units.find(u=>u.geometry).geometry
  const {units:[unit]}=portfolio.act({type:'create',project:'Encina',district:'Ñuñoa',
    geometry:{width,depth,walls,height,scale},units:[{unit:'502',floor:5,area:65,bedrooms:2,bathrooms:1}]})
  await store.act(unit.id,{type:'configure',version:store.get(unit.id).version,patch:{style:'olive'}})
  const resumed=await library(root)
  assert.deepEqual(resumed,first)
  const reopened=open(resumed)
  assert.deepEqual(reopened.portfolio.list().units,portfolio.list().units)
  assert.deepEqual(reopened.store.thumbnail(unit.id),store.thumbnail(unit.id))
  for(const id of Object.values(first.cover))
    assert.deepEqual(reopened.store.thumbnail(id,true),store.thumbnail(id,true))
  const other=await library(join(root,'otra'))
  assert.notEqual(other.cover.pilot,first.cover.pilot)
  assert.equal(open(other).portfolio.get(unit.id),null)
})

test('la portada local conserva la sesión, los dos planos y las visitas de voz independientes', async t => {
  delete process.env.HABITA_ENSAYO
  process.env.HABITA_STAFF_PIN='prueba-local'
  const options=await showcase()
  const {pilot,tour}=options.cover
  t.after(()=>rm(options.dataDir,{recursive:true,force:true}))
  const server=await createHostServer({...options,voiceSecret:async()=>{
    throw Object.assign(new Error('Sin configurar.'),{status:503})
  }})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{
    server.close()
    server.closeAllConnections()
  })
  const root='http://127.0.0.1:'+server.address().port
  const enter=path=>fetch(root+path,{redirect:'manual'})
  for(const path of ['/','/inicio.html']) assert.equal((await enter(path)).status,401)
  assert.equal((await enter('/api/'+tour)).status,401)
  const home=await fetch(root+'/',{headers:{Authorization:'Basic '+Buffer.from('staff:prueba-local').toString('base64')}})
  const cookie=home.headers.get('set-cookie').split(';')[0]
  const get=path=>fetch(root+path,{headers:{cookie},redirect:'manual'})
  const post=(key,action)=>fetch(root+'/api/'+key,{method:'POST',body:JSON.stringify(action),
    headers:{cookie,Origin:root,'Content-Type':'application/json'}})
  const html=await home.text()
  assert.match(html,/id="inicio"/)
  assert.equal(await (await get('/inicio.html')).text(),html)
  assert.ok(html.includes('data-pilot="'+pilot+'"') && html.includes('data-tour="'+tour+'"'))
  for(const path of ['/?s=INVENTED','/?proveedor','/inicio.html?rol=staff','/inicio.html?s='+tour,'/?s='+pilot+'&s='+tour]) {
    assert.equal((await get(path)).headers.get('location'),'/ventas.html')
  }
  for(const path of ['/ventas.html','/unidades.html','/unidades.html?nuevo=proyecto&ejemplo=1']) {
    assert.equal((await get(path)).status,200)
  }
  for(const id of [pilot,tour]) {
    const {sales}=await (await get('/api/sales')).json()
    const response=await post('sales',{type:'delete',id,version:sales.find(s=>s.id===id).version})
    assert.equal(response.status,409)
    assert.match((await response.json()).error,/portada/)
    const page=await get('/?s='+id+'&vista=3d&ambiente=inside')
    assert.match(await page.text(),/id="voice-start"/)
    const state=await (await get('/api/'+id)).json()
    assert.equal(state.sale,true)
    assert.equal(state.unit.label,id===pilot?'Olivo 604':'Arrayán 604')
    assert.equal(state.unit.area,id===pilot?42.6:65)
    assert.equal(!!state.unit.geometry,id===tour)
    assert.equal(state.configured,id===tour)
    assert.equal((await post('visits/'+id+'/voice',{version:state.version})).status,503)
    if(id===pilot) {
      const draft=await (await post(id,{type:'preview',version:state.version,
        patch:{style:'olive',choices:{sofa:'132851667'}}})).json()
      assert.equal(draft.settings.choices.sofa,'132851667')
      assert.equal(draft.settings.style,'olive')
      assert.equal((await (await get('/api/'+id)).json()).configured,false)
    } else {
      // La muestra recién creada no incluye escritorio ni silla de oficina.
      assert.equal(state.settings.work,false)
      assert.equal(state.settings.style,'natural')
      assert.equal(state.settings.budget,2_500_000)
      for(const kind of ['desk','office']) {
        assert.ok(!state.placements.some(p=>p.kind===kind),'Pieza '+kind+' en la muestra')
        assert.ok(!state.quote.lines.some(l=>l.kind===kind),'Línea '+kind+' en la cotización')
      }
      assert.ok(state.placements.some(p=>p.kind==='sofa') && state.quote.lines.length>0)
    }
  }
})
