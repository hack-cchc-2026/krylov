import {floorTiles} from './plan-trace.js'
import {solarDay,sunAt} from './solar.js'

const turn=n=>(n%360+360)%360
const azimuths=['norte','nororiente','oriente','suroriente','sur','surponiente','poniente','norponiente']
export const direction=n=>azimuths[Math.round(turn(n)/45)%8]
export const angleText=n=>n.toLocaleString('es-CL',{maximumFractionDigits:2})+'°'
export const edgeNames=['arriba','a la derecha','abajo','a la izquierda']
export const bearingText=n=>['arriba','arriba a la derecha','a la derecha','abajo a la derecha','abajo','abajo a la izquierda','a la izquierda','arriba a la izquierda'][Math.round(turn(n)/45)%8]

// La terraza apunta hacia el exterior. Si está abajo y mira al oriente,
// el norte se dibuja a la derecha (180° del dibujo menos 90° geográficos).
export const facadeNorth=(edge,facing)=>turn(edge-facing)
export function readAngle(text) {
  if(!/^\d{1,3}([.,]\d{1,2})?$/.test(text.trim()))return null
  const number=Number(text.replace(',','.'))
  return number<=360?number%360:null
}

const shape=plan=>{
  const {width=8,depth=5.8}=plan||{}
  const scale=196/Math.hypot(width,depth)
  const w=width*scale,h=depth*scale
  const outline=plan?floorTiles(plan).map(([x,y,r,b])=>`M${x*scale} ${y*scale}H${r*scale}V${b*scale}H${x*scale}Z`).join(''):
    `M${-w/2} ${-h/2}h${w}v${h}h${-w}Z`
  const walls=plan?plan.walls.map(({x1,z1,x2,z2,thickness})=>
    `<path d="M${x1*scale} ${z1*scale}L${x2*scale} ${z2*scale}" stroke-width="${Math.max(2,thickness*scale)}"/>`).join(''):
    `<path d="${outline}" stroke-dasharray="6 4" stroke-width="2"/>`
  return {w,h,scale,outline,walls:`<g stroke="#24473d" stroke-linecap="square" fill="none">${walls}</g>`}
}

function edgeMark({w,h},edge) {
  const [length,depth]=edge%180?[h,w]:[w,h]
  return `<g data-edge-highlight="${edge}" transform="rotate(${edge}) translate(0 ${-depth/2-5})">
    <rect x="${-length*.43}" y="-3" width="${length*.86}" height="6" rx="3" fill="#bb5124"/>
    <path fill="#bb5124" d="M0 -17L-6 -8H6Z"/></g>`
}

function northMark(north,radius=127) {
  return `<g transform="rotate(${north}) translate(0 ${-radius})">
    <path d="M0 4L-8 25L0 21L8 25Z" fill="#b04821" stroke="#fffdf4" stroke-width="1.2"/>
    <circle fill="#a74321" stroke="#fffcf5" stroke-width="2" r="16"/>
    <text y="5" transform="rotate(${-north})" text-anchor="middle" fill="white" font-size="15" font-weight="700">N</text>
  </g>`
}

export function compassGraphic(plan,url) {
  const {walls,outline}=shape(plan)
  const ticks=Array.from({length:72},(_,k)=>`<path d="M0 -126v${k%9?3:9}" transform="rotate(${k*5})" stroke-width="${k%9?1:2}"/>`).join('')
  return `<svg aria-hidden="true" class="site-compass" viewBox="-150 -150 300 300">
    <circle r="127" fill="#fffefa" stroke="#d5d7ca"/>
    <g stroke="#8c9d8c">${ticks}</g>
    <g data-trace><path d="${outline}" fill="#e5ece3"/>${walls}</g>
    ${url?`<image data-sheet x="-100" y="-100" width="200" height="200" href="${url}" preserveAspectRatio="xMidYMid meet"/>`:''}
    <g data-mark></g></svg>`
}

export function markCompass(svg,plan,north,edge,showSheet) {
  const image=svg.querySelector('[data-sheet]')
  if(image)image.style.display=showSheet?'':'none'
  svg.querySelector('[data-trace]').style.display=showSheet?'none':''
  svg.querySelector('[data-mark]').innerHTML=(edge!=null?edgeMark(shape(plan),edge):'')+
    (north!=null?northMark(north):'')
}

export function solarMoments(site,date) {
  const day=solarDay(site,date)
  return [10,16].map(hour=>{
    const index=day.atClock(60*hour)
    return {clock:day.local(index).clock,...sunAt(site,day.stamp(index))}
  })
}

// Proyección paralela del borde superior de cada muro sobre el suelo.
// La máscara conserva patios y retranqueos. Se omite el entorno exterior.
export function shadowPath(plan,sun,scale=1) {
  if(!plan || sun.y<=0)return ''
  const length=scale*(plan.height||2.55)/sun.y
  const dx=-sun.x*length,dz=-sun.z*length
  return plan.walls.map(({x1,z1,x2,z2})=>{
    // Todos los polígonos llevan el mismo sentido para que las sombras
    // superpuestas formen una unión, sin restarse ni oscurecerse dos veces.
    if((x2-x1)*dz-(z2-z1)*dx<0)[x1,z1,x2,z2]=[x2,z2,x1,z1]
    return `M${scale*x1} ${scale*z1}L${scale*x2} ${scale*z2}l${dx} ${dz}L${scale*x1+dx} ${scale*z1+dz}Z`
  }).join('')
}

export function lightCard(plan,site,sun,index,edge) {
  const floor=shape(plan)
  const {walls,outline,scale}=floor
  const lit=sun.y>0
  const tone=index?'#cc5d24':'#d38a14'
  const label=lit?'Desde el '+direction(sun.azimuth):'Sol bajo el horizonte'
  const facing=lit && edge!=null?Math.cos((sun.bearing-edge)*Math.PI/180)>0:null
  const detail=facing==null?'':facing?'Sol de frente':'Sol al otro lado'
  const mask='solar-floor-'+index
  return `<figure class="solar-moment" data-moment="${index}" data-light="${lit}">
    <figcaption>${index?'Tarde':'Mañana'} <b>${sun.clock}</b></figcaption>
    <svg viewBox="-153 -150 306 300" role="img" aria-label="${label}. ${detail}">
      <defs><clipPath id="${mask}"><path d="${outline}"/></clipPath></defs>
      <circle r="127" fill="none" stroke="#24473d35" stroke-dasharray="3 4"/>
      ${lit?`<g transform="rotate(${sun.bearing})" fill="${tone}">
        <path d="M-9 -110L-80 80H80L9 -110Z" opacity=".09"/>
        <circle cy="-113" r="15" opacity=".2"/><circle cy="-113" r="9"/>
        <path d="M0 -96v15m-5-6 5 6 5-6" fill="none" stroke="${tone}" stroke-width="2.5"/>
      </g>`:''}
      <path d="${outline}" fill="${lit?index?'#f6c389':'#ffdd95':'#ced8d7'}"/>
      <path d="${shadowPath(plan,sun,scale)}" clip-path="url(#${mask})" fill="#586d69" opacity=".57"/>
      ${walls}${edge!=null?edgeMark(floor,edge):''}
      ${northMark(site.north,133)}
    </svg>
    <strong>${label}</strong>${detail?`<small>${detail}</small>`:''}
  </figure>`
}
