// Maqueta axonométrica para inspeccionar la numeración de cada nivel.
// Las fachadas son ilustrativas. Los pisos y sus unidades provienen del lote.
import {icon} from './ui.js'

const repeat=(n,build)=>Array.from({length:n},(_,i)=>build(i)).join('')
const paint=(x,y,w,h,color,extra='')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}" ${extra}/>`
const path=(d,fill,extra='')=>`<path d="${d}" fill="${fill}" ${extra}/>`
const use=(id,x=0,y=0)=>`<use href="#${id}" x="${x}" y="${y}"/>`
const front='matrix(1 .245 0 1 0 0)'
const side='matrix(1 -.48 0 1 220 53.9)'
const roof='matrix(1 .245 1 -.48 0 0)'

function tree() {
  // Copas con un patrón repetible, iluminadas desde arriba a la izquierda.
  const leaf=(i)=>{
    const a=i*2.39996,r=Math.sqrt(i/90),x=18*r*Math.cos(a),y=23*r*Math.sin(a)
    const color=['#4d5a46','#667156','#859265','#a1a574','#bdba86'][Math.max(0,Math.min(4,Math.round(2-(x+y)/13+Math.sin(i)*.95)))]
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(5.8-i/26).toFixed(1)}" fill="${color}"/>`
  }
  return `<g id="tree">
    <ellipse cx="10" cy="39" rx="24" ry="6" fill="#5e5747" opacity=".30" filter="url(#soft-shadow)"/>
    ${path('M-1 39L-1 26l-9 -13L0 23L7 8L1 26L1 39Z','#6e624c')}${repeat(90,leaf)}
    </g>`
}

function definitions(){
  return `<defs>
    <filter id="soft-shadow" x="-100%" y="-150%" width="300%" height="400%"><feGaussianBlur stdDeviation="4"/></filter>
    <linearGradient id="glazing" x2=".4" y2="1">
      <stop stop-color="#313e3a"/><stop offset=".7" stop-color="#75817a"/><stop offset="1" stop-color="#a7a89a"/>
    </linearGradient>
    <linearGradient id="wall-shadow" x2="0" y2="1">
      <stop stop-color="#30291a" stop-opacity=".36"/><stop offset="1" stop-color="#30291a" stop-opacity="0"/>
    </linearGradient>
    <pattern id="slats" width="2.4" height="1" patternUnits="userSpaceOnUse">
      ${paint(0,0,2.4,1,'#815a3b')}${paint(0,0,1.5,1,'#d9ac7a')}
    </pattern>
    <pattern id="roofing" width="11" height="11" patternUnits="userSpaceOnUse">
      ${paint(0,0,11,11,'#dbd3c3')}${path('M0 11V0H11v.4H.4V11Z','#c5bcac')}
    </pattern>
    <g id="balcony">
      ${paint(0,0,55,30,'#b8ac99')}${paint(1,2,53,27,'url(#glazing)')}
      ${paint(2,3,8,24,'#cab99f','opacity=".72"')}${paint(39,3,5,24,'#eee0cb','opacity=".52"')}
      ${path('M1 2H31L15 28H1Z','#ffffff18')}
      ${repeat(5,i=>paint(i*13+1,1,1.3,28,'#444844'))}
      ${paint(0,0,55,13,'url(#wall-shadow)')}${paint(0,0,3,30,'#f6f0df')}
    </g>
    <g id="plant">
      ${repeat(10,i=>`<circle cx="${i*1.75}" cy="${Math.sin(i*2)}" r="${2.8+Math.cos(i)}" fill="${['#51593e','#727847','#a6a55d'][i%3]}"/>`)}
      ${paint(-2,1,20,5,'#e1d6c1')}${paint(-2,5,20,1,'#8f806a')}
    </g>
    ${tree()}
  </defs>`
}

