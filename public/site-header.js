import {icon} from './ui.js'

const mark=`<svg aria-hidden="true" viewBox="0 0 31 30"><path fill="currentColor" stroke="none" d="M1 9 6 6v19l-5 3zm8-5L14 1v12l4-2V5l5 3v18l-5-3v-7l-4 2v8l-5 3zm17 6 4 2v17l-4-2z"/></svg>`

// Cada pantalla tiene un único destino de regreso, incluso al abrir un enlace directo.
export function connectHeader() {
  const header=document.querySelector('.site-header')
  if(!header)return
  const cover=!!header.closest('.cover')
  const params=new URLSearchParams(location.search)
  const home='/inicio.html'
  const logo=`<a href="${cover?'#inicio':home}" class="wordmark" aria-label="HABITA, inicio">${mark}<span>HABITA</span></a>`
  if(cover){
    header.innerHTML=logo+`<nav aria-label="Navegación principal">
      <a class="learn" href="#personalizar">Cómo funciona</a>
      <a class="project-link" data-units href="/unidades.html">Mis proyectos ${icon('arrow')}</a>
    </nav>`
    return
  }

  const project=params.get('proyecto')
  const unit=params.get('unidad') || params.get('ampliar') || params.get('disenar')
  const loading=params.get('nuevo')==='proyecto'
  let back=home, label='Inicio'
  const valid=id=>/^[A-Z0-9]{8}$/.test(id ?? '')
  // Las propuestas de un edificio vuelven a la gestión de ese edificio.
  if(location.pathname==='/ventas.html' && valid(project)){
    back='/unidades.html?proyecto='+project+'&todos=1'
    label='Volver al proyecto'
  }else if(unit && params.get('desde')!=='lista' && valid(unit)){
    back='/unidades.html?proyecto='+unit+(params.has('ampliar')?'&todos=1':'')
    label='Volver al proyecto'
  }else if(project || unit || (loading && params.get('desde')!=='inicio')){
    back='/unidades.html'
    label='Mis proyectos'
  }
  const parent=`<a class="route-back" href="${back}">${icon('arrow')}${label}</a>`
  header.innerHTML=logo+parent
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
