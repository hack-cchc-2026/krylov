import {furnitureSite} from './placement.js'
import {validMove} from './furniture.js'
import {validTransform} from './spec.js'

export const dimensionsOf=({width,depth,height})=>({width,depth,height})
export const positionOf=({x,z,angle=0})=>({x,z,angle:angle<0 ? angle+360 : angle})

// El borrador puede cruzar una reserva. Solo se descartan valores que no
// representan una transformación, como un NaN o una escala fuera de rango.
export function placementDraft({site,base,initial,apply,fixed=false,target}) {
  let current=initial
  function show(t) {
    current=t
    apply(t)
  }
  function check() {
    return current ? site.check(current) : {ok:false,reason:'Elige un lugar en el plano.'}
  }
  function preview(patch) {
    const next={angle:0,...(current ?? base),...patch}
    if(fixed && Object.keys(base).some(k=>next[k]!==base[k]))
      return {ok:false,reason:'Las medidas del proveedor son fijas.'}
    if(!current && next.x===undefined && next.z===undefined) {
      const place=site.place(next,target)
      if(!place)return {ok:false,reason:'No hay espacio libre con estas medidas.'}
      Object.assign(next,place)
      if(patch.angle!==undefined)next.angle=patch.angle
    }
    if(Number.isFinite(next.angle)) {
      next.angle%=360
      if(next.angle<0)next.angle+=360
      if(!next.angle || next.angle===360)next.angle=0
    }
    // El catálogo también contiene alfombras de menos de 5 cm de alto.
    if(fixed ? !validMove(positionOf(next)) : !validTransform(next))
      return {ok:false,reason:'Revisa las medidas, el giro y la posición del mueble.'}
    show(next)
    return check()
  }
  const roomIndex=()=>current ? site.roomIndex(current) : -1
  function inRoom(index) {
    if(current && roomIndex()===index && check().ok)return check()
    const result=site.placeInRoom(index,current ?? {...base,angle:0})
    if(result.ok)show(result.transform)
    return result
  }
  return {preview,check,roomIndex,inRoom,restore:()=>show(initial),transform:()=>current ?? null,
    dimensions:()=>dimensionsOf(current ?? base),fixed}
}

export function furnitureDraft(state,index,piece) {
  const base=dimensionsOf(piece.item),origin=piece.place
  const initial={...positionOf(origin),...base}
  // Se mueve la instancia de la escena. El estado que usa el pedido y las
  // demás copias del mismo SKU no participan en el gesto.
  return placementDraft({site:furnitureSite(state,index),base,initial,fixed:true,apply(t) {
    piece.place=t===initial ? origin : {...origin,...positionOf(t)}
  }})
}
