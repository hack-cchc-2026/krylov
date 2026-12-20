import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createPortfolio} from '../property/index.js'
import {createMarketStore} from '../market/store.js'
import {createSales} from '../property/sales.js'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {tracePlan,mirrorPlan,enclosedArea} from '../public/plan-trace.js'
import {generate} from '../public/unidades.js'
import {schedule} from '../public/unit-construction.js'

const setup=()=>{
  const dir=mkdtempSync(join(tmpdir(),'habita-unit-'))
  const portfolio=createPortfolio(dir)
  const market=createMarketStore(dir,undefined,()=> '2026-12-15',portfolio.get)
  return {dir,portfolio,market}
}
const defaults={first:'2',last:'3',count:'2',layout:'A',area:'42,6',bedrooms:'1',bathrooms:'1'}
const request={type:'create',role:'inmobiliaria',project:'Vista del Valle',district:'Concepcion',units:generate(defaults)}

test('el generador numera por piso y mantiene códigos únicos en lotes de hasta mil unidades',()=>{
  assert.deepEqual(request.units.map(u=>u.unit),['201','202','301','302'])
  const full=generate({...defaults,first:1,last:50,count:20})
  assert.equal(new Set(full.map(u=>u.unit)).size,1000)
  assert.throws(()=>generate({...defaults,last:99,count:11}),/1.000/)
  for(const bad of [{last:'1'},{count:'1.5'},{count:100},{first:0},{last:201}])
    assert.throws(()=>generate({...defaults,...bad}),/piso/)
})

test('la vista previa normaliza los datos sin guardar inmuebles ni crear cotizaciones',()=>{
  const {dir,portfolio}=setup()
  const preview=portfolio.act({...request,type:'preview',units:[
    {unit:'201',floor:'2',layout:'A',area:'42,6',bedrooms:'1',bathrooms:'1'},
    {unit:'202',floor:'2',layout:'B',area:'63,25',bedrooms:'2',bathrooms:'2'}
  ]})
  assert.equal(preview.units[0].district,'Concepción')
  assert.equal(preview.units[0].area,42.6)
  assert.equal(preview.units[0].reference,false)
  assert.equal(preview.units[1].area,63.25)
  assert.equal(preview.units[1].reference,true)
  assert.equal(preview.units[0].id,undefined)
  assert.deepEqual(readdirSync(dir),[])
  assert.equal(portfolio.list().districts.length,346)
  assert.equal(portfolio.get('ABCDEFGH'),null)
})

test('duplicados internos o existentes invalidan el lote completo, incluso al guardar después de revisar',()=>{
  const {portfolio}=setup()
  const item=request.units[0]
  assert.throws(()=>portfolio.act({...request,units:[item,{...item,unit:'0201'}]}),/repite/)
  assert.equal(portfolio.list().units.length,0)
  portfolio.act({...request,type:'preview'})
  portfolio.act({...request,units:[item]})
  assert.throws(()=>portfolio.act({...request,project:'  VISTA  DEL   VALLE  '}),e=>e.status===409)
  assert.equal(portfolio.list().units.length,1)
  const other=portfolio.act({...request,project:'Vista de los Andes',units:[item]})
  assert.equal(other.units[0].unit,'201')
})

test('una unidad no se duplica al agregar unidades a un proyecto',()=>{
  const {portfolio,dir}=setup()
  const a=portfolio.act(request).units[0]
  const again={type:'extend',projectOf:a.id,units:[{...request.units[0],unit:'0201'}]}
  for(const preview of [true,false])assert.throws(()=>portfolio.act({...again,preview}),e=>e.status===409)
  const b=portfolio.act({...request,project:'Mirador',units:[request.units[0]]}).units[0]
  assert.throws(()=>portfolio.act({type:'update',id:b.id,project:request.project}),e=>e.status===409)

  // Una biblioteca antigua conserva los dos identificadores aunque coincidan.
  writeFileSync(join(dir,'portfolio.json'),JSON.stringify([a,{...b,project:a.project}]))
  const previous=createPortfolio(dir)
  previous.act({type:'update',id:b.id,area:61})
  assert.equal(previous.get(b.id).area,61)
  assert.equal(previous.get(a.id).area,42.6)
  assert.throws(()=>previous.act(again),e=>e.status===409)
})

