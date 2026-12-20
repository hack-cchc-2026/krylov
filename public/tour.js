import { Vector3, CatmullRomCurve3 } from 'three'

// Las cámaras de interior se definen por dos posiciones medibles, en metros.
// Así los extremos de cada recorrido quedan del lado habitable del tabique.
export function shot([x,y,z],[ex,ey,ez]) {
  const dx=ex-x, dy=ey-y, dz=ez-z
  return [x,y,z,Math.atan2(dx,dz),Math.atan2(dy,Math.hypot(dx,dz)),Math.hypot(dx,dy,dz)]
}

// Ángulos de la portada en Olivo 604. La distancia fija el campo de
// visión. En el visor, centramos el encuadre donde antes se veía el texto.
function interior(eye, target, distance) {
  const pose=shot(target,eye)
  for (let i=0;i<3;i++) pose[i]=eye[i]+(target[i]-eye[i])*distance/pose[5]
  pose[5]=distance
  return pose
}

export const rooms = {
  piloto: interior([-.56,1.14,-1.14],[2.85,.96,1.15],3.46),
  ventana: interior([-.5,1.15,-1.65],[1.5,.96,1.57],3.28),
  inside: [2.82, .89, 1.05, -1.827, .037, 2.80],
  bedroom: shot([-2.72,.785,1.14],[-1.115,1.265,2.17]),
  living: shot([1.87,.875,-.84],[.24,1.18,1.45]),
  bathroom: interior([-1.97,1.24,-.81],[-2.17,1.22,-2.54],2.5),
  kitchen: shot([1.72,1.065,-2.1],[.85,1.36,1.41]),
}

export const inspection = {
  sofa: shot([3.23,.56,1.05],[.21,1.14,1.91]),
  dining: shot([1.78,.61,-.88],[.75,1.29,1.035]),
  chair: shot([1.05,.48,-.88],[.17,1.12,.68]),
  coffee: shot([2,.35,1.05],[.68,1.085,1.43]),
  washer: shot([.56,.48,-2.44],[-.15,1.05,-.93]),
  fridge: shot([3.38,.93,-2.40],[1.93,1.23,-.29]),
  desk: shot([.62,.59,2.48],[1.29,1.27,.48]),
  office: shot([.62,.54,1.88],[1.38,1.19,.35]),
  night: shot([-3.48,.49,.03],[-2.06,1.15,.002]),
  console: shot([-.69,.61,.98],[1.44,1.153,.22]),
  rug: shot([2.25,.055,1.05],[1.32,2.21,1.38]),
  bed: shot([-2.72,.68,1.18],[-1.128,1.25,2.11]),
}

export function interiorPath(start,end) {
  const bath = p=>p.z<-.54 && p.x<-.797
  if(bath(start)!==bath(end)) {
    const leave=bath(start)
    const [from,to]=leave?[end,start]:[start,end]
    const hall=new Vector3(-.4,1.31,-1.50)
    const corridor=interiorPath(from,hall)
    const points=corridor?.points || [from,hall]
    points.push(new Vector3(-1.25,1.31,-1.50),to)
    return new CatmullRomCurve3(leave?points.reverse():points,false,'catmullrom',.28)
  }
  const back = end.x>start.x
  const [a,b] = back ? [end,start] : [start,end]
  const atDoor = b.x < -.55 && b.z >= 1.91 && a.z < 1.91
  if (a.x < -.96 || (b.x > -.96 && !atDoor)) return null
  const points = [a]
  // El pasillo pasa delante del televisor y entra al dormitorio por la puerta.
  // Ninguno de los dos muebles se oculta ni se desplaza durante el recorrido.
  if (a.z < 1.73) points.push(new Vector3(-.15,1.26,1.79))
  points.push(new Vector3(-.54,1.265,2.17))
  if (b.z<1.92) points.push(new Vector3(-1.22,1.28,2.18))
  points.push(b)
  return new CatmullRomCurve3(back ? points.reverse() : points)
}

// Proyectar el ojo sobre los ejes locales de la pieza, también cuando una
// referencia de foto ha girado una fracción de vuelta.
export function clearOfFurniture(x,z,pieces,gap) {
  for (const {place,item} of pieces) {
    if (item.kind==='rug') continue
    const dx=x-place.x,dz=z-place.z,angle=(place.angle || 0)*Math.PI/180
    const c=Math.cos(angle),s=Math.sin(angle)
    if (Math.abs(dx*c-dz*s)<item.width/200+gap && Math.abs(dx*s+dz*c)<item.depth/200+gap) return false
  }
  return true
}

// El pasillo del dormitorio se estrecha junto a la cama. Se comprueba la
// posición real de cada variante del catálogo, incluida la zona de trabajo.
export function canVisit(x,z,pieces) {
  if (x< -3.53 || x>3.5 || z>2.52 || z< -1.895) return false
  if (x<-.793 && z<1.921) {
    if(z<-.68) {
      // Dejar libre el borde del vanitorio y la mampara.
      if (x> -1.21 && (z< -1.72 || z> -1.21))return false
      if (x< -2.63 || z>-.74)return false
    } else if(x> -1.21 || z<-.223)return false
  }
  if (Math.hypot(x-3.343,z+.432)<.395) return false
  return clearOfFurniture(x,z,pieces,.114)
}
