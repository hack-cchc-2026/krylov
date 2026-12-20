import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createPortfolio} from '../property/index.js'
import {createMarketStore} from '../market/store.js'
import {solarZone} from '../public/solar-zone.js'

const point={lat:-33.45423,lon:-70.59367,north:180,zone:'America/Santiago'}
const row={unit:'101',floor:1,bedrooms:1,bathrooms:1,area:42.6}
const project={type:'create',role:'inmobiliaria',project:'Cordillera',district:'Ñuñoa',units:[row]}
function setup(){
  const dir=mkdtempSync(join(tmpdir(),'habita-solar-'))
  return {dir,portfolio:createPortfolio(dir)}
}

test('la ubicación solar se comprueba contra los polígonos locales sin conservar la calle y el número',()=>{
  const {dir,portfolio}=setup()
  const district='Ñuñoa'
  const {point:coords,streets}=portfolio.act({type:'solarPoint',district,street:'Av. Irarrázaval',number:'3550'})
  assert.ok(streets.length>0)
  assert.equal(coords.source,'municipality')
  assert.equal(+coords.lat.toFixed(5),point.lat)
  assert.equal(+coords.lon.toFixed(5),point.lon)
  assert.deepEqual(portfolio.act({type:'solarPoint',district,solar:point}).solar,point)
  assert.deepEqual(readdirSync(dir),[])
  portfolio.act({...project,units:[{...row,solar:point}]})
  assert.doesNotMatch(readFileSync(join(dir,'portfolio.json'),'utf8'),/Irarrázaval|3550|municipality|street/)
})

test('el mapa solar abre en la municipalidad y permite recentrar con la misma escala del callejero local',t=>{
  const {dir,portfolio}=setup()
  const query={type:'solarMap',district:project.district}
  const network=t.mock.method(globalThis,'fetch',assert.fail)
  const {point:center,streets,scale}=portfolio.act(query)
  assert.deepEqual(center,{lat:point.lat,lon:point.lon})
  const [name,,[[x,y]]]=streets.find(([name])=>name.includes('Irarrázaval'))
  const target={lat:center.lat-50/scale.lat,lon:center.lon+130/scale.lon}
  const moved=portfolio.act({...query,...target})
  assert.deepEqual(moved.point,target)
  assert.ok(moved.streets.some(([label,,[[u,v]]])=>label===name && u===x-130 && v===y-50))
  const found=portfolio.act({type:'solarPoint',district:project.district,street:'Irarrázaval',number:'3550'})
  assert.deepEqual(found.scale,scale)
  const island=portfolio.act({...query,district:'Isla de Pascua'})
  assert.deepEqual(island.streets,[])
  assert.deepEqual(island.point,{lat:-27.14833,lon:-109.42802})
  assert.equal(portfolio.act({...query,district:'Antártica'}).point,null)
  for(const invalid of [{district:'No existe'},{lat:point.lat},{lon:point.lon},{...center,lat:null},
    {...center,district:'Providencia'},{...center,lon:String(point.lon)},{street:'Irarrázaval'}])
    assert.throws(()=>portfolio.act({...query,...invalid}),e=>e.status===400)
  assert.deepEqual(readdirSync(dir),[])
  assert.equal(network.mock.callCount(),0)
})

test('un lote permite fijar y quitar el norte solo a las unidades elegidas, aunque el proyecto haya crecido',()=>{
  const {dir,portfolio}=setup()
  const {units:[a,b]}=portfolio.act({...project,units:[row,{...row,unit:'102',solar:point}]})
  const {units:[c]}=portfolio.act({type:'extend',projectOf:a.id,units:[{...row,unit:'103',layout:'B'}]})
  const action={type:'applySolar',projectOf:a.id,ids:[c.id,b.id],solar:{lat:point.lat,lon:point.lon,north:32.5}}
  const solar={...point,north:32.5}
  const {units}=portfolio.act(action)
  assert.deepEqual(units,[{...c,solar},{...b,solar}])
  units[0].solar.north=0
  assert.deepEqual(units[1].solar,solar)
  assert.deepEqual(portfolio.get(c.id),{...c,solar})
  assert.deepEqual(portfolio.get(a.id),a)
  const whole=portfolio.act({...action,ids:[a.id,b.id,c.id],solar:point})
  assert.deepEqual(whole.units,[a,b,c].map(unit=>({...unit,solar:point})))
  const {solar:previous,...cleared}=b
  assert.deepEqual(portfolio.act({...action,solar:null}).units,[c,cleared])
  assert.deepEqual(createPortfolio(dir).list().units,[{...a,solar:point},cleared,c])
})

