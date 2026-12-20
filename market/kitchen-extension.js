import {roomAt} from '../public/room-program.js'
import {footprint,inside,overlaps,round} from './layout-space.js'

// La carpintería se prolonga solo si deja intactos los artefactos, todos
// los muebles y el camino desde el acceso. Las dos huellas quedan separadas
// en el estado para no bloquear el interior libre de una L.
export function extendKitchen(site,kitchen,boxes,shape) {
  if(!kitchen || !site.connected || !['l','island'].includes(shape))return
  const {x,z,angle,width,depth}=kitchen
  const room=roomAt(site.rooms,x,z)
  if(!room)return
  const a=angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
  const island=shape==='island'
  const at=(u,v)=>({x:round(x+c*u+s*v),z:round(z-s*u+c*v)})
  function tryAt(u,v,turn,w,d){
    const piece={...at(u,v),angle:(angle+turn+360)%360,width:w,depth:d,kind:island?'island':'return'}
    const block=footprint({...piece,kind:'kitchen'},w,d)
    if(!site.allows(room,block))return false
    const gap=island ? .8 : .46
    if(boxes.some(b=>b.kind!=='kitchen' && overlaps(block,b,gap)))return false
    if(island) {
      // En la isla se debe poder rodear el mueble, incluida la cara posterior.
      if(!site.allows(room,{...block,w:block.w+2*gap,d:block.d+2*gap}))return false
    }else{
      // La L arranca junto al mesón. Sus puertas abren hacia la superficie libre.
      const front=footprint({...piece,...at(u+Math.sign(turn)*(d+.72)/2,depth/2+(w-depth)/2)},w-depth,.72)
      if(!inside(room,front) || boxes.some(b=>b.kind!=='kitchen' && overlaps(front,b)))return false
    }
    if(!site.clear([...boxes,block]))return false
    kitchen.extension=piece
    return true
  }
  if(island){
    for(const w of [1.52,1.2])for(const u of [0,-.3,.3])
      if(tryAt(u,depth/2+1.04+.4,180,w,.8))return
  }else{
    for(const length of [1.86,1.48])for(const side of [-1,1])
      if(tryAt(side*(width+.64)/2,(length-depth)/2,-side*90,length,.64))return
  }
}
