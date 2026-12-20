import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { today, nextFriday, validDate } from '../engine/calendar.js'
import { archivedOrder } from './archived-order.js'
import { mirrorNorth, mirrorPlan } from '../public/plan-trace.js'
import { roomProgram } from '../public/room-program.js'
import {products,validUnits} from './shops.js'
import {discoveryRecord} from './discovery.js'
import { listings, planListings } from './catalog.js'
import { assess, selection, evaluate, distribution, compactKinds, expiredListing } from './quote.js'
import { districts } from './locality.js'
import { createReader } from './feeds.js'
import { validPhotoModel, validPhotoPlacement } from '../features/photo/validation.js'
import { legacyFurnitureKey, furnitureKey, positionFurniture, validMove } from '../public/photo/furniture.js'
import { furnitureSite, itemAt, photoPositions } from '../public/photo/placement.js'
import { maxPhotoModels, photoModels } from '../public/photo/collection.js'
import { marketStyles } from '../public/styles.js'

function check(ok,message,status=400) {
  if (!ok) throw Object.assign(new Error(message),{status})
}
const record = v => v && typeof v==='object' && !Array.isArray(v)
const conflict = 'Cambió la propuesta. Revisa la última versión.'
const keys = new Set(listings.map(i=>i.kind))
const bySku = new Map(planListings.map(i=>[i.sku,i]))

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
// El orden de las propiedades de las marcas cambia al reflejar y guardar.
const planDigest=plan=>plan?digest(JSON.stringify(plan,(_,value)=>record(value)?
  Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value)):null
const bedIds=geometry=>new Set(roomProgram(geometry).rooms.filter(r=>['bedroom','studio'].includes(r.type)).map(r=>r.id+':bed:0'))

// Al cambiar los recintos de una unidad no se arrastran elecciones de una
// cama que dejó de existir. Un espejo exacto conserva los giros manuales.
function revisePlan(state,geometry) {
  const revision=planDigest(geometry)
  if(state.planRevision===revision)return
  const axis=geometry && state.planRevision && ['x','z'].find(a=>planDigest(mirrorPlan(geometry,a))===state.planRevision)
  const ids=geometry?bedIds(geometry):new Set()
  for(const settings of [state.settings,...state.history]) {
    if(settings.bedChoices) {
      for(const id of Object.keys(settings.bedChoices))if(!ids.has(id))delete settings.bedChoices[id]
    }
    if(settings.twins)settings.twins=settings.twins.filter(id=>ids.has(id+':bed:0'))
    if(axis) {
      const moves=Object.values(settings.furnitureMoves??{})
      for(const model of photoModels(settings))if(model.transform)moves.push(model.transform)
      for(const move of moves) {
        move[axis]=-move[axis] || 0
        move.angle=mirrorNorth(move.angle,axis)%360
      }
    }
    if(!geometry) {
      delete settings.bedChoices
      delete settings.twins
      delete settings.kitchenShape
      delete settings.compact
      delete settings.seats
      for(const [kind,sku] of Object.entries(settings.choices))if(bySku.get(sku)?.planSize)
        settings.choices[kind]=selection(assess(listings,settings,state.today),{...settings,locks:[]})[kind]
    }
  }
  state.planRevision=revision
  delete state.design
  delete state.designHistory
  if(state.settings.furnitureMoves)
    retainMoves(state.settings,distribution(state.settings,state.items,geometry).placements)
}

function retainMoves(settings,placements) {
  const keys=new Set(placements.flatMap((p,i)=>[furnitureKey(placements,i),legacyFurnitureKey(placements,i)]))
  settings.furnitureMoves=Object.fromEntries(Object.entries(settings.furnitureMoves).filter(([id])=>keys.has(id)))
}

