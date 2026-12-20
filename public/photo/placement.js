import { floorShape, kitchenSite } from '../plan-architecture.js'
import { thresholds } from '../floor-shape.js'
import { plantReserve } from '../plan-decor.js'
import { bathroomReserves } from '../bath-fixtures.js'
import { spaces, inSpace as inRoom, boundsOf } from '../room-space.js'
import { unpackModel, validTransform } from './spec.js'
import { measureModel } from './model.js'
import { photoModels } from './collection.js'
import { validMove } from './furniture.js'
export { furnitureKey } from './furniture.js'

// En Olivo no hay plano trazado. Estos rectángulos excluyen los pasos,
// la cocina, el baño y las cortinas que reserva engine/space.js.
export const pilot = [
  {x:2.02, z:.66, width:3.5, depth:3.96},
  {x:-2.415, z:.685, width:2.65, depth:2.15},
]
export const isDoor=({out,a,b})=>!out || b-a<=1.1

// La ficha fija los ejes declarados. Los que falten se miden en la malla
// original, sin fiarse de la escala que envíe el navegador al guardar.
export function modelDimensions(model,originalSize) {
  const size={}
  for(const key of ['width','depth','height']) {
    const value=model.source ? model.source.dimensions?.[key] : model.transform?.[key]
    if(value==null)originalSize??=measureModel(unpackModel({...model,transform:null}))
    size[key]=value ?? Math.round(originalSize[key]*1000)/1000
  }
  return size
}

export function itemAt(state,p) {
  const selected=p.sku ?? state.settings?.choices?.[p.kind] ?? state.quote?.lines?.find(line=>line.kind===p.kind)?.sku
  return p.itemId ? state.settings?.customItems?.find(i=>i.id===p.itemId) :
    state.catalog?.find(i=>i.kind===p.kind && (!selected || selected===i.sku))
}

// Los ejes locales siguen el giro sobre Y de Three.js. La envolvente w,d
// permite descartar obstáculos lejanos y comprobar los límites del recinto.
function footprint(width,depth,angle) {
  const c=Math.cos(angle),s=Math.sin(angle)
  const axes=[{x:c,z:-s,half:width/2},{x:s,z:c,half:depth/2}]
  return {axes,w:width*Math.abs(c)+depth*Math.abs(s),d:width*Math.abs(s)+depth*Math.abs(c)}
}

// Una referencia externa respeta las reservas para las variantes de cada
// producto y la ropa de cama, tanto si se mueve la foto como la otra pieza.
function reservedSize(state,place,item) {
  const [w=0,d=0]=place.roomId && item ? [] : state.limits?.[place.kind] ?? []
  const bed=place.kind==='bed'
  const width=Math.max(w,item?.width||0),depth=Math.max(d,item?.depth||0)
  return {width:width && width+(bed?24:0),depth:depth && depth+(bed?18:0)}
}

// Los extremos de algunos vanos en T pertenecen a muros perpendiculares.
// Complementar los huecos entre tramos colineales evita bloquearlos en 2D.
export function passages(plan,{edges,spans}) {
  if(!plan || !plan.walls?.length)return spans
  const {rooms}=spaces(plan)
  if(!rooms.every(room=>room.tiles))return spans
  return spans.concat(thresholds(rooms,edges).filter(t=>!spans.some(s=>s.alongZ===t.alongZ &&
    Math.abs(s.d-t.d)<.02 && s.a<=t.a && s.b>=t.b)))
}

