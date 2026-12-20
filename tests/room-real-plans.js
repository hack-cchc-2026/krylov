// Ensayo local optativo. Las láminas originales con licencia de terceros
// quedan en evidence. No se carga geometría ni se trasladan puntos a mano.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import sharp from 'sharp'
import {tracePlan,verifyPlan} from '../public/plan-trace.js'
import {inferProgram} from '../public/room-signals.js'
import {roomAt} from '../public/room-program.js'
import {floorShape} from '../public/floor-shape.js'
import {validateGeometry} from '../property/geometry.js'
import {siteFor} from '../market/layout-space.js'

const dir=process.env.EVIDENCE || 'evidence/planos-auto'
for(const id of ['1a','1c','2a','2c','3a','3c']){
  const folder=join(dir,id)
  const {area,bedrooms,bathrooms,f,sha256}=JSON.parse(readFileSync(join(folder,'ficha.json')))
  const bytes=readFileSync(join(folder,f))
  assert.equal(createHash('sha256').update(bytes).digest('hex'),sha256)
  for(const axis of ['original','x','z']){
    const {data,info}=await sharp(bytes).flip(axis==='z').flop(axis==='x').ensureAlpha().raw().toBuffer({resolveWithObject:true})
    const image={data,...info}
    const plan=tracePlan(image,area)
    const {program,primary}=inferProgram(image,plan,{bedrooms,bathrooms})
    const {width,depth,walls}=plan
    const geometry=validateGeometry({width,depth,walls,program,primary,height:2.55,scale:'area'})
    const {rooms,connected,entrance,kitchen}=siteFor(geometry)
    const key=id+' '+axis
    assert.equal(verifyPlan(geometry,area).status,'pending',key)
    assert.equal(floorShape(geometry).fallback,false,key)
    assert.equal(rooms.filter(r=>r.type==='bedroom').length,bedrooms,key)
    assert.equal(rooms.filter(r=>r.type==='bathroom').length,bathrooms,key)
    assert.equal(rooms[primary].type,'bedroom',key)
    assert.ok(entrance && kitchen && connected,key)
    const angle=kitchen.angle*Math.PI/180
    const counter=roomAt(rooms,kitchen.x+.22*Math.sin(angle),kitchen.z+.22*Math.cos(angle))
    assert.equal(counter.type,id.endsWith('c')?'kitchen':'living',key)
    console.log(key,walls.length,'tramos',rooms.length,'recintos')
  }
}
