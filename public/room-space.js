import {roomProgram} from './room-program.js'
import {bedroomsFor} from './plan-trace.js'

// Visor, cámaras y editor trabajan con la misma geometría ya validada. El
// mapa se reconstruye al cargar una geometría nueva, nunca por fotograma.
const programs=new WeakMap()
export function spaces(plan) {
  let result=programs.get(plan)
  if(result)return result
  if(plan.walls?.length>=4){
    result=roomProgram(plan)
    if(result.rooms.length===plan.rooms.length) {
      programs.set(plan,result)
      return result
    }
  }
  // También se dibujan plantas de referencia sin trazado de muros.
  const bedrooms=bedroomsFor(plan.rooms)
  return {primary:plan.primary ?? plan.rooms.indexOf(bedrooms[0]),rooms:plan.rooms.map((r,i)=>({
    ...r,type:i===0?'living':bedrooms.includes(r)?'bedroom':'hall'
  }))}
}

// La suma de intersecciones cubre las piezas a ambos lados de una costura
// de la rejilla. El rectángulo mayor solo se usa de referencia para la cámara.
export function inSpace(room,x,z,w=0,d=0) {
  if(!room.tiles)return Math.abs(room.x-x)*2+w<=room.width+1e-8 && Math.abs(room.z-z)*2+d<=room.depth+1e-8
  if(!w || !d)return room.tiles.some(([a,b,c,e])=>x>=a && x<=c && z>=b && z<=e)
  let area=0
  for(const [a,b,c,e] of room.tiles)
    area+=Math.max(0,Math.min(x+w/2,c)-Math.max(x-w/2,a))*Math.max(0,Math.min(z+d/2,e)-Math.max(z-d/2,b))
  return area>=w*d-.00001
}

export function boundsOf(room) {
  if(!room.tiles || room.tiles.length===1)return room
  const xs=room.tiles.flatMap(t=>[t[0],t[2]]),zs=room.tiles.flatMap(t=>[t[1],t[3]])
  const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...zs),bottom=Math.max(...zs)
  return {...room,x:(left+right)/2,z:(top+bottom)/2,width:right-left,depth:bottom-top}
}

export function kitchenReserve(counter) {
  if(!counter)return
  const {x,z,angle,width,depth}=counter
  return {place:{x,z,angle,kind:'counter'},item:{kind:'counter',width:width*100,depth:depth*100,
    height:counter.kind==='return' || counter.kind==='island'?91:243}}
}

export function kitchenReserves(counter) {
  return [counter,counter?.extension].filter(Boolean).map(kitchenReserve)
}