test('solo se guardan datos de unidad permitidos, con límites verificados también en servidor',()=>{
  const {portfolio}=setup()
  const item=request.units[0]
  for (const change of [
    {role:'proveedor'},{role:'inversionista'},{district:'Otras comunas'},{address:'privado'},
    {project:'Av. Irarrázaval 1200'},{project:'<img src=x>'},{units:[]},{units:new Array(1001).fill(item)}
  ]) assert.throws(()=>portfolio.act({...request,...change}))
  for (const change of [
    {floor:''},{floor:'1.5'},{unit:'=2+2'},{area:'7e4'},{area:'0'},{area:'11,222'},{bedrooms:-1},
    {bathrooms:0},{name:'desconocido'},{unit:'x<script>'},{id:'HACK1234'},{plan:'base64'},{layout:'💬'}
  ]) assert.throws(()=>portfolio.act({...request,units:[{...item,...change}]}))
  assert.equal(portfolio.list().units.length,0)
})

test('las sesiones de comprador sobreviven al reinicio y los cambios de ficha, sin compartir ajustes entre unidades',async()=>{
  const {dir,portfolio,market}=setup()
  const {units:[a,b]}=portfolio.act(request)
  assert.match(a.id,/^[A-Z0-9]{8}$/)
  assert.notEqual(a.id,b.id)
  const initial=market.get(a.id)
  assert.equal(initial.settings.district,'Concepción')
  assert.equal(initial.unit.label,'Vista del Valle 201')
  await market.act(a.id,{type:'configure',version:initial.version,patch:{style:'coastal',work:true}})
  assert.equal(market.get(b.id).configured,false)
  assert.throws(()=>portfolio.act({type:'update',id:a.id,unit:b.unit}),/registrada/)
  assert.throws(()=>portfolio.act({type:'update',id:a.id,district:'Recoleta'}),/datos/)
  portfolio.act({type:'update',id:a.id,unit:'201-A',area:'45,8'})
  const restart=createPortfolio(dir)
  const again=createMarketStore(dir,undefined,()=> '2026-12-15',restart.get).get(a.id)
  assert.equal(again.unit.label,'Vista del Valle 201-A')
  assert.equal(again.settings.style,'coastal')
  assert.equal(again.settings.work,true)
  assert.equal(again.unit.area,45.8)
  assert.doesNotMatch(readFileSync(join(dir,'portfolio.json'),'utf8'),/settings|address|prepared|checkout|data:image/)
})

test('un estudio dentro de un proyecto no recibe la tipología por el nombre del departamento',()=>{
  const {portfolio}=setup()
  const unit={...request.units[0],unit:'d-303',bedrooms:0,layout:''}
  const result=portfolio.act({...request,units:[unit]})
  const first=result.units[0]
  assert.equal(first.layout,'Estudio')
  assert.equal(first.unit,'D-303')
  first.label='texto alterado'
  assert.equal(portfolio.get(first.id).label,'Vista del Valle D-303')
})

test('la alta individual se rechaza: las unidades se agregan dentro de un proyecto',()=>{
  const {portfolio}=setup()
  const single={...request,role:'inversionista',units:[request.units[0]]}
  for(const type of ['preview','create'])
    assert.throws(()=>portfolio.act({...single,type}),e=>e.status===403 && /dentro de un proyecto/.test(e.message))
  assert.equal(portfolio.list().units.length,0)
  // Sin rol se asume la carga de la inmobiliaria.
  const {role,...implicit}=request
  assert.equal(portfolio.act(implicit).units[0].role,'inmobiliaria')
})

