import {inSpace} from '../public/room-space.js'
import {floorShape,thresholds} from '../public/floor-shape.js'
import {roomProgram,roomAt} from '../public/room-program.js'

export const round=n=>Math.round(n*1000)/1000 || 0
// Las propuestas automáticas son ortogonales. Tras un giro manual se
// comprueban también los ejes locales de cada pieza, como en el editor.
function projected(box,x,z) {
  if(!box.axes)return Math.abs(x)*box.w+Math.abs(z)*box.d
  return box.axes.reduce((sum,[u,v,length])=>sum+Math.abs(u*x+v*z)*length,0)
}
export function overlaps(a,b,gap=0) {
  const x=a.x-b.x,z=a.z-b.z
  if(Math.abs(x)*2>=a.w+b.w+gap*2-.0001 || Math.abs(z)*2>=a.d+b.d+gap*2-.0001)return false
  if(!a.axes && !b.axes)return true
  const separated=(box,other)=>box.axes?.some(([u,v,length])=>
    Math.abs(x*u+z*v)*2>=length+projected(other,u,v)+gap*2-.0001)
  return !separated(a,b) && !separated(b,a)
}

export function footprint({x,z,angle=0,kind},width,depth) {
  const a=angle*Math.PI/180,s=Math.sin(a),c=Math.cos(a)
  const result={x,z,kind,angle,w:round(width*Math.abs(c)+depth*Math.abs(s)),d:round(width*Math.abs(s)+depth*Math.abs(c))}
  if(angle%90)result.axes=[[c,-s,width],[s,c,depth]]
  return result
}

export const inside=(room,{x,z,w,d})=>inSpace(room,x,z,w,d)

function barrier({a,b,d,alongZ,t},depth=t) {
  return alongZ?{x:d,z:(a+b)/2,w:depth,d:b-a+t}:{x:(a+b)/2,z:d,w:b-a+t,d:depth}
}

// Muestreo del suelo con los obstáculos ensanchados para un peatón. Un
// barrido único verifica los destinos de todos los recintos y evita volver
// a ejecutar el buscador de rutas de cámara por cada pareja de destinos.
function circulation(plan,rooms,walls,entry) {
  const step=Math.max(.10,plan.width/200,plan.depth/200)
  const nx=Math.ceil(plan.width/step)+2,nz=Math.ceil(plan.depth/step)+2
  const originX=(nx-1)/2,originZ=(nz-1)/2
  const labels=new Uint8Array(nx*nz),base=new Uint8Array(nx*nz)
  function paint(dst,{x,z,w,d,axes},gap,value) {
    const left=Math.max(1,Math.ceil(originX+(x-w/2-gap)/step))
    const right=Math.min(nx-2,Math.floor(originX+(x+w/2+gap)/step))
    const first=Math.max(1,Math.ceil(originZ+(z-d/2-gap)/step))
    const last=Math.min(nz-2,Math.floor(originZ+(z+d/2+gap)/step))
    if(left>right)return
    for(let i=first;i<=last;i++){
      if(!axes)dst.fill(value,i*nx+left,i*nx+right+1)
      else for(let j=left;j<=right;j++) {
        const dx=(j-originX)*step-x,dz=(i-originZ)*step-z
        if(axes.every(([u,v,length])=>Math.abs(dx*u+dz*v)<length/2+gap))dst[i*nx+j]=value
      }
    }
  }
  rooms.forEach((room,i)=>{
    for(const [x,z,X,Z] of room.tiles)paint(labels,{x:(x+X)/2,z:(z+Z)/2,w:X-x,d:Z-z},0,i+1)
  })
  for(let i=0;i<base.length;i++)base[i]=Number(!labels[i])
  for(const wall of walls)paint(base,wall,.20,1)
  const start=entry || rooms[0]
  let seed=0,distance=Infinity
  for(let i=0;i<base.length;i++)if(!base[i]){
    const dx=(i%nx-originX)*step-start.x,dz=(Math.floor(i/nx)-originZ)*step-start.z
    const score=dx*dx+dz*dz
    if(score<distance){seed=i;distance=score}
  }
  const queue=new Int32Array(base.length),visited=new Uint8Array(base.length)
  const found=new Uint8Array(rooms.length+1)
  function reaches(boxes,gap) {
    visited.set(base)
    for(const box of boxes)if(box.kind!=='rug')paint(visited,box,gap,1)
    found.fill(0)
    let count=0,tail=0
    function visit(index) {
      if(index<0 || visited[index])return
      visited[index]=2
      queue[tail++]=index
      const room=labels[index]
      if(!found[room]){count++;found[room]=1}
    }
    if(entry || !visited[seed])visit(seed)
    else visit(visited.indexOf(0))
    for(let i=0;i<tail;i++){
      const j=queue[i]
      visit(j-1);visit(j+1);visit(j-nx);visit(j+nx)
    }
    return count
  }
  const reachable=reaches([],0)
  // El pie o un lateral de cada cama y sofá deben tener un punto de
  // aproximación alcanzable. Los equipos y el mesón se usan por delante.
  function access({kind,x,z,w,d,angle=0,axes}) {
    const front=['kitchen','washer','fridge'].includes(kind)
    if(!front && kind!=='bed' && kind!=='sofa')return true
    const i=Math.round(originX+x/step),j=Math.round(originZ+z/step)
    const label=labels[i+j*nx]
    const s=Math.sin(angle*Math.PI/180),c=Math.cos(angle*Math.PI/180)
    const halfWidth=(axes?.[0][2]??(w*Math.abs(c)+d*Math.abs(s)))/2
    const halfDepth=(axes?.[1][2]??(w*Math.abs(s)+d*Math.abs(c)))/2
    const reach=.48+step/2
    for(let b=Math.max(1,Math.ceil(originZ+(z-d/2-reach)/step));b<nz-1 && b<=originZ+(z+d/2+reach)/step;b++) {
      for(let a=Math.max(1,Math.ceil(originX+(x-w/2-reach)/step));a<nx-1 && a<=originX+(x+w/2+reach)/step;a++) {
        const k=b*nx+a
        if(labels[k]!==label || visited[k]!==2)continue
        const dx=(a-originX)*step-x,dz=(b-originZ)*step-z
        const lateral=Math.abs(dx*c-dz*s),forward=dx*s+dz*c
        if(forward>halfDepth && forward<=halfDepth+reach && lateral<halfWidth)return true
        if(!front && Math.abs(forward)<halfDepth && lateral<=halfWidth+reach)return true
      }
    }
    return false
  }
  // Una planta con accesos sin trazar sigue admitiendo una propuesta
  // preliminar. No se presenta como validada si ya estaba desconectada.
  return {connected:reachable===rooms.length && (!entry || distance<.9),
    // Cada búsqueda puede visitar todas las celdas. En plantas pequeñas
    // se prueban más combinaciones sin multiplicar el costo de las grandes.
    checkLimit:Math.max(180,Math.min(720,Math.floor(6_400_000/base.length))),
    clear:(boxes,gap=.21)=>reaches(boxes,gap)>=reachable && (reachable<rooms.length || boxes.every(access))}
}

