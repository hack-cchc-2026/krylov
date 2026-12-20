import {spaces,inSpace} from './room-space.js'
import {shot,clearOfFurniture} from './tour.js'

// Pasos relativos al encuadre base. En distancias cortas el mobiliario
// impide seguir avanzando sin atravesar la pieza enfocada.
export const zoomLevels=[.8,1,1.25,1.5625]

export function roomShot(plan,placements=[],{id,room,desk,subject},zoom,obstacles) {
  const {canVisit}=planTour(plan,(x,z)=>inSpace(room,x,z,.40,.40))
  const chair=desk && placements.find(p=>p.kind==='office' && inSpace(room,p.x,p.z))
  const beds=subject?.kind==='bed' && placements.filter(p=>p.kind==='bed' && inSpace(room,p.x,p.z))
  const middle=(a,b)=>({x:(a.x+b.x)/2,z:(a.z+b.z)/2})
  const target=chair ? middle(desk,chair) : beds?.length===2 ?
    middle(...beds) : desk || subject || room
  if (!canVisit(target.x,target.z,[])) return
  const counter=id==='kitchen'
  // El origen es el centro de la pieza. Las otras piezas altas pueden
  // tapar tanto el centro como un costado del encuadre, aun con el ojo libre.
  const high=obstacles.filter(({item,place})=>
    (item.height>112 || ['console','fridge'].includes(item.kind)) &&
    Math.hypot(place.x-target.x,place.z-target.z)>.025)
  const front=chair ? Math.atan2(chair.x-desk.x,chair.z-desk.z) :
    ((desk ? desk.angle+180 : subject?.angle) || 0)*Math.PI/180
  const base=id==='workspace'?1.85:3.1
  let best,score=Infinity
  // Barrer desde el centro hacia el ojo. Interrumpir cada rayo en el primer
  // muro evita elegir tomas que miren el mueble a través de un tabique.
  for (let i=0;i<48;i++) {
    const turn=i*Math.PI/24
    const dx=Math.sin(front+turn),dz=Math.cos(front+turn)
    const side=Math.min(turn,2*Math.PI-turn)
    const angle=desk || subject ? Math.abs(side-.55) : 0
    const directional=counter || ['bed','sofa','fridge'].includes(subject?.kind)
    if(directional && side>Math.PI/2)continue
    const eyes=[]
    for (let r=.2;r<=4;r+=.08) {
      const x=target.x+dx*r,z=target.z+dz*r
      if (!canVisit(x,z,[])) break
      if (!clearOfFurniture(x,z,high,.035)) break
      if (!canVisit(x,z,obstacles)) continue
      eyes.push({x,z,r})
    }
    if (!eyes.length) continue
    // Cada recinto necesita una misma dirección para los distintos niveles
    // de zoom. Reservamos recorrido para alejarse incluso en espacios angostos.
    const distance=Math.min(base,eyes.at(-1).r*.8)
    // Cuando la cama o una silla ocupan el punto ideal, elegir escalas
    // distintas sobre el mismo rayo libre, sin desplazar el ojo al mueble.
    const near=r=>eyes.reduce((a,b)=>Math.abs(a.r-r)<=Math.abs(b.r-r)?a:b)
    // Reservar un cono visual. En una cocina angosta, el refrigerador
    // situado al lado del ojo puede ocultar el fregadero sin tocar el eje.
    let occlusion=0
    const eye=near(distance)
    for(let r=.15;r<=eye.r;r+=.1) {
      const zone=(counter ? .6 : .38)*(1-r/eye.r)+.16
      if(!clearOfFurniture(target.x+dx*r,target.z+dz*r,high,zone))occlusion+=.24
    }
    const cost=base-distance+angle*(directional?1.18:.45)+occlusion+Math.abs(near(distance*.8).r-distance*.8)+
      (eyes.length<zoomLevels.length ? 4 : 0)
    if (cost<score) {
      score=cost
      best=near(distance/zoom)
      if(eyes.length>=zoomLevels.length && zoomLevels.includes(zoom)){
        let index=eyes.length
        for(const [i,level] of zoomLevels.entries()){
          const target=eyes.indexOf(near(distance/level))
          index=Math.max(zoomLevels.length-1-i,Math.min(index-1,target))
          if(level===zoom){best=eyes[index];break}
        }
      }
    }
  }
  if (best) return shot([target.x,desk ? .62 : counter ? 1.19 : .95,target.z],[best.x,Math.min(1.60,(plan.height ?? 2.48)-.24),best.z])
}

