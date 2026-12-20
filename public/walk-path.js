import {CurvePath, LineCurve3, QuadraticBezierCurve3, Vector3} from 'three'
import {floorShape, kitchenSite} from './plan-architecture.js'
import {canVisit} from './tour.js'

// Todo el recorrido se resuelve en el suelo, en metros. La huella se
// expresa en los ejes del mueble, incluso cuando se gira una pieza propia.
function box(x,z,width,depth,gap,angle=0) {
  return {x,z,w:width/2+gap,d:depth/2+gap,c:Math.cos(angle),s:Math.sin(angle)}
}

function furniture(pieces,gap) {
  const sizes=new Map()
  for(const {place,item} of pieces) {
    if(item.kind==='rug')continue
    const size=sizes.get(place) || {w:0,d:0}
    size.w=Math.max(size.w,item.width/100)
    size.d=Math.max(size.d,item.depth/100)
    sizes.set(place,size)
  }
  const blocks=[]
  for(const [p,{w,d}] of sizes)blocks.push(box(p.x,p.z,w,d,gap,(p.angle||0)*Math.PI/180))
  const counter=!pieces.some(p=>p.item.kind==='counter') && kitchenSite([...sizes.keys()])
  if(counter)blocks.push(box(counter.x,counter.z,counter.width,counter.depth,gap,counter.angle))
  return blocks
}

// Intersección exacta del segmento y la huella por ejes separadores.
// Comprobar solo los extremos permitiría cruzar esquinas en diagonal.
function crosses(a,b,boxes,gap=0,allowExit=false) {
  const x=(a.x+b.x)/2,z=(a.z+b.z)/2,dx=(b.x-a.x)/2,dz=(b.z-a.z)/2
  for(const r of boxes) {
    const u=(x-r.x)*r.c-(z-r.z)*r.s,v=(x-r.x)*r.s+(z-r.z)*r.c
    const du=dx*r.c-dz*r.s,dv=dx*r.s+dz*r.c
    if(Math.abs(u)>r.w+gap+Math.abs(du) || Math.abs(v)>r.d+gap+Math.abs(dv))continue
    if(Math.abs(u*dv-v*du)>(r.w+gap)*Math.abs(dv)+(r.d+gap)*Math.abs(du))continue
    // Una pieza recién colocada puede ocupar el punto de vista anterior.
    // Permitir salir de ella, sin avanzar hacia su interior.
    if(allowExit) {
      const before=Math.max(Math.abs(u-du)-r.w,Math.abs(v-dv)-r.d)
      const after=Math.max(Math.abs(u+du)-r.w,Math.abs(v+dv)-r.d)
      if(before<=0 && after>before)continue
    }
    return r
  }
}

// A* en una rejilla local acotada. No se crea para trayectos directos.
function route(start,end,stride,free,line) {
  const open=[{point:start,i:0,j:0,key:0,cost:0}],costs=new Map([[0,0]])
  const distance=p=>Math.hypot(end.x-p.x,end.z-p.z)
  while(open.length && costs.size<24000) {
    const node=open.pop()
    if(node.cost>costs.get(node.key))continue
    if(distance(node.point)<stride*1.5 && line(node.point,end)) {
      const points=[end]
      for(let curr=node;curr;curr=curr.parent)points.push(curr.point)
      return points.reverse()
    }
    for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++) {
      if(!dx && !dz)continue
      const i=node.i+dx,j=node.j+dz,key=i*65536+j
      const cost=node.cost+stride*(dx && dz?Math.SQRT2:1)
      if(cost>=costs.get(key))continue
      const point=new Vector3(start.x+i*stride,start.y,start.z+j*stride)
      if(!free(point) || !line(node.point,point))continue
      costs.set(key,cost)
      const rank=cost+distance(point)
      let lo=0,hi=open.length
      while(lo<hi) {
        const mid=(lo+hi)>>1
        if(open[mid].rank>rank)lo=mid+1
        else hi=mid
      }
      open.splice(lo,0,{i,j,key,cost,rank,point,parent:node})
    }
  }
}

