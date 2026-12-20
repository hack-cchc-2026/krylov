// Índice local de direcciones. Una consulta no sale del servidor de HABITA.
// Ver checkout/geocode.md para cobertura, precisión y atribución.
import { readFileSync } from 'node:fs'
import { brotliDecompressSync } from 'node:zlib'
import { clean } from './delivery.js'
import { locationOf } from './address.js'

const municipal={lat:-33.45423000799997,lon:-70.59367000799995}
let index
export const normalizeStreet=name=>clean(name).replace(/^(?:av|avda|avenida|calle) /,'')
  .replace(/^pje /,'pasaje ').replace(/^dr /,'doctor ').replace(/^gral /,'general ')

function data(){
  index??=JSON.parse(brotliDecompressSync(readFileSync(new URL('./santiago.json.br',import.meta.url))))
  return index
}
export function resolveStreet(input,district,inside){
  const {street,number}=locationOf(input,district)
  const name=normalizeStreet(street)
  if(district==='Ñuñoa' && name==='irarrazaval' && number==='3550')return {...municipal,source:'municipality'}
  const entries=data().buildings[name+' '+number.toLowerCase()] || []
  const points=entries.map(([x,y])=>({lat:y/1e6,lon:x/1e6})).filter(({lat,lon})=>inside(district,lat,lon))
  if(points.length!==1)return null
  return {...points[0],source:'osm'}
}

// Se entregan solo los tramos cercanos al punto para dibujar la vista previa.
// Proyección local en metros, sin teselas, cookies o servicios de mapas.
export const streetScale=Object.freeze({lat:111200,lon:92800})
export function streetMap(lat,lon,{halfWidth=420,halfHeight=245}={}){
  if(lat< -33.478 || lat> -33.421 || lon< -70.64 || lon> -70.55)return []
  const result=[]
  for(const [name,level,geometry] of data().streets) {
    const path=geometry.map(([x,y])=>[Math.round((x/1e6-lon)*streetScale.lon),Math.round((lat-y/1e6)*streetScale.lat)])
    if(path.some(([x,y])=>Math.abs(x)<=halfWidth && Math.abs(y)<=halfHeight))result.push([name,level,path])
  }
  return result
}