function level(index,qty){
  // Los módulos tienen un ancho mínimo para conservar la legibilidad de las ventanas.
  const bays=Math.max(2,Math.min(6,qty))
  const span=220/bays
  const fins=index%2?[6,127]:[73,190]
  return `
    <g transform="${front}">
      ${paint(0,0,220,34,'#faf0db')}
      <g transform="scale(${4/bays} 1)">${repeat(bays,i=>use('balcony',i*55))}</g>
      ${paint(0,0,220,3,'#fff5de')}
      ${paint(0,26,220,6,'#e7d9bf')}
      ${paint(0,26,220,5,'url(#wall-shadow)')}
      ${use('plant',index%2?63:165,21)}
      ${paint(0,19,220,12,'#e1e2da','opacity=".33"')}
      ${repeat(2*bays+1,i=>paint(i*span/2,18,.75,12,'#4e5349'))}
      ${paint(0,18,220,1,'#4c5048')}
      ${fins.map(x=>paint(x,0,19,31,'url(#slats)')).join('')}
      ${paint(0,30,220,4,'#fff5e5')}${paint(0,33,220,1,'#d8c9b1')}
    </g>
    <g transform="${side}">
      ${paint(0,0,102,34,'#c2b8a6')}${paint(0,0,102,13,'url(#wall-shadow)')}
      ${[1,43,70].map(x=>`${paint(x,0,22,27,'#394542')}${paint(x+2,1,9,25,'url(#glazing)')}${paint(x+12,1,9,25,'url(#glazing)')}`).join('')}
      ${paint(30,0,6,34,'#988978')}${paint(30,0,1,34,'#dfd3bf')}
      ${paint(0,18,24,13,'#a0a69c','opacity=".5"')}${paint(0,18,24,1,'#3c3f39')}
      ${paint(0,30,102,4,'#b8ac99')}${paint(0,0,102,34,'#3f392e','opacity=".18"')}
    </g>
    <g class="level-tint">
      <g transform="${front}">${paint(0,0,220,34,'#c86632','opacity=".53"')}${paint(0,30,220,4,'#c46131')}${paint(0,0,220,3,'#ed986a')}</g>
      <g transform="${side}">${paint(0,0,102,34,'#ae4c25','opacity=".5"')}${paint(0,30,102,4,'#9c4823')}${paint(0,0,102,3,'#b76237')}</g>
    </g>`
}

function crown(){
  return `<g transform="${roof}">
    ${paint(0,0,220,102,'#fff6e3')}${paint(3,3,214,96,'url(#roofing)')}
    ${path('M3 3L11 14H217V3Z','#bcb3a2')}${path('M3 3H217V9H3Z','#9f9585')}
    ${path('M4 3L11 9V99H4Z','#eae0cc')}${paint(34,23,124,45,'#554836','opacity=".17" filter="url(#soft-shadow)"')}
    ${paint(56,24,87,41,'#b3a995')}
  </g>
  <g transform="translate(75 3)">
    <g transform="${front}">${paint(0,0,70,14,'#fbf0d8')}${paint(2,1,26,13,'url(#slats)')}${paint(53,2,9,12,'#817968')}</g>
    ${path('M70 17.15l39 -18.72v14l-39 18.72Z','#a39681')}
    <g transform="${roof}">${paint(0,0,70,39,'#fff7e4')}${paint(2,2,66,35,'#e3dcca')}</g>
  </g>`
}

function ground() {
  return `<g transform="${roof}">
    <path d="M-140 -38H440 M-140 -52H440 M-140 -85H440 M-35 -180V280 M275 -180V280 M285 -180V280" stroke="#c4bdad" stroke-width=".9" fill="none"/>
    ${paint(-24,-27,287,155,'#dcd6c6')}${paint(-21,-24,280,149,'#e4dfd0')}
    ${path('M-18 0 H245 V122 H-18 Z','#d5d4b8')}
    ${paint(-25,-25,70,26,'#c8c7ad')}${paint(174,-25,86,32,'#cdcfb7')}
    ${repeat(4,i=>paint(76,-26+i*6,59,5,'#f9f3e5'))}
    ${path('M0 0H220L352 80V182H138L0 102Z','#6e6651','opacity=".18" filter="url(#soft-shadow)"')}
    ${paint(0,-3,225,112,'#473722','opacity=".6" filter="url(#soft-shadow)"')}
  </g>
  <g transform="translate(333 -49) scale(1.04)">${use('tree')}</g>`
}

export function facade(floors,selected) {
  const height=floors.length*34
  const groundY=height+70
  const sections=floors.map(([floor,units],index)=>{
    const levelY=-34*(index+1)
    return `<g class="level" data-level="${floor}" transform="translate(0 ${levelY})" ${floor===selected?'data-active':''}>
      ${paint(-84,0,84,34,'transparent')}
      ${level(index,units.length)}
      <path d="M-42 17H-6" stroke="currentColor" opacity=".56"/>
      <circle cx="-6" cy="17" r="2" fill="currentColor"/>
      <text x="-51" y="21" fill="currentColor" text-anchor="end">${String(floor).padStart(2,'0')}</text>
    </g>`
  }).join('')
  return `<svg class="model" viewBox="-93 0 481 ${groundY+105}" aria-hidden="true">
    ${definitions()}<g transform="translate(0 ${groundY})">
    ${ground()}${sections}<g class="crown" transform="translate(0 ${-height})">${crown()}</g>
    <g transform="translate(14 -19) scale(.79)" pointer-events="none">${use('tree')}</g>
    <g transform="translate(38 1) scale(.54)" pointer-events="none">${use('tree')}</g>
    <g transform="translate(193 29) scale(.86)" pointer-events="none">${use('tree')}</g>
    <g transform="translate(246 21) scale(.64)" pointer-events="none">${use('tree')}</g>
    </g></svg>`
}