function applyRemovals(current,next,placements,previous) {
  const prior=new Set(current.removedFurniture)
  const places=new Map(placements.map((p,i)=>[furnitureKey(placements,i),p]))
  const protectedPiece=kind=>current.locks.includes(kind) || next.locks.includes(kind)
  const removed=next.removedFurniture.map(id=>{
    const place=places.get(id) ?? previous?.find(p=>p.id===id)
    if(!prior.has(id)) {
      check(place,'El mueble no está en esta distribución.')
      check(!protectedPiece(place.kind) && !(place.kind==='console' && protectedPiece('tv')),
        'Primero libera la pieza protegida.')
    }
    if(places.has(id))return id
    // El distribuidor puede trasladar un conjunto a otro recinto. Solo
    // camas y veladores se repiten en grupos independientes por dormitorio.
    const [,kind,index]=id.split(':')
    if(!index || kind==='bed' || kind==='night')return id
    return placements.find(p=>p.kind===kind && p.id===p.roomId+':'+kind+':'+index)?.id ?? id
  })
  check(new Set(removed).size===removed.length,'Revisa la lista de muebles retirados.')
  next.removedFurniture=removed
  if(!removed.length || !next.furnitureMoves)return
  // Traducir los movimientos antiguos en la distribución íntegra. Después
  // del filtro, una dirección por índice podría apuntar a otro ejemplar.
  const aliases=new Map(placements.map((_,i)=>[legacyFurnitureKey(placements,i),furnitureKey(placements,i)]))
  const moves={}
  for(const [key,move] of Object.entries(next.furnitureMoves)) {
    const id=aliases.get(key) ?? key
    check(places.has(id),'El mueble no está en esta distribución.')
    if(!removed.includes(id))moves[id]=move
  }
  next.furnitureMoves=moves
}

