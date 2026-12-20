import { floorShape, thresholds } from './floor-shape.js'
import { spaces } from './room-space.js'

// Equipamiento fijo de los baños de un plano generado: ducha, lavamanos y WC.
// Forma parte del inmueble. No es un producto, no se cotiza ni se mueve, pero
// su huella se reserva para el recorrido y las tomas de cámara.
//
// Todo se deduce de la geometría ya validada (incluido un plano reflejado):
// la ducha va en la esquina más lejana a la puerta, el lavamanos en el muro
// opuesto a la puerta y el WC en el muro perpendicular, junto a la ducha.

const cache=new WeakMap()
const round=n=>Math.round(n*1000)/1000

// Medidas en metros. La altura de la ducha corresponde a la mampara.
export const fixtureSizes={
  shower:{width:.9,depth:.9,height:2},
  basin:{width:.7,depth:.46,height:.88},
  toilet:{width:.38,depth:.66,height:.82},
}
const gap=.08

// El ángulo sigue la convención de las piezas: a 0° el frente mira hacia +z.
const facing=(dx,dz)=>Math.round(((Math.atan2(dx,dz)*180/Math.PI)%360+360)%360)

function innerBox(room,edges) {
  const [x0,z0,x1,z1]=room.tiles[0]
  const half=(alongZ,d,a,b)=>Math.max(.03,...edges.filter(e=>e.alongZ===alongZ && Math.abs(e.d-d)<Math.max(.02,e.t*.6) &&
    Math.min(e.b,b)-Math.max(e.a,a)>.05).map(e=>e.t/2))
  return {
    x0:round(x0+half(true,x0,z0,z1)),x1:round(x1-half(true,x1,z0,z1)),
    z0:round(z0+half(false,z0,x0,x1)),z1:round(z1-half(false,z1,x0,x1)),
    lines:{x0,x1,z0,z1},
  }
}

// La puerta es el paso más ancho que comunica el baño con otro recinto.
// Un vano hacia el exterior es una ventana y no se considera.
function doorOf(room,box,shape,rooms) {
  const {x0,x1,z0,z1}=box.lines
  const candidates=[...thresholds(rooms,shape.edges),...shape.spans.filter(s=>!s.out)]
  let best
  for(const gapSpan of candidates) {
    const {alongZ,d}=gapSpan
    const side=alongZ?(Math.abs(d-x0)<.02?'x0':Math.abs(d-x1)<.02?'x1':null):
      (Math.abs(d-z0)<.02?'z0':Math.abs(d-z1)<.02?'z1':null)
    if(!side)continue
    const [lo,hi]=alongZ?[box.z0,box.z1]:[box.x0,box.x1]
    const a=Math.max(lo,gapSpan.a),b=Math.min(hi,gapSpan.b)
    if(b-a<.5)continue
    const outside=.25
    const probe=alongZ?[d+(side==='x0'?-outside:outside),(a+b)/2]:[(a+b)/2,d+(side==='z0'?-outside:outside)]
    if(!shape.contains(...probe))continue
    if(!best || b-a>best.b-best.a)best={side,a,b}
  }
  return best
}