test('agregar una unidad hereda proyecto y comuna, y exige un proyecto existente',()=>{
  const {portfolio}=setup()
  const [a]=portfolio.act(request).units
  const added=portfolio.act({type:'extend',projectOf:a.id,units:[{unit:'999',floor:9,area:50,bedrooms:1,bathrooms:1}]}).units[0]
  assert.equal(added.project,a.project)
  assert.equal(added.district,a.district)
  assert.equal(added.role,'inmobiliaria')
  assert.equal(portfolio.list().units.length,request.units.length+1)
  const preview=portfolio.act({type:'extend',projectOf:a.id,preview:true,units:[{unit:'998',floor:9,area:50,bedrooms:1,bathrooms:1}]})
  assert.equal(preview.units[0].unit,'998')
  assert.equal(portfolio.list().units.length,request.units.length+1)
  assert.throws(()=>portfolio.act({type:'extend',projectOf:'NOEXISTE',units:request.units}),e=>e.status===404)
  assert.throws(()=>portfolio.act({type:'extend',projectOf:a.id,project:'Otro',units:request.units}),/identificación/)
  assert.throws(()=>portfolio.act({type:'extend',projectOf:a.id,district:'Recoleta',units:request.units}),/identificación/)
})

function rectangle(width,depth) {
  const x=width/2,z=depth/2
  const walls=[[-x,-z,x,-z],[x,-z,x,z],[x,z,-x,z],[-x,z,-x,-z]]
    .map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.1}))
  return {width,depth,height:2.55,scale:'area',walls}
}
const mixed={
  units:generate({...defaults,count:3,area:50}).map((row,i)=>i%3===1?{...row,area:'60,00',layout:'B'}:row),
  plans:[
    {indices:[3,0],geometry:rectangle(10,5),plan:{source:'unit',calibration:{pixels:600,meters:10}}},
    {indices:[1,4],geometry:rectangle(10,6),plan:{source:'unit',status:'verified'}},
    {indices:[2],geometry:rectangle(5,10),plan:{source:'unit',mirror:'x'}}
  ]
}

test('el alta y la ampliación conservan varios planos, excepciones y filas sin plano en una sola operación',()=>{
  for(const extend of [false,true]) {
    const {dir,portfolio}=setup()
    const base=extend?portfolio.act({...request,units:[{...request.units[0],unit:'101',floor:1}]}).units[0]:null
    const action=extend?{type:'extend',projectOf:base.id,...mixed}:{...request,...mixed}
    const preview=portfolio.act(extend?{...action,preview:true}:{...action,type:'preview'}).units
    assert.deepEqual(portfolio.list().units,extend?[base]:[])
    assert.ok(preview.every(u=>!u.id && u.project===request.project && u.district==='Concepción'))
    assert.deepEqual(preview.map(u=>u.unit),['201','202','203','301','302','303'])
    assert.deepEqual(preview.map(u=>u.geometry?enclosedArea(u.geometry):null),[50,60,50,50,60,null])
    assert.deepEqual(preview[0].geometry,preview[3].geometry)
    assert.notDeepEqual(preview[0].geometry,preview[2].geometry)
    assert.deepEqual(preview.map(u=>u.plan?.status),['verified','pending','pending','verified','pending',undefined])
    assert.equal(preview[2].plan.mirror,'x')
    assert.equal(preview[5].geometry,undefined)
    assert.deepEqual(preview.map(u=>u.reference),[false,false,false,false,false,true])
    const saved=portfolio.act(action).units
    assert.deepEqual(saved.map(({id,...unit})=>unit),preview)
    const reopened=createPortfolio(dir)
    assert.deepEqual(reopened.list().units,extend?[base,...saved]:saved)
    reopened.act({type:'update',id:saved[0].id,geometry:null})
    assert.deepEqual(reopened.get(saved[3].id),saved[3])
  }
})

test('una asignación de planos inválida anula todo el lote y no permite referenciar unidades existentes',()=>{
  const {dir,portfolio}=setup()
  const [base]=portfolio.act({...request,units:[{...request.units[0],unit:'101',floor:1}]}).units
  const [a,b]=mixed.plans
  const invalid=[
    null,{},[],[null],[{...a,extra:true}],[{...a,geometry:null}],[{...a,geometry:{...a.geometry,walls:[]}}],
    [a,{...b,geometry:a.geometry}],[{...a,indices:[0,1]}],[{...a,indices:[0,0]}],[a,{...b,indices:[1,3]}],
    ...[null,'0',[],['1'],[1.5],[-1],[6],[null]].map(indices=>[{...a,indices}]),
    ...[null,{},{source:'typical',typicalId:base.id},{source:'unit',typicalId:base.id},{source:'unit',mirror:'y'},
      {source:'unit',id:base.id},{source:'unit',calibration:{pixels:1,meters:9}}].map(plan=>[a,{...b,plan}])
  ]
  const fail=action=>assert.throws(()=>portfolio.act(action),error=>error.status===400)
  for(const plans of invalid) {
    fail({...request,...mixed,plans})
    fail({...request,...mixed,plans,type:'preview'})
    fail({type:'extend',projectOf:base.id,units:mixed.units,plans})
  }
  for(const extra of [{geometry:null},{geometry:a.geometry},{plan:a.plan}]) fail({...request,...mixed,...extra})
  fail({type:'update',id:base.id,plans:[a]})
  assert.deepEqual(portfolio.list().units,[base])
  assert.deepEqual(createPortfolio(dir).list().units,[base])
})

