import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createPortfolio} from '../property/index.js'
import {createMarketStore} from '../market/store.js'
import {generate,readCSV,template} from '../public/unidades.js'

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

test('el CSV admite decimales chilenos, BOM, columnas reordenadas y comas entre comillas',()=>{
  const rows=readCSV(template)
  assert.equal(rows.length,2)
  assert.equal(rows[1].area,'63,25')
  const other=readCSV('Unidad,Baños,Piso,m2,dormitorios,tipologia\r\n"F-201",1,2,"38,50",0,"A, patio"')
  assert.deepEqual(other,[{unit:'F-201',bathrooms:'1',floor:'2',area:'38,50',bedrooms:'0',layout:'A, patio'}])
  assert.throws(()=>readCSV(template.replace('unidad','direccion')),/plantilla/)
  assert.throws(()=>readCSV(template.replace('42,6','"42,6')),/comillas/)
  assert.throws(()=>readCSV(template.replace('42,6','42;6')),/columnas/)
  assert.throws(()=>readCSV(template.replace('m²','tipología')),/plantilla/)
})

test('la vista previa normaliza los datos sin guardar inmuebles ni crear cotizaciones',()=>{
  const {dir,portfolio}=setup()
  const preview=portfolio.act({...request,type:'preview',units:readCSV(template)})
  assert.equal(preview.units[0].district,'Concepción')
  assert.equal(preview.units[0].area,42.6)
  assert.equal(preview.units[0].reference,false)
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

test('una unidad no se duplica al alternar entre la carga por proyecto y la individual',()=>{
  const {portfolio,dir}=setup()
  const a=portfolio.act(request).units[0]
  const again={...request,role:'inversionista',units:[{...request.units[0],unit:'0201'}]}
  for(const type of ['preview','create'])assert.throws(()=>portfolio.act({...again,type}),e=>e.status===409)
  const b=portfolio.act({...again,project:'Mirador'}).units[0]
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

test('el inversionista puede registrar un estudio sin que el nombre del departamento imponga la tipología',()=>{
  const {portfolio}=setup()
  const unit={...request.units[0],unit:'d-303',bedrooms:0,layout:''}
  const result=portfolio.act({...request,role:'inversionista',units:[unit]})
  const first=result.units[0]
  assert.equal(first.layout,'Estudio')
  assert.equal(first.unit,'D-303')
  first.label='texto alterado'
  assert.equal(portfolio.get(first.id).label,'Vista del Valle D-303')
})