function configure(state, patch, preview, geometry) {
  const current = state.settings
  check(record(patch) && Object.keys(patch).every(k=>['photoModel','photoModels','furnitureMoves','removedFurniture'].includes(k) ||
    geometry && ['seats','bedChoices','twins','kitchenShape','compact'].includes(k) || Object.hasOwn(current,k)),'Ajuste desconocido.')
  if ('photoModel' in patch) check(validPhotoModel(patch.photoModel),'Revisa el modelo de la foto.')
  if ('photoModels' in patch) {
    const models=patch.photoModels
    check(Array.isArray(models) && models.length!==1,'Revisa la lista de muebles agregados.')
    check(models.length<=maxPhotoModels,'Puedes agregar hasta '+maxPhotoModels+' muebles.')
    check(models.every(model=>model && validPhotoModel(model)),'Revisa los modelos de los muebles agregados.')
  }
  if ('furnitureMoves' in patch) check(record(patch.furnitureMoves) &&
    Object.values(patch.furnitureMoves).every(validMove),'Revisa las posiciones y los giros de los muebles.')
  const next = {removedFurniture:[],...current,...patch}
  check(Array.isArray(next.removedFurniture) && new Set(next.removedFurniture).size===next.removedFurniture.length,
    'Revisa la lista de muebles retirados.')
  check(!next.photoModels?.length || next.photoModel===null,'Revisa la lista de muebles agregados.')
  if('seats' in patch)check(geometry && [2,4,6].includes(next.seats),'Elige 2, 4 o 6 puestos.')
  if('kitchenShape' in patch)check(geometry && ['linear','island','l'].includes(next.kitchenShape),'Revisa el tipo de cocina.')
  if('compact' in patch)check(geometry && typeof next.compact==='boolean','Revisa el tamaño de los muebles.')
  if('twins' in patch){
    const ids=geometry && bedIds(geometry)
    check(ids && Array.isArray(next.twins) && next.twins.length<=ids.size &&
      new Set(next.twins).size===next.twins.length &&
      next.twins.every(id=>typeof id==='string' && ids.has(id+':bed:0')),'Revisa los dormitorios con camas gemelas.')
  }
  if('bedChoices' in patch) {
    check(geometry && record(next.bedChoices),'Revisa los dormitorios.')
    const ids=bedIds(geometry)
    for(const [id,sku] of Object.entries(next.bedChoices))
      check(ids.has(id) && typeof sku==='string' && bySku.get(sku)?.kind==='bed','Revisa la cama y el dormitorio.')
  }
  if(next.twins)check(next.twins.every(id=>!next.bedChoices?.[id+':bed:0']),'Elige una cama o dos gemelas.')
  check(Number.isSafeInteger(next.budget) && next.budget>0 && next.budget<1e10,'Indica un monto válido en pesos.')
  check(typeof next.work==='boolean' && districts.includes(next.district),'Revisa los requisitos del cliente.')
  check(['near','style','price'].includes(next.priority) && typeof next.style==='string' &&
    Object.hasOwn(marketStyles,next.style),'Revisa el estilo y la prioridad.')
  check(validDate(next.keys) && validDate(next.deadline) && next.deadline>=state.today && next.keys<=next.deadline,
    'Revisa las fechas de llaves y entrega.')
  check(Array.isArray(next.locks) && next.locks.every(k=>keys.has(k)), 'Pieza desconocida.')
  check(next.work || !next.locks.some(k=>['desk','office'].includes(k)), 'Libera las piezas del escritorio antes de retirarlas.')
  for(const [key,kind] of [['bedChoices','bed'],['twins','bed'],['seats','dining']]) {
    if(key in patch && current.locks.includes(kind) && next.locks.includes(kind))
      check(JSON.stringify(next[key])===JSON.stringify(current[key]),'Primero libera la pieza protegida.')
  }
  if(patch.work===false && next.furnitureMoves) {
    next.furnitureMoves={...next.furnitureMoves}
    for(const id of Object.keys(next.furnitureMoves))
      if(/(?:^|:)(desk|office):\d+$/.test(id))delete next.furnitureMoves[id]
  }
  check(record(next.choices), 'Revisa la selección.')
  next.choices = {...current.choices}
  if ('style' in patch || next.district!==current.district || next.priority!==current.priority) {
    next.choices = selection(assess(state.items,next,state.today,state.exclusions?.[next.district]),next)
  }
  if('seats' in patch && next.seats!==current.seats && !next.locks.includes('dining'))
    next.choices.dining=selection(assess(state.items,next,state.today,state.exclusions?.[next.district]),next).dining
  if(!!next.compact!==!!current.compact) {
    const preferred=selection(assess(state.items,next,state.today,state.exclusions?.[next.district]),next)
    for(const kind of compactKinds)next.choices[kind]=preferred[kind]
  }
  const initialBed=next.choices.bed
  for (const [kind,sku] of Object.entries(patch.choices || {})) {
    const discovered=discoveryRecord(sku)
    check(keys.has(kind) && (geometry || !bySku.get(sku)?.planSize) && (bySku.get(sku) || discovered)?.kind===kind,'El modelo no corresponde a la pieza.')
    check(!current.locks.includes(kind) || !next.locks.includes(kind) || current.choices[kind]===sku,
      'Primero libera la pieza protegida.')
    if(discovered && !state.items.some(p=>p.sku===sku))state.items.push(discovered)
    next.choices[kind]=sku
  }
  // Una sustitución compara la misma plaza. Solo cambios de programa,
  // estilo o tallas explícitas piden una distribución nueva.
  let previous
  if(geometry) {
    const base=state.design ?? distribution(current,state.items,geometry)
    previous=base.placements
    if(!preview) {
      state.designHistory ??= []
      state.designHistory[state.history.length]=base
    }
    const resize=next.work!==current.work || next.style!==current.style ||
      ('style' in patch && !patch.choices && next.choices.sofa!==current.choices.sofa) ||
      (next.seats??2)!==(current.seats??2) ||
      !!next.compact!==!!current.compact || next.kitchenShape!==current.kitchenShape ||
      JSON.stringify(next.twins??[])!==JSON.stringify(current.twins??[]) ||
      JSON.stringify(next.bedChoices??{})!==JSON.stringify(current.bedChoices??{})
    state.design=resize?distribution(next,state.items,geometry):base
    // Al probar otra cama con el escritorio aún en borrador, la distribución
    // se recalcula desde la última versión guardada. Conservar el hueco de la
    // cama original permite volver a ella sin desplazar los veladores.
    if(next.work!==current.work && initialBed!==next.choices.bed) {
      const original=distribution({...next,choices:{...next.choices,bed:initialBed}},state.items,geometry)
      const catalog=assess(state.items,next,state.today,state.exclusions?.[next.district],{})
      if(original.placements.some(p=>p.kind==='bed' && !p.sku) &&
         evaluate(next,catalog,geometry,true,original).feasible)state.design=original
    }
    // Un comedor de hasta seis puestos permite una mesa más corta si con
    // la larga se pierden sillas o algún conjunto de prioridad superior.
    if(resize && next.seats===6 && !next.locks.includes('dining') && !patch.choices?.dining &&
      bySku.get(next.choices.dining)?.seats===6 &&
      (state.design.missing.length || state.design.placements.filter(p=>p.kind==='chair').length<6)) {
      const compact=selection(assess(state.items,next,state.today,state.exclusions?.[next.district]),{...next,seats:4}).dining
      const trial=distribution({...next,choices:{...next.choices,dining:compact}},state.items,geometry)
      const seats=d=>d.placements.filter(p=>p.kind==='chair').length
      if(trial.missing.length<state.design.missing.length ||
        trial.missing.length===state.design.missing.length && seats(trial)>=seats(state.design)) {
        state.design=trial
        next.choices.dining=compact
      }
    }
    // Probar un sofá de dos cuerpos más compacto antes de quitar sillas.
    // Una elección manual o protegida tiene prioridad sobre este ajuste.
    if(resize && next.seats===4 && !next.compact && !patch.choices && !next.furnitureMoves &&
      !next.locks.includes('sofa') && state.design.placements.filter(p=>p.kind==='chair').length<4) {
      const catalog=assess(state.items,next,state.today,state.exclusions?.[next.district])
      const sofa=selection(catalog,{...next,compact:true}).sofa
      if(sofa && sofa!==next.choices.sofa && next.choices.sofa===selection(catalog,next).sofa) {
        const choices={...next.choices,sofa}
        const trial=distribution({...next,choices},state.items,geometry)
        if(trial.placements.filter(p=>p.kind==='chair').length===4 &&
          trial.missing.every(label=>state.design.missing.includes(label)) &&
          (trial.omitted??[]).every(label=>state.design.omitted?.includes(label))) {
          next.choices=choices
          state.design=trial
        }
      }
    }
    if(resize && next.furnitureMoves && !patch.furnitureMoves)retainMoves(next,state.design.placements)
  }
  if('removedFurniture' in patch || next.removedFurniture.length)
    applyRemovals(current,next,state.design?.placements ?? distribution(next,state.items,geometry).placements,previous)
  if (!preview) state.history.push(current)
  state.settings=next
  state.configured=true
}