function makeSite(plan) {
  const program=roomProgram(plan)
  const {rooms,entrance}=program
  const {edges,spans}=floorShape(plan)
  const walls=edges.map(e=>barrier(e))
  const doors=thresholds(rooms,edges).map(e=>barrier(e,1.56)),windows=[]
  let entry=entrance
  for(const span of spans) {
    const at=barrier(span,1.56)
    if(!span.out || span.b-span.a>=.52 && span.b-span.a<=1.1 || entrance && overlaps(at,{...entrance,w:.05,d:.05})) {
      doors.push(at)
      if(span.out && !entry)entry={x:at.x,z:at.z}
    }else {windows.push(barrier(span,1.14));walls.push(barrier(span))}
  }
  const fixed=[...walls,...doors]
  function allows(room,box) {
    if(!inside(room,box) || fixed.some(b=>overlaps(box,b,.034)))return false
    return !['sofa','console','kitchen','fridge','washer'].includes(box.kind) ||
      !windows.some(b=>overlaps(box,b))
  }
  return {...program,entry,edges,allows,...circulation(plan,rooms,walls,entry)}
}

// Una comparación puede consultar varias decenas de referencias seguidas.
const sites=new Map()
export function siteFor(plan) {
  const key=JSON.stringify([plan.width,plan.depth,plan.walls,plan.program,plan.primary])
  if(!sites.has(key)) {
    if(sites.size>=12)sites.delete(sites.keys().next().value)
    sites.set(key,makeSite(plan))
  }
  return sites.get(key)
}

export function fitsPlacement(plan,placements,items,kitchen) {
  const site=siteFor(plan),boxes=[]
  if(placements.some(p=>p.kind==='dining') && placements.filter(p=>p.kind==='chair').length>4 &&
    !(items.dining?.width>=items.chair?.width*2+22))return false
  for(const part of [kitchen,kitchen?.extension])if(part)
    boxes.push(footprint({...part,kind:'kitchen'},part.width,part.depth))
  for(const p of placements){
    const item=items[p.sku ?? p.kind]
    if(!item || !(item.width>0 && item.depth>0) || item.height>plan.height*100)return false
    const box=footprint(p,item.width/100,item.depth/100)
    const room=roomAt(site.rooms,p.x,p.z)
    if(!room || !site.allows(room,box))return false
    for(const b of boxes) {
      if(b.kind==='rug' || box.kind==='rug' && b.kind!=='kitchen')continue
      if(overlaps(b,box,.026))return false
    }
    boxes.push(box)
  }
  return site.clear(boxes)
}
