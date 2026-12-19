import assert from 'node:assert/strict'
import test from 'node:test'
import {sunAt,solarDay,localTime} from '../public/solar.js'

const site={lat:-33.45423,lon:-70.59367,north:0,zone:'America/Santiago'}
const near=(actual,expected,max=.001)=>assert.ok(Math.abs(actual-expected)<max,actual+' frente a '+expected)
test('Ejemplo SPA de NREL del 17 de octubre de 2003, sin refracción',()=>{
  const pos=sunAt({lat:39.742476,lon:-105.1786,north:0},Date.parse('2003-10-17T19:30:30Z'))
  near(pos.azimuth,194.34024,.01)
  near(pos.altitude,39.872,.01)
})
test('Ñuñoa en verano e invierno, orto y ocaso del horizonte despejado',()=>{
  const day=solarDay(site,'2026-12-16')
  near(day.rise,6*60+27,2)
  near(day.set,20*60+49,2)
  const winter=solarDay(site,'2026-06-21')
  near(winter.rise,7*60+46,2)
  near(winter.set,17*60+42,2)
  const noon=sunAt(site,day.stamp(13*60+38))
  near(noon.altitude,79.9,.4)
  assert.ok(noon.z<0 && sunAt(site,day.stamp(0)).altitude<0)
  assert.ok(sunAt(site,day.stamp(510)).x>0 && sunAt(site,day.stamp(1110)).x<0)
})
test('El norte del plano rota la luz sin alterar su elevación ni su acimut geográfico',()=>{
  for(const hour of [2,8,13,18,23]){
    const time=Date.UTC(2026,11,16,hour)
    const pos=sunAt(site,time)
    for(const north of [0,45,90,123.5,180,270,359.9]){
      const a=sunAt({...site,north},time)
      near(Math.hypot(a.x,a.y,a.z),1)
      near(a.azimuth,pos.azimuth)
      near(a.y,pos.y)
      if(north===90){near(a.x,-pos.z);near(a.z,pos.x)}
      if(north===180){near(a.x,-pos.x);near(a.z,-pos.z)}
    }
  }
})
test('El reloj recorre las horas que existen en días de cambio de huso',()=>{
  const short=solarDay(site,'2026-09-06')
  assert.equal(short.length,1380)
  assert.equal(short.local(0).clock,'01:00')
  assert.equal(short.atClock(0),0)
  assert.equal(short.atClock(720),660)
  const long=solarDay(site,'2026-04-04')
  assert.equal(long.length,1500)
  assert.equal(long.local(1439).clock,long.local(1499).clock)
  assert.notEqual(sunAt(site,long.stamp(1439)).azimuth,sunAt(site,long.stamp(1499)).azimuth)
  for(const d of [short,long]){
    assert.equal(d.local(d.length-1).date,d.date)
    assert.notEqual(d.local(d.length).date,d.date)
  }
  assert.throws(()=>solarDay(site,'2026-02-29'))
})
test('Rapa Nui, Aysén y Magallanes no heredan el huso del navegador',()=>{
  const time=Date.UTC(2026,5,21,16)
  assert.equal(localTime('America/Santiago',time).clock,'12:00')
  assert.equal(localTime('Pacific/Easter',time).clock,'10:00')
  for(const zone of ['America/Punta_Arenas','America/Coyhaique']) {
    assert.equal(localTime(zone,time).clock,'13:00')
    assert.equal(solarDay({...site,zone},'2026-04-04').length,1440)
  }
})