function arrange(room,box,door) {
  const width=box.x1-box.x0,depth=box.z1-box.z0
  // Ejes del recinto: «p» recorre el muro opuesto a la puerta y «q» avanza hacia la puerta.
  const doorAlongX=door.side==='z0' || door.side==='z1'
  const middle=(door.a+door.b)/2
  let corner,ep,eq,lengthP,lengthQ
  if(doorAlongX) {
    const far=door.side==='z1'?box.z0:box.z1
    const toward=door.side==='z1'?1:-1
    const fromLeft=Math.abs(middle-box.x0)>Math.abs(middle-box.x1)
    corner={x:fromLeft?box.x0:box.x1,z:far}
    ep={x:fromLeft?1:-1,z:0}
    eq={x:0,z:toward}
    lengthP=width
    lengthQ=depth
  }else{
    const far=door.side==='x1'?box.x0:box.x1
    const toward=door.side==='x1'?1:-1
    const fromTop=Math.abs(middle-box.z0)>Math.abs(middle-box.z1)
    corner={x:far,z:fromTop?box.z0:box.z1}
    ep={x:0,z:fromTop?1:-1}
    eq={x:toward,z:0}
    lengthP=depth
    lengthQ=width
  }
  const at=(u,v)=>({x:round(corner.x+u*ep.x+v*eq.x),z:round(corner.z+u*ep.z+v*eq.z)})
  const shower=Math.min(fixtureSizes.shower.width,Math.max(.75,Math.min(lengthP,lengthQ)*.45))
  const fixtures=[]
  // La puerta conserva un paso libre de 60 cm hacia el interior.
  const doorU=[door.a,door.b].map(value=>doorAlongX?(value-corner.x)*ep.x:(value-corner.z)*ep.z).sort((a,b)=>a-b)
  const clearOfDoor=(u0,u1,v1)=>v1<=lengthQ-.6 || u1<=doorU[0]-.05 || u0>=doorU[1]+.05
  if(lengthP>=shower+.45 && lengthQ>=shower+.45) {
    const center=at(shower/2,shower/2)
    fixtures.push({kind:'shower',...center,angle:facing(eq.x,eq.z),width:shower,depth:shower,height:fixtureSizes.shower.height,
      corner,ep,eq})
  }
  const showerSize=fixtures.length?shower:0
  // Lavamanos contra el muro opuesto a la puerta, de frente a quien entra.
  const basin=fixtureSizes.basin
  const basinWidth=Math.min(basin.width,lengthP-showerSize-gap-.15)
  if(basinWidth>=.5 && clearOfDoor(showerSize+gap,showerSize+gap+basinWidth,basin.depth)) {
    const center=at(showerSize+gap+basinWidth/2,basin.depth/2)
    fixtures.push({kind:'basin',...center,angle:facing(eq.x,eq.z),width:round(basinWidth),depth:basin.depth,height:basin.height,ep,eq})
  }
  // WC contra el muro perpendicular, junto a la ducha y mirando al interior.
  const toilet=fixtureSizes.toilet
  const v0=showerSize+gap+.04,v1=v0+toilet.width
  if(v1<=lengthQ-.25 && lengthP>=toilet.depth+.55 && clearOfDoor(0,toilet.depth,v1)) {
    const center=at(toilet.depth/2,(v0+v1)/2)
    fixtures.push({kind:'toilet',...center,angle:facing(ep.x,ep.z),width:toilet.width,depth:toilet.depth,height:toilet.height,ep,eq})
  }
  return fixtures
}

// Baños equipables del plano, con su caja interior, su puerta y sus artefactos.
export function bathrooms(plan) {
  if(!plan?.walls?.length)return []
  if(cache.has(plan))return cache.get(plan)
  let result=[]
  try {
    const shape=floorShape(plan)
    const {rooms}=spaces(plan)
    if(!shape.fallback) {
      for(const room of rooms) {
        if(room.type!=='bathroom' || room.tiles?.length!==1)continue
        const box=innerBox(room,shape.edges)
        const width=box.x1-box.x0,depth=box.z1-box.z0
        if(Math.min(width,depth)<1.35 || width*depth<2.6)continue
        const door=doorOf(room,box,shape,rooms)
        if(!door)continue
        const fixtures=arrange(room,box,door)
        if(fixtures.length)result.push({room,box,door,fixtures})
      }
    }
  } catch {
    result=[]
  }
  cache.set(plan,result)
  return result
}

// Reservas con el formato de las piezas (centímetros) para el recorrido y la cámara.
export function bathroomReserves(plan) {
  return bathrooms(plan).flatMap(({fixtures})=>fixtures.map(({kind,x,z,angle,width,depth,height})=>({
    place:{kind,x,z,angle},
    item:{kind,width:Math.round(width*100),depth:Math.round(depth*100),height:Math.round(height*100)},
  })))
}
