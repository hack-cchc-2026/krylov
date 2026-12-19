import {rememberCover} from './site-header.js'
import {designBrief} from './design-brief.js'

const options = [...document.querySelectorAll('[data-style]')]
const rooms = [...document.querySelectorAll('[data-view]')]
const interiors = document.querySelector('.interiors')
const floorLink = document.querySelector('figcaption a')
const floor = document.querySelector('.furnished')
const visit = document.querySelector('.visit')
const where = document.querySelector('.where a')
const current = controls => controls.findIndex(button => button.getAttribute('aria-pressed') === 'true')
const selected = controls => controls[current(controls)]
const label = button => button.getAttribute('aria-label')

const piece = document.querySelector('.switch-piece')
let swapped = false
const cover = document.querySelector('.cover')
function remember(){
  const picture=interiors.querySelector('img.shown')
  if(picture)rememberCover(picture.getAttribute('src').split('/').pop().replace('.webp',''))
}
for(const entry of document.querySelectorAll('a[href^="/unidades.html"],a[href="/ventas.html"],a[href^="/?vista="]'))
  entry.addEventListener('click',remember)

const showUnits=designBrief(document.querySelector('#design'),{viewer:visit,remember})
async function savedPlans(){
  try {
    const response=await fetch('/api/properties/index',{cache:'no-store'})
    if(response.ok)showUnits(await response.json())
  }catch {
    // La demo sigue disponible cuando el índice local no responde.
  }
}
savedPlans()

// Conserva la toma visible hasta decodificar la siguiente. Al navegar rápido
// solo la última combinación puede reemplazarla, incluso desde caché.
function snapshot(style, room) {
  const look = style.dataset.style
  const view = room.dataset.view
  const living = view === 'living'
  const variant = living && swapped
  const key = living ? (variant ? 'swap-' : 'pilot-') + look : look + '-' + view
  const path = '/atelier/portada/' + key
  const known = interiors.querySelector('[src="'+path+'.webp"]')
  if (known) return known
  const picture = living ? new Image(3264,2040) : new Image(2088,1392)
  picture.setAttribute('aria-hidden','true')
  picture.dataset.look = look
  picture.dataset.room = view
  const seats = (look === 'clay') !== variant ? 'tres' : 'dos'
  picture.alt = label(room)+' de Olivo 604 en estilo '+label(style)+(living?' con sofá de '+seats+' cuerpos':'')
  picture.sizes = interiors.querySelector('img').sizes
  picture.srcset = path+'-sm.webp '+(living?1616:1062)+'w, '+path+'.webp '+picture.width+'w'
  picture.src = path+'.webp'
  interiors.append(picture)
  return picture
}

// El recorrido y la planta conservan la misma propuesta.
function preferences() {
  const style = selected(options).dataset.style
  return (style==='natural'?'':'&estilo='+style) + (swapped?'&sofa=alternativo':'')
}
function linkViews() {
  const room = selected(rooms).dataset.view
  const view = room==='living'?'piloto':room
  const query = preferences()
  where.href = visit.href = '/?vista=3d&ambiente='+view+query
  tryLayout.href = '/?vista=3d&ambiente=ventana'+query+(layout==='empty'?'&vacio=1':'')
  floorLink.href = '/?vista=planta'+query
  const button = selected(options)
  const style = button.dataset.style
  const variant = (style==='natural'?'':'-'+style)+(swapped?'-swap':'')
  const source = '/atelier/portada/furnished'+variant+'.webp'
  if (floor.getAttribute('src')!==source) floor.src = source
  floor.alt = 'La misma planta amoblada en estilo '+label(button)
}

let latest
function showInterior() {
  const room = selected(rooms)
  const style = selected(options)
  const living = room.dataset.view==='living'
  const place = (room.dataset.view==='kitchen'?'la ':'el ')+label(room).toLowerCase()
  document.querySelector('.name b').textContent = label(style)
  where.querySelector('span').textContent = label(room)
  where.setAttribute('aria-label','Recorrer '+place+' de Olivo 604 en 3D')
  linkViews()
  arrange(layout)
  piece.hidden = !living
  piece.toggleAttribute('data-active',swapped)
  const size = (style.dataset.style==='clay') !== swapped ? '185' : '190'
  piece.setAttribute('aria-label',(swapped?'Volver al sofá original':'Cambiar sofá')+' · Ancho actual '+size+' cm')
  piece.lastElementChild.textContent = swapped ? 'Volver al original' : 'Cambiar sofá'
  const next = latest = snapshot(style,room)
  function display() {
    if (latest!==next) return
    if (!next.naturalWidth) {
      piece.hidden = true
      next.remove()
      cover.querySelector('.name b').textContent = label(style)+' · Imagen no disponible'
      return
    }
    for (const picture of interiors.querySelectorAll('img')) {
      picture.setAttribute('aria-hidden',String(picture!==next))
      picture.classList.toggle('shown',picture===next)
    }
  }
  if (next.complete) display()
  else {
    next.onload = () => next.decode().then(display,display)
    next.onerror = display
  }
}

piece.onclick = () => {
  swapped = !swapped
  showInterior()
}
function select(controls, index, focus = false) {
  const choice = controls[(index+controls.length)%controls.length]
  if (focus) choice.focus({preventScroll:true})
  if (controls===layoutsList) return chooseLayout(choice.dataset.layout)
  if (controls===options && choice!==selected(options)) swapped = false
  for (const item of controls) item.setAttribute('aria-pressed', String(item===choice))
  showInterior()
}

