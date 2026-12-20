import {rememberCover} from './site-header.js'
import {pilotId,tourId,salesEnabled} from './ui.js'

const cover=document.querySelector('.cover')
// El plano de ejemplo ya está amoblado en la sala temporal. Abrirlo no crea otra unidad.
const exampleLink=document.querySelector('.plan-example')
if(tourId)exampleLink.href='/?s='+encodeURIComponent(tourId)+'&vista=planta&desde=inicio'
else if(salesEnabled)exampleLink.href+='&desde=inicio'
const visit=document.querySelector('.walkthrough')
if(pilotId)visit.href+='&s='+encodeURIComponent(pilotId)+'&desde=inicio'
else if(salesEnabled)visit.remove()
for(const entry of document.querySelectorAll('a:not([href^="#"])'))
  entry.addEventListener('click',()=>rememberCover('pilot-natural'))

const slow=matchMedia('(prefers-reduced-motion: reduce)')
const autoplay=()=>!slow.matches && !navigator.connection?.saveData
// El arrastre sigue al puntero sin interpolación. Al tocar un extremo,
// el plano se desliza suavemente hasta él o vuelve a la comparación.
const slider=document.querySelector('#cut')
const stops=document.querySelectorAll('[data-stop]')
const interior=visit.getAttribute('href')
function reveal(position,glide=false){
  slider.value=position
  const value=slider.value
  slider.parentElement.classList.toggle('gliding',glide)
  slider.parentElement.style.setProperty('--cut',value+'%')
  const percent=Math.round(slider.valueAsNumber)
  slider.setAttribute('aria-valuetext',percent+' % sin muebles, '+(100-percent)+' % amoblado')
  for(const stop of stops)stop.setAttribute('aria-pressed',String(stop.dataset.stop===value))
  const destination=interior+(value==='100'?'&vacio=1':'')
  if(visit.getAttribute('href')!==destination)visit.href=destination
}
slider.oninput=()=>reveal(slider.value)
// Precisión de una décima al arrastrar y un punto por pulsación con el teclado.
slider.onkeydown=event=>{
  const delta={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1}[event.key]
  if(!delta)return
  event.preventDefault()
  reveal(slider.valueAsNumber+delta)
}
for(const stop of stops)stop.onclick=()=>reveal(slider.value===stop.dataset.stop?slider.defaultValue:stop.dataset.stop,true)
reveal(slider.value)

// El video y la búsqueda comparten reloj, incluso al pausar o cambiar de pestaña.
const film=document.querySelector('#proposal-film')
const measures=document.querySelectorAll('.dimension')
const toggle=document.querySelector('.playback')
const cues=[...document.querySelectorAll('.cue')]
const full='/atelier/portada/propuesta-4k.mp4'
const compact='/atelier/portada/propuesta.mp4'
let visible=false, running=autoplay()
let activeCue=cues[0]

function syncFilm(t=film.currentTime) {
  const cue=cues.findLast(c=>Number(c.dataset.at)<=t)
  if(!cue)return
  // En pantallas estrechas, seguir el escritorio con el mismo reloj que
  // la cámara. La salida recorre el encuadre de entrada en sentido inverso.
  const approach=Math.max(0,Math.min(1,(t-8.35)/2.9,(19.95-t)/2.9))
  film.parentElement.style.setProperty('--office',approach*approach*(3-2*approach))
  for(const measure of measures){
    const start=measure.dataset.size==='home'?11.3:25.8
    measure.classList.toggle('measuring',t>=start && t<start+2)
  }
  if(cue!==activeCue) {
    activeCue.classList.remove('current')
    activeCue=cue
    cue.classList.add('current')
  }
  if(cue.classList.contains('search')){
    const elapsed=t-Number(cue.dataset.at)
    cue.querySelectorAll('li').forEach((row,i)=>row.classList.toggle('found',elapsed>=.35+.55*i))
  }
}
function playbackLabel() {
  const label=running?'Pausar animación':film.currentTime?'Continuar animación':'Reproducir animación'
  toggle.setAttribute('aria-label',label)
  cover.classList.toggle('rolling',!film.paused)
}
function playFilm() {
  if(!running || !visible || document.hidden)film.pause()
  else {
    if(!film.hasAttribute('src'))film.src=matchMedia('(max-width:720px)').matches?compact:full
    film.muted=true
    film.play().catch(error=>{
      if(error.name==='NotAllowedError'){
        running=false
        playbackLabel()
      }
    })
  }
  playbackLabel()
}
film.onplaying=()=>{
  cover.classList.add('screening')
  syncFilm()
  playbackLabel()
}
// Sincronizar con el cuadro presentado, también al buscar y al reiniciar el bucle.
if(film.requestVideoFrameCallback){
  function presented(_,frame){
    syncFilm(frame.mediaTime)
    film.requestVideoFrameCallback(presented)
  }
  film.requestVideoFrameCallback(presented)
}else {
  let nextFrame
  function follow(){
    syncFilm()
    if(!film.paused)nextFrame=requestAnimationFrame(follow)
  }
  film.onplay=()=>{
    cancelAnimationFrame(nextFrame)
    follow()
  }
}
film.onseeked=()=>syncFilm()
film.onpause=playbackLabel
film.onerror=()=>{
  if(film.getAttribute('src')===full){
    film.src=compact
    playFilm()
    return
  }
  running=false
  film.removeAttribute('src')
  film.load()
  toggle.hidden=true
  syncFilm()
}
toggle.onclick=()=>{
  running=!running
  playFilm()
}
new IntersectionObserver(([entry])=>{
  visible=entry.intersectionRatio>=.35
  playFilm()
},{threshold:[0,.35]}).observe(cover)
document.addEventListener('visibilitychange',playFilm)
slow.addEventListener('change',()=>{
  running=autoplay()
  playFilm()
})