function snapshot(state,geometry) {
  const {id,today,version,items,configured,history,prepared,notice}=state
  const settings={removedFurniture:[],...state.settings}
  const excluded=state.exclusions?.[settings.district] || []
  const catalog=assess(items,settings,today,excluded,geometry?{}:undefined)
  return { id,today,version,configured,prepared,notice,excluded,discoveryKinds:[...new Set(products.map(p=>p.kind))],canUndo:!prepared && !!history.length,
    ...evaluate(settings,catalog,geometry,false,state.frozenDesign ?? state.design) }
}
function start(id,day,items,district='Ñuñoa') {
  const settings = { budget:3000000, keys:day, deadline:nextFriday(day), work:false, district,
    priority:'style',style:'natural',locks:[],choices:{},removedFurniture:[] }
  settings.choices=selection(assess(items,settings,day),settings)
  return { id,today:day,version:1,items,settings,history:[],prepared:null,configured:false }
}

// El lector comprueba al vendedor en origen. Un resultado parcial no puede
// heredar el precio, la fecha o el stock del catálogo como confirmación.
function verifiedUpdate(item,update,day) {
  const pending=error=>({availability:'unknown',error,maxUnits:undefined})
  if(!update)return pending('No se pudo verificar la ficha')
  if(update.seller!=null && update.seller!==item.seller ||
    update.supplier!=null && update.supplier!==item.supplier)return pending('Revisar vendedor')
  if(update.sku!=null && update.sku!==item.sku)return pending('Código sin verificar')
  const {price,availability,checkedAt,validUntil,maxUnits,error}=update
  if(availability==='sold')return {availability,error:error ?? null,...(checkedAt?{checkedAt}:{})}
  const physical=availability==='unknown' && error==='Solo en tienda física'
  if(!physical && (availability!=='listed' || error))return pending(error || 'Ficha sin verificar')
  if(!Number.isSafeInteger(price) || price<=0 || price>=1e8)return pending('Precio no verificable')
  if(expiredListing(update,day))return pending('Precio vencido')
  if(maxUnits!==undefined && (!Number.isSafeInteger(maxUnits) || maxUnits<0))return pending('Disponibilidad sin confirmar')
  return {availability,price,checkedAt,validUntil,maxUnits,error:error ?? null}
}

