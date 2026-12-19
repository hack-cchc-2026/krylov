import { retraceRooms, bedroomsFor } from '../public/plan-trace.js'

function check(ok) {
  if (!ok) throw Object.assign(new Error('Revisa la escala y el trazado de los muros del plano.'),{status:400})
}
const within=(n,a,b)=>Number.isFinite(n) && n>=a && n<=b

// El servidor reconstruye los recintos. No acepta imágenes ni polígonos de
// clientes en la propuesta, solo tramos ortogonales en metros.
export function validateGeometry(input) {
  check(input && Object.keys(input).every(k=>['width','depth','height','walls','scale','primary'].includes(k)))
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
  try {plan.rooms=retraceRooms(plan)} catch {check(false)}
  check(within(plan.rooms?.length,1,50))
  if(input.primary!==undefined) {
    check(Number.isInteger(input.primary) && bedroomsFor(plan.rooms).includes(plan.rooms[input.primary]))
    plan.primary=input.primary
  }
  return plan
}
