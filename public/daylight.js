import { sunAt, solarDay, localTime } from './solar.js'
import { icon } from './ui.js'

// Punto municipal de Ñuñoa. El giro de la maqueta solo sirve para la visita
// de Olivo 604. Nunca se asigna a una unidad registrada por el cliente.
const sample = {lat:-33.45423,lon:-70.59367,north:318,zone:'America/Santiago'}
const points=['N','NE','E','SE','S','SO','O','NO']
const angle = degrees=>Math.round(degrees)%360+'° '+points[Math.round(degrees/45)%8]
const sun = '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" stroke-width="1.6" stroke="currentColor" fill="none" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></svg>'
export const daylightButton = `<button class="sun-trigger" type="button" aria-controls="daylight" aria-expanded="false" aria-label="Luz natural" data-action="sun">${sun}<span>Luz natural</span></button>`

export function daylightControls(scene,app,toast,requested) {
  const box=document.createElement('section')
  box.id='daylight'
  box.hidden=true
  box.setAttribute('aria-label','Luz natural de la unidad')
  box.innerHTML=`
    <div class="sun-top">
      <input type="text" class="sun-time" aria-label="Hora local en formato de 24 horas" maxlength="5" inputmode="numeric" placeholder="HH:MM" autocomplete="off">
      <button type="button" data-now>Ahora</button>
      <input type="date" aria-label="Fecha solar" min="2026-01-01" max="2099-12-31">
      <button type="button" aria-label="Cerrar luz natural" data-close>${icon('close')}</button>
    </div>
    <svg class="sun-curve" width="300" height="62" viewBox="0 0 300 62" aria-hidden="true">
      <defs><linearGradient id="day-arc" x2="0" y2="1">
        <stop stop-color="#ecab58" stop-opacity=".35"/><stop offset="1" stop-color="#edb158" stop-opacity=".03"/>
      </linearGradient></defs>
      <path class="sun-area" fill="url(#day-arc)"/><path class="arc" stroke="#b67041" stroke-width="1.5" fill="none"/>
      <path d="M0 54H300" stroke="#cabfb2"/>
      <g class="sun-orb"><circle r="10" fill="#e89235" opacity=".2"/><circle r="5" fill="#cf641c" stroke="#fcf7ef" stroke-width="1.5"/></g>
    </svg>
    <div class="sun-track">
      <button type="button" data-play aria-label="Recorrer el día">${icon('play')}</button>
      <div><input id="local-hour" type="range" aria-label="Hora del día" min="0" step="1">
        <div class="sun-times"><span></span><span></span></div>
      </div>
    </div>
    <div class="sun-meta"><span class="sun-marker">${sun}</span><span class="sun-angle"></span>
      <button type="button" data-site-edit>${icon('edit')}<span></span></button>
    </div>
    <div class="sun-foot"><span></span><button type="button" data-studio>Luz de estudio</button></div>`
  document.body.append(box)
  const get=key=>box.querySelector(key)
  const trigger=()=>app.querySelector('.sun-trigger')
  // En el visor con columna lateral, la luz ocupa el espacio de los estilos.
  const wide=matchMedia('(min-width:641px)')
  function dock() {
    const rail=wide.matches && app.querySelector('.showroom-options .brief-actions')
    if(rail)rail.before(box)
    else if(box.parentNode!==document.body)document.body.append(box)
  }
  wide.addEventListener('change',dock)
  const clock=get('.sun-time')
  const pathPoint=(at,altitude)=>[300*at/(day.length-1),54-.49*Math.max(0,altitude)]
  function curve(){
    const first=day.rise??0, end=day.set??day.length-1
    const path=Array.from({length:61},(_,i)=>{
      const t=first+(end-first)*i/60
      return pathPoint(t,sunAt(site,day.stamp(t)).altitude).map(x=>x.toFixed(2)).join(' ')
    }).join('L')
    get('.arc').setAttribute('d','M'+path)
    get('.sun-area').setAttribute('d','M'+path+'Z')
  }
  const slider=get('#local-hour'),date=get('[type=date]'),play=get('[data-play]')
  let state, site, example, day, active=false, timer=0, chosen, lastTime
  let exampleEdit
  function button() {
    const el=trigger()
    if(!el)return
    el.setAttribute('aria-expanded',String(!box.hidden))
    el.setAttribute('aria-label',active?'Luz natural · '+lastTime:'Luz natural')
    el.classList.toggle('simulating',active)
    el.querySelector('span').textContent=active?'Luz · '+lastTime:'Luz natural'
  }
  function pause() {
    if(!timer)return
    cancelAnimationFrame(timer)
    timer=0
    play.innerHTML=icon('play')
    play.setAttribute('aria-label','Recorrer el día')
  }
  function close(focus=false) {
    pause()
    box.hidden=true
    delete document.documentElement.dataset.sunOpen
    button()
    if(focus)trigger()?.focus({preventScroll:true})
  }
  function studio() {
    if(active)scene.solar(null)
    active=false
    day=chosen=null
    delete box.dataset.lighting
    close()
  }
  function setLighting(mode,minute) {
    if (mode==='studio') {
      studio()
      return 'Luz de estudio.'
    }
    close()
    if (mode==='sunset' || mode==='time') {
      if (!site) return 'Indica la ubicación y el norte del plano para simular la hora solar.'
      const date=day?.date ?? localTime(site.zone).date
      const solar=day ?? solarDay(site,date)
      if (mode==='sunset' && solar.set==null) return 'No hay puesta de sol en la fecha elegida.'
      // Conservar la luz rasante justo antes de que el sol cruce el horizonte.
      const at=mode==='sunset'?Math.max(0,solar.set-15):solar.atClock(minute)
      active=true
      showDay(date,0,solar.stamp(at))
      if (mode==='time' && solar.local(at).minutes!==minute)
        return 'Esa hora no existe por el cambio de horario. Se muestra '+lastTime+'.'
      return (mode==='sunset'?'Atardecer':'Luz natural')+' · '+lastTime+'.'
    }
    const night=mode==='night'
    active=true
    if (site) {
      showDay(day?.date ?? localTime(site.zone).date,(night?23:13)*60)
    } else {
      // Sin orientación registrada se simula una luz de referencia. No se
      // asigna una ubicación de ejemplo a la unidad de la inmobiliaria.
      scene.solar({x:0,y:night?-1:1,z:0,altitude:night?-90:90})
      lastTime=night?'Noche':'Día'
    }
    box.dataset.lighting=mode
    button()
    return (night?'Noche':'Día')+(site?' en el visor.':' de referencia.')
  }
  function light(index) {
    const minute=Math.min(day.length-1,Math.max(0,Math.round(index)))
    if(slider.valueAsNumber!==minute)slider.value=minute
    const at=day.stamp(minute)
    const pos=sunAt(site,at)
    scene.solar(pos)
    if(minute===chosen)return
    chosen=minute
    lastTime=day.local(minute).clock
    clock.value=lastTime
    const orb=get('.sun-orb')
    orb.setAttribute('transform','translate('+pathPoint(minute,pos.altitude).join(' ')+')')
    orb.style.opacity=pos.altitude>0?1:0
    const offset=(Date.parse(day.date+'T'+lastTime+':00Z')-at)/3600000
    const time=lastTime+' · UTC'+(offset>=0?'+':'')+offset
    clock.title=time
    slider.setAttribute('aria-valuetext',time)
    get('.sun-angle').textContent=pos.altitude<=0?'Bajo el horizonte':angle(pos.azimuth)+' · '+Math.round(pos.altitude)+'° de altura'
    const marker=get('.sun-marker'),symbol=pos.altitude<=0?'night':'day'
    box.dataset.lighting=symbol
    if(marker.dataset.symbol!==symbol) {
      marker.dataset.symbol=symbol
      marker.innerHTML=symbol==='night'?icon('clock'):sun
    }
    button()
  }
  function showDay(iso,minutes,instant) {
    day=solarDay(site,iso)
    chosen=null
    curve()
    date.value=iso
    slider.max=day.length-1
    const event=i=>i==null?'—':day.local(i).clock
    get('.sun-times span').textContent='Salida '+event(day.rise)
    get('.sun-times span+span').textContent='Puesta '+event(day.set)
    slider.style.setProperty('--rise',100*(day.rise??0)/day.length+'%')
    slider.style.setProperty('--set',100*(day.set??day.length)/day.length+'%')
    light(instant===undefined?day.atClock(minutes):Math.floor((instant-day.start)/60000))
  }
  function open() {
    if (!site) return edit()
    active=true
    dock()
    box.hidden=false
    document.documentElement.dataset.sunOpen=''
    get('[data-site-edit] span').textContent='N a '+Number(site.north).toLocaleString('es-CL')+'°'
    get('[data-site-edit]').setAttribute('aria-label','Editar ubicación y norte del plano')
    get('.sun-foot span').textContent=example?'Ñuñoa · Ejemplo':(state.unit?.district || 'Ñuñoa')+(!state.unit?.geometry?' · Plano de referencia':' · Cielo despejado')
    if (!day) {
      const now=Date.now(),today=localTime(site.zone,now)
      if(example) {
        const d=solarDay(site,today.date)
        // Mostrar la luz de la tarde también durante el invierno austral.
        const late=d.set==null?17*60:d.local(Math.max(d.set-94,0)).minutes
        showDay(today.date,late)
      } else showDay(today.date,today.minutes,now)
    }
    button()
  }
  async function edit() {
    pause()
    const unit=state.unit
    try {
      const {editSolarSite}=await import('./solar-site.js')
      const result=await editSolarSite({unit,district:unit?.district||'Ñuñoa',solar:example?undefined:site})
      if(result===undefined)return
      if(!unit)exampleEdit=result
      if(!result)studio()
      setSite(result || (!unit?sample:null))
      if(result)open()
    } catch {toast('No se pudo abrir la orientación del plano. Vuelve a intentarlo.')}
  }
  function setSite(value) {
    if (JSON.stringify(site)===JSON.stringify(value))return
    site=value
    example=site===sample
    if(!site)return studio()
    if(active && day){
      pause()
      const clock=day.local(chosen).minutes
      showDay(day.date,clock)
      if (!box.hidden) open()
    }
  }
  get('[data-close]').onclick=()=>close(true)
  get('[data-studio]').onclick=studio
  get('[data-site-edit]').onclick=edit
  get('[data-now]').onclick=()=>{
    pause()
    const now=Date.now()
    showDay(localTime(site.zone,now).date,0,now)
  }
  clock.onfocus=()=>{pause();clock.select()}
  clock.onkeydown=e=>{
    if(e.key==='Enter')clock.blur()
    if(e.key==='Escape'){e.stopPropagation();clock.value=lastTime;clock.blur()}
  }
  clock.onblur=()=>{
    if(!day || clock.value===lastTime)return
    const raw=clock.value.trim()
    const value=/^(\d{1,2})(?::?(\d{2}))?$/.exec(raw)
    if(value && Number(value[1])<24 && Number(value[2]||0)<60) {
      const m=Number(value[1])*60+Number(value[2]||0)
      light(day.atClock(m))
      if(day.local(chosen).minutes!==m)toast('Esa hora no existe por el cambio de horario. Se muestra la siguiente disponible.')
    } else toast('Indica una hora entre 00:00 y 23:59.')
    clock.value=lastTime
  }
  slider.oninput=()=>{pause();light(slider.valueAsNumber)}
  date.oninput=()=>{
    pause()
    if(date.value && date.validity.valid && date.value.length===10)
      showDay(date.value,day.local(chosen).minutes)
  }
  date.onblur=()=>{if(day)date.value=day.date}
  play.onclick=()=>{
    if(timer)return pause()
    const from=Math.max(0,(day.rise??0)-30)
    const to=Math.min(day.length-1,(day.set??day.length)+45)
    const start=performance.now()
    play.innerHTML='<svg width="18" height="18" viewBox="0 0 20 20" stroke="currentColor" stroke-width="3"><path d="M6 3v14m8-14v14"/></svg>'
    play.setAttribute('aria-label','Pausar recorrido')
    function advance(now){
      const progress=Math.min(1,Math.max(0,(now-start)/15000))
      light(from+(to-from)*progress)
      if(progress===1)pause()
      else timer=requestAnimationFrame(advance)
    }
    timer=requestAnimationFrame(advance)
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
  return {
    close, setLighting, toggle:()=>box.hidden?open():close(true),
    get visible(){return !box.hidden},
    update(next) {
      const initial=!state
      state=next
      if(!box.isConnected)dock()
      setSite(state.unit?state.unit.solar:exampleEdit||sample)
      if(!trigger())close()
      else if(requested){requested=false;open()}
      else if (initial && state.unit?.solar) {
        active=true
        const now=Date.now()
        showDay(localTime(site.zone,now).date,0,now)
      } else button()
    }
  }
}