test('una asignación explícita admite mil unidades y el plano común conserva su límite de cien',()=>{
  const {portfolio}=setup()
  const units=generate({...defaults,first:1,last:50,count:20,area:50})
  const plan={...mixed.plans[0],indices:units.map((_,i)=>i)}
  assert.throws(()=>portfolio.act({...request,units,geometry:plan.geometry}),/100 unidades/)
  const saved=portfolio.act({...request,units,plans:[plan]}).units
  assert.equal(saved.length,1000)
  assert.ok(saved.every(u=>u.plan.status==='verified' && u.geometry.width===10))
})

test('un registro individual histórico se conserva, se edita y sus visitas abren, pero queda oculto',()=>{
  const {dir,portfolio}=setup()
  const sales=createSales(dir,portfolio,()=> '2026-12-15')
  const [a,b]=portfolio.act(request).units
  const {sale}=sales.act({type:'create',unitId:a.id,alias:'Visita A',requestId:'solicitud-0001'})
  // La biblioteca anterior guardaba estas unidades con el rol individual.
  const stored=JSON.parse(readFileSync(join(dir,'portfolio.json'),'utf8'))
  writeFileSync(join(dir,'portfolio.json'),JSON.stringify(stored.map(u=>u.id===a.id?{...u,role:'inversionista'}:u)))
  const old=createPortfolio(dir)
  const oldSales=createSales(dir,old,()=> '2026-12-15')
  const total=request.units.length
  assert.equal(old.index().length,total-1)
  assert.ok(!old.index().some(u=>u.id===a.id) && !old.list().units.some(u=>u.id===a.id))
  assert.equal(old.list().units.length,total-1)
  assert.equal(old.list({legacy:true}).units.length,total)
  assert.ok(old.list({legacy:true}).units.some(u=>u.id===a.id))
  assert.equal(old.index({legacy:true}).length,total)
  assert.equal(old.get(a.id).role,'inversionista')
  old.act({type:'update',id:a.id,area:45})
  assert.equal(old.get(a.id).area,45)
  assert.equal(old.get(a.id).role,'inversionista')
  // La visita existente se reabre con la misma solicitud. Una visita nueva se rechaza.
  assert.equal(oldSales.act({type:'create',unitId:a.id,alias:'Visita A',requestId:'solicitud-0001'}).sale.id,sale.id)
  assert.throws(()=>oldSales.act({type:'create',unitId:a.id,alias:'Visita B',requestId:'solicitud-0002'}),
    e=>e.status===409 && /histórico/.test(e.message))
  assert.ok(createMarketStore(dir,undefined,()=> '2026-12-15',old.get,oldSales).get(sale.id).sale)
  assert.equal(oldSales.act({type:'create',unitId:b.id,alias:'Visita B',requestId:'solicitud-0003'}).sale.unitId,b.id)
})

// Torre de cinco pisos (2–6) con cuatro terminaciones por piso: 201…604.
const tower=async()=>{
  const {data,info:{width,height}}=await sharp(fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url)))
    .ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const traced=tracePlan({data,width,height},65)
  const geometry={width:traced.width,depth:traced.depth,height:2.55,scale:'area',walls:traced.walls}
  const context=setup()
  const {portfolio}=context
  const {units}=portfolio.act({type:'create',project:'Torre Arrayán',district:'Ñuñoa',
    units:generate({first:2,last:6,count:4,area:'65',bedrooms:'2',bathrooms:'1'})})
  const byCode=Object.fromEntries(units.map(u=>[u.unit,u]))
  return {...context,geometry,traced,units,byCode}
}
const site={lat:-33.454,lon:-70.5936,north:30}

