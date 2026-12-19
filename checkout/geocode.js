// Límites comunales de BCN y OCHA, consultados localmente. Véase geocode.md.
// El comprador confirma el acceso y el servidor valida también el origen del punto.
import { readFileSync } from 'node:fs'
import { brotliDecompressSync } from 'node:zlib'
import { resolveStreet } from './streets.js'
import { locationOf } from './address.js'

const testAddress={street:'Av. Irarrázaval',number:'3550',district:'Ñuñoa',lat:-33.45423000799997,lon:-70.59367000799995}
let polygons
function check(valid,message) {
  if (!valid) throw Object.assign(new Error(message),{status:400})
}

// Pares (longitud, latitud) guardados como diferencias de enteros en E5.
// Se recorre cada segmento del anillo cerrado, incluido el último.
function contains(ring,x,y) {
  let prevX=ring[0],prevY=ring[1],inside=false
  for (let i=2;i<ring.length;i+=2) {
    const nextX=prevX+ring[i],nextY=prevY+ring[i+1]
    if (Math.min(prevX,nextX)<=x && x<=Math.max(prevX,nextX) &&
        Math.min(prevY,nextY)<=y && y<=Math.max(prevY,nextY) &&
        (x-prevX)*(nextY-prevY)===(y-prevY)*(nextX-prevX)) return true
    if ((prevY>y)!==(nextY>y) && x<prevX+(nextX-prevX)*(y-prevY)/(nextY-prevY)) inside=!inside
    prevX=nextX;prevY=nextY
  }
  return inside
}

export function inDistrict(district,lat,lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || typeof district!=='string') return false
  // La fuente de polígonos no incluye la Antártica. Se comprueba únicamente
  // el sector aproximado y se advierte expresamente de este límite en la vista.
  if (district==='Antártica') return lat>=-90 && lat<=-60 && lon>=-90 && lon<=-53
  polygons ??= JSON.parse(brotliDecompressSync(readFileSync(new URL('./boundaries.json.br',import.meta.url))))
  if (!Object.hasOwn(polygons,district)) return false
  const x=Math.round(lon*100000),y=Math.round(lat*100000)
  return polygons[district].some(([outer,...holes])=>contains(outer,x,y) && !holes.some(ring=>contains(ring,x,y)))
}

export function geocode(input,district) {
  const address=locationOf(input,district)
  const {lat,lon,source}=input
  check(input.confirmed===true,'Confirma que la ubicación corresponde al domicilio.')
  check(['manual','gps','public','osm','municipality'].includes(source),'Elige cómo indicar la ubicación.')
  check(input.district===undefined || input.district===district,'La comuna cambió. Vuelve a confirmar el domicilio.')
  check(Number.isFinite(lat) && Number.isFinite(lon) && lat>=-90 && lat<=-17 && lon>=-110 && lon<=-53,
    'Revisa las coordenadas de Chile. Ingresa primero la latitud y después la longitud.')
  const place={...address,lat,lon,source}
  if (source==='osm' || source==='municipality'){
    const resolved=resolveStreet(address,district,inDistrict)
    check(resolved?.source===source && lat===resolved.lat && lon===resolved.lon,
      'La ubicación cambió. Vuelve a buscar la dirección.')
  }
  if (source==='public') check(Object.entries(testAddress).every(([key,value])=>place[key]===value),
    'La dirección de prueba solo corresponde al municipio de Ñuñoa. Restaura el ejemplo o ingresa tu ubicación.')
  check(inDistrict(district,lat,lon),
    'El punto queda fuera del límite de referencia de '+district+'. Revisa la comuna y las coordenadas antes de cotizar.')
  return place
}
