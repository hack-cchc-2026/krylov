import { roomNames } from '../room-program.js'
import { spaces,inSpace,kitchenReserves } from '../room-space.js'
import { roomShot } from '../plan-tour.js'
import { bathrooms,bathroomReserves } from '../bath-fixtures.js'
export { frameObject } from './framing.js'

export { zoomLevels } from '../plan-tour.js'

const standard={
  inside:['Living','sofa'],living:['Comedor','dining'],kitchen:['Cocina','fridge'],bedroom:['Dormitorio','bed'],
}
const inRoom=(room,x,z,margin=0)=>inSpace(room,x,z,2*margin,2*margin)

// La numeración sigue la prioridad del mismo programa que asigna las
// camas. El escritorio conserva una toma propia aunque comparta recinto.
function destinations(state) {
  const {unit,placements=[]}=state
  const plan=unit?.geometry
  const {rooms,primary}=plan ? spaces(plan) : {rooms:[]}
  const desk=placements.find(p=>p.kind==='desk')
  const workspace=desk && rooms.find(room=>inRoom(room,desk.x,desk.z))
  const result=[]
  if (desk && (!plan || workspace)) result.push({id:'workspace',label:'Escritorio',room:workspace,desk})
  if (!plan) return result

  const bedrooms=rooms.filter(r=>r.type==='bedroom')
  const main=rooms[primary]
  const baths=rooms.filter(r=>r.type==='bathroom')
  bedrooms.sort((a,b)=>Number(b===main)-Number(a===main) || (a.id ?? '').localeCompare(b.id ?? ''))
  rooms.forEach((room,index)=>{
    const number=bedrooms.indexOf(room)+1
    if (number===1) return
    const named=plan.program?.labels?.some(r=>r.id===room.id) || plan.program?.bathrooms!=null
    if(named && ['kitchen','living','dining','studio'].includes(room.type))return
    // Un baño se reconoce por su tipo aunque el programa no lo nombre. El
    // identificador sigue la posición del recinto para conservar los destinos.
    const label=room.type==='bathroom' ? roomNames.bathroom+(baths.length>1 ? ' '+(baths.indexOf(room)+1) : '') :
      named ? roomNames[room.type] : 'Recinto '+(index+1)
    const view=number>1
      ? {id:'bedroom'+number,label:'Dormitorio '+number}
      : {id:'room'+(index+1),label}
    // En un baño equipado, la toma mira al lavamanos desde la puerta.
    const subject=placements.find(p=>p.kind==='bed' && inRoom(room,p.x,p.z)) ||
      (room.type==='bathroom' ? bathrooms(plan).find(b=>b.room.id===room.id)?.fixtures.find(f=>f.kind==='basin') : undefined)
    result.push({...view,room,subject,desk:room===workspace && !subject ? desk : undefined})
  })
  return result
}

export function roomViews(state) {
  return destinations(state).map(({id,label})=>({id,label}))
}

// La barra sigue al visitante cuando entra desde la planta o cruza un umbral.
// Un paso estrecho conserva la última habitación hasta que entre en la siguiente.
export function roomAt(state,x,z) {
  const plan=state.unit?.geometry
  if(!plan)return x<-.8 ? z<-.54?'bathroom':'bedroom' : z< -1.4?'kitchen':'inside'
  const room=spaces(plan).rooms.find(r=>inRoom(r,x,z))
  if(!room)return
  if(room.type==='living' || room.type==='studio')return 'inside'
  if(room.type==='kitchen')return 'kitchen'
  if(room.type==='dining')return 'living'
  const extra=destinations(state).find(v=>v.room && inRoom(v.room,x,z) && v.id!=='workspace')
  return extra?.id || 'bedroom'
}

// Usar las reservas del visor para conservar espacio incluso al comparar
// variantes de distinto tamaño o al sustituir una pieza por una propia.
function clearances(state) {
  const models=[...(state.catalog ?? []),...(state.settings?.customItems ?? [])]
  const list=(state.placements || []).map(place=>{
    const sku=place.sku ?? state.settings?.choices?.[place.kind]
    const current=place.id && models.find(item=>item.sku===sku)
    if(current)return {place,item:current}
    const items=models.filter(item=>item.kind===place.kind)
    const [width=0,depth=0]=state.limits?.[place.kind] || []
    return {place,item:{kind:place.kind,
      width:Math.max(width,...items.map(item=>item.width || 0)),
      depth:Math.max(depth,...items.map(item=>item.depth || 0)),
      height:Math.max(0,...items.map(item=>item.height || 0)),
    }}
  })
  list.push(...kitchenReserves(state.kitchen))
  // Los artefactos sanitarios son fijos: ocupan espacio aunque no se coticen.
  if(state.unit?.geometry)list.push(...bathroomReserves(state.unit.geometry))
  return list
}

export function frameRoom(scene,state,id,zoom=1) {
  if (!Number.isFinite(zoom) || zoom<=0) return
  const plan=state.unit?.geometry
  let destination
  if (plan && Object.hasOwn(standard,id)) {
    const [label,kind]=standard[id]
    const {rooms,primary}=spaces(plan)
    const main=id==='bedroom' && rooms[primary]
    const subject=(id==='kitchen' && state.kitchen) ||
      state.placements?.find(p=>p.kind===kind && (!main || inRoom(main,p.x,p.z)))
    const type={inside:'living',living:'dining',kitchen:'kitchen',bedroom:'bedroom'}[id]
    const room=subject ? rooms.find(room=>inRoom(room,subject.x,subject.z)) :
      main || rooms.find(r=>r.type===type) ||
      rooms.find(r=>r.type==='studio' || id!=='bedroom' && r.type==='living')
    if (!room) return
    destination={id,label,room,subject}
  } else {
    destination=destinations(state).find(view=>view.id===id)
    if (!destination) return
  }
  if (!plan) {
    scene.focus('desk')
    return destination.label
  }
  // Si el mueble está pegado al muro, el centro del recinto sigue siendo
  // un objetivo válido. Se aplican las mismas comprobaciones de espacio.
  const obstacles=clearances(state)
  const photos=scene.photoEntries?.() ?? [scene.photoModel?.()]
  for(const item of [...photos,scene.plantReserve?.()])if(item)obstacles.push(item)
  let pose=roomShot(plan,state.placements,destination,zoom,obstacles)
  if (!pose && id!=='workspace' && (destination.desk || destination.subject))
    pose=roomShot(plan,state.placements,{id,room:destination.room},zoom,obstacles)
  if (!pose) return
  // El modo interior conserva el desplazamiento y el zoom nativos del visor.
  scene.move(Object.hasOwn(standard,id)?id:'inside',pose)
  return destination.label
}