function occupied(state,shape,reserve,active) {
  const boxes=[]
  const gap=active?.roomId ? .026 : .04
  function add(x,z,width,depth,angle=0,door=false,kitchen=false,margin=gap) {
    boxes.push({x,z,door,kitchen,margin,...footprint(width,depth,angle)})
  }
  if(shape) {
    const {edges}=shape, spans=passages(state.unit.geometry,shape)
    for(const edge of [...edges,...spans]) {
      const {a,b,d,t,alongZ}=edge
      const c=(a+b)/2
      const door=spans.includes(edge) && isDoor(edge)
      const window=!door && spans.includes(edge) && ['sofa','console','washer','fridge'].includes(active?.kind)
      const margin=window ? 0 : active?.roomId ? .034 : .04
      add(alongZ?d:c,alongZ?c:d,b-a+t,door?1.56:window?1.14:t,alongZ?Math.PI/2:0,door,false,margin)
    }
    for(const {place,item} of bathroomReserves(state.unit.geometry)) {
      add(place.x,place.z,item.width/100,item.depth/100,place.angle*Math.PI/180)
    }
  }
  for(const p of state.placements) {
    if(p===active || p.kind==='rug' || active?.kind==='rug')continue
    const item=itemAt(state,p)
    const {width,depth}=active && item ? item : reservedSize(state,p,item)
    if(!width || !depth)return null
    add(p.x,p.z,width/100,depth/100,(p.angle||0)*Math.PI/180)
  }
  // La encimera fija se reserva incluso cuando no hay electrodomésticos.
  const kitchen=kitchenSite(state.basePlacements ?? state.placements,state.kitchen)
  if(kitchen)add(kitchen.x,kitchen.z,kitchen.width,kitchen.depth,kitchen.angle,false,!!kitchen.legacy)
  const extension=kitchen?.extension
  if(extension)add(extension.x,extension.z,extension.width,extension.depth,extension.angle*Math.PI/180)
  if(reserve) {
    const {item,place}=reserve
    add(place.x,place.z,item.width/100,item.depth/100,place.angle*Math.PI/180)
  } else if(!state.unit?.geometry)add(3.335,-.547,.59,.8) // Olivo fijo del piloto.
  return boxes
}

function samples(center,span) {
  if(span<0)return []
  const n=Math.max(1,Math.min(32,Math.ceil(span/.12)))
  return Array.from({length:n+1},(_,i)=>center+span*(i/n-.5))
}

const overlap=(b,x,z,w,d,gap=.04)=>Math.abs(x-b.x)*2<w+b.w+gap*2-1e-8 &&
  Math.abs(z-b.z)*2<d+b.d+gap*2-1e-8

// Dos huellas se separan si sus proyecciones se separan en cualquiera de
// los cuatro ejes. Así un sofá diagonal deja libres las esquinas del plano.
function barriers(box,item) {
  const project=({x,z,half},[a,b])=>({
    x,z,half:half+Math.abs(x*a.x+z*a.z)*a.half+Math.abs(x*b.x+z*b.z)*b.half+(box.margin ?? .04)
  })
  const axes=[...box.axes.map(axis=>project(axis,item.axes)),...item.axes.map(axis=>project(axis,box.axes))]
  return {x:box.x,z:box.z,door:box.door,axes}
}

// El centro libre más cercano está sobre una cara o en la intersección
// de dos caras. Proyectar el centro sobre ellas evita saltos al deslizar
// el mueble en diagonal. Todas las distancias están en metros.
function snapToEdge({x,z},item,rooms,near,snap,free) {
  const lines=[]
  function edges(cx,cz,{x:nx,z:nz,half}) {
    const center=(cx-x)*nx+(cz-z)*nz
    for(const d of [center-half,center+half]) {
      if(Math.abs(d)<=snap)lines.push({nx,nz,d})
    }
  }
  for(const r of rooms) {
    if(r.width<item.w-1e-8 || r.depth<item.d-1e-8)continue
    edges(r.x,r.z,{x:1,z:0,half:(r.width-item.w)/2})
    edges(r.x,r.z,{x:0,z:1,half:(r.depth-item.d)/2})
  }
  for(const b of near)for(const axis of b.axes)edges(b.x,b.z,axis)
  let best,distance=snap+1e-8
  function tryPoint(dx,dz) {
    const delta=Math.hypot(dx,dz)
    if(delta>=distance || !free(x+dx,z+dz))return
    best={x:x+dx,z:z+dz}
    distance=delta
  }
  for(let i=0;i<lines.length;i++) {
    const a=lines[i]
    tryPoint(a.d*a.nx,a.d*a.nz)
    for(let j=0;j<i;j++) {
      const b=lines[j]
      const det=a.nx*b.nz-a.nz*b.nx
      if(Math.abs(det)<1e-8)continue
      tryPoint((a.d*b.nz-b.d*a.nz)/det,(a.nx*b.d-b.nx*a.d)/det)
    }
  }
  return best
}

// La huella de todas las reservas se calcula una vez por distribución.
// El arrastre puede consultarla en cada cuadro sin volver a trazar el plano.
export function modelSite(state,reserve,photoIndex=0,positions) {
  const models=photoModels(state.settings ?? {})
  positions??=models.length>1 ? photoPositions(state,reserve) : []
  return site(state,reserve,undefined,positions.filter((_,i)=>i!==photoIndex),models[photoIndex])
}