test('la planta tipo se replica por terminación en los pisos 2 a 6, con las columnas 01 y 04 espejadas',async()=>{
  const {portfolio,geometry,units,byCode}=await tower()
  assert.equal(units.length,20)
  assert.deepEqual([units[0].unit,units.at(-1).unit],['201','604'])
  assert.ok(units.every(u=>!u.geometry && u.reference && u.plan===undefined))
  // La planta tipo de la terminación 01 está calibrada con una cota de 10 m.
  const typical=portfolio.act({type:'update',id:byCode['201'].id,geometry,solar:site,
    plan:{source:'unit',status:'verified',calibration:{pixels:1000,meters:10}}}).units[0]
  assert.deepEqual(typical.plan,{status:'verified',source:'unit',mirror:'none',calibration:{pixels:1000,meters:10}})
  const column=n=>units.filter(u=>u.unit.endsWith(n) && u.unit!=='201')
  const same=portfolio.act({type:'applyTypical',typicalId:typical.id,unitIds:column('01').map(u=>u.id)}).units
  assert.deepEqual(same.map(u=>u.unit),['301','401','501','601'])
  for(const u of same){
    assert.deepEqual(u.geometry,portfolio.get(typical.id).geometry)
    assert.deepEqual(u.plan,{status:'verified',source:'typical',typicalId:typical.id,mirror:'none',calibration:{pixels:1000,meters:10}})
    assert.equal(u.solar.north,30)
  }
  // La terminación 04 es el espejo de la 01: plano, recintos y norte reflejados.
  const mirrored=portfolio.act({type:'applyTypical',typicalId:typical.id,mirror:'x',unitIds:[...column('04').map(u=>u.id)]}).units
  assert.equal(mirrored.length,5)
  const expected=mirrorPlan(portfolio.get(typical.id).geometry,'x')
  for(const u of mirrored){
    assert.deepEqual(u.geometry.walls,expected.walls)
    assert.deepEqual(u.geometry.rooms,expected.rooms)
    assert.equal(enclosedArea(u.geometry),65)
    assert.equal(u.plan.mirror,'x')
    assert.equal(u.plan.status,'verified')
    assert.equal(u.solar.north,330)
    assert.equal(u.solar.lat,site.lat)
  }
  assert.notDeepEqual(mirrored[0].geometry.walls,same[0].geometry.walls)
  // Las terminaciones 02 y 03 no se tocaron.
  for(const code of ['202','203','302','303','602','603'])assert.equal(portfolio.get(byCode[code].id).geometry,undefined)
  // Un plano sin cota queda pendiente aunque el cliente afirme lo contrario.
  const open=portfolio.act({type:'update',id:byCode['202'].id,geometry,plan:{status:'verified'}}).units[0]
  assert.equal(open.plan.status,'pending')
  const copy=portfolio.act({type:'applyTypical',typicalId:open.id,unitIds:[byCode['302'].id]}).units[0]
  assert.equal(copy.plan.status,'pending')
  assert.equal(copy.plan.calibration,undefined)
})

test('una unidad con plano propio es una excepción: no se sobrescribe sin marcarla de forma explícita',async()=>{
  const {portfolio,geometry,byCode}=await tower()
  const typical=portfolio.act({type:'update',id:byCode['203'].id,geometry,plan:{source:'unit',calibration:{pixels:1000,meters:10}}}).units[0]
  // El 503 tiene muros más gruesos y una escala propia.
  const own={...geometry,scale:'width',walls:geometry.walls.map(w=>({...w,thickness:.2}))}
  const exception=portfolio.act({type:'update',id:byCode['503'].id,geometry:own,plan:{source:'unit'}}).units[0]
  assert.equal(exception.plan.source,'unit')
  const column=['303','403','503','603'].map(code=>byCode[code].id)
  const before=JSON.stringify(portfolio.list().units)
  assert.throws(()=>portfolio.act({type:'applyTypical',typicalId:typical.id,unitIds:column}),
    e=>e.status===409 && /503/.test(e.message) && /propio/.test(e.message))
  assert.equal(JSON.stringify(portfolio.list().units),before,'Un rechazo no puede dejar cambios parciales')
  // Sin el 503, la excepción queda intacta.
  portfolio.act({type:'applyTypical',typicalId:typical.id,unitIds:column.filter(id=>id!==exception.id)})
  assert.deepEqual(portfolio.get(exception.id),exception)
  assert.equal(portfolio.get(byCode['603'].id).plan.source,'typical')
  // Solo el reemplazo explícito la sobrescribe.
  portfolio.act({type:'applyTypical',typicalId:typical.id,unitIds:[exception.id],overwrite:[exception.id]})
  assert.equal(portfolio.get(exception.id).plan.source,'typical')
  assert.deepEqual(portfolio.get(exception.id).geometry,portfolio.get(typical.id).geometry)
})

