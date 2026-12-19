import { esc, icon } from './ui.js'
import { coordinates } from './destination.js'
import { neighborhood } from './delivery-map.js'
import { solarZone } from './solar-zone.js'

const localMap = new Set(['Ñuñoa','Macul','La Reina','Providencia','Santiago','San Joaquín','Peñalolén','Las Condes'])
const arrow = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M17 7l-3 7-7 3 3-7zM10 10l4 4"/></svg>'
const angleText = n=>n.toLocaleString('es-CL',{maximumFractionDigits:2})+'°'
const direction = n=>['norte','nororiente','oriente','suroriente','sur','surponiente','poniente','norponiente'][Math.round(n/45)%8]
const degree = value=>{
  if(!/^\d{1,3}([.,]\d{1,2})?$/.test(value.trim()))return null
  const n=Number(value.replace(',','.'))
  return n<=360?n%360:null
}
const zoneName = {'America/Santiago':'Chile continental','America/Punta_Arenas':'Magallanes','America/Coyhaique':'Aysén','Pacific/Easter':'Rapa Nui'}

export function solarButton(solar,multi=false) {
  return `<button type="button" class="site-trigger" aria-haspopup="dialog" data-site>
    ${arrow}<span>Orientación solar</span><small>${solar?'N a '+angleText(solar.north):multi?'Lote completo':'Opcional'}</small>${icon('chevron')}
    </button>`
}

// El eje Z de HABITA crece hacia abajo en el plano. La flecha gira sobre la
// misma planta que usa el visor, sin depender de la cámara en ese momento.
function planLines(geometry) {
  if(!geometry)return `<g transform="translate(65 80)" fill="none" stroke="#24473d" stroke-width="3">
    <path d="M0 99V0h50m18 0h62v99M47 0v17m0 17v47M0 42h47"/>
    <path d="M0 99h130" stroke="#b24e27" stroke-width="1.3"/>
    <g stroke-width="1" opacity=".6">
      <path d="M4 97h39m8 0h76M4 4h14v30H4zm43 77h14a14 14 0 01-14 14M7 56h30v29H7zM14 56v29M70 3v12h57M111 54h14v39h-14zM93 64h11v21H93z"/>
      <circle cx="94" cy="36" r="9"/>
    </g></g>`
  const {width,depth,walls}=geometry
  const scale=Math.min(124/Math.max(width,depth),166/Math.hypot(width,depth))
  return `<g transform="translate(130 130) scale(${scale})" stroke="#24473d" stroke-linecap="square">
    ${walls.map(({x1,x2,z1,z2,thickness})=>`<path d="M${x1} ${z1}L${x2} ${z2}" stroke-width="${Math.max(thickness,1.75/scale)}"/>`).join('')}
    </g>`
}

function compass(geometry) {
  const ticks=Array.from({length:72},(_,k)=>`<path d="M130 23v${k%9?4:10}" transform="rotate(${k*5} 130 130)" stroke-width="${k%9?1:2}"/>`).join('')
  return `<svg aria-hidden="true" class="site-compass" viewBox="0 0 260 260">
    <circle cx="130" cy="130" r="114" fill="#fffef8" fill-opacity=".58"/>
    <g stroke="#657a70" opacity=".65">${ticks}</g>
    ${planLines(geometry)}
    <g data-needle>
      <path d="M130 36v59" fill="none" stroke="#ad4422" stroke-dasharray="4 3"/>
      <path d="M130 29l-9 28 9-6 9 6z" fill="#ad4422"/>
      <g data-north><circle cx="130" cy="16" r="14" fill="#ad4422"/><text x="130" y="21" fill="white" text-anchor="middle">N</text></g>
    </g>
    </svg>`
}

