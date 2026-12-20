import {roomProgram,roomAt,roomNames,serviceSegments,pointOnSegment,validService} from './room-program.js'

const services={kitchen:'Frente de cocina',washer:'Lavadora',entrance:'Acceso'}
const labels={kitchen:'C',washer:'L',entrance:'A'}
const button=(id,text,pressed)=>`<button type="button" data-zone="${id}" aria-pressed="${pressed}">${text}</button>`
const area=r=>r.tiles.reduce((total,[x,z,a,b])=>total+(a-x)*(b-z),0)

// Al corregir un tabique solo se descartan las marcas que quedaron fuera,
// se fusionaron con otra etiqueta o ya no tienen un tramo donde apoyarse.
export function reconcileProgram(plan) {
  const program={...plan.program}
  if(program.labels) {
    const {rooms}=roomProgram({...plan,program:{}})
    const grouped=Map.groupBy(program.labels,p=>roomAt(rooms,p.x,p.z))
    program.labels=program.labels.filter(p=>{
      const room=roomAt(rooms,p.x,p.z)
      return room && grouped.get(room).length===1
    })
  }
  const {rooms}=roomProgram({...plan,program})
  for(const k of Object.keys(services))if(program[k] && !validService(program[k],serviceSegments(plan,rooms,k)))
    delete program[k]
  return program
}

function zoneDrawing(room,index,chosen,primary,width) {
  const name=primary?'Dorm. principal':roomNames[room.type]
  const font=Math.min(room.width/(name.length*.6+1),room.depth*.22,width*.036)
  const label=area(room).toLocaleString('es-CL',{maximumFractionDigits:1})+' m²'
  return `<g role="button" data-room="${index}" tabindex="0" aria-pressed="${chosen}" aria-label="${name} · ${label}">
    ${room.tiles.map(([x,z,a,b])=>`<rect x="${x}" y="${z}" width="${a-x}" height="${b-z}"/>`).join('')}
    <text font-size="${font}" text-anchor="middle" x="${room.x}" y="${room.z-font*.16}">${name}</text>
    <text font-size="${font*.77}" text-anchor="middle" x="${room.x}" y="${room.z+font*1.03}">${label}</text></g>`
}

function rail(segment,i) {
  const {a,b,d,angle,alongZ}=segment
  const offset=d+(angle===undefined?0:[0,90].includes(angle)?.14:-.14)
  const x=alongZ?offset:a,z=alongZ?a:offset
  return `<g data-segment="${i}" tabindex="0" role="button" aria-label="Tramo ${i+1} de ${(b-a).toFixed(2)} m">
    <line x1="${x}" y1="${z}" x2="${alongZ?offset:b}" y2="${alongZ?b:offset}"/>
    <rect fill="transparent" x="${alongZ?offset-.21:a}" y="${alongZ?a:offset-.21}"
      width="${alongZ?.42:b-a}" height="${alongZ?b-a:.42}"/></g>`
}