test('replicar la planta tipo valida origen, unidades, superficie y propuestas preparadas',async()=>{
  const {portfolio,geometry,byCode}=await tower()
  const typical=portfolio.act({type:'update',id:byCode['201'].id,geometry}).units[0]
  const [a,b]=[byCode['301'],byCode['401']]
  const call=extra=>portfolio.act({type:'applyTypical',typicalId:typical.id,unitIds:[a.id],...extra})
  for(const bad of [{typicalId:'NOEXISTE'},{unitIds:[]},{unitIds:[typical.id]},{unitIds:[a.id,a.id]},{unitIds:['x']},
    {mirror:'y'},{overwrite:[b.id]},{north:400},{north:10},{id:'extra'}])
    assert.throws(()=>call(bad),()=>true,JSON.stringify(bad))
  assert.throws(()=>call({typicalId:byCode['202'].id}),e=>e.status===409)
  // Una unidad de otra superficie no recibe un plano calibrado para 65 m².
  const [small]=portfolio.act({type:'create',project:'Torre Arrayán',district:'Ñuñoa',units:[{unit:'701',floor:7,area:50,bedrooms:1,bathrooms:1}]}).units
  assert.throws(()=>call({unitIds:[small.id]}),/superficie/)
  // Otro proyecto no se mezcla.
  const [other]=portfolio.act({type:'create',project:'Otra Torre',district:'Ñuñoa',units:[{unit:'301',floor:3,area:65,bedrooms:2,bathrooms:1}]}).units
  assert.throws(()=>call({unitIds:[other.id]}),/mismo proyecto/)
  // Una propuesta preparada impide cambiar el plano (el servidor la informa con ctx.prepared).
  assert.throws(()=>portfolio.act({type:'applyTypical',typicalId:typical.id,unitIds:[a.id]},{prepared:id=>id===a.id}),
    e=>e.status===409 && /Vuelve a editar/.test(e.message))
  assert.throws(()=>portfolio.act({type:'update',id:a.id,geometry},{prepared:id=>id===a.id}),e=>e.status===409)
  assert.equal(portfolio.get(a.id).geometry,undefined)
})

