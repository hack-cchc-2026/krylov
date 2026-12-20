import { roomAt, roomNames, roomProgram, serviceSegments, validService } from '../public/room-program.js'
import { retraceRooms, mirrorPlan } from '../public/plan-trace.js'

function check(ok) {
  if (!ok) throw Object.assign(new Error('Revisa la escala y el trazado de los muros del plano.'),{status:400})
}
const within=(n,a,b)=>Number.isFinite(n) && n>=a && n<=b

const fields=(value,names)=>value && typeof value==='object' && !Array.isArray(value) &&
  Object.keys(value).every(key=>names.includes(key))
const point=p=>Number.isFinite(p.x) && Number.isFinite(p.z)

function validateProgram(plan,program) {
  check(fields(program,['labels','bedrooms','bathrooms','kitchen','washer','entrance']))
  for(const k of ['bedrooms','bathrooms'])if(k in program)
    check(Number.isInteger(program[k]) && within(program[k],Number(k==='bathrooms'),30))
  const {labels=[]}=program
  check(Array.isArray(labels) && labels.length<=plan.rooms.length)
  const used=new Set(),ids=new Set()
  const tiled=retraceRooms(plan,true)
  for(const label of labels) {
    check(fields(label,['x','z','type','id']) && point(label) &&
      typeof label.type==='string' && Object.hasOwn(roomNames,label.type) &&
      typeof label.id==='string' && /^r[1-9][0-9]{0,2}$/.test(label.id) && !ids.has(label.id))
    const room=roomAt(tiled,label.x,label.z)
    check(room && !used.has(room))
    used.add(room)
    ids.add(label.id)
  }
  const {rooms}=roomProgram({...plan,program})
  for(const key of ['kitchen','washer','entrance'])if(key in program) {
    const value=program[key]
    const entry=key==='entrance'
    check(fields(value,entry?['x','z']:['x','z','angle']) && point(value) &&
      (entry || [0,90,180,270].includes(value.angle)) &&
      validService(value,serviceSegments(plan,rooms,key)))
  }
  return structuredClone(program)
}

// El servidor reconstruye los recintos. No acepta imágenes ni polígonos de
// clientes en la propuesta, solo tramos ortogonales en metros.
export function validateGeometry(input) {
  check(input && Object.keys(input).every(k=>['width','depth','height','walls','scale','primary','mirror','program'].includes(k)))
  const {width,depth,height,walls,scale}=input
  check(within(width,1,100) && within(depth,1,100) && within(height,2,5) && ['area','width'].includes(scale))
  check(Array.isArray(walls) && within(walls.length,4,180))
  const plan={width,depth,height,scale,walls:walls.map(line=>{
    check(line && Object.keys(line).length===5)
    const {x1,x2,z1,z2,thickness}=line
    check(within(thickness,.04,.6) && (x1===x2 || z1===z2) && Math.abs(x1-x2)+Math.abs(z1-z2)>.03)
    check(Math.max(Math.abs(x1),Math.abs(x2))<=width/2+.32 && Math.max(Math.abs(z1),Math.abs(z2))<=depth/2+.32)
    check([x1,x2,z1,z2].every(Number.isFinite))
    return {x1,z1,x2,z2,thickness}
  })}
  check(input.mirror===undefined || ['none','x','z'].includes(input.mirror))
  try {plan.rooms=retraceRooms(plan)} catch {check(false)}
  check(within(plan.rooms.length,1,50))
  if(input.program!==undefined)plan.program=validateProgram(plan,input.program)
  if(input.primary!==undefined) {
    check(Number.isInteger(input.primary) && roomProgram(plan).rooms[input.primary]?.type==='bedroom')
    plan.primary=input.primary
  }
  // El espejo incluye los servicios y el dormitorio principal y se guarda ya aplicado.
  if(input.mirror==='x' || input.mirror==='z')return mirrorPlan(plan,input.mirror)
  return plan
}