// El ojo y la línea de visión se validan contra los mismos muros en metros
// que usa el modelo. El margen impide que la cámara atraviese los zócalos.
export function planTour(plan,contains) {
  const halfX=plan.width/2,halfZ=plan.depth/2
  const walls=plan.walls.map(w=>({
    x:(w.x1+w.x2)/2,z:(w.z1+w.z2)/2,
    w:(Math.abs(w.x2-w.x1)+w.thickness)/2,d:(Math.abs(w.z2-w.z1)+w.thickness)/2
  }))
  const inside=p=>p.y<plan.height-.045 && contains(p.x,p.z)
  const clear=(x,z,margin=.14)=>Math.abs(x)<halfX-margin && Math.abs(z)<halfZ-margin && contains(x,z) &&
    !walls.some(w=>Math.abs(w.x-x)<w.w+margin && Math.abs(w.z-z)<w.d+margin)
  function canVisit(x,z,pieces) {
    return clear(x,z) && clearOfFurniture(x,z,pieces,.11)
  }
  function line(a,b,margin) {
    const length=Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)/.09)
    for(let i=1;i<length;i++){
      if(!clear(a.x+(b.x-a.x)*i/length,a.z+(b.z-a.z)*i/length,margin))return false
    }
    return true
  }
  function cameras(placements,pieces,kitchen) {
    const {rooms,primary}=spaces(plan)
    const room=rooms.find(r=>['living','studio'].includes(r.type)) ?? rooms[0]
    function frame(p,detail=false) {
      const space=rooms.find(r=>inSpace(r,p.x,p.z))
      if(!detail && space)return roomShot(plan,placements,{room:space,subject:p,
        id:p===kitchen?'kitchen':undefined},1,pieces)
      const {kind,x,z,angle}=p
      const y=detail?({bed:.67,rug:.13,coffee:.38,night:.51,sofa:.65,washer:.61}[kind]??.82):.97
      const az=angle*Math.PI/180
      const distance=detail?2.05:3.34
      const side=detail?.33:.56
      let best,cost=Infinity
      for(const turn of [side,-side,.18,-.18,.78,-.78,1.15,-1.15,1.55,-1.55,2.35,-2.35,Math.PI]){
        for(let r=distance;r>=.68;r-=.19) {
          const ex=x+Math.sin(az+turn)*r,ez=z+Math.cos(az+turn)*r
          if(space && !inSpace(space,ex,ez,.3,.3))continue
          const score=distance-r+Math.abs(Math.abs(turn)-side)*.92+(canVisit(ex,ez,pieces)?0:1.7)
          if(score>=cost || !clear(ex,ez,.24) || !line(p,{x:ex,z:ez},.045)) continue
          best=shot([x,y,z],[ex,detail?1.22:1.37,ez])
          cost=score
        }
      }
      return best
    }
    const inspection={}
    for(const p of placements) inspection[p.kind]??=frame(p,true)
    const center={...room,angle:0}
    const fallback=frame(center) || shot([room.x,1,room.z],[room.x,1.4,room.z+.4])
    const view=(kind,other)=>frame(placements.find(p=>p.kind===kind) || other || center) || fallback
    const bed=rooms[primary]
    return {inspection,inside:view('sofa'),bedroom:view('bed',bed && {...bed,angle:0}),
      living:view('dining'),kitchen:(kitchen && frame(kitchen)) || view('fridge')}
  }
  return {inside,canVisit,cameras}
}
