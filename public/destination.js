import { neighborhood } from './delivery-map.js'
import {esc,icon} from './ui.js'

const sample={street:'Av. Irarrázaval',number:'3550',lat:-33.45423000799997,lon:-70.59367000799995}
const samplePoint=sample.lat.toFixed(5)+', '+sample.lon.toFixed(5)
const target=root=>root.matches?.('.delivery-point')?root:root.querySelector('.delivery-point')
const active=new WeakMap()
const field=(node,name)=>node.querySelector('[name="'+name+'"]')
const status=(node,text)=>{node.querySelector('.point-status').textContent=text}

export function streetFields(district,short=false) {
  return `<div class="address-head"><b>${icon('home')}${esc(district)}</b>
    ${district==='Ñuñoa'?'<button type="button" data-destination="public">Usar dirección pública de prueba</button>':''}</div>
    <div class="${short?'shipping-address':'point-street'}">
      <label>Calle<input name="street" autocomplete="off" placeholder="Av. Irarrázaval" maxlength="90" required></label>
      <label>Número<input name="number" autocomplete="off" placeholder="3550" maxlength="8" required></label>
    </div>`
}

export function destinationFields(district) {
  return `<div class="delivery-point" data-district="${esc(district)}">
    ${streetFields(district)}
    <div class="point-tools">
      <button type="button" data-destination="find" hidden>${icon('plan')}Ubicar en el mapa</button>
      <button type="button" data-destination="gps">${icon('orbit')}Usar mi ubicación</button>
    </div>
    <div class="point-map"></div>
    <label class="point-coords">Coordenadas del acceso
      <input type="text" name="coordinates" maxlength="88" placeholder="Latitud, longitud" autocomplete="off" spellcheck="false" required>
    </label>

    <small class="point-status" role="status"></small>
    ${district==='Antártica'?'<small>En Antártica solo se comprueba el sector aproximado.</small>':''}
    <label class="point-check"><input type="checkbox" name="confirmed" required autocomplete="off">
      <span>Confirmo que el punto coincide con la calle y el número en <b>${esc(district)}</b>.</span></label>

  </div>`
}

export function coordinates(value) {
  const text=String(value || '').trim().replace(/\u2212/g,'-')
  // Maps entrega grados decimales. También se admite coma decimal si se
  // separan los dos valores con punto y coma o un espacio.
  const pair=text.match(/^(-\d{1,2}(?:[.,]\d+)?)\s*,\s*(-\d{1,3}(?:[.,]\d+)?)$/) ??
    text.match(/^(-\d{1,2}(?:[.,]\d+)?)(?:\s*;\s*|\s+)(-\d{1,3}(?:[.,]\d+)?)$/)
  const lat=Number(pair?.[1].replace(',','.'))
  const lon=Number(pair?.[2].replace(',','.'))
  if (!(lat>=-90 && lat<=-17 && lon>=-110 && lon<=-53))
    throw new Error('Pega la latitud y longitud del domicilio en Chile, en ese orden. Usa grados decimales con signo negativo.')
  return {lat,lon}
}

export function bindDestination(root,onChange=()=>{},lookup) {
  const box=target(root)
  if (!box || active.has(box)) return
  const street=field(box,'street'),number=field(box,'number')
  const point=field(box,'coordinates'),confirm=field(box,'confirmed')
  const locate=box.querySelector('[data-destination=gps]')
  const find=box.querySelector('[data-destination=find]')
  const map=box.querySelector('.point-map')
  const state={source:'manual',version:0}
  active.set(box,state)

  function reset(source) {
    state.version++
    state.source=source
    state.point=null
    map.innerHTML=''
    find.disabled=false
    confirm.checked=false
    locate.disabled=false
    status(box,'')
  }
  box.addEventListener('input',event=>{
    if (event.target===confirm) {
      onChange()
      return
    }
    if (event.target!==point) point.value=''
    reset('manual')
    onChange()
  })
  const local=lookup && ['Ñuñoa','Macul','La Reina','Providencia','Santiago','San Joaquín','Peñalolén','Las Condes'].includes(box.dataset.district)
  find.hidden=!local
  async function resolve(example=false){
    if(!local)return
    const version=state.version
    const valid=()=>box.isConnected && state.version===version
    if(!example){
      status(box,'Buscando en el mapa local…')
      find.disabled=true
    }
    try{
      const {point:result,streets}=await lookup({street:street.value.trim(),number:number.value.trim()})
      if(!valid())return
      if(!result){
        status(box,'Sin coincidencia única en el mapa local. Pega el punto de Maps o usa tu ubicación.')
        return
      }
      if(!example) {
        reset(result.source)
        state.point=result
        point.value=result.lat.toFixed(6)+', '+result.lon.toFixed(6)
        status(box,result.source==='osm'?'Ubicación aproximada de OpenStreetMap. Revisa el acceso.':'Sede municipal de Ñuñoa · SUBDERE.')
        onChange()
      }
      map.innerHTML=neighborhood(streets,street.value)
    }catch(error){
      if(!example && valid())status(box,error.message)
    }finally{if(valid())find.disabled=false}
  }
  find.onclick=()=>{
    reset('manual')
    point.value=''
    onChange()
    resolve()
  }
  const useExample=box.querySelector('[data-destination=public]')
  if (useExample) useExample.onclick=()=>{
    reset('public')
    street.value=sample.street
    number.value=sample.number
    point.value=samplePoint
    status(box,'Sede municipal de Ñuñoa · SUBDERE.')
    resolve(true)
    onChange()
  }
  locate.onclick=()=>{
    reset('manual')
    point.value=''
    onChange()
    const version=state.version
    const valid=()=>box.isConnected && state.version===version
    const fail=()=>{
      if (!valid()) return
      locate.disabled=false
      status(box,'No fue posible obtener tu ubicación. Pega las coordenadas del domicilio.')
    }
    if (!navigator.geolocation) return fail()
    status(box,'Solicitando tu ubicación al navegador…')
    locate.disabled=true
    try {
      navigator.geolocation.getCurrentPosition(({coords})=>{
        if (!valid()) return
        reset('gps')
        point.value=coords.latitude.toFixed(7)+', '+coords.longitude.toFixed(7)
        const accuracy=Number.isFinite(coords.accuracy)?'Margen aproximado de '+Math.ceil(coords.accuracy)+' m. ':''
        status(box,accuracy+'Revisa que coincida con el lugar de entrega.')
        onChange()
      },fail,{timeout:12000,maximumAge:0,enableHighAccuracy:true})
    } catch {fail()}
  }
}

export function readDestination(root) {
  const box=target(root)
  if (!box) throw new Error('Abre el formulario de despacho.')
  const street=field(box,'street').value.trim()
  const number=field(box,'number').value.trim()
  if (!/^[\p{L}\d][\p{L}\p{M}\d .'’°-]{1,89}$/u.test(street) || !/^\d{1,7}[A-Za-z]?$/.test(number))
    throw new Error('Ingresa calle y número sin datos de contacto.')
  const source=active.get(box)?.source || 'manual'
  const value=field(box,'coordinates').value
  // La vista del ejemplo redondea a cinco decimales. Solo conserva la pareja
  // original de SUBDERE mientras se mantiene intacta la selección de prueba.
  const resolved=active.get(box)?.point
  const {lat,lon}=source==='public' && value===samplePoint?sample:resolved || coordinates(value)
  if (!field(box,'confirmed').checked)
    throw new Error('Confirma que el punto corresponde al domicilio de entrega.')
  return {street,number,lat,lon,confirmed:true,source}
}
