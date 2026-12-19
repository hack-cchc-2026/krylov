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
