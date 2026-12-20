import {retraceRooms} from './plan-trace.js'
import {floorShape} from './floor-shape.js'

export const roomNames={
  living:'Estar', bedroom:'Dormitorio', kitchen:'Cocina', dining:'Comedor', office:'Oficina',
  laundry:'Logia', bathroom:'Baño', hall:'Pasillo', terrace:'Terraza', studio:'Estudio'
}

export const roomAt=(rooms,x,z)=>rooms.find(r=>
  r.tiles.some(([x1,z1,x2,z2])=>x>=x1 && x<=x2 && z>=z1 && z<=z2))

const round=n=>Math.round(n*1000)/1000
const size=r=>round(r.tiles.reduce((total,[x,z,a,b])=>total+(a-x)*(b-z),0))
const narrow=r=>Math.min(r.width,r.depth)
// La superficie de un pasillo puede ser prácticamente la de un baño.
// Con varias opciones, se prefiere el recinto más compacto.
const bathDistance=r=>Math.abs(size(r)-4)+Math.max(0,Math.max(r.width,r.depth)/narrow(r)-1.8)*1.6

// Identificadores por posición en el sistema original de la planta. Al
// reflejarla también se invierte el sentido de los tramos, no sus índices.
function orderedRooms(plan,rooms) {
  const direction=axis=>{
    const delta=w=>w[axis+'2']-w[axis+'1']
    const w=plan.walls.find(delta)
    return w?Math.sign(delta(w)):1
  }
  const sx=direction('x'),sz=direction('z')
  const center=(r,i)=>round(r.tiles.reduce((sum,[x,z,a,b])=>
    sum+(i?z+b:x+a)*(a-x)*(b-z),0)/size(r))
  return rooms.slice().sort((a,b)=>sz*(center(b,1)-center(a,1)) || sx*(center(a,0)-center(b,0)))
}

// La superficie, la proporción y la ficha sugieren usos. Un rótulo elegido
// expresamente siempre tiene prioridad. Nunca se deducen conexiones de agua.
export function roomProgram(plan) {
  const {labels=[],bedrooms,bathrooms,kitchen,washer,entrance}=plan.program ?? {}
  const rooms=retraceRooms(plan,true)
  const ranked=orderedRooms(plan,rooms)
  for(const label of labels) {
    const room=roomAt(rooms,label.x,label.z)
    if(room)Object.assign(room,{id:label.id,type:label.type})
  }
  const used=new Set(labels.map(l=>l.id))
  for(const [i,room] of ranked.entries())if(!room.id) {
    let n=i+1
    while(used.has('r'+n))n++
    room.id='r'+n
    used.add(room.id)
  }
  ranked.sort((a,b)=>size(b)-size(a))
  const count=type=>ranked.filter(r=>r.type===type).length
  const available=()=>ranked.filter(r=>!r.type)
  const main=rooms[plan.primary]
  if(main && !main.type)main.type='bedroom'
  const living=available()[0]
  if(living && !count('living') && !count('studio')) {
    living.type=bedrooms===0 || rooms.length===1?'studio':'living'
  }
  if(kitchen && !count('kitchen')) {
    const a=kitchen.angle*Math.PI/180
    const marked=roomAt(rooms,kitchen.x+.25*Math.sin(a),kitchen.z+.25*Math.cos(a))
    if(marked && !marked.type)marked.type='kitchen'
  }
  // Proteger el baño compacto antes de completar el cupo de dormitorios,
  // por ejemplo cuando el comprador transforma uno de ellos en oficina.
  const compactBathroom=available().filter(r=>narrow(r)>=1.15 && size(r)>=1.5 && size(r)<=5.5)
    .sort((a,b)=>bathDistance(a)-bathDistance(b))
  for(const r of compactBathroom)if(count('bathroom')<(bathrooms??1))r.type='bathroom'
  const candidates=available().filter(r=>narrow(r)>=1.8 && size(r)>=(bedrooms===undefined?6.6:4))
  for(const r of candidates)if(bedrooms===undefined || count('bedroom')<bedrooms)r.type='bedroom'
  if(living?.type==='living' && bedrooms===undefined && !count('bedroom'))living.type='studio'
  const compact=available().filter(r=>narrow(r)>=1.15 && size(r)>=1.5)
    .sort((a,b)=>bathDistance(a)-bathDistance(b))
  for(const r of compact)if(count('bathroom')<(bathrooms??1) && (size(r)<=7 || bathrooms))r.type='bathroom'
  if(!count('kitchen') && !kitchen) {
    const separate=available().find(r=>narrow(r)>=1.45 && size(r)>=3.5)
    if(separate)separate.type='kitchen'
  }
  for(const r of available())r.type='hall'
  const primary=main?.type==='bedroom'?main:ranked.find(r=>r.type==='bedroom')
  return {rooms,...(primary?{primary:rooms.indexOf(primary)}:{}),
    ...(kitchen?{kitchen}:{}),...(washer?{washer}:{}),...(entrance?{entrance}:{})}
}

// Compatibilidad con los trazados guardados sin programa. Se conserva su
// estructura si la ficha coincide con lo inferido, también en el piloto.
export function withRoomCounts(plan,{bedrooms,bathrooms}) {
  if(!Number.isInteger(bedrooms) || !Number.isInteger(bathrooms))return plan
  const program={...plan.program,bedrooms,bathrooms}
  if(!plan.program) {
    const {rooms}=roomProgram(plan)
    if(rooms.filter(r=>r.type==='bedroom').length===bedrooms &&
      rooms.filter(r=>r.type==='bathroom').length===bathrooms)return plan
  }
  return {...plan,program}
}

// Limita los servicios a la cara del muro que pertenece al recinto, sin
// extender la selección por detrás de un tabique o atravesar un vano.
export function serviceSegments(plan,rooms,kind) {
  const {edges,spans}=floorShape(plan)
  if(kind==='entrance')return spans.filter(s=>s.out && s.b-s.a>=.52 && s.b-s.a<=1.1)
  const segments=[]
  for(const room of rooms) {
    if(kind==='kitchen' && !['kitchen','studio','living'].includes(room.type))continue
    for(const {alongZ,a,b,d} of edges) {
      const pieces=[]
      for(const [x1,z1,x2,z2] of room.tiles) {
        const [start,end,low,high]=alongZ?[z1,z2,x1,x2]:[x1,x2,z1,z2]
        if(Math.min(Math.abs(d-low),Math.abs(d-high))>.02)continue
        const positive=Math.abs(d-low)<=.02
        const angle=alongZ?(positive?90:270):(positive?0:180)
        const left=Math.max(a,start),right=Math.min(b,end)
        if(left<right)pieces.push({a:left,b:right,d,alongZ,angle,room})
      }
      let last
      for(const piece of pieces.sort((u,v)=>u.a-v.a)) {
        if(last && last.angle===piece.angle && last.b===piece.a)last.b=piece.b
        else {last=piece;segments.push(piece)}
      }
    }
  }
  return segments.filter(s=>s.b-s.a>=.3)
}

export function pointOnSegment(segment,near) {
  const {a,b,d,angle,alongZ}=segment
  const u=Number.isFinite(near)?Math.max(a,Math.min(b,near)):(a+b)/2
  return {x:round(alongZ?d:u),z:round(alongZ?u:d),...(angle===undefined?{}:{angle})}
}

export function validService(point,segments) {
  return segments.some(seg=>{
    if(seg.angle!==point.angle)return false
    const {x,z}=pointOnSegment(seg,seg.angle===undefined?undefined:seg.alongZ?point.z:point.x)
    return Math.hypot(point.x-x,point.z-z)<.003
  })
}