export function createMarketStore(dir, reader=createReader(), clock=today, getProperty=()=>null, sales=null) {
  const getUnit=id=>getProperty(sales?.unitId(id) ?? id)
  const view=state=>snapshot(state,getUnit(state.id)?.geometry)
  mkdirSync(dir,{recursive:true})
  // Una sesión nueva parte de las últimas lecturas públicas del proceso.
  // Al preparar se consultan igual todas las fichas seleccionadas.
  let latest=planListings
  const inventory=unit=>unit?.geometry?latest:latest.filter(p=>!p.planSize)
  const file = id => {
    check(typeof id==='string' && /^[A-Za-z0-9_-]{1,80}$/.test(id),'Identificador inválido.')
    return join(dir,'cl-'+Buffer.from(id).toString('hex')+'.json')
  }
  function save(state,quote) {
    if (sales?.unitId(state.id)) return sales.save(state,quote)
    const path=file(state.id), temp=path+'.'+randomUUID()+'.tmp'
    writeFileSync(temp,JSON.stringify(state),{flag:'wx',flush:true,mode:0o600})
    renameSync(temp,path)
  }
  // Al validar un lote solo se consulta lo guardado, sin iniciar ni actualizar cotizaciones.
  function load(id) {
    const path=file(id)
    if (sales?.unitId(id)) return sales.load(id)
    return existsSync(path) ? JSON.parse(readFileSync(path,'utf8')) : null
  }
  // Ver la biblioteca no crea sesiones, guarda versiones ni recalcula precios.
  // Una unidad recién creada aún no tiene una selección de muebles guardada.
  function thumbnail(id,sample=false) {
    const unit=getUnit(id)
    const {geometry,district}=unit
    const state=load(id) ?? start(id,clock(),inventory(unit),district)
    if(state.revision!==digest(unit) && !state.prepared)revisePlan(state,geometry)
    const {style,choices,furnitureMoves}=state.settings
    const design=state.frozenDesign ?? state.design ?? (state.prepared && geometry?
      archivedOrder(geometry,state.settings.work):distribution(state.settings,state.items,geometry))
    const {placements}=positionFurniture(design.placements,furnitureMoves,state.settings.removedFurniture)
    const scene={geometry,placements,...(design.kitchen?{kitchen:design.kitchen}:{})}
    if(!sample && !state.configured)return {...scene,items:[]}
    const codes=new Set(placements.map(p=>p.sku ?? choices[p.kind]))
    if(codes.has(choices.console))codes.add(choices.tv)
    const items=state.items.filter(i=>codes.has(i.sku)).sort((a,b)=>Number(b.sku===choices[b.kind])-Number(a.sku===choices[a.kind]))
      .map(({sku,kind,name,width,height,depth,variant,finish,url})=>
        ({sku,kind,name,width,height,depth,variant,finish,url:!!url}))
    return {...scene,items,style}
  }
  function read(id,preview=false) {
    // Una lectura de precios puede terminar después de eliminar la visita.
    // No crear una sesión independiente con su antiguo identificador.
    const unit=getUnit(id)
    check(!sales || unit,'No encontramos la propuesta o unidad.',404)
    let state=load(id)
    const day=clock()
    const revision=unit?digest(unit):undefined
    if (!state) {
      const initial=start(id,day,[...inventory(unit)],unit?.district)
      state={...initial,revision,planRevision:planDigest(unit?.geometry)}
      if(!preview) {
        save(state)
        state=load(id)
      }
    }
    let changed=revision!==state.revision
    if(changed) {
      state.revision=revision
    }
    if(state.prepared && unit?.geometry && !state.frozenDesign) {
      state.frozenDesign=state.design ?? archivedOrder(unit.geometry,state.settings.work)
      changed=true
    }
    // Una sesión antigua conserva su selección al ampliar el catálogo.
    if(!state.prepared) {
      const known=new Set(state.items.map(i=>i.sku))
      const extra=inventory(unit).filter(i=>!known.has(i.sku))
      if(extra.length) {
        state.items.push(...extra)
        changed=true
      }
      if(changed || state.planRevision===undefined) {
        revisePlan(state,unit?.geometry)
        changed=true
      }
    }
    if (state.today!==day && !state.prepared) {
      state.today=day
      if (!state.configured) Object.assign(state.settings,{keys:day,deadline:nextFriday(day)})
      changed=true
    }
    if(changed) {
      state.version++
      if(!preview)save(state)
    }
    return state
  }
  function current(state) {
    const unit=getUnit(state.id)
    return unit?{...view(state),unit,...(sales?.unitId(state.id)?{sale:true}:{})}:view(state)
  }
  function checked(state,patch,preview=false) {
    const result=current(state)
    if(!patch)return result
    const {furnitureMoves}=result.settings
    const all=state.design?.placements ?? result.placements
    if(patch.bedChoices)for(const [id,sku] of Object.entries(patch.bedChoices))
      check(all.some(p=>p.id===id && p.sku===sku),'Esa cama no cabe en el dormitorio. Elige una medida menor.')
    if(patch.twins)for(const room of patch.twins)
      check(all.some(p=>p.id===room+':bed:1'),'Falta espacio para dos camas y su paso central. Elige una sola cama.')
    if(patch.kitchenShape && patch.kitchenShape!=='linear')
      check(result.kitchen?.extension,'No queda paso suficiente para esa cocina. Prueba otra forma o muebles compactos.')
    // La generación puede devolver una pieza grande sin un lugar inicial.
    // El editor debe poder mostrarla antes de decidir cómo ajustarla.
    const checkPhoto=photoModels(result.settings).some(model=>!preview || model.transform)
    if(!checkPhoto && !furnitureMoves)return result
    const positions=photoPositions(result)
    if(checkPhoto)check(validPhotoPlacement(result,positions,preview),'Busca un espacio libre para el modelo de la foto.')
    if(furnitureMoves) {
      const {placements}=result
      const slots=new Map()
      placements.forEach((_,index)=>{
        slots.set(furnitureKey(placements,index),index)
        if(!result.settings.removedFurniture.length)slots.set(legacyFurnitureKey(placements,index),index)
      })
      for(const [key,move] of Object.entries(furnitureMoves)) {
        const index=slots.get(key)
        check(index>=0,'El mueble no está en esta distribución.')
        const {width,depth,height}=itemAt(result,placements[index])
        const fit=furnitureSite(result,index,positions).check({...move,width,depth,height})
        check(fit.ok,fit.reason)
      }
    }
    return result
  }
  function preview(id,patch) {
    const state=read(id,true)
    check(!state.prepared,'Vuelve a editar para cambiar la selección.',409)
    configure(state,patch,true,getUnit(id)?.geometry)
    return checked(state,patch,true)
  }
  async function act(id,action) {
    const state=read(id)
    const {type,version}=action
    check(version===state.version,conflict,409)
    check(!state.prepared || ['reference','costs','reopen'].includes(type),'El pedido está preparado. Vuelve a editar para modificarlo.',409)
    state.notice=''
    if (type==='configure') configure(state,action.patch,false,getUnit(id)?.geometry)
    else if (type==='undo') {
      check(state.history.length,'No hay ajustes anteriores.')
      state.settings=state.history.pop()
      state.design=state.designHistory?.[state.history.length]
      if(state.designHistory)state.designHistory.length=state.history.length
      if(!state.design && state.settings.furnitureMoves)
        retainMoves(state.settings,distribution(state.settings,state.items,getUnit(id)?.geometry).placements)
    } else if (type==='exclude' || type==='restore') {
      // Una restricción del cliente afecta solo a su sesión y comuna.
      const {district}=state.settings
      state.exclusions ??= {}
      const codes=new Set(state.exclusions[district])
      check(state.configured && state.items.some(i=>i.sku===action.sku),'Producto desconocido.')
      if (type==='exclude') {
        check(!codes.has(action.sku) && view(state).quote.lines.some(l=>l.sku===action.sku),'Revisa la selección.')
        codes.add(action.sku)
      } else check(codes.delete(action.sku),'El producto ya se puede elegir.')
      state.exclusions[district]=[...codes]
    } else if (type==='costs') {
      const order=state.prepared?.orders[action.index]
      check(Number.isInteger(action.index) && order,'Primero prepara el pedido.',409)
      const {delivery,assembly}=action
      check([delivery,assembly].every(n=>Number.isSafeInteger(n) && n>=0 && n<1e10),
        'Indica los dos costos en pesos, sin puntos ni decimales.')
      order.costs={delivery,assembly,recordedAt:new Date().toISOString()}
    } else if (type==='reference') {
      const order=state.prepared?.orders[action.index]
      check(Number.isInteger(action.index) && order && !order.reference,'Pedido inexistente o ya registrado.',409)
      check(typeof action.reference==='string' && /^[A-Za-z0-9._-]{4,60}$/.test(action.reference),
        'Ingresa solo el número que entregó la tienda.')
      order.reference=action.reference
      order.recordedAt=new Date().toISOString()
    } else if (type==='reopen') {
      check(state.prepared && state.prepared.orders.every(o=>!o.reference),'Ya hay un número de compra asociado.',409)
      if(state.frozenDesign?.archived) {
        const known=new Set(state.items.map(p=>p.sku))
        state.items.push(...planListings.filter(p=>!known.has(p.sku)))
        revisePlan(state,getUnit(id)?.geometry)
      }
      delete state.frozenDesign
      state.prepared=null
      state.today=clock()
    } else if (type==='refresh' || type==='prepare') {
      const before=view(state)
      const preparing=type==='prepare'
      if (preparing) {
        check(state.configured && before.quote.feasible && before.quote.lines.length,'Revisa las piezas y el presupuesto.',409)
        check(state.settings.deadline>=state.today,'Actualiza la fecha objetivo.')
      }
      const selected=new Set(before.quote.lines.map(l=>l.sku))
      const items=state.items.filter(i=>!preparing || selected.has(i.sku))
      // Nunca se usa una URL enviada por el comprador.
      const readings=await reader(items.map(i=>({...(bySku.get(i.sku) || discoveryRecord(i.sku)), availability:i.availability})))
      check(read(id).version===version,conflict,409)
      const updates=new Map(items.map(i=>[i.sku,verifiedUpdate(i,readings.get(i.sku),state.today)]))
      latest=latest.map(i=>{
        const update=updates.get(i.sku)
        return update?.checkedAt && update.checkedAt>=i.checkedAt ? {...i,...update} : i
      })
      const changed=[]
      state.items=state.items.map(i=>{
        const update=updates.get(i.sku)
        if (!update) return i
        if (selected.has(i.sku) && update.availability==='listed' && i.price!==update.price)
          changed.push(i.name+' ($'+i.price.toLocaleString('es-CL')+' → $'+update.price.toLocaleString('es-CL')+')')
        return {...i,...update}
      })
      if (!state.configured) {
        state.settings.choices=selection(assess(state.items,state.settings,state.today),state.settings)
      }
      const after=view(state)
      const notices=[]
      if(changed.length)notices.push('Cambió el precio de ' + changed.join(', ') + '. Revisa el subtotal.')
      const pending=after.quote.lines.filter(l=>l.status==='unknown')
      if(!changed.length) {
        if(after.quote.lines.some(l=>l.status==='sold'))notices.push('Hay productos sin disponibilidad. Revisa las alternativas.')
        if(pending.some(l=>l.error==='Solo en tienda física'))notices.push('Solo en tienda física. Cambia o excluye el producto.')
        if(pending.some(l=>l.error!=='Solo en tienda física'))notices.push('Hay precios sin verificar. Revisa las fichas y vuelve a actualizar.')
      }
      if(notices.length)state.notice=notices.join(' ')
      else if (preparing) {
        check(after.quote.feasible && after.quote.lines.length===selected.size && after.quote.lines.every(({sku,qty,status})=>
          status==='listed' && updates.get(sku)?.availability==='listed' && validUnits(bySku.get(sku) ?? discoveryRecord(sku),qty)),
          'No se pudieron verificar todas las líneas.',409)
        if(getUnit(id)?.geometry)state.frozenDesign={placements:after.basePlacements??after.placements,
          kitchen:after.kitchen,missing:after.missing,omitted:after.omitted}
        state.prepared={at:new Date().toISOString(),version:version+1,
          orders:after.quote.schedule.map(group=>({...group,reference:''}))}
      } else state.notice='Consulta terminada. Revisa la disponibilidad de cada tienda.'
    } else check(false,'Acción desconocida.')
    state.version++
    const result=checked(state,type==='configure'?action.patch:null)
    save(state,['configure','undo','exclude','restore'].includes(type)?result.quote:null)
    return result
  }
  return {get:id=>current(read(id)),prepared:id=>!!load(id)?.prepared,thumbnail,preview,act}
}
