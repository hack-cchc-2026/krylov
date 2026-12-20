import {validDimensions,validPart} from './generate.js'
import {checkUrl,pageHosts} from '../listing/download.js'
import {targets,unpackModel,validPhotoName,validTransform} from '../../public/photo/spec.js'
import {modelDimensions,modelSite,photoPositions} from '../../public/photo/placement.js'
import {photoModels} from '../../public/photo/collection.js'

// Origen del mueble cuando viene del enlace de un producto. Es solo una
// referencia para el comprador: no entra al pedido ni a la cotización. El
// enlace debe ser de una tienda de la lista cerrada del lector de fichas.
export function validSource(source) {
  if(!source || typeof source!=='object' || Array.isArray(source) ||
    Object.keys(source).sort().join()!=='dimensions,store,url')return false
  if(typeof source.store!=='string' || ![...pageHosts.values()].includes(source.store))return false
  if(typeof source.url!=='string' || source.url.length>600)return false
  let url
  try {url=checkUrl(source.url)} catch {return false}
  if(pageHosts.get(url.hostname)!==source.store)return false
  return validDimensions(source.dimensions)
}

// También se valida al guardar y al previsualizar un borrador construido a mano.
export function validPhotoModel(value) {
  if(value===null)return true
  if(!value || !validPhotoName(value.name) || !targets.includes(value.target) ||
    Object.keys(value).length!==3+['transform','source'].filter(key=>Object.hasOwn(value,key)).length ||
    (Object.hasOwn(value,'transform') && !validTransform(value.transform,!!value.source)) ||
    (Object.hasOwn(value,'source') && !validSource(value.source)) || !Array.isArray(value.parts) ||
    value.parts.length<1 || value.parts.length>96 ||
    !value.parts.every(row=>Array.isArray(row) && row.length===15) ||
    JSON.stringify(value).length>18000)return false
  if(!unpackModel(value).parts.every(part=>validPart({...part,mirror:'none'}) &&
    Math.abs(part.bend)<=180 && Math.abs(part.arch)<=180))return false
  if(value.source && value.transform) {
    const size=modelDimensions(value)
    if(Object.keys(size).some(key=>size[key]!==value.transform[key]))return false
  }
  return true
}

// La colocación se comprueba contra la distribución resultante de todos los
// cambios de la propuesta. El cliente nunca decide qué reservas están libres.
export function validPhotoPlacement(state,positions=photoPositions(state),preview=false) {
  return photoModels(state.settings).every((model,i)=>
    preview && !model.transform || !!positions[i] && modelSite(state,undefined,i,positions).check(positions[i]).ok)
}