async function request(data) {
  const response=await fetch('/api/properties',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  const result=await response.json().catch(()=>null)
  if (!response.ok || !result) throw new Error(result?.error || 'No fue posible verificar el punto en HABITA.')
  return result
}

// En el formulario de alta/editado se aplica a un borrador. En el visor,
// pasar la unidad persistida permite guardar sin volver a cargar la página.
// undefined = cancelación, null = quitar la orientación, objeto = aplicar.
export function editSolarSite({unit,district=unit?.district,solar=unit?.solar,geometry=unit?.geometry,multi=false,canRemove=false}={}) {
  const dialog=document.createElement('dialog')
  dialog.className='site-editor'
  dialog.setAttribute('aria-labelledby','site-title')
  const zone=solarZone(district)
  const point=solar?solar.lat+', '+solar.lon:''
  dialog.innerHTML=`<form autocomplete="off" novalidate>
    <div class="site-heading">
      <div><h2 id="site-title">Orientación solar</h2>
        <p>${esc(district)} · Hora de ${zoneName[zone]}</p></div>
      <button type="button" aria-label="Cerrar" data-close>${icon('close')}</button>
    </div>
    <div class="site-columns">
      <figure>${compass(geometry)}
        <figcaption>${geometry?'Tu plano':'Planta de referencia · Olivo 604'}</figcaption>
      </figure>
      <div class="site-fields">
        <div>
          <label for="site-point">Coordenadas del edificio</label>
          <input id="site-point" name="point" placeholder="Pega latitud, longitud" value="${esc(point)}" maxlength="88" spellcheck="false" autocapitalize="off">
          <div class="site-tools">
            <button type="button" data-gps>${arrow}Usar mi ubicación</button>
            ${localMap.has(district)?'<button type="button" aria-expanded="false" data-locate>Buscar dirección</button>':''}
          </div>
          <div class="site-lookup" hidden>
            <input name="street" aria-label="Calle" placeholder="Calle" maxlength="90">
            <input name="number" aria-label="N.º" placeholder="N.º" maxlength="8">
            <button type="button" data-find aria-label="Buscar en el mapa local">${icon('arrow')}</button>
          </div>
          <div class="site-map"></div>
          <div role="status" class="site-status"></div>
        </div>
        <div class="site-orient">
          <label for="site-degree">Norte geográfico del plano</label>
          <p id="site-tip">Toca la planta donde apunta el norte o indica el ángulo desde arriba, en sentido horario.</p>
          <div class="site-angles">
            <div role="group" aria-label="Posición del norte">
            ${['Arriba','Derecha','Abajo','Izquierda'].map((label,i)=>`<button type="button" data-angle="${i*90}" title="${label} · ${i*90}°" aria-label="${label} · ${i*90}°"><span style="transform:rotate(${i*90-90}deg)">${icon('arrow')}</span></button>`).join('')}
            </div>
            <span class="site-value"><input id="site-degree" name="angle" aria-describedby="site-tip" placeholder="—" maxlength="6" inputmode="decimal" value="${esc(solar?.north??'')}"><span>°</span></span>
          </div>
          <output aria-live="polite"></output>
        </div>
      </div>
    </div>
    <div class="site-footer">
      <div>
        ${solar||canRemove?'<button type="button" data-remove>Quitar orientación</button>':''}
        <p>${multi?'Se aplica a todo el lote. Puedes ajustar cada unidad por separado.':unit?.id?'Quien abra la unidad podrá ver estas coordenadas.':'Al guardar la unidad se incluyen las coordenadas.'}</p>
      </div>
      <button type="submit">${unit?.id?'Guardar orientación':'Aplicar orientación'} ${icon('check')}</button>
    </div>
    <div class="site-error" role="alert" hidden></div>
    </form>`
  document.body.append(dialog)
  const get=selector=>dialog.querySelector(selector)
  const form=get('form')
  const {point:field,angle,street,number}=form.elements
  const gps=get('[data-gps]'), find=get('[data-find]'), locate=get('[data-locate]')
  const status=get('.site-status'), map=get('.site-map'), error=get('.site-error')
  const ring=get('.site-compass'), needle=get('[data-needle]'), north=get('[data-north]')
  let revision=0, saving=false, result
  function fail(text,input) {
    error.hidden=false
    error.textContent=text
    input?.setAttribute('aria-invalid','true')
    input?.focus()
    error.scrollIntoView({block:'nearest'})
  }
  function clearError() {
    error.hidden=true
    for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid')
  }
  function resetLocation() {
    revision++
    clearError()
    gps.disabled=find.disabled=false
    status.textContent=''
    map.replaceChildren()
  }
  function update(degrees) {
    clearError()
    if(degrees!==undefined)angle.value=degrees
    const value=degree(angle.value)
    needle.style.display=value===null?'none':''
    needle.setAttribute('transform','rotate('+(value??0)+' 130 130)')
    north.setAttribute('transform','rotate('+(-value)+' 130 16)')
    for(const b of dialog.querySelectorAll('[data-angle]')) b.setAttribute('aria-pressed',value===+b.dataset.angle)
    get('output').textContent=value===null?'':geometry?'Norte a '+angleText(value):'Ventanal hacia el '+direction((540-value)%360)
  }
  update()
  for (const b of dialog.querySelectorAll('[data-angle]')) b.onclick=()=>update(+b.dataset.angle)
  angle.oninput=()=>update()
  function atPointer(event) {
    const box=ring.getBoundingClientRect()
    const x=event.clientX-box.left-box.width/2, y=event.clientY-box.top-box.height/2
    if(Math.hypot(x,y)<8)return
    update((Math.round(Math.atan2(x,-y)*180/Math.PI)+360)%360)
  }
  ring.onpointerdown=event=>{
    if(event.button!==0)return
    ring.setPointerCapture(event.pointerId)
    atPointer(event)
  }
  ring.onpointermove=event=>{
    if(ring.hasPointerCapture(event.pointerId))atPointer(event)
  }
  field.oninput=()=>{resetLocation();street.value=number.value=''}
  const live=v=>dialog.open && !saving && revision===v
  gps.onclick=()=>{
    resetLocation()
    const v=revision
    status.textContent='Buscando tu ubicación…'
    gps.disabled=true
    const deny=()=>{
      if(!live(v))return
      gps.disabled=false
      status.textContent='No se obtuvo tu ubicación. Pega el punto de Maps.'
    }
    if(!navigator.geolocation)return deny()
    try {
      navigator.geolocation.getCurrentPosition(({coords})=>{
        if(!live(v))return
        resetLocation()
        street.value=number.value=''
        field.value=coords.latitude.toFixed(7)+', '+coords.longitude.toFixed(7)
        status.textContent='Precisión aprox. '+Math.ceil(coords.accuracy)+' m. Comprueba el punto.'
      },deny,{maximumAge:0,enableHighAccuracy:true,timeout:12000})
    } catch {deny()}
  }
  if(locate)locate.onclick=()=>{
    const lookup=get('.site-lookup')
    lookup.hidden=!lookup.hidden
    locate.setAttribute('aria-expanded',!lookup.hidden)
    if(!lookup.hidden)street.focus()
  }
  street.oninput=number.oninput=()=>{resetLocation();field.value=''}
  find.onclick=async()=>{
    resetLocation()
    const v=revision
    find.disabled=true
    try {
      const {point,streets}=await request({type:'solarPoint',district,street:street.value.trim(),number:number.value.trim()})
      if(!live(v))return
      if(!point)throw new Error('Sin coincidencia en el mapa local. Pega las coordenadas.')
      clearError()
      field.value=point.lat.toFixed(6)+', '+point.lon.toFixed(6)
      status.textContent='Punto aproximado · '+(point.source==='osm'?'OpenStreetMap':'SUBDERE')+'. Comprueba la ubicación.'
      map.innerHTML=neighborhood(streets,street.value).replace('Punto de entrega aproximado','Punto aproximado')
    } catch(e) {if(live(v))fail(e.message)}
    finally {if(live(v))find.disabled=false}
  }
  street.onkeydown=number.onkeydown=event=>{
    if(event.key==='Enter'){event.preventDefault();find.click()}
  }
  async function save(value) {
    if(saving)return
    saving=true
    const submit=get('[type=submit]')
    submit.disabled=true
    try {
      if(unit?.id) {
        const {units}=await request({type:'update',id:unit.id,solar:value})
        result=units[0].solar ?? null
      } else result=value?(await request({type:'solarPoint',district,solar:value})).solar:null
      dialog.close()
    } catch(e) {fail(e.message,field)}
    finally {saving=false;submit.disabled=false;gps.disabled=find.disabled=false}
  }
  get('[data-close]').onclick=()=>{if(!saving)dialog.close()}
  dialog.oncancel=e=>{if(saving)e.preventDefault()}
  if(solar||canRemove)get('[data-remove]').onclick=()=>save(null)
  form.onsubmit=event=>{
    event.preventDefault()
    if(gps.disabled||find.disabled)return fail('Espera a que termine la búsqueda o escribe las coordenadas.',field)
    let coords
    try {coords=coordinates(field.value)} catch {
      return fail('Pega la latitud y la longitud en grados decimales, con signo negativo.',field)
    }
    const north=degree(angle.value)
    if(north===null)return fail('Indica el norte con las flechas o escribe un ángulo entre 0° y 360°.',angle)
    save({...coords,north,zone})
  }
  return new Promise(resolve=>{
    dialog.onclose=()=>{dialog.remove();resolve(result)}
    dialog.showModal()
  })
}