// Quitar los escalones de la rejilla y redondear cada giro hasta donde
// haya paso. No prolongar una tangente si puede cortar un tabique.
function smooth(points,line) {
  const corners=[points[0].clone()]
  for(let i=0;i<points.length-1;) {
    let j=points.length-1
    while(j>i+1 && !line(points[i],points[j],.02))j--
    corners.push(points[j].clone())
    i=j
  }
  const start=corners[0],end=corners.at(-1)
  const lengths=[0]
  for(let i=1;i<corners.length;i++)
    lengths.push(lengths[i-1]+Math.hypot(corners[i].x-corners[i-1].x,corners[i].z-corners[i-1].z))
  for(let i=1;i<corners.length-1;i++)corners[i].y=start.y+(end.y-start.y)*lengths[i]/lengths.at(-1)
  const curve=new CurvePath()
  let last=start
  for(let i=1;i<corners.length-1;i++) {
    const p=corners[i],a=corners[i-1],b=corners[i+1]
    const r=Math.min(.5,p.distanceTo(a)*.45,p.distanceTo(b)*.45)
    let corner
    for(let d=r;d>.003;d*=.5) {
      const pre=p.clone().lerp(a,d/p.distanceTo(a)),post=p.clone().lerp(b,d/p.distanceTo(b))
      const candidate=new QuadraticBezierCurve3(pre,p,post)
      const mid=candidate.getPoint(.5)
      if(!line(pre,mid) || !line(mid,post))continue
      corner=candidate
      break
    }
    curve.add(new LineCurve3(last,corner?.v0 || p))
    if(corner)curve.add(corner)
    last=corner?.v2 || p
  }
  curve.add(new LineCurve3(last,end))
  return curve
}

export function createWalk(plan,contains) {
  const walls=[]
  if(plan?.walls?.length) {
    const floor=floorShape(plan)
    contains??=floor.contains
    // Un vano interior deja paso. El vidrio y las puertas al exterior no.
    for(const {a,b,d,t,alongZ} of [...floor.edges,...floor.spans.filter(s=>s.out)]) {
      const mid=(a+b)/2
      walls.push(box(alongZ?d:mid,alongZ?mid:d,alongZ?t:b-a+t,alongZ?b-a+t:t,.14))
    }
  }
  const inside=plan ? (x,z)=>Math.abs(x)<plan.width/2-.14 && Math.abs(z)<plan.depth/2-.14 &&
    (!contains || contains(x,z)) : (x,z)=>canVisit(x,z,[])
  // El contorno de Olivo y los entrantes de una planta pueden cortar una
  // diagonal aun cuando ambos extremos estén dentro. Comprobar las cuatro
  // esquinas de cada paso evita perder el vértice de un umbral.
  function within(a,b) {
    const n=Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)/.04)
    let x=a.x,z=a.z
    for(let i=1;i<=n;i++) {
      const nextX=a.x+(b.x-a.x)*i/n,nextZ=a.z+(b.z-a.z)*i/n
      if(!inside(nextX,nextZ) || !inside(nextX,z) || !inside(x,nextZ))return false
      x=nextX
      z=nextZ
    }
    return true
  }
  const obstacles=pieces=>walls.concat(furniture(pieces,plan ? .11 : .114))
  const free=(p,boxes)=>Number.isFinite(p.x) && Number.isFinite(p.z) && inside(p.x,p.z) && !crosses(p,p,boxes)
  function canStand(x,z,pieces=[]) {
    return free({x,z},obstacles(pieces))
  }
  function slide(start,dx,dz,pieces=[]) {
    const boxes=obstacles(pieces),p=start.clone()
    const steps=Math.ceil(Math.hypot(dx,dz)/.04)
    if(!steps || !Number.isFinite(steps))return p
    const x=dx/steps,z=dz/steps
    let hit
    const move=(u,v)=>{
      const q={x:p.x+u,z:p.z+v}
      hit=crosses(p,q,boxes,0,true)
      if(hit || !within(p,q))return false
      p.x=q.x
      p.z=q.z
      return true
    }
    for(let i=0;i<steps;i++) {
      if(move(x,z))continue
      // Sobre un mueble oblicuo, conservar la componente paralela al borde.
      if(hit && Math.abs(hit.c*hit.s)>.001) {
        const {c,s}=hit,u=p.x-hit.x,v=p.z-hit.z
        const side=Math.abs(u*c-v*s)-hit.w>Math.abs(u*s+v*c)-hit.d
        const tx=side?s:c,tz=side?c:-s
        const along=x*tx+z*tz
        if(Math.abs(along)>1e-8 && move(tx*along,tz*along))continue
      }
      if(x && move(x,0))continue
      if(!z || !move(0,z))break
    }
    return p
  }
  function path(start,end,pieces=[]) {
    const boxes=obstacles(pieces)
    if(!free(start,boxes) || !free(end,boxes))return null
    const line=(a,b,gap)=>!crosses(a,b,boxes,gap) && within(a,b)
    if(line(start,end))return new LineCurve3(start.clone(),end.clone())
    const stride=plan ? Math.max(.1,Math.max(plan.width,plan.depth)/150) : .1
    const points=route(start,end,stride,p=>free(p,boxes),line)
    return points?smooth(points,line):null
  }
  return {canStand,slide,path}
}