// En «Unidades» la misma fachada filtra los departamentos de la tabla.
// El selector de piso ofrece la alternativa por teclado y todos los niveles.
export function levelMap(rows) {
  const floors=[...Map.groupBy(rows,u=>u.floor)].sort(([a],[b])=>a-b)
  return (target,selected)=>{
    const index=selected===''?-1:floors.findIndex(([f])=>f===Number(selected))
    const first=Math.max(0,Math.min(index<0?floors.length-10:index-5,floors.length-10))
    if(target.dataset.first!==String(first)) {
      target.dataset.first=first
      target.innerHTML=facade(floors.slice(first,first+10))
    }
    for(const level of target.querySelectorAll('[data-level]'))
      level.toggleAttribute('data-active',level.dataset.level===selected)
  }
}

// El selector sigue funcionando en lotes de más de 10 pisos. En esos casos
// mostramos diez niveles a la vez y permitimos saltar a cualquier otro.
export function building(target,rows,title,district) {
  const levels=Map.groupBy(rows,u=>Number(u.floor))
  if(!rows.length || [...levels.keys()].some(f=>!Number.isInteger(f) || f< -10 || f>200)) {
    target.innerHTML='<div class="no-building">'+icon('layers')+'<p>'+(!rows.length?'Ingresa los pisos y las unidades para ver la distribución.':'Revisa los pisos en tu archivo.')+'</p></div>'
    return
  }
  const floors=[...levels].sort(([a],[b])=>a-b)
  const prior=target.querySelector('.graphic')
  const old=prior?.dataset.floor
  let index=old && prior.dataset.follow!=='true' ? floors.findIndex(([f])=>String(f)===old):-1
  if(index<0)index=floors.length-1
  const key=floors.map(([floor,units])=>floor+'x'+units.length).join()
  if(prior?.dataset.key!==key)target.innerHTML=`<div class="graphic" data-key="${key}">
    <div class="mast"><h2></h2><p></p></div>
    <div class="tower"></div>
    <div class="tally"><div>
      <div class="level-choice"><b></b>${floors.length===1?'':icon('chevron')+
        '<select aria-label="Ver piso">'+floors.map(([n],i)=>`<option value="${i}">Piso ${n}</option>`).join('')+'</select>'}</div>
      <span aria-live="polite"></span></div>
      <div class="arrows">${['anterior','siguiente'].map((dir,i)=>`<button type="button" aria-label="Piso ${dir}" data-step="${i?1:-1}">${icon('chevron')}</button>`).join('')}</div>
    </div></div>`
  const box=target.querySelector('.graphic')
  const stage=box.querySelector('.tower')
  box.querySelector('h2').textContent=title || (rows.length===1?'1 unidad':rows.length+' unidades')
  box.querySelector('h2').title=title || ''
  box.querySelector('.mast p').textContent=[district,floors.length+(floors.length===1?' piso':' pisos'),title?rows.length+(rows.length===1?' unidad':' unidades'):''].filter(Boolean).join(' · ')
  function focusLevel(position) {
    index=Math.min(Math.max(0,position),floors.length-1)
    const [floor,units]=floors[index]
    box.dataset.floor=floor
    box.dataset.follow=index===floors.length-1
    const first=Math.max(0,Math.min(index-5,floors.length-10))
    if(stage.dataset.first!==String(first)) {
      stage.dataset.first=first
      stage.innerHTML=facade(floors.slice(first,first+10),floor)
    }
    for(const el of stage.querySelectorAll('[data-level]')) el.toggleAttribute('data-active',Number(el.dataset.level)===floor)
    box.querySelector('.arrows').hidden=floors.length===1
    box.querySelector('[data-step="-1"]').disabled=index===0
    box.querySelector('[data-step="1"]').disabled=index===floors.length-1
    const limit=units[0].unit.length>6?1:units[0].unit.length>3?4:5
    const codes=units.slice(0,limit).map(u=>u.unit)
    const series=units.every((u,i)=>u.unit===String(floor*100+1+i))
    let detail=codes.join(' · ')
    if(units.length>limit)detail=series?units[0].unit+' a '+units.at(-1).unit+' · '+units.length+' unidades':detail+' · +'+(units.length-limit)
    box.querySelector('.tally b').textContent='Piso '+floor
    const result=box.querySelector('.tally span')
    if(result.textContent!==detail)result.textContent=detail
    const selector=box.querySelector('select')
    if(selector){
      selector.value=index
      selector.onchange=()=>focusLevel(Number(selector.value))
    }
  }
  box.onclick=e=>{
    const step=e.target.closest('button[data-step]')
    if(step)focusLevel(index+Number(step.dataset.step))
    const level=e.target.closest('[data-level]')
    if(level)focusLevel(floors.findIndex(([f])=>f===Number(level.dataset.level)))
  }
  focusLevel(index)
}