test('un diseño individual nunca cambia las demás unidades: vive en la visita y no en el plano',async()=>{
  const {dir,portfolio,geometry,byCode}=await tower()
  const u604=portfolio.act({type:'update',id:byCode['604'].id,geometry}).units[0]
  const u603=portfolio.act({type:'update',id:byCode['603'].id,geometry}).units[0]
  const day=()=> '2026-12-15'
  const sales=createSales(dir,portfolio,day)
  const market=createMarketStore(dir,undefined,day,portfolio.get,sales)
  const visit=(unit,alias)=>sales.act({type:'create',unitId:unit.id,alias,requestId:'req-'+alias.replace(/\s/g,'')+'-0001'}).sale
  const [a,b]=[visit(u604,'Visita A'),visit(u604,'Visita B')]
  const c=visit(u603,'Visita C')
  const sofas=market.get(a.id).catalog.filter(i=>i.kind==='sofa').map(i=>i.sku)
  assert.ok(sofas.length>=2)
  const [first,second]=sofas
  const snapshot=()=>JSON.stringify([portfolio.get(u604.id),portfolio.get(u603.id)])
  const plans=snapshot()
  const before={b:market.get(b.id),c:market.get(c.id)}
  await market.act(a.id,{type:'configure',version:market.get(a.id).version,patch:{choices:{sofa:first},style:'coastal'}})
  await market.act(b.id,{type:'configure',version:market.get(b.id).version,patch:{choices:{sofa:second},style:'natural'}})
  assert.equal(market.get(a.id).settings.choices.sofa,first)
  assert.equal(market.get(b.id).settings.choices.sofa,second)
  assert.equal(market.get(a.id).settings.style,'coastal')
  assert.equal(market.get(b.id).settings.style,'natural')
  // Guardar las dos visitas del 604 no toca al 603 ni los planos del portafolio.
  assert.equal(market.get(c.id).configured,false)
  assert.deepEqual(market.get(c.id).settings,before.c.settings)
  assert.equal(market.get(c.id).version,before.c.version)
  assert.equal(snapshot(),plans)
  const saved=Object.fromEntries(sales.list().sales.map(s=>[s.alias,s.saved]))
  assert.ok(saved['Visita A'] && saved['Visita B'] && !saved['Visita C'])
  // Cada visita es su propio archivo, y el plano de la unidad no lleva datos de diseño.
  const files=readdirSync(join(dir,'sales')).filter(f=>f.endsWith('.json'))
  assert.equal(files.length,3)
  assert.doesNotMatch(readFileSync(join(dir,'portfolio.json'),'utf8'),/choices|sofa|settings/)
  // Reiniciar conserva el aislamiento.
  const again=createMarketStore(dir,undefined,day,createPortfolio(dir).get,createSales(dir,createPortfolio(dir),day))
  assert.equal(again.get(a.id).settings.choices.sofa,first)
  assert.equal(again.get(b.id).settings.choices.sofa,second)
})

test('el generador por pisos numera las unidades del 201 al 604',()=>{
  const rows=generate({first:2,last:6,count:4,area:'65',bedrooms:'2',bathrooms:'1'})
  assert.equal(rows.length,20)
  assert.deepEqual(rows.map(r=>r.unit).slice(0,5),['201','202','203','204','301'])
  assert.equal(rows.at(-1).unit,'604')
})

test('la animación de construcción dura menos de 1,5 s y dibuja como máximo diez niveles',()=>{
  for(const count of [1,4,10,120]) {
    const time=schedule(count)
    assert.ok(time.total<=1500,count+' pisos: '+time.total)
    assert.equal(time.levels,Math.min(count,10))
    assert.ok(time.crownAt>0 && time.crownAt<time.total)
  }
  assert.equal(schedule(0).levels,1)
})

test('un proyecto se amplía con otro plano: plano A en los pisos 1–5 y plano B en los pisos 6–10',async()=>{
  const {data,info:{width,height}}=await sharp(fileURLToPath(new URL('../public/atelier/plano-ejemplo.png',import.meta.url)))
    .ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const draw=area=>{
    const traced=tracePlan({data,width,height},area)
    return {width:traced.width,depth:traced.depth,height:2.55,scale:'area',walls:traced.walls}
  }
  const {portfolio}=setup()
  const base={project:'Torre Arrayán',district:'Ñuñoa'}
  const meta={source:'unit',calibration:{pixels:1000,meters:10}}
  const first=portfolio.act({type:'create',...base,geometry:draw(65),plan:meta,
    units:generate({first:1,last:5,count:4,area:'65',bedrooms:'2',bathrooms:'1'})}).units
  const root=first[0]
  // El mismo envío que hace la interfaz al ampliar: geometría y metadatos del plano.
  const more=portfolio.act({type:'extend',projectOf:root.id,geometry:draw(80),plan:{source:'unit'},
    units:generate({first:6,last:10,count:4,area:'80',bedrooms:'3',bathrooms:'2'})}).units
  assert.equal(first.length,20)
  assert.equal(more.length,20)
  assert.ok(more.every(u=>u.project===base.project && u.district===base.district))
  assert.ok(first.every(u=>u.area===65 && enclosedArea(u.geometry)===65))
  assert.ok(more.every(u=>u.area===80 && Math.abs(enclosedArea(u.geometry)-80)<.8))
  assert.notDeepEqual(first[0].geometry.walls,more[0].geometry.walls)
  // Ampliar no cambia el plano de los pisos ya cargados.
  assert.deepEqual(portfolio.get(root.id).geometry,first[0].geometry)
})
