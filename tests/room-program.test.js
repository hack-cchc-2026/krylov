import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createPortfolio} from '../property/index.js'
import {validateGeometry} from '../property/geometry.js'
import {calibrate,mirrorPlan} from '../public/plan-trace.js'
import {roomAt,roomProgram,serviceSegments,pointOnSegment} from '../public/room-program.js'
import {reconcileProgram} from '../public/room-editor.js'
import {separateKitchen,tracedKitchen} from './separate-kitchen.js'

const chosen={
  ...separateKitchen,primary:1,
  program:{...separateKitchen.program,labels:[
    {x:3,z:-2,type:'kitchen',id:'r4'},
    {x:-3,z:-1,type:'bedroom',id:'r5'}
  ],kitchen:{x:3.5,z:-3.5,angle:0},washer:{x:5,z:-1,angle:270},entrance:{x:-.55,z:-3.5}}
}

test('el trazador reconoce cinco recintos del PNG de 70 m² y conserva las alas en L',async()=>{
  for(const plan of [separateKitchen,await tracedKitchen()]) {
    const {rooms,primary,kitchen,washer}=roomProgram(plan)
    assert.deepEqual(rooms.map(r=>r.type),['living','bedroom','bedroom','kitchen','bathroom'])
    assert.equal(primary,2)
    assert.equal(kitchen,undefined)
    assert.equal(washer,undefined)
    assert.equal(roomAt(rooms,4,3),rooms[0])
    const area=rooms.flatMap(r=>r.tiles).reduce((sum,[x,z,X,Z])=>sum+(X-x)*(Z-z),0)
    assert.ok(Math.abs(area-70)<1e-6)
    const door=serviceSegments(plan,rooms,'entrance')
    assert.equal(door.length,1)
    assert.deepEqual(pointOnSegment(door[0]),chosen.program.entrance)
  }
})

test('etiqueta, identidad, dormitorio principal y frentes se reflejan y se recalibran',()=>{
  const source=validateGeometry(chosen)
  const original=roomProgram(source)
  for(const mirror of ['x','z']) {
    const mirrored=validateGeometry({...chosen,mirror})
    assert.deepEqual(mirrored,mirrorPlan(source,mirror))
    assert.deepEqual(mirrorPlan(mirrored,mirror),source)
    const {rooms,primary,washer,kitchen,entrance}=roomProgram(mirrored)
    assert.equal(rooms[primary].id,original.rooms[original.primary].id)
    assert.equal(washer.angle,mirror==='x'?90:270)
    assert.equal(kitchen.angle,mirror==='z'?180:0)
    assert.equal(entrance.x,mirror==='x'?.55:-.55)
    for(const r of original.rooms) {
      const next=roomAt(rooms,mirror==='x'?-r.x:r.x,mirror==='z'?-r.z:r.z)
      assert.equal(next.id,r.id)
      assert.equal(next.type,r.type)
    }
  }
  const {plan}=calibrate(source,{pixels:1000,meters:11},{width:1000})
  assert.deepEqual(plan.program.kitchen,{x:3.85,z:-3.85,angle:0})
  assert.equal(plan.program.washer.x,5.5)
  assert.equal(plan.program.labels[0].x,3.3)
})

test('los recintos se corrigen por su posición y una conexión requiere un muro válido',()=>{
  const {labels,kitchen}=chosen.program
  const invalid=[
    null,[],{unknown:''},{labels:null},{labels:[null]},
    {bedrooms:-1},{bathrooms:0},{bedrooms:1.5},{labels:[labels[0],{...labels[1],id:'r4'}]},
    {labels:[labels[0],{...labels[0],id:'r6'}]},
    ...[{id:'bad'},{x:32},{type:'__proto__'},{z:'1'},{payload:true}].map(p=>({labels:[{...labels[0],...p}]})),
    {kitchen:{...kitchen,x:0,z:0}},{kitchen:{...kitchen,angle:175}},
    {kitchen:{...kitchen,angle:180}},{washer:{x:5,z:-1,angle:90}},
    {washer:null},{washer:{x:0,z:0,angle:0}},{entrance:{x:0,z:3.5}}
  ]
  for(const program of invalid)assert.throws(()=>validateGeometry({...chosen,program}),{status:400},JSON.stringify(program))
  const plan=validateGeometry(chosen)
  const split={...plan,walls:plan.walls.concat({x1:2,z1:-2.2,x2:5,z2:-2.2,thickness:.12})}
  const after=reconcileProgram(split)
  assert.equal(after.kitchen,undefined)
  assert.deepEqual(after.washer,plan.program.washer)
  assert.deepEqual(after.labels,labels)
})

test('replicar por tipología conserva etiquetas y conexiones al reabrir sin compartir cambios',t=>{
  const dir=mkdtempSync(join(tmpdir(),'habita-rooms-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const {act}=createPortfolio(dir)
  const {units:[a,b]}=act({type:'create',project:'Prueba',district:'Ñuñoa',
    units:['101','102'].map(unit=>({unit,area:70,bedrooms:2,bathrooms:1,floor:1}))})
  act({type:'update',id:a.id,geometry:chosen})
  act({type:'applyTypical',typicalId:a.id,unitIds:[b.id],mirror:'z'})
  const restored=createPortfolio(dir)
  assert.deepEqual(restored.get(a.id).geometry,validateGeometry(chosen))
  assert.deepEqual(restored.get(b.id).geometry,validateGeometry({...chosen,mirror:'z'}))
  const other=restored.act({type:'update',id:a.id,geometry:{...separateKitchen,program:undefined},bedrooms:1})
  assert.equal(roomProgram(other.units[0].geometry).rooms.filter(r=>r.type==='bedroom').length,1)
  assert.deepEqual(restored.get(b.id).geometry.program,mirrorPlan(chosen,'z').program)
})