// Reservar primero los lugares elegidos, incluso si aparecen después de
// otra pieza automática. Cada referencia nueva ocupa un único lugar libre.
export function photoPositions(state,reserve,sizes=[]) {
  const models=photoModels(state.settings ?? {})
  const positions=models.map((model,i)=>{
    if(!model.transform)return null
    return model.source ? {...model.transform,...modelDimensions(model,sizes[i])} : model.transform
  })
  for(const [i,model] of models.entries()) {
    if(positions[i])continue
    const size=modelDimensions(model,sizes[i])
    const room=modelSite(state,reserve,i,positions)
    const place=room.place(size,model.target)
    if(place)positions[i]=room.check({...place,...size}).transform ?? null
  }
  return positions
}

export function furnitureSite(state,index,positions=photoPositions(state)) {
  return site(state,undefined,index,positions)
}

function site(state,reserve,index,positions,model) {
  const plan=state.unit?.geometry
  const rooms=plan ? spaces(plan).rooms.map(boundsOf) : pilot
  const ceiling=(plan?.height??2.4)*100
  const shape=plan?.walls?.length ? floorShape(plan) : null
  const base=state.basePlacements ?? state.placements
  if(shape && !reserve && base && state.catalog) {
    const clearances=base.flatMap(place=>state.catalog
      .filter(item=>item.kind===place.kind).map(item=>({place,item})))
    reserve=plantReserve(shape,base,clearances,state.kitchen)
  }
  const active=state.placements?.[index]
  const sku=active && itemAt(state,active)
  const obstacles=Array.isArray(state.placements) && occupied(state,shape,reserve,active)
  const references=positions.filter(Boolean).map(photo=>({
    x:photo.x,z:photo.z,...footprint(photo.width/100,photo.depth/100,photo.angle*Math.PI/180)
  }))
  if(!active && obstacles)obstacles.push(...references)
  const inside=(x,z,w,d)=>!shape || (shape.contains(x,z) && shape.contains(x-w/2,z-d/2) &&
    shape.contains(x+w/2,z-d/2) && shape.contains(x-w/2,z+d/2) && shape.contains(x+w/2,z+d/2))

  function check(transform,snap=0,allowed=rooms) {
    if(index!==undefined) {
      // Una alfombra puede tener menos de 5 cm de alto. Para el catálogo
      // solo se admiten las dimensiones exactas de la ficha seleccionada.
      const {x,z,angle}=transform ?? {}
      if(!sku || !validMove({x,z,angle}) || Object.keys(transform).length!==6 ||
        ['width','depth','height'].some(k=>transform[k]!==sku[k]))
        return {ok:false,reason:'Revisa las medidas y el giro del mueble.'}
    } else if(!validTransform(transform,!!model?.source))
      return {ok:false,reason:'Revisa las medidas y el giro del mueble.'}
    if(!obstacles)return {ok:false,reason:'No se pudo comprobar el espacio libre.'}
    const {x,z,angle,width,depth,height}=transform
    if(height>ceiling)return {ok:false,reason:'El mueble supera la altura del techo.'}
    // Los nichos de fábrica y algunos apoyos del piloto son más ajustados
    // que el espacio libre que se pide para un destino nuevo.
    const origin=base[index]
    const original=active && x===origin.x && z===origin.z && angle===(origin.angle+360)%360
    const inNiche=original && ['washer','fridge'].includes(active.kind)
    const item=footprint(width/100,depth/100,angle*Math.PI/180)
    const {w,d,axes:[a,b]}=item
    const near=obstacles.filter(box=>!(inNiche && box.kitchen) && overlap(box,x,z,w,d,.04*Math.SQRT2+snap)).map(box=>barriers(box,item))
    if(active && active.kind!=='rug' && references.length) {
      const size=reservedSize(state,active,sku)
      const clearance=footprint(size.width/100,size.depth/100,angle*Math.PI/180)
      for(const reference of references)near.push(barriers(reference,clearance))
    }
    function fits(u,v) {
      if(original && !plan && u===x && v===z)return true
      if(!allowed.some(room=>inRoom(room,u,v,w,d)))return false
      if(!shape)return true
      if(!shape.contains(u,v))return false
      for(const du of [-a.half,a.half])for(const dv of [-b.half,b.half])
        if(!shape.contains(u+du*a.x+dv*b.x,v+du*a.z+dv*b.z))return false
      return true
    }
    const blocked=(u,v)=>near.find(box=>box.axes.every(axis=>
      Math.abs((u-box.x)*axis.x+(v-box.z)*axis.z)<axis.half-1e-8))
    const collision=blocked(x,z)
    if(!collision && fits(x,z))return {ok:true,transform}
    if(snap>0){
      const best=snapToEdge(transform,item,allowed,near,snap,(u,v)=>!blocked(u,v) && fits(u,v))
      if(best)return {ok:true,transform:{...transform,...best}}
    }
    return {ok:false,reason:collision?.door?'Deja libre el paso de la puerta.':
      !fits(x,z)?'Coloca el mueble dentro de una habitación.':'Busca un espacio libre para el mueble.'}
  }
  function place(item,target) {
    if(!obstacles || ![item.width,item.depth,item.height].every(n=>Number.isFinite(n) && n>0) ||
        item.height>ceiling)return null
    const bedrooms=plan ? rooms.filter(room=>room.type==='bedroom') : [pilot[1]]
    const living=rooms.find(room=>['living','studio'].includes(room.type)) ?? rooms[0]
    const available=rooms.filter(room=>!['bathroom','hall','terrace'].includes(room.type))
    const order=target==='Cama' ? [...bedrooms,...available] : [living,...bedrooms,...available]
    return automatic(item,new Set(order),obstacles,inside)
  }
  function roomIndex({x,z,width,depth,angle}) {
    const {w,d}=footprint(width/100,depth/100,angle*Math.PI/180)
    return rooms.findIndex(room=>inRoom(room,x,z,w,d))
  }
  function placeInRoom(index,item) {
    const room=Number.isInteger(index) && rooms[index]
    if(!room)return {ok:false,reason:'Elige una habitación del plano.'}
    const {x,z,width,depth}=room
    // Primero se busca en todo el recinto con el giro original. Solo si
    // no cabe se prueban otras orientaciones, siempre a la misma escala.
    const angles=new Set([item.angle,(item.angle+90)%360,0,90])
    for(let angle=15;angle<180;angle+=15)angles.add(angle)
    for(const angle of angles) {
      const {w,d}=footprint(item.width/100,item.depth/100,angle*Math.PI/180)
      if(w>width || d>depth)continue
      const radius=Math.hypot(width-w,depth-d)/2
      const result=check({...item,x,z,angle},radius,[room])
      if(result.ok)return result
    }
    return {ok:false,reason:'No hay espacio libre en este ambiente. Elige otro.'}
  }
  return {place,check,roomIndex,placeInRoom}
}