// El antes y el después conservan el mismo encuadre.
const layouts = {
  empty: 'Departamento sin muebles',
  baseline: 'Living y comedor amoblados junto al ventanal',
}
const example = document.querySelector('.example')
const response = document.querySelector('.answer')
const tryLayout = document.querySelector('.walkthrough')
const layoutsList = [...document.querySelectorAll('[data-layout]')]
let layout = 'baseline', layoutIndex = 0
async function arrange(key) {
  const request = ++layoutIndex
  const style = selected(options).dataset.style
  const description = layouts[key]
  const variant = key==='empty'||(style==='natural' && !swapped)?'':(swapped?'-swap-':'-pilot-')+style
  const src = '/atelier/portada/'+key+variant+'.webp'
  let image = example.querySelector('[src="'+src+'"]')
  if (!image) {
    image = new Image(1616,1010)
    image.alt = description
    image.style.opacity = 0
    image.setAttribute('aria-hidden','true')
    image.src = src
    example.append(image)
  }
  try { await image.decode() } catch {
    if(layoutIndex===request) response.textContent='No se pudo cargar la imagen. Vuelve a elegir una distribución.'
    return
  }
  if (layoutIndex!==request) return
  layout = key
  for (const img of example.querySelectorAll('img')) {
    img.style.opacity = img===image ? 1 : 0
    img.setAttribute('aria-hidden',String(img!==image))
  }
  for (const button of layoutsList) button.setAttribute('aria-pressed',String(button.dataset.layout===key))
  response.textContent = ''
  linkViews()
}
for (const controls of [options, rooms, layoutsList]) {
  controls.forEach((button, index) => {
    button.onclick = () => select(controls,index)
    button.onkeydown = event => {
      const next = {ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:controls.length-1}
      if (!Object.hasOwn(next,event.key)) return
      event.preventDefault()
      select(controls,next[event.key],true)
    }
  })
}
for (const button of document.querySelectorAll('[data-step]')) {
  button.onclick = () => select(rooms,current(rooms)+Number(button.dataset.step))
}

// Deslizar sobre la foto cambia de habitación. El gesto vertical conserva el desplazamiento.
let touch
cover.addEventListener('touchstart', event => {
  touch = event.touches.length===1 && !event.target.closest('a,button') ? event.touches[0] : null
},{passive:true})
cover.addEventListener('touchend', event => {
  if (!touch) return
  const dx = event.changedTouches[0].clientX - touch.clientX
  const dy = event.changedTouches[0].clientY - touch.clientY
  if (Math.abs(dx)>55 && Math.abs(dx)>Math.abs(dy)*1.6) select(rooms,current(rooms)+(dx<0?1:-1))
  touch = null
},{passive:true})
cover.addEventListener('touchcancel',()=>{touch=null},{passive:true})

const slider = document.querySelector('#cut')
const stops = document.querySelectorAll('[data-stop]')
function reveal(value) {
  slider.value = value
  slider.parentElement.style.setProperty('--cut',value+'%')
  slider.setAttribute('aria-valuetext',value+' % sin muebles, '+(100-value)+' % amoblado')
  for (const button of stops) button.setAttribute('aria-pressed',String(button.dataset.stop===String(value)))
}
slider.oninput = () => reveal(slider.value)
for (const button of stops) button.onclick = () => reveal(slider.value===button.dataset.stop?50:button.dataset.stop)
reveal(slider.value)

// Esta toma de Olivo 604 se renderizó con la animación de la propuesta.
// Se descarga cuando el visitante llega a la demostración, sin abrir WebGL.
const clip = example.querySelector('video')
const playback = example.querySelector('.play-build')
const slow = matchMedia('(prefers-reduced-motion: reduce)')
let auto = !slow.matches && !navigator.connection?.saveData
let resume = false
function transport(text,playing=false) {
  playback.setAttribute('aria-label',text)
  playback.querySelector('span').textContent=text
  playback.querySelector('path').setAttribute('d',playing?'M8 5v14M16 5v14':'M7 4 19 12 7 20Z')
}
function chooseLayout(mode) {
  auto = resume = false
  clip.pause()
  example.classList.remove('watching')
  transport('Ver armado')
  arrange(mode)
}
function finishClip() {
  example.classList.remove('watching')
  transport('Repetir armado')
}
async function playClip() {
  if (!clip.hasAttribute('src')) clip.src='/atelier/portada/armado.mp4'
  clip.muted=true
  if (!example.classList.contains('watching')) clip.currentTime=0
  example.classList.add('watching')
  try {
    await clip.play()
    if (layout==='empty') arrange('baseline')
    transport('Pausar',true)
  } catch (error) {
    if(error.name!=='AbortError')finishClip()
  }
}
clip.onended=finishClip
clip.onerror=()=>{finishClip();playback.hidden=true}
playback.onclick=()=>{
  auto = resume = false
  if(clip.paused)playClip()
  else {clip.pause();transport('Continuar')}
}
new IntersectionObserver(([entry])=>{
  if(entry.intersectionRatio>=.45){
    if((auto && !slow.matches) || resume){
      auto=resume=false
      playClip()
    }
  }else if(!entry.isIntersecting && !clip.paused){
    resume=true
    clip.pause()
  }
},{threshold:[0,.45]}).observe(example)
slow.addEventListener('change',()=>{ if(slow.matches) chooseLayout(layout) })
