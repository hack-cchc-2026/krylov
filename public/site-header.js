import {salesEnabled} from './ui.js'

function connectHeader() {
  const header=document.querySelector('.site-header')
  if(!header)return
  const prefix=header.closest('.cover')?'':'/inicio.html'
  header.innerHTML=`<a href="${prefix}#inicio" class="wordmark" aria-label="HABITA, inicio">
      <svg aria-hidden="true" viewBox="0 0 31 30"><path fill="currentColor" stroke="none" d="M1 9 6 6v19l-5 3zm8-5L14 1v12l4-2V5l5 3v18l-5-3v-7l-4 2v8l-5 3zm17 6 4 2v17l-4-2z"/></svg>HABITA
    </a>
    <nav aria-label="Navegación principal" id="roles">
      <a href="${prefix}#personalizar">Cómo funciona</a>
      ${salesEnabled?`<a href="/ventas.html"${location.pathname==='/ventas.html'?' aria-current="page"':''}>Sala de ventas</a>`:''}
      <a class="visit" href="/?vista=3d&amp;ambiente=piloto">Ver demo 3D</a>
    </nav>
    <a class="start-plan" href="${prefix}#empezar">Subir plano <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 19 19 5M5 5h14v14"/></svg></a>
    <button class="toggle" type="button" aria-expanded="false" aria-controls="roles" aria-label="Abrir menú"><span></span><span></span></button>`
  const toggle=header.querySelector('.toggle')
  const nav=header.querySelector('nav')
  function menu(open) {
    toggle.setAttribute('aria-expanded',String(open))
    toggle.setAttribute('aria-label',open?'Cerrar menú':'Abrir menú')
    nav.classList.toggle('open',open)
  }
  toggle.onclick = () => {
    menu(!nav.classList.contains('open'))
    if (nav.classList.contains('open')) nav.querySelector('a').focus({preventScroll:true})
  }
  document.addEventListener('click',event=>{
    if (nav.classList.contains('open') && !toggle.contains(event.target)) menu(false)
  })
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && nav.classList.contains('open')) {
      menu(false)
      toggle.focus({preventScroll:true})
    }
  })
  document.addEventListener('focusin',event=>{
    if (!nav.contains(event.target) && !toggle.contains(event.target)) menu(false)
  })
  matchMedia('(min-width: 721px)').addEventListener('change',()=>menu(false))
}
if (typeof document!=='undefined') connectHeader()

// Se guarda solo el nombre de la toma elegida en esta pestaña. No se
// alteran el estilo ni los datos de las unidades guardadas.
export function rememberCover(name) {
  try { sessionStorage.setItem('habita.cover',name) } catch {}
}

export function libraryCover() {
  let key
  try { key=sessionStorage.getItem('habita.cover') } catch {}
  if (!/^(?:(pilot|swap)-(natural|clay|olive)|(natural|clay|olive)-(bedroom|kitchen))$/.test(key)) key='pilot-natural'
  const [first,second]=key.split('-')
  const living=first==='pilot' || first==='swap'
  const style=living?second:first
  const rooms=[['Living',living?key:'pilot-'+style],['Dormitorio',style+'-bedroom'],['Cocina',style+'-kitchen']]
  const src='/atelier/portada/'+key
  const image=`<img class="library-image" alt="" src="${src}.webp" fetchpriority="high" sizes="100vw"
    srcset="${src}-sm.webp ${living?1616:1062}w, ${src}.webp ${living?3264:2088}w">`
  return {image,style,rooms,position:rooms.findIndex(([,file])=>file===key)}
}
