import test from 'node:test'
import assert from 'node:assert/strict'
import {bearingText,direction,facadeNorth,lightCard,readAngle,shadowPath,solarMoments} from '../public/solar-diagram.js'
import {commonPoint,solarGroups} from '../public/solar-site.js'
import {enclosedArea,floorTiles,mirrorPlan} from '../public/plan-trace.js'
import {sunAt} from '../public/solar.js'

const site={lat:-33.45423,lon:-70.59367,north:0,zone:'America/Santiago'}
const walls=lines=>lines.map(([x1,z1,x2,z2])=>({x1,z1,x2,z2,thickness:.1}))
// Planta de 8 × 6 m con un retranqueo de 3 × 3 m abajo a la derecha.
const plan={width:8,depth:6,height:2.5,walls:walls([
  [-4,-3,4,-3],[4,-3,4,0],[4,0,1,0],[1,0,1,3],[1,3,-4,3],[-4,3,-4,-3],
])}

test('la terraza y la N indican la misma orientación en lados opuestos y diagonales',()=>{
  assert.equal(facadeNorth(180,90),90)
  assert.equal(bearingText(facadeNorth(180,90)),'a la derecha')
  assert.equal(facadeNorth(0,90),270)
  assert.equal(facadeNorth(270,270),0)
  assert.equal(facadeNorth(90,135),315)
  for (const edge of [0,90,180,270]) {
    for (let facing=0;facing<360;facing+=45) {
      const north=facadeNorth(edge,facing)
      assert.ok(north>=0 && north<360)
      assert.equal((north+facing)%360,edge)
    }
  }
})

test('el ángulo manual admite coma o punto decimal y normaliza una vuelta completa',()=>{
  assert.equal(readAngle(' 32,75 '),32.75)
  assert.equal(readAngle('359.99'),359.99)
  assert.equal(readAngle('360'),0)
  assert.equal(readAngle('0'),0)
  for(const text of ['','-1','360,1','400','12,3.4','N'])assert.equal(readAngle(text),null)
})

test('la luz de Ñuñoa cambia entre mañana y tarde, y rota con el plano sin cambiar de hora ni altura',()=>{
  const date='2026-12-16'
  const original=solarMoments(site,date)
  assert.deepEqual(original.map(s=>s.clock),['10:00','16:00'])
  assert.deepEqual(original.map(s=>direction(s.azimuth)),['oriente','poniente'])
  assert.ok(original[0].x>0 && original[1].x<0)
  const winter=solarMoments(site,'2026-06-21')
  const turned={...site,north:facadeNorth(180,90)}
  const rotated=solarMoments(turned,date)
  for(const [i,sun] of rotated.entries()) {
    assert.equal(sun.clock,original[i].clock)
    assert.equal(sun.azimuth,original[i].azimuth)
    assert.equal(sun.altitude,original[i].altitude)
    assert.ok(sun.altitude>winter[i].altitude)
    assert.ok(Math.abs(sun.z-original[i].x)<1e-10)
    assert.ok(Math.abs(sun.x+original[i].z)<1e-10)
    const card=lightCard(plan,turned,sun,i,180)
    assert.match(card,/data-edge-highlight="180"/)
    assert.match(card,i===0?/Sol de frente/:/Sol al otro lado/)
  }
})

test('la sombra cae al lado contrario del sol independientemente del sentido del muro',()=>{
  const wall={height:2.5,walls:walls([[0,-2,0,2]])}
  const reverse={...wall,walls:walls([[0,2,0,-2]])}
  // A 45° de elevación se proyecta una distancia igual a la altura del muro.
  const east={x:Math.SQRT1_2,y:Math.SQRT1_2,z:0}
  const west={...east,x:-east.x}
  assert.match(shadowPath(wall,east),/l-2\.5 0L/)
  assert.match(shadowPath(wall,west),/l2\.5 0L/)
  assert.match(shadowPath(wall,west,2),/l5 0L/)
  for(const sun of [east,west])assert.equal(shadowPath(wall,sun),shadowPath(reverse,sun))
  assert.equal(shadowPath(null,east),'')
})

test('sin sol sobre el horizonte se omiten las sombras y la indicación de luz frontal',()=>{
  const night=sunAt(site,Date.parse('2026-12-16T03:00:00Z'))
  assert.ok(night.y<0)
  assert.equal(shadowPath(plan,night),'')
  assert.equal(shadowPath(plan,{...night,y:0}),'')
  const card=lightCard(plan,site,{...night,clock:'00:00'},0,90)
  assert.match(card,/Sol bajo el horizonte/)
  assert.doesNotMatch(card,/Sol de frente|Sol al otro lado/)
})

test('el recorte de las sombras usa toda la planta en L sin llenar el retranqueo ni su espejo',()=>{
  for(const [shape,sign] of [[plan,1],[mirrorPlan(plan,'x'),-1]]) {
    const tiles=floorTiles(shape)
    const area=tiles.reduce((sum,[x,z,r,b])=>sum+(r-x)*(b-z),0)
    const inside=(x,z)=>tiles.some(([left,top,right,bottom])=>left<x && x<right && top<z && z<bottom)
    assert.equal(area,39)
    assert.equal(area,enclosedArea(shape))
    assert.ok(inside(-3*sign,2) && inside(3*sign,-2))
    assert.ok(!inside(3*sign,2))
  }
})

test('los grupos conservan las unidades reales en pisos incompletos y con numeración especial',()=>{
  const rows=[
    {unit:'LOFT',floor:0,layout:'B'},
    {unit:'101',floor:1,layout:'A'},
    {unit:'102',floor:1,layout:'B'},
    {unit:'B-201',floor:2,layout:'A'},
    {unit:'203A',floor:2,layout:'C'},
  ]
  const groups=solarGroups(rows)
  const selected=label=>groups.find(g=>g.label===label).rows.map(u=>u.unit)
  assert.deepEqual(groups[0].rows,rows)
  assert.deepEqual(selected('A'),['101','B-201'])
  assert.deepEqual(selected('Piso 0'),['LOFT'])
  assert.deepEqual(selected('Piso 2'),['B-201','203A'])
  assert.deepEqual(selected('Terminación 01'),['101','B-201'])
  assert.ok(!groups.some(g=>g.label==='Terminación 02'))
  assert.deepEqual(selected('Unidad 203A'),['203A'])
})

test('la ubicación común admite nortes distintos y unidades por orientar, pero nunca mezcla ubicaciones',()=>{
  const rows=[{},{solar:site},{solar:{...site,north:180}}]
  const point=commonPoint(rows)
  assert.equal(point.lat,site.lat)
  assert.equal(point.lon,site.lon)
  assert.equal(commonPoint([{},{}]),undefined)
  for(const delta of [{lat:site.lat+.001},{lon:site.lon-.001}])
    assert.equal(commonPoint([...rows,{solar:{...site,...delta}}]),undefined)
})