export function drawRooms(node,plan,state,background,commit) {
  const {rooms,primary}=roomProgram(plan)
  const {width:w,depth:h,program={}}=plan
  const {service}=state
  const index=rooms[state.index]?state.index:0
  const current=rooms[index]
  const marked=program.labels?.some(p=>p.id===current.id)
  const edges=service?serviceSegments(plan,rooms,service).filter(e=>!e.room || e.room===current):[]
  const radius=Math.max(w,h)*.024
  const frame=node.querySelector('.plan-frame')
  frame.innerHTML=`<svg class="room-map" role="group" aria-label="Asignar recintos y conexiones" viewBox="${-w/2} ${-h/2} ${w} ${h}">
    ${background}
    ${rooms.map((r,i)=>zoneDrawing(r,i,i===index,i===primary,w)).join('')}
    ${plan.walls.map(l=>`<line x1="${l.x1}" x2="${l.x2}" y1="${l.z1}" y2="${l.z2}" stroke-width="${l.thickness}"/>`).join('')}
    ${edges.map(rail).join('')}
    ${Object.keys(services).filter(k=>program[k]).map(k=>`<g class="room-pin" transform="translate(${program[k].x} ${program[k].z})">
      <title>${services[k]}</title><circle r="${radius}"/><text text-anchor="middle" y="${radius*.39}" font-size="${radius*1.2}">${labels[k]}</text></g>`).join('')}
  </svg>`
  const controls=node.querySelector('.room-controls')
  controls.innerHTML=`<div class="room-type">
    <select aria-label="Tipo de recinto">${Object.entries(roomNames).map(([key,name])=>
      `<option value="${key}" ${current.type===key?'selected':''}>${name}</option>`).join('')}</select>
    ${current.type==='bedroom'?button('primary','Principal',index===primary):''}
    ${marked?button('suggest','Volver a sugerir',false):'<small>Sugerido</small>'}</div>
    <div class="room-tools">${Object.entries(services).map(([key,name])=>
      button(key,(program[key]?'✓ ':'')+name,service===key)).join('')}
      ${program[service]?button('remove','Quitar marca',false):''}</div>`
  const status=node.querySelector('.plan-facts')
  const roomCount=rooms.filter(r=>r.type==='bedroom').length
  const mismatch=Number.isInteger(program.bedrooms) && program.bedrooms!==roomCount
  if(!status.textContent)status.textContent=service?
    (service==='entrance'?edges.length?'Marca la puerta de acceso resaltada.':'No se detectó una puerta exterior. Revisa los muros.':
    edges.length?'Toca el tramo resaltado donde va '+(service==='kitchen'?'la cocina.':'la conexión de la lavadora.'):
    service==='kitchen'?'Selecciona una cocina, estar o estudio y marca su muro.':'Elige otro recinto con muro disponible.'):
    mismatch?`Hay ${roomCount} dormitorios marcados de ${program.bedrooms} declarados. Revisa los recintos.`:
    'Elige un recinto para cambiar su uso. Marca la cocina, la conexión de lavado o el acceso.'
  const redraw=(change,focus)=>{
    commit(change)
    node.querySelector(focus)?.focus({preventScroll:true})
  }
  const pick=i=>{
    state.index=i
    redraw(null,'[data-room="'+i+'"]')
  }
  const svg=frame.querySelector('svg')
  const labelRoom=type=>{
    const {x,z,id}=current
    const labels=(program.labels??[]).filter(p=>p.id!==id)
    if(type)labels.push({x,z,type,id})
    return {...program,labels}
  }
  svg.onkeydown=e=>{
    if(e.key==='Enter' || e.key===' ') {
      e.preventDefault()
      e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}))
    }
  }
  svg.onclick=e=>{
    const target=e.target.closest('[data-room],[data-segment]')
    if(!target)return
    if(target.hasAttribute('data-room'))return pick(+target.dataset.room)
    const edge=edges[+target.dataset.segment]
    if(!edge)return
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse())
    const near=e.detail && service!=='entrance'?(edge.alongZ?p.y:p.x):undefined
    const point=pointOnSegment(edge,near)
    state.service=null
    // Fijar el uso antes de ubicar una cocina que antes era solo sugerida.
    const next=service==='kitchen'?labelRoom(current.type):{...program}
    redraw({program:{...next,[service]:point},message:'Se marcó '+({washer:'la conexión de lavado',kitchen:'el frente de cocina',entrance:'el acceso'})[service]+'.'},'[data-zone="'+service+'"]')
  }
  controls.querySelector('select').onchange=e=>{
    const type=e.target.value
    state.service=null
    redraw({program:labelRoom(type),primary:index===plan.primary && type!=='bedroom'?undefined:plan.primary},'.room-type select')
  }
  controls.onclick=e=>{
    const key=e.target.closest('[data-zone]')?.dataset.zone
    if(!key)return
    state.service=null
    if(key==='primary')return redraw({program:labelRoom('bedroom'),primary:index},'[data-zone="primary"]')
    if(key==='suggest')return redraw({program:labelRoom(null),primary:index===plan.primary?undefined:plan.primary},'.room-type select')
    if(key==='remove') {
      const next={...program}
      delete next[service]
      return redraw({program:next},'[data-zone="'+service+'"]')
    }
    state.service=key===service?null:key
    if(state.service) {
      const preferred=rooms.findIndex(r=>r.type===(key==='kitchen'?'kitchen':'laundry'))
      if(key==='kitchen' && !['kitchen','living','studio'].includes(current.type))
        state.index=preferred>=0?preferred:Math.max(0,rooms.findIndex(r=>['living','studio'].includes(r.type)))
      if(key==='washer' && preferred>=0)state.index=preferred
    }
    redraw(null,'[data-zone="'+key+'"]')
  }
}