// Una prueba visual no reemplaza ni mueve las piezas del pedido. Las
// medidas estimadas vienen en centímetros y nunca se reducen para encajar.
function automatic({width,depth},order,obstacles,inside) {
  for(const room of order) {
    if(!room)continue
    function free(x,z,w,d,walk=false,gap=.04) {
      return inRoom(room,x,z,w,d) && inside(x,z,w,d) &&
        !obstacles.some(b=>!(walk && b.door) && overlap(b,x,z,w,d,gap))
    }
    let best=null,score=Infinity
    for(const [angle,dx,dz] of [[0,0,1],[90,1,0],[180,0,-1],[270,-1,0]]) {
      const w=(dx?depth:width)/100,d=(dx?width:depth)/100
      const xs=samples(room.x,room.width-w-.24),zs=samples(room.z,room.depth-d-.24)
      for(const x of xs)for(const z of zs) {
        if(!free(x,z,w,d))continue
        // Frente de acceso de 60 cm y preferencia por respaldos hacia el muro.
        const approach=depth/200+.3
        if(!free(x+dx*approach,z+dz*approach,.6,.6,true,0))continue
        const back=dx ? room.width/2+dx*(x-room.x) : room.depth/2+dz*(z-room.z)
        const side=Math.abs(dz*(x-room.x)-dx*(z-room.z))
        const cost=back+.3*side+(free(x,z,w,d,false,.12)?0:.4)
        if(cost<score) {
          best={x,z,angle}
          score=cost
        }
      }
    }
    if(best)return best
  }
  return null
}

export function placeModel(state,item,target='Auto',reserve) {
  return modelSite(state,reserve).place(item,target)
}