test('un destino ajeno, repetido o inválido y los datos solares incompletos dejan intacto el proyecto',()=>{
  const {dir,portfolio}=setup()
  const [a,b]=portfolio.act({...project,units:[row,{...row,unit:'102'}]}).units
  const other=portfolio.act({...project,project:'Mirador'}).units[0]
  const outside=portfolio.act({...project,district:'Providencia'}).units[0]
  const before=portfolio.list()
  const file=join(dir,'portfolio.json')
  const original=readFileSync(file,'utf8')
  const action={type:'applySolar',projectOf:a.id,ids:[a.id,b.id],solar:point}
  for (const invalid of [
    {ids:[]},{ids:[b.id,b.id]},{ids:[a.id,other.id]},{ids:[a.id,outside.id]},{ids:[a.id,'NOEXISTE']},
    {ids:[a.id,[b.id]]},{ids:[a.id,42]},{ids:b.id},{projectOf:'NOEXISTE'},{projectOf:null},{projectOf:other.id},
    {solar:undefined},{solar:{...point,zone:'Pacific/Easter'}},{solar:{...point,north:360}},
    {solar:{...point,lat:-27.14833,lon:-109.42802}},{solar:{...point,street:'Irarrázaval'}},{geometry:null},
  ]) assert.throws(()=>portfolio.act({...action,...invalid}),e=>[400,404].includes(e.status))
  assert.deepEqual(portfolio.list(),before)
  assert.equal(readFileSync(file,'utf8'),original)
})

test('cada unidad conserva su ubicación y su propio norte al actualizar la ficha o reiniciar',()=>{
  const {dir,portfolio}=setup()
  const units=[{...row,solar:point},{...row,unit:'102',solar:{...point,north:0}}]
  const {units:[a,b]}=portfolio.act({...project,units})
  const market=createMarketStore(dir,undefined,()=> '2026-12-16',portfolio.get)
  const old=market.get(a.id)
  portfolio.act({type:'update',id:a.id,solar:{...point,north:271.72}})
  const change=market.get(a.id)
  assert.equal(change.unit.solar.north,271.72)
  assert.deepEqual(change.settings,old.settings)
  assert.equal(change.version,old.version+1)
  portfolio.act({type:'update',id:a.id,unit:'101A'})
  const next=createPortfolio(dir)
  assert.equal(next.get(a.id).solar.north,271.72)
  assert.equal(next.get(b.id).solar.north,0)
  next.act({type:'update',id:a.id,solar:null})
  assert.ok(!Object.hasOwn(next.get(a.id),'solar'))
  assert.equal(next.get(b.id).solar.north,0)
})

test('un punto fuera de la comuna, norte inválido o datos adicionales invalidan el lote completo',()=>{
  const {portfolio}=setup()
  for(const invalid of [{north:-1},{north:360},{north:NaN},{north:''},{lat:NaN},{lon:'-70.59'},
    {street:'Calle 1'},{zone:'Pacific/Easter'},{lat:-27.14833,lon:-109.42802}]) {
    assert.throws(()=>portfolio.act({...project,units:[row,{...row,unit:'102',solar:{...point,...invalid}}]}),e=>e.status===400)
  }
  assert.deepEqual(portfolio.list().units,[])
})

test('los cuatro husos de Chile se derivan de la comuna, aunque no coincida con la del navegador',()=>{
  const {portfolio}=setup()
  for(const [district,lat,lon,zone] of [
    ['Santiago',-33.43693,-70.65027,'America/Santiago'],
    ['Punta Arenas',-53.16334,-70.90891,'America/Punta_Arenas'],
    ['Coyhaique',-45.57273,-72.06993,'America/Coyhaique'],
    ['Isla de Pascua',-27.14833,-109.42802,'Pacific/Easter'],
  ]){
    const {units:[u]}=portfolio.act({...project,district,units:[{...row,solar:{lat,lon,north:45}}]})
    assert.equal(solarZone(district),zone)
    assert.equal(u.solar.zone,zone)
  }
})
